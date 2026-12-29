// 강사 대장: 스키마·정규화·수강생·제출 검토·설정·CSV·백업·병합. 모든 함수는 원본을 바꾸지 않는다.
import { DEMO_CODE, makeStudentCode, normalizeCohort, randomSerial, validateCode } from "./codes.js";
import { rowsToRecords, parseCsv, TABLES, tableToCsv } from "./csv.js";
import { buildFeedback, ensureFeedbackId, feedbackKey, mergeFeedback, SCORE_KEYS } from "./feedback.js";
import { APP_ID, BACKUP_ERROR, loadJsonState, readBackup, saveJsonState } from "./storage.js";
import { createSubmission, STATUS, STATUSES } from "./submission.js";
import { cleanText, isISODate, isPlainObject, makeId, normalizeSheetUrl, todayISO } from "./format.js";
import { MAX_WEEK } from "../data/curriculum.js";

export const ADMIN_KEY = "hansol_academy_admin_v1";
export const CSV_HEADER = TABLES.students.headers;

export function defaultAdminState() {
  return { v: 1, students: [], submissions: [], feedback: [], settings: { webAppUrl: "", token: "" }, seq: 1 };
}

function normalizeStudent(raw) {
  if (!isPlainObject(raw)) return null;
  const checked = validateCode(typeof raw.code === "string" ? raw.code : "");
  if (!checked.ok) return null;
  return {
    id: cleanText(raw.id, 60) || makeId("s"),
    code: checked.code,
    name: cleanText(raw.name, 20) || "수강생",
    // 제출 접수로 자동 등록한 수강생만 기수가 비어 있을 수 있다
    cohort: raw.cohort === "" ? "" : checked.cohort,
    contact: cleanText(raw.contact, 30),
    expiryLabel: cleanText(raw.expiryLabel, 40),
    paid: raw.paid === true,
    createdAt: isISODate(raw.createdAt) ? raw.createdAt : todayISO(),
    note: cleanText(raw.note, 500),
  };
}

