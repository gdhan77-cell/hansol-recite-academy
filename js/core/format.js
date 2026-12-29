// 날짜·글자 수·평균 등 표시용 순수 함수.

const pad = (n) => String(n).padStart(2, "0");

/** 사용자의 현지 시간 기준 YYYY-MM-DD */
export function todayISO(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 파일 이름용 YYYYMMDD */
export function compactDate(date = new Date()) {
  return todayISO(date).replace(/-/g, "");
}

export function isISODate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ""));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** 2026-12-29 → 2026년 12월 29일 (날짜가 아니면 원문 그대로) */
export function formatKoreanDate(text) {
  if (!isISODate(text)) return String(text ?? "");
  const [y, m, d] = text.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** 이모지·한글을 한 글자로 세는 글자 수 */
export function charCount(text) {
  return [...String(text ?? "")].length;
}

/** 소수 첫째 자리 평균 */
export function average(numbers) {
  if (!numbers.length) return 0;
  return Number((numbers.reduce((a, b) => a + b, 0) / numbers.length).toFixed(1));
}

/** 문자열로 바꾸고 앞뒤 공백 제거 후 최대 길이로 자르기 */
export function cleanText(value, max = 200) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return [...String(value).trim()].slice(0, max).join("");
}

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
