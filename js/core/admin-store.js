// 강사 대장: 스키마·정규화·수강생 추가/수정·필터·CSV·백업. 모든 함수는 원본을 바꾸지 않는다.
import { DEMO_CODE, makeStudentCode, normalizeCohort, randomSerial, validateCode } from "./codes.js";
import { buildFeedback, mergeFeedback } from "./feedback.js";
import { APP_ID, BACKUP_ERROR, loadJsonState, readBackup, saveJsonState } from "./storage.js";
import { cleanText, isISODate, isPlainObject, makeId, todayISO } from "./format.js";
import { MAX_WEEK } from "../data/curriculum.js";

export const ADMIN_KEY = "hansol_academy_admin_v1";
export const CSV_HEADER = ["코드", "수강생명", "기수", "연락처", "입금확인", "발급일", "만료", "메모"];

export function defaultAdminState() {
  return { v: 1, students: [], feedback: [], seq: 1 };
}

function normalizeStudent(raw) {
  if (!isPlainObject(raw)) return null;
  const checked = validateCode(typeof raw.code === "string" ? raw.code : "");
  if (!checked.ok) return null;
  return {
    id: cleanText(raw.id, 60) || makeId("s"),
    code: checked.code,
    name: cleanText(raw.name, 20) || "수강생",
    cohort: checked.cohort,
    contact: cleanText(raw.contact, 30),
    expiryLabel: cleanText(raw.expiryLabel, 40),
    paid: raw.paid === true,
    createdAt: isISODate(raw.createdAt) ? raw.createdAt : todayISO(),
    note: cleanText(raw.note, 500),
  };
}

export function normalizeAdminState(raw) {
  const state = defaultAdminState();
  if (!isPlainObject(raw)) return state;
  const codes = new Set();
  const ids = new Set();
  for (const item of Array.isArray(raw.students) ? raw.students : []) {
    const student = normalizeStudent(item);
    if (!student || codes.has(student.code)) continue;
    if (ids.has(student.id)) student.id = makeId("s");
    codes.add(student.code);
    ids.add(student.id);
    state.students.push(student);
  }
  for (const item of Array.isArray(raw.feedback) ? raw.feedback : []) {
    const built = buildFeedback(item);
    if (built.ok) state.feedback = mergeFeedback(state.feedback, { ...built.feedback, savedAt: cleanText(item.savedAt, 40) });
  }
  state.seq = Number.isInteger(raw.seq) && raw.seq > 0 ? raw.seq : state.students.length + 1;
  return state;
}

export function loadAdminState(storage) {
  return loadJsonState(storage, ADMIN_KEY, normalizeAdminState);
}

export function saveAdminState(storage, state) {
  return saveJsonState(storage, ADMIN_KEY, state);
}

/**
 * 수강생 추가. code를 주면 그 코드를 쓰고, 없으면 새로 발급한다.
 * serial이 이미 쓰인 코드가 되면 새 serial로 다시 뽑는다.
 */
export function addStudent(state, { name, cohort, expiryLabel, contact, note, serial, code } = {}) {
  const fail = (field, error) => ({ ok: false, state, student: null, field, error });
  const cleanName = cleanText(name, 20);
  if (!cleanName) return fail("name", "먼저 수강생 이름을 입력해 주세요.");

  const used = new Set([DEMO_CODE, ...state.students.map((s) => s.code)]);
  const typedCohort = cleanText(cohort, 40);
  let finalCode;
  if (cleanText(code, 40)) {
    const checked = validateCode(code);
    if (!checked.ok) return fail("code", checked.reason);
    if (typedCohort && normalizeCohort(typedCohort) !== checked.cohort) {
      return fail("cohort", `수강코드의 기수(${checked.cohort})와 입력한 기수가 달라요.`);
    }
    if (used.has(checked.code)) return fail("code", "이미 쓰고 있는 수강코드예요.");
    finalCode = checked.code;
  } else {
    if (!normalizeCohort(typedCohort)) return fail("cohort", "기수 코드는 영문·숫자 2~5자로 적어 주세요.");
    finalCode = serial ? makeStudentCode(typedCohort, serial) : null;
    for (let i = 0; (!finalCode || used.has(finalCode)) && i < 1000; i += 1) {
      finalCode = makeStudentCode(typedCohort, randomSerial());
    }
    if (used.has(finalCode)) return fail("cohort", "새 코드를 만들지 못했어요. 다른 기수 코드를 써 주세요.");
  }

  const student = normalizeStudent({
    id: makeId("s"),
    code: finalCode,
    name: cleanName,
    contact,
    expiryLabel,
    note,
    paid: false,
    createdAt: todayISO(),
  });
  return {
    ok: true,
    state: { ...state, students: [...state.students, student], seq: state.seq + 1 },
    student,
    field: "",
    error: "",
  };
}

