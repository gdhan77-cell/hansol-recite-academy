// 과제 제출: 검증, 제출 문안, 짧은 제출 코드(HSS1), 붙여넣은 글 판독.
import { getWeek, MAX_WEEK } from "../data/curriculum.js";
import { makeDatedId, validateCode } from "./codes.js";
import { charCount, cleanText, isISODate, isPlainObject, todayISO } from "./format.js";
import { encodeShortCode, findJson, findShortCode } from "./textcode.js";

export const SUBMISSION_HEADER = "[한솔 시낭송 아카데미 과제 제출]";
export const SELF_LABELS = { 1: "많이 아쉬움", 2: "아쉬움", 3: "보통", 4: "좋음", 5: "아주 좋음" };
export const STATUS = { submitted: "제출됨", reviewing: "검토중", done: "피드백 완료" };
export const STATUSES = Object.values(STATUS);

const NOTE_MAX = 2000;
const MSG_EMPTY = "제출 내용을 붙여넣어 주세요.";
const MSG_FORMAT = "제출 코드를 읽지 못했어요. 복사한 내용을 그대로 붙여넣어 주세요.";
const MSG_CHECKSUM = "제출 코드가 올바르지 않아요. 다시 복사해 주세요.";

export function isValidUrl(url) {
  return /^https?:\/\/[^\s]+$/i.test(url);
}

function cleanChecks(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((v) => cleanText(v, 100)).filter(Boolean))].slice(0, 10);
}

/** 어느 칸이 틀렸는지까지 알려 주는 검증. 화면과 buildSubmission이 함께 쓴다. */
function checkSubmission(obj) {
  const src = isPlainObject(obj) ? obj : {};
  const problems = [];
  const add = (field, error) => problems.push({ field, error });
  const poem = cleanText(src.poem, 60);
  const url = cleanText(src.url, 1000);
  const rawCode = typeof src.code === "string" ? src.code.trim() : "";
  const checked = rawCode ? validateCode(rawCode) : null;

  if (!Number.isInteger(src.week) || src.week < 1 || src.week > MAX_WEEK) add("week", "주차는 1~4 사이여야 해요.");
  if (!poem) add("poem", "시 제목을 입력해 주세요.");
  if (url && !isValidUrl(url)) add("url", "링크는 https://로 시작해야 해요.");
  if (typeof src.note === "string" && charCount(src.note.trim()) > NOTE_MAX) add("note", `과제 메모는 ${NOTE_MAX}자 이하로 적어 주세요.`);
  if (!Number.isInteger(src.self) || src.self < 1 || src.self > 5) add("self", "자기 점검은 1~5 사이여야 해요.");
  if (checked && !checked.ok) add("code", "수강코드 형식이 맞지 않아요.");
  if (problems.length) return { problems, submission: null };

  const date = isISODate(src.date) ? src.date : todayISO();
  return {
    problems,
    submission: {
      v: 1,
      kind: "submission",
      id: cleanText(src.id, 60) || makeDatedId("SUB", date),
      code: checked ? checked.code : "",
      name: cleanText(src.name, 40),
      week: src.week,
      poem,
      url,
      note: cleanText(src.note, NOTE_MAX),
      self: src.self,
      selfChecks: cleanChecks(src.selfChecks),
      date,
    },
  };
}

export function buildSubmission(obj) {
  const { problems, submission } = checkSubmission(obj);
  return { ok: !problems.length, submission, errors: problems.map((p) => p.error) };
}

/**
 * 화면 입력이나 저장본을 기록 항목으로 만든다(숫자 글자도 받고 status를 붙인다).
 * 저장된 기록의 수강코드가 깨졌으면 기록은 살리고 코드만 비운다.
 */
export function createSubmission(input) {
  const src = isPlainObject(input) ? input : {};
  const { problems, submission } = checkSubmission({
    ...src,
    week: Number(src.week),
    self: Number(src.self),
    note: cleanText(src.note, NOTE_MAX),
    code: validateCode(src.code).ok ? src.code : "",
  });
  if (problems.length) return { ok: false, submission: null, ...problems[0] };
  const { v, kind, ...record } = submission;
  return {
    ok: true,
    field: "",
    error: "",
    submission: { ...record, status: STATUSES.includes(src.status) ? src.status : STATUS.submitted },
  };
}

