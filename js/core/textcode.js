// 문자·카카오톡으로 주고받는 짧은 코드(HSF1 피드백, HSS1 제출)의 공통 부호화.
// 형식: PREFIX-base64url(UTF-8 글)-체크섬4. 오타를 알아차리는 용도이며 암호화가 아니다.
import { CODE_ALPHABET, CODE_PEPPER, checksumChars } from "./codes.js";

function toBase64Url(text) {
  let bin = "";
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text) {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const checksum4 = (prefix, payload) => checksumChars(`${prefix}|${payload}|${CODE_PEPPER}`, 4);

export function encodeShortCode(prefix, text) {
  const payload = toBase64Url(text);
  return `${prefix}-${payload}-${checksum4(prefix, payload)}`;
}

/** 글 속에서 코드를 찾는다. { status: "none" | "broken" | "ok", text } */
export function findShortCode(prefix, input) {
  const source = String(input ?? "");
  if (!source.includes(`${prefix}-`)) return { status: "none", text: "" };
  const re = new RegExp(`${prefix}-([A-Za-z0-9_-]+)-([${CODE_ALPHABET}]{4})(?![A-Za-z0-9_-])`);
  // 문자 앱이 긴 줄을 나눈 경우를 위해 공백을 지운 글에서도 찾아본다
  for (const text of [source, source.replace(/\s+/g, "")]) {
    const m = re.exec(text);
    if (!m || checksum4(prefix, m[1]) !== m[2]) continue;
    try {
      return { status: "ok", text: fromBase64Url(m[1]) };
    } catch {
      // 글자로 되돌릴 수 없으면 깨진 코드로 본다
    }
  }
  return { status: "broken", text: "" };
}

/** 글 속 첫 { 부터 마지막 } 까지를 JSON으로 읽는다. 실패하면 null */
export function findJson(input) {
  const source = String(input ?? "");
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  const json = source.slice(start, end + 1);
  for (const text of [json, json.replace(/[\r\n]+/g, "")]) {
    try {
      return JSON.parse(text);
    } catch {
      // 다음 후보로
    }
  }
  return null;
}