/** 코드와 기수는 한 묶음이라 바꾸지 않는다. 이름이 비면 기존 이름을 유지한다. */
export function updateStudent(state, id, patch = {}) {
  return {
    ...state,
    students: state.students.map((s) => {
      if (s.id !== id) return s;
      const next = { ...s };
      if (cleanText(patch.name, 20)) next.name = cleanText(patch.name, 20);
      if ("contact" in patch) next.contact = cleanText(patch.contact, 30);
      if ("expiryLabel" in patch) next.expiryLabel = cleanText(patch.expiryLabel, 40);
      if ("note" in patch) next.note = cleanText(patch.note, 500);
      if ("paid" in patch) next.paid = patch.paid === true;
      return next;
    }),
  };
}

export function deleteStudent(state, id) {
  return { ...state, students: state.students.filter((s) => s.id !== id) };
}

export function filterStudents(state, cohort = "ALL") {
  return cohort === "ALL" ? [...state.students] : state.students.filter((s) => s.cohort === cohort);
}

export function summarizeAdmin(state) {
  const paid = state.students.filter((s) => s.paid).length;
  return {
    total: state.students.length,
    paid,
    unpaid: state.students.length - paid,
    cohorts: [...new Set(state.students.map((s) => s.cohort))].sort(),
  };
}

/** 피드백을 받은 주차 수 */
export function feedbackWeekCount(state, code) {
  return new Set(state.feedback.filter((f) => f.code === code).map((f) => f.week)).size;
}

export function feedbackProgressLabel(state, code) {
  return `${feedbackWeekCount(state, code)}/${MAX_WEEK}`;
}

export function saveFeedbackRecord(state, fb, now = new Date()) {
  return { ...state, feedback: mergeFeedback(state.feedback, { ...fb, savedAt: now.toISOString() }) };
}

export function deleteFeedbackRecord(state, key) {
  return { ...state, feedback: state.feedback.filter((f) => `${f.code}|${f.week}` !== key) };
}

function csvCell(value) {
  let text = String(value ?? "");
  // 엑셀이 수식으로 실행하지 않도록 =,+,-,@ 로 시작하는 값 앞에 '를 붙인다
  if (/^'*[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const uncell = (text) => (/^'+[=+\-@]/.test(text) ? text.slice(1) : text);

export function studentsToCsv(state) {
  const rows = state.students.map((s) =>
    [s.code, s.name, s.cohort, s.contact, s.paid ? "Y" : "N", s.createdAt, s.expiryLabel, s.note].map(csvCell).join(","),
  );
  return "\uFEFF" + [CSV_HEADER.join(","), ...rows].join("\r\n") + "\r\n";
}

export function parseCsvRows(text) {
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") endRow();
    else if (ch !== "\r") cell += ch;
  }
  if (cell !== "" || row.length) endRow();
  return rows;
}

export function parseStudentsCsv(text) {
  const rows = parseCsvRows(text);
  if (rows.length && rows[0][0].trim() === CSV_HEADER[0]) rows.shift();
  return rows.map((cells) => {
    const [code = "", name = "", cohort = "", contact = "", paid = "", createdAt = "", expiryLabel = "", note = ""] = cells.map(uncell);
    return {
      id: makeId("s"),
      code: code.trim(),
      name,
      cohort,
      contact,
      expiryLabel,
      paid: /^(y|yes|예)$/i.test(paid.trim()),
      createdAt,
      note,
    };
  });
}

export function exportAdminBackup(state) {
  const { students, feedback, seq } = state;
  return {
    app: APP_ID,
    v: 1,
    kind: "admin-backup",
    exportedAt: new Date().toISOString(),
    admin: { v: 1, students, feedback, seq },
  };
}

export function parseAdminBackup(text) {
  const admin = readBackup(text, "admin-backup", "admin");
  if (!admin) return { ok: false, admin: null, error: BACKUP_ERROR };
  return { ok: true, admin: normalizeAdminState(admin), error: "" };
}