function toWire(sub) {
  const { id, code, name, week, poem, url, note, self, selfChecks, date } = sub;
  return JSON.stringify({ v: 1, kind: "submission", id, code, name, week, poem, url, note, self, selfChecks: selfChecks || [], date });
}

export function encodeSubmissionBlock(sub) {
  return `${SUBMISSION_HEADER}\n${toWire(sub)}`;
}

export function encodeSubmissionShort(sub) {
  return encodeShortCode("HSS1", toWire(sub));
}

export function buildSubmissionMessage(sub) {
  const { name, code, week, weekTitle, poem, url, note, self, selfChecks, date } = sub;
  const checks = cleanChecks(selfChecks);
  const built = buildSubmission(sub);
  return [
    SUBMISSION_HEADER,
    `수강생: ${cleanText(name, 40) || "수강생"}${code ? ` (${code})` : ""}`,
    `주차: ${week}주차 — ${weekTitle || getWeek(week)?.title || ""}`,
    `시 제목: ${cleanText(poem, 60) || "(적지 않음)"}`,
    `녹음·영상 링크: ${cleanText(url, 1000) || "없음"}`,
    `과제 메모: ${cleanText(note, NOTE_MAX) || "(적지 않음)"}`,
    `자기 점검: ${self}/5`,
    ...(checks.length ? [`점검 항목: ${checks.join(" / ")}`] : []),
    `제출일: ${date || todayISO()}`,
    ...(built.ok ? [`제출 코드: ${encodeSubmissionShort(built.submission)}`] : []),
  ].join("\n");
}

const LABELS = ["수강생", "주차", "시 제목", "녹음·영상 링크", "과제 메모", "자기 점검", "점검 항목", "제출일", "제출 코드"];

/** 문자로 온 평문 문안을 줄 이름으로 읽는다. 제출 문안으로 보기 어려우면 null */
function parsePlainMessage(text) {
  const found = {};
  let last = -1;
  for (const line of text.split(/\r?\n/)) {
    const index = LABELS.findIndex((label, i) => i > last && new RegExp(`^\\s*${label}\\s*:`).test(line));
    if (index >= 0) {
      last = index;
      found[LABELS[index]] = line.slice(line.indexOf(":") + 1).trim();
    } else if (LABELS[last] === "과제 메모") {
      found["과제 메모"] += `\n${line}`; // 여러 줄 메모
    }
  }
  const week = /\d+/.exec(found["주차"] || "");
  const self = /(\d+)\s*\/\s*5/.exec(found["자기 점검"] || "");
  if (!week || !self || !found["시 제목"]) return null;
  const blank = (value, word) => (!value || value.trim() === word ? "" : value.trim());
  const who = /^(.*?)\s*(?:\(([^()]*)\))?$/.exec(found["수강생"] || "");
  return {
    name: who[1],
    code: who[2] || "",
    week: Number(week[0]),
    poem: blank(found["시 제목"], "(적지 않음)"),
    url: blank(found["녹음·영상 링크"], "없음"),
    note: blank(found["과제 메모"], "(적지 않음)"),
    self: Number(self[1]),
    selfChecks: (found["점검 항목"] || "").split(" / "),
    date: (found["제출일"] || "").slice(0, 10),
  };
}

export function decodeSubmission(input) {
  const text = String(input ?? "").trim();
  const fail = (error) => ({ ok: false, submission: null, error });
  if (!text) return fail(MSG_EMPTY);
  const read = (raw) => {
    if (!isPlainObject(raw) || raw.kind !== "submission" || raw.v !== 1) return null;
    const built = buildSubmission(raw);
    return built.ok ? { ok: true, submission: built.submission, error: "" } : null;
  };

  if (text.startsWith("{")) return read(findJson(text)) || fail(MSG_FORMAT);
  const short = findShortCode("HSS1", text);
  if (short.status === "ok") {
    const result = read(findJson(short.text));
    if (result) return result;
  }
  // 코드가 잘렸어도 평문이 온전하면 평문으로 접수한다
  const plain = parsePlainMessage(text);
  if (plain) {
    const built = buildSubmission(plain);
    return built.ok ? { ok: true, submission: built.submission, error: "" } : fail(built.errors[0]);
  }
  if (short.status === "broken") return fail(MSG_CHECKSUM);
  return (text.includes(SUBMISSION_HEADER) && read(findJson(text))) || fail(MSG_FORMAT);
}

export function describeSubmission(item) {
  return `${item.week}주차 · ${item.poem} · ${item.date} · ${item.status}`;
}