export function normalizeSettings(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return { webAppUrl: normalizeSheetUrl(src.webAppUrl) || "", token: cleanText(src.token, 200) };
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
  for (const item of Array.isArray(raw.submissions) ? raw.submissions : []) {
    const made = createSubmission(item);
    if (made.ok && !state.submissions.some((s) => s.id === made.submission.id)) state.submissions.push(made.submission);
  }
  for (const item of Array.isArray(raw.feedback) ? raw.feedback : []) {
    const built = buildFeedback(item);
    if (built.ok) state.feedback = mergeFeedback(state.feedback, { ...ensureFeedbackId(built.feedback), savedAt: cleanText(item.savedAt, 40) });
  }
  state.settings = normalizeSettings(raw.settings);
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

/** 코드와 기수는 한 묶음이라 바꾸지 않는다(비어 있는 기수만 채울 수 있다). 이름이 비면 기존 이름을 유지한다. */
export function updateStudent(state, id, patch = {}) {
  return {
    ...state,
    students: state.students.map((s) => {
      if (s.id !== id) return s;
      const next = { ...s };
      if (cleanText(patch.name, 20)) next.name = cleanText(patch.name, 20);
      if (!s.cohort && normalizeCohort(patch.cohort)) next.cohort = normalizeCohort(patch.cohort);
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
    cohorts: [...new Set(state.students.map((s) => s.cohort).filter(Boolean))].sort(),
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
  return { ...state, feedback: mergeFeedback(state.feedback, { ...ensureFeedbackId(fb), savedAt: now.toISOString() }) };
}

export function deleteFeedbackRecord(state, key) {
  return { ...state, feedback: state.feedback.filter((f) => feedbackKey(f) !== key) };
}

/* ---------- 제출 검토 ---------- */

/**
 * 붙여넣은 제출을 검토함에 담는다. 같은 번호(또는 같은 사람·주차·시·날짜)면 내용만 바꾸고
 * 상태와 번호는 지킨다. 대장에 없는 수강코드면 수강생을 자동 등록한다.
 */
export function receiveSubmission(state, sub) {
  const made = createSubmission({ ...sub, status: STATUS.submitted });
  if (!made.ok) return { ok: false, state, submission: null, updated: false, registered: false, error: made.error };
  const incoming = made.submission;
  const same = (s) => ["code", "name", "week", "poem", "date"].every((k) => s[k] === incoming[k]);
  const old = state.submissions.find((s) => s.id === incoming.id) || state.submissions.find(same);
  const submission = old ? { ...incoming, id: old.id, status: old.status } : incoming;
  const submissions = old ? state.submissions.map((s) => (s === old ? submission : s)) : [...state.submissions, submission];

  const { code } = submission;
  const registered = Boolean(code) && code !== DEMO_CODE && !state.students.some((s) => s.code === code);
  const students = registered
    ? [...state.students, normalizeStudent({ id: makeId("s"), code, name: submission.name, cohort: "", paid: false, createdAt: todayISO(), note: "제출 접수로 자동 등록" })]
    : state.students;
  return { ok: true, state: { ...state, students, submissions, seq: state.seq + (registered ? 1 : 0) }, submission, updated: Boolean(old), registered, error: "" };
}

export function setSubmissionStatus(state, id, status) {
  if (!STATUSES.includes(status)) return state;
  return { ...state, submissions: state.submissions.map((s) => (s.id === id ? { ...s, status } : s)) };
}

export function deleteSubmission(state, id) {
  return { ...state, submissions: state.submissions.filter((s) => s.id !== id) };
}

export function filterSubmissions(state, status = "ALL") {
  return status === "ALL" ? [...state.submissions] : state.submissions.filter((s) => s.status === status);
}

export function summarizeSubmissions(state) {
  const count = (status) => filterSubmissions(state, status).length;
  return { total: state.submissions.length, submitted: count(STATUS.submitted), reviewing: count(STATUS.reviewing), done: count(STATUS.done) };
}

/** 피드백을 만든 수강코드·주차의 제출을 모두 ‘피드백 완료’로 */
export function completeSubmissions(state, code, week) {
  if (!code) return state;
  return { ...state, submissions: state.submissions.map((s) => (s.code === code && s.week === week ? { ...s, status: STATUS.done } : s)) };
}

/** 피드백 대상 목록: 대장 수강생 + 제출에만 있는 수강코드 */
export function feedbackTargets(state) {
  const targets = new Map(state.students.map((s) => [s.code, { code: s.code, name: s.name, cohort: s.cohort }]));
  for (const s of state.submissions) {
    if (s.code && !targets.has(s.code)) targets.set(s.code, { code: s.code, name: s.name || "수강생", cohort: "" });
  }
  return [...targets.values()];
}

/* ---------- 시트·CSV 병합 ---------- */

/** 시트의 납작한 점수 칸과 대장의 scores 묶음을 모두 받는다. */
function pulledFeedback(raw) {
  if (!isPlainObject(raw)) return null;
  const source = isPlainObject(raw.scores) ? raw.scores : raw;
  const scores = Object.fromEntries(SCORE_KEYS.map((k) => [k, Number(source[k])]));
  const built = buildFeedback({ ...raw, week: Number(raw.week), scores });
  return built.ok ? ensureFeedbackId(built.feedback) : null;
}

/** 밖에서 온 표를 대장 형식으로 고친다. 읽을 수 없는 줄은 skipped로 센다. */
export function normalizePulled(data) {
  const result = { students: [], submissions: [], feedback: [], count: 0, skipped: 0 };
  const src = isPlainObject(data) ? data : {};
  const readers = {
    students: normalizeStudent,
    submissions: (raw) => createSubmission(raw).submission,
    feedback: pulledFeedback,
  };
  for (const [table, reader] of Object.entries(readers)) {
    for (const raw of Array.isArray(src[table]) ? src[table] : []) {
      const record = reader(raw);
      if (record) result[table].push(record);
      else result.skipped += 1;
    }
    result.count += result[table].length;
  }
  return result;
}

/** 키가 같으면 새 값으로, 없으면 추가, 대장에만 있는 줄은 유지. 원본은 바꾸지 않는다. */
export function mergePulledState(state, data) {
  const pulled = normalizePulled(data);
  const upsert = (list, items, isSame, combine) =>
    items.reduce((acc, item) => {
      const index = acc.findIndex((old) => isSame(old, item));
      return index < 0 ? [...acc, item] : acc.map((old, i) => (i === index ? combine(old, item) : old));
    }, list);
  return {
    ...state,
    students: upsert(state.students, pulled.students, (a, b) => a.code === b.code, (a, b) => ({ ...b, id: a.id })),
    // 표에는 점검 항목 열이 없으므로 대장에 있던 값을 지킨다
    submissions: upsert(state.submissions, pulled.submissions, (a, b) => a.id === b.id,
      (a, b) => ({ ...b, selfChecks: b.selfChecks.length ? b.selfChecks : a.selfChecks })),
    feedback: upsert(state.feedback, pulled.feedback,
      (a, b) => a.feedbackId === b.feedbackId || (Boolean(b.code) && feedbackKey(a) === feedbackKey(b)),
      (a, b) => ({ ...b, savedAt: a.savedAt })),
  };
}

/* ---------- CSV·백업 ---------- */

export function studentsToCsv(state) {
  return tableToCsv("students", state.students);
}

export function parseStudentsCsv(text) {
  const rows = parseCsv(text);
  if (rows.length && rows[0][0].trim() === CSV_HEADER[0]) rows.shift();
  return rowsToRecords("students", rows).map((record) => ({ id: makeId("s"), ...record, code: record.code.trim() }));
}

/** 백업 파일에는 시트 주소와 토큰을 넣지 않는다. */
export function exportAdminBackup(state) {
  const { students, submissions, feedback, seq } = state;
  return {
    app: APP_ID,
    v: 1,
    kind: "admin-backup",
    exportedAt: new Date().toISOString(),
    admin: { v: 1, students, submissions, feedback, seq },
  };
}

export function parseAdminBackup(text) {
  const admin = readBackup(text, "admin-backup", "admin");
  if (!admin) return { ok: false, admin: null, error: BACKUP_ERROR };
  return { ok: true, admin: normalizeAdminState(admin), error: "" };
}
