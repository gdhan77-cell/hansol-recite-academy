// 과제 제출 기록과 제출 문안.
import { getWeek, MAX_WEEK } from "../data/curriculum.js";
import { cleanText, isISODate, isPlainObject, makeId, todayISO } from "./format.js";

export const SELF_LABELS = { 1: "많이 아쉬움", 2: "아쉬움", 3: "보통", 4: "좋음", 5: "아주 좋음" };

export function isValidUrl(url) {
  return /^https?:\/\/[^\s]+$/i.test(url);
}

/** 화면 입력 검증 + 기록 항목 생성. field는 초점을 옮길 입력칸 이름. */
export function createSubmission(input) {
  const src = isPlainObject(input) ? input : {};
  const week = Number(src.week);
  const self = Number(src.self);
  const poem = cleanText(src.poem, 60);
  const url = cleanText(src.url, 500);
  const fail = (field, error) => ({ ok: false, submission: null, field, error });

  if (!Number.isInteger(week) || week < 1 || week > MAX_WEEK) return fail("week", "주차는 1~4 사이여야 해요.");
  if (!poem) return fail("poem", "시 제목을 입력해 주세요.");
  if (url && !isValidUrl(url)) return fail("url", "링크는 https://로 시작해야 해요.");
  if (!Number.isInteger(self) || self < 1 || self > 5) return fail("self", "자기 점검은 1~5 사이여야 해요.");

  return {
    ok: true,
    field: "",
    error: "",
    submission: {
      id: cleanText(src.id, 60) || makeId("sub"),
      week,
      poem,
      url,
      note: cleanText(src.note, 2000),
      self,
      date: isISODate(src.date) ? src.date : todayISO(),
      status: cleanText(src.status, 20) || "제출됨",
    },
  };
}

export function buildSubmissionMessage({ name, code, week, weekTitle, poem, url, note, self, date }) {
  const title = weekTitle || getWeek(week)?.title || "";
  return [
    "[한솔 시낭송 아카데미 과제 제출]",
    `수강생: ${cleanText(name, 40) || "수강생"}${code ? ` (${code})` : ""}`,
    `주차: ${week}주차 — ${title}`,
    `시 제목: ${cleanText(poem, 60) || "(적지 않음)"}`,
    `녹음·영상 링크: ${cleanText(url, 500) || "없음"}`,
    `과제 메모: ${cleanText(note, 2000) || "(적지 않음)"}`,
    `자기 점검: ${self}/5`,
    `제출일: ${date || todayISO()}`,
  ].join("\n");
}

export function describeSubmission(item) {
  return `${item.week}주차 · ${item.poem} · ${item.date} · ${item.status}`;
}
