// 피드백 객체 검증과 두 가지 전달 형식(JSON 블록, HSF1 짧은 코드).
import { CODE_ALPHABET, CODE_PEPPER, checksumChars, validateCode } from "./codes.js";
import { average, cleanText, isISODate, isPlainObject, todayISO } from "./format.js";
import { MAX_WEEK } from "../data/curriculum.js";

export const FEEDBACK_HEADER = "[한솔 시낭송 아카데미 피드백 v1]";
export const SCORE_LABELS = {
  breath: "호흡·발성",
  pronunciation: "표준발음",
  interpretation: "해석·감정",
  rhythm: "휴지·강약",
  finish: "완성도",
};
export const SCORE_KEYS = Object.keys(SCORE_LABELS);

const MSG_EMPTY = "피드백 코드를 붙여넣어 주세요.";
const MSG_FORMAT = "피드백 코드를 읽지 못했어요. 복사한 내용을 그대로 붙여넣어 주세요.";
const MSG_CHECKSUM = "피드백 코드가 올바르지 않아요. 다시 복사해 주세요.";
const SHORT_RE = new RegExp(`HSF1-([A-Za-z0-9_-]+)-([${CODE_ALPHABET}]{4})(?![A-Za-z0-9_-])`);

export function buildFeedback(obj) {
  const src = isPlainObject(obj) ? obj : {};
  const errors = [];

  let code = "";
  let codeCohort = "";
  if (typeof src.code === "string" && src.code.trim()) {
    const checked = validateCode(src.code);
    if (checked.ok) {
      code = checked.code;
      codeCohort = checked.cohort;
    } else {
      errors.push("수강코드 형식이 맞지 않아요.");
    }
  } else if (src.code !== undefined && src.code !== null && typeof src.code !== "string") {
    errors.push("수강코드 형식이 맞지 않아요.");
  }

  if (!Number.isInteger(src.week) || src.week < 1 || src.week > MAX_WEEK) {
    errors.push("주차는 1~4 사이여야 해요.");
  }

  const rawScores = isPlainObject(src.scores) ? src.scores : {};
  const scores = {};
  for (const key of SCORE_KEYS) scores[key] = rawScores[key];
  if (!SCORE_KEYS.every((k) => Number.isInteger(scores[k]) && scores[k] >= 1 && scores[k] <= 5)) {
    errors.push("점수는 1~5 사이여야 해요.");
  }

  const comment = cleanText(src.comment, 2000);
  if (!comment) errors.push("코멘트를 입력해 주세요.");

  if (errors.length) return { ok: false, feedback: null, errors };
  return {
    ok: true,
    errors: [],
    feedback: {
      v: 1,
      kind: "feedback",
      code,
      name: cleanText(src.name, 40),
      cohort: cleanText(src.cohort, 20) || codeCohort,
      week: src.week,
      scores,
      comment,
      mentor: cleanText(src.mentor, 40),
      at: isISODate(src.at) ? src.at : todayISO(),
    },
  };
}

/** 전달할 필드만 정해진 순서로 담는다(대장의 savedAt 같은 내부 값 제외). */
function toWire(fb) {
  const { v, kind, code, name, cohort, week, scores, comment, mentor, at } = fb;
  return JSON.stringify({ v, kind, code, name, cohort, week, scores, comment, mentor, at });
}

export function encodeFeedbackBlock(fb) {
  return `${FEEDBACK_HEADER}\n${toWire(fb)}`;
}

function toBase64Url(text) {
  let bin = "";
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text) {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const checksum4 = (payload) => checksumChars("HSF1|" + payload + "|" + CODE_PEPPER, 4);

export function encodeFeedbackShort(fb) {
  const payload = toBase64Url(toWire(fb));
  return `HSF1-${payload}-${checksum4(payload)}`;
}

function parseJsonFeedback(json) {
  try {
    const raw = JSON.parse(json);
    if (!isPlainObject(raw) || raw.kind !== "feedback" || raw.v !== 1) return null;
    const built = buildFeedback(raw);
    return built.ok ? built.feedback : null;
  } catch {
    return null;
  }
}

function decodeShort(text) {
  const m = SHORT_RE.exec(text);
  if (!m || checksum4(m[1]) !== m[2]) return null;
  try {
    return { feedback: parseJsonFeedback(fromBase64Url(m[1])) };
  } catch {
    return { feedback: null };
  }
}

export function decodeFeedback(input) {
  const fail = (error) => ({ ok: false, feedback: null, error });
  const text = String(input ?? "").trim();
  if (!text) return fail(MSG_EMPTY);

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start && (start === 0 || text.includes(FEEDBACK_HEADER))) {
    const json = text.slice(start, end + 1);
    // 문자 앱이 긴 줄을 나눠 붙인 경우 줄바꿈을 지우고 한 번 더 읽는다
    const feedback = parseJsonFeedback(json) || parseJsonFeedback(json.replace(/[\r\n]+/g, ""));
    return feedback ? { ok: true, feedback, error: "" } : fail(MSG_FORMAT);
  }

  if (text.includes("HSF1-")) {
    const found = decodeShort(text) || decodeShort(text.replace(/\s+/g, ""));
    if (!found) return fail(MSG_CHECKSUM);
    return found.feedback ? { ok: true, feedback: found.feedback, error: "" } : fail(MSG_FORMAT);
  }
  return fail(MSG_FORMAT);
}

export function feedbackKey(fb) {
  return fb.code + "|" + fb.week;
}

export function mergeFeedback(list, fb) {
  const key = feedbackKey(fb);
  const base = Array.isArray(list) ? list : [];
  return base.some((item) => feedbackKey(item) === key)
    ? base.map((item) => (feedbackKey(item) === key ? fb : item))
    : [...base, fb];
}

export function scoreAverage(scores) {
  return average(SCORE_KEYS.map((k) => scores[k]));
}

/** 호흡·발성 4 / 표준발음 5 / … · 평균 4.2 */
export function formatScores(scores) {
  return `${SCORE_KEYS.map((k) => `${SCORE_LABELS[k]} ${scores[k]}`).join(" / ")} · 평균 ${scoreAverage(scores)}`;
}

/** 날짜 최신순. 같은 날짜면 나중에 담긴 것이 먼저. */
export function sortFeedback(list) {
  return list
    .map((fb, index) => ({ fb, index }))
    .sort((a, b) => b.fb.at.localeCompare(a.fb.at) || b.index - a.index)
    .map((x) => x.fb);
}

/** 내 수강코드와 다른 피드백인지(둘 다 있을 때만 비교, 체험 모드는 항상 허용) */
export function isForeignFeedback(profile, fb) {
  return Boolean(profile && !profile.demo && profile.code && fb.code && profile.code !== fb.code);
}
