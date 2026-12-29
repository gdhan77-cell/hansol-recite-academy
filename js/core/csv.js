// CSV 읽기·쓰기와 구글 시트 6개 표의 열 정의. 열 이름과 순서는 sheets-template과 글자까지 같다.
import { SCORE_KEYS } from "./feedback.js";

export const TABLES = {
  students: { file: "students.csv", key: "코드", headers: ["코드", "수강생명", "기수", "연락처", "입금확인", "발급일", "만료", "메모"] },
  submissions: { file: "submissions.csv", key: "제출ID", headers: ["제출ID", "수강코드", "수강생명", "주차", "시제목", "녹음링크", "과제메모", "자기점검", "제출일", "상태"] },
  feedback: { file: "feedback.csv", key: "피드백ID", headers: ["피드백ID", "수강코드", "수강생명", "주차", "호흡발성", "표준발음", "해석감정", "휴지강약", "완성도", "코멘트", "강사", "작성일"] },
  curriculum: { file: "curriculum.csv", key: "주차", headers: ["주차", "제목", "부제", "요약", "학습목표", "연습드릴", "추천시", "자기점검"] },
  schedule: { file: "schedule.csv", key: "일정ID", headers: ["일정ID", "날짜", "시간", "종류", "제목", "기수", "담당", "상태", "메모"] },
  resources: { file: "resources.csv", key: "자료ID", headers: ["자료ID", "제목", "분류", "링크", "내용", "기수", "주차", "공개범위", "메모"] },
};
export const HEADER_ERROR = "CSV 머리글이 달라요. 템플릿(sheets-template) 파일을 그대로 써 주세요.";

export const withBom = (text) => "\uFEFF" + text;

export function serializeCsv(rows) {
  const cell = (value) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((row) => row.map(cell).join(",") + "\r\n").join("");
}

export function parseCsv(text) {
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || row[0] !== "") rows.push(row); // 완전히 빈 줄은 건너뛴다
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

/* 엑셀·시트가 수식으로 실행하지 않도록 =,+,-,@ 로 시작하는 칸 앞에 '를 붙이고, 읽을 때 뗀다. */
export const guard = (text) => (/^'*[=+\-@]/.test(text) ? `'${text}` : text);
export const unguard = (text) => (/^'+[=+\-@]/.test(text) ? text.slice(1) : text);

/* 목록은 " / "로 잇는다. ‘끊어 읽기( / )’처럼 괄호 안의 빗금에서는 나누지 않는다. */
export const joinList = (items) => items.join(" / ");
export const splitList = (value) =>
  text(value).replace(/\( \/ \)/g, "(\u0000)").split(" / ").map((s) => s.replace(/\u0000/g, " / ").trim()).filter(Boolean);

/* ---------- 행 만들기(모든 칸은 글자) ---------- */

export const studentRow = (s) => [s.code, s.name, s.cohort, s.contact, s.paid ? "Y" : "N", s.createdAt, s.expiryLabel, s.note].map(text);
export const submissionRow = (s) => [s.id, s.code, s.name, s.week, s.poem, s.url, s.note, s.self, s.date, s.status || "제출됨"].map(text);
export const feedbackRow = (f) => [f.feedbackId, f.code, f.name, f.week, ...SCORE_KEYS.map((k) => f.scores[k]), f.comment, f.mentor, f.at].map(text);
export const curriculumRow = (w) => [
  w.week, w.title, w.subtitle, w.summary, joinList(w.goals), joinList(w.drills),
  joinList(w.poems.map((p) => `${p.title} — ${p.poet} (${p.years})`)), joinList(w.rubric),
].map(text);
export const scheduleRow = (s) => [s.id, s.date, s.time, s.type, s.title, s.cohort, s.owner, s.status, s.memo].map(text);
export const resourcesRow = (r) => [r.id, r.title, r.category, r.url, r.body, r.cohort, r.week, r.visibility, r.note].map(text);

function text(value) {
  return String(value ?? "");
}

/* ---------- 행 읽기 ---------- */

export const studentFromRow = ([code, name, cohort, contact, paid, createdAt, expiryLabel, note]) =>
  ({ code, name, cohort, contact, paid: /^(y|yes|예|true)$/i.test(text(paid).trim()), createdAt, expiryLabel, note });
export const submissionFromRow = ([id, code, name, week, poem, url, note, self, date, status]) =>
  ({ id, code, name, week: Number(week), poem, url, note, self: Number(self), date, status });
export const feedbackFromRow = ([feedbackId, code, name, week, a, b, c, d, e, comment, mentor, at]) =>
  ({ feedbackId, code, name, week: Number(week), scores: Object.fromEntries([a, b, c, d, e].map((v, i) => [SCORE_KEYS[i], Number(v)])), comment, mentor, at });
export const curriculumFromRow = ([week, title, subtitle, summary, goals, drills, poems, rubric]) => ({
  week: Number(week), title, subtitle, summary, goals: splitList(goals), drills: splitList(drills),
  poems: splitList(poems).map((p) => {
    const m = /^(.*) — (.*) \((.*)\)$/.exec(p);
    return m ? { title: m[1], poet: m[2], years: m[3] } : { title: p, poet: "", years: "" };
  }),
  rubric: splitList(rubric),
});
export const scheduleFromRow = ([id, date, time, type, title, cohort, owner, status, memo]) =>
  ({ id, date, time, type, title, cohort, owner, status, memo });
export const resourcesFromRow = ([id, title, category, url, body, cohort, week, visibility, note]) =>
  ({ id, title, category, url, body, cohort, week, visibility, note });

const ROWS = {
  students: [studentRow, studentFromRow],
  submissions: [submissionRow, submissionFromRow],
  feedback: [feedbackRow, feedbackFromRow],
  curriculum: [curriculumRow, curriculumFromRow],
  schedule: [scheduleRow, scheduleFromRow],
  resources: [resourcesRow, resourcesFromRow],
};

/** 표 하나를 내려받을 CSV 글로(BOM + 머리글 + 행) */
export function tableToCsv(table, records) {
  return withBom(serializeCsv([TABLES[table].headers, ...records.map((r) => ROWS[table][0](r).map(guard))]));
}

/** 머리글 없는 CSV 한 줄 */
export function recordToCsvLine(table, record) {
  return serializeCsv([ROWS[table][0](record).map(guard)]).trimEnd();
}

/** 행 배열을 레코드로. 짧은 행의 빈 칸은 ""로 채운다. */
export function rowsToRecords(table, rows) {
  const width = TABLES[table].headers.length;
  return rows
    .filter((row) => row.some((c) => c.trim() !== ""))
    .map((row) => ROWS[table][1](Array.from({ length: width }, (_, i) => unguard(row[i] ?? ""))));
}

/** 머리글이 템플릿과 같은 CSV만 읽는다. */
export function csvToRecords(table, csv) {
  const rows = parseCsv(csv);
  const { headers } = TABLES[table];
  const head = (rows.shift() || []).map((h) => h.trim());
  if (head.length !== headers.length || head.some((h, i) => h !== headers[i])) return { ok: false, records: [], error: HEADER_ERROR };
  return { ok: true, records: rowsToRecords(table, rows), error: "" };
}
