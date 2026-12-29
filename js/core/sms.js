// 문자 링크와 문안 빌더.
import { CONTACT, SITE_URL } from "../data/curriculum.js";
import { cleanText } from "./format.js";
import { encodeFeedbackBlock } from "./feedback.js";

export { buildSubmissionMessage } from "./submission.js";

export function isIOS(nav = globalThis.navigator) {
  if (!nav) return false;
  return /iPad|iPhone|iPod/.test(nav.userAgent || "") || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
}

/**
 * iOS는 &body=, Android·기타는 ?body=.
 * phone 기본값은 아카데미 번호. 강사 화면은 수강생 번호를 넘긴다
 * (빈 문자열이면 받는 사람을 문자 앱에서 고른다).
 */
export function buildSmsHref(message, ios = false, phone = CONTACT.phoneDigits) {
  return `sms:${phone}${ios ? "&" : "?"}body=${encodeURIComponent(message)}`;
}

/** 전화번호에서 숫자(와 맨 앞 +)만 남긴다. 번호로 보기 어려우면 빈 문자열. */
export function phoneDigits(text) {
  const raw = String(text ?? "").trim();
  if (!/^\+?[\d\s().-]+$/.test(raw)) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return "";
  return (raw.startsWith("+") ? "+" : "") + digits;
}

export function buildApplyMessage({ name, contact } = {}) {
  return [
    "안녕하세요, 한솔 시낭송 아카데미 무서버 베타 수강을 신청합니다.",
    `신청자: ${cleanText(name, 40) || "(이름을 적어 주세요)"}`,
    `연락처: ${cleanText(contact, 40) || "(적지 않음)"}`,
  ].join("\n");
}

export function buildCodeMessage({ name, code, expiryLabel }) {
  return [
    `안녕하세요, 한솔 시낭송 아카데미입니다. ${cleanText(name, 40)} 님의 수강코드를 보내드립니다.`,
    `수강코드: ${code}`,
    `수강 안내: ${SITE_URL}`,
    "첫 화면의 ‘수강코드 입력’에 코드를 넣어 주세요.",
    `수강 기간: ${cleanText(expiryLabel, 40) || "베타 기간 동안"}`,
  ].join("\n");
}

export function buildFeedbackMessage(fb) {
  return encodeFeedbackBlock(fb);
}
