// 피드백 객체 검증과 두 가지 전달 형식(JSON 블록, HSF1 짧은 코드).
import { checksumChars, validateCode } from "./codes.js";
import { encodeShortCode, findJson, findShortCode } from "./textcode.js";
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
  const feedbackId = cleanText(src.feedbackId, 40);
  return {
    ok: true,
    errors: [],
    feedback: {
      v: 1,
      kind: "feedback",
      ...(feedbackId ? { feedbackId } : {}),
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
  const { v, kind, feedbackId, code, name, cohort, week, scores, comment, mentor, at } = fb;
  return JSON.stringify({ v, kind, feedbackId: feedbackId || undefined, code, name, cohort, week, scores, comment, mentor, at });
}

export function encodeFeedbackBlock(fb) {
  return `${FEEDBACK_HEADER}\n${toWire(fb)}`;
}

export function encodeFeedbackShort(fb) {
  return encodeShortCode("HSF1", toWire(fb));
}

/** 번호 없는 1단계 피드백에 늘 같은 번호를 붙인다(시트에 같은 줄로 다시 올라가도록). */
export function ensureFeedbackId(fb) {
  if (fb.feedbackId) return fb;
  const day = fb.at.slice(2).replace(/-/g, "");
  return { ...fb, feedbackId: `FB-${day}-${checksumChars(`${fb.code}|${fb.week}|${fb.name}`, 4)}` };
}

export function decodeFeedback(input) {
  const text = String(input ?? "").trim();
  const fail = (error) => ({ ok: false, feedback: null, error });
  const read = (raw) => {
    if (!isPlainObject(raw) || raw.kind !== "feedback" || raw.v !== 1) return fail(MSG_FORMAT);
    const built = buildFeedback(raw);
    return built.ok ? { ok: true, feedback: built.feedback, error: "" } : fail(MSG_FORMAT);
  };
  if (!text) return fail(MSG_EMPTY);
  if (text.startsWith("{") || (text.includes(FEEDBACK_HEADER) && text.includes("{"))) return read(findJson(text));
  const short = findShortCode("HSF1", text);
  if (short.status === "broken") return fail(MSG_CHECKSUM);
  return short.status === "ok" ? read(findJson(short.text)) : fail(MSG_FORMAT);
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

/** 피드백 여러 건의 전체 평균 */
export function overallAverage(list) {
  return average(list.flatMap((fb) => SCORE_KEYS.map((k) => fb.scores[k])));
}
