// 수강코드 생성·정규화·검증.
// 정직한 한계: 서버가 없어 브라우저 안에서 체크섬만 확인하는 편의용 베타 게이트다.
// 암호학적 보호(DRM)가 아니며, 이 파일을 읽을 줄 아는 사람은 코드를 만들 수 있다.

export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // 0·1·I·L·O 제외, 31자
export const CODE_PEPPER = "HANSOL-ACADEMY-BETA";

const CODE_RE = /^HSA-([0-9A-Z]{2,5})-([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4})-([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3})$/;
const SERIAL_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/;

export function normalizeCodeInput(text) {
  return String(text || "").trim().toUpperCase().replace(/\s+/g, "");
}

export function fnv1a32(text) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(String(text))) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 해시를 31진 글자로 length자리 뽑는다(먼저 나온 글자가 앞글자). */
export function checksumChars(data, length) {
  let h = fnv1a32(data);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[h % 31];
    h = Math.floor(h / 31);
  }
  return out;
}

export function checksum3(data) {
  return checksumChars(data, 3);
}

export function buildCode(cohort, serial) {
  return "HSA-" + cohort + "-" + serial + "-" + checksum3("HSA1|" + cohort + "|" + serial + "|" + CODE_PEPPER);
}

export function validateCode(input) {
  const code = normalizeCodeInput(input);
  const fail = (reason) => ({ ok: false, code, cohort: "", serial: "", reason });
  if (!code) return fail("수강코드를 입력해 주세요.");
  const m = CODE_RE.exec(code);
  if (!m) return fail("코드 형식이 맞지 않아요. HSA-로 시작하는 코드를 확인해 주세요.");
  if (buildCode(m[1], m[2]) !== code) return fail("코드가 올바르지 않아요. 한 글자씩 다시 확인해 주세요.");
  return { ok: true, code, cohort: m[1], serial: m[2], reason: "" };
}

export function randomSerial(len = 4) {
  const cryptoObj = globalThis.crypto;
  let out = "";
  while (out.length < len) {
    let n;
    if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
      n = cryptoObj.getRandomValues(new Uint8Array(1))[0];
      if (n >= 248) continue; // 31의 배수까지만 써서 글자가 고르게 나오게 한다
    } else {
      n = Math.floor(Math.random() * 248);
    }
    out += CODE_ALPHABET[n % 31];
  }
  return out;
}

/** SUB-261229-A7KM 처럼 날짜가 든 기록 번호 */
export function makeDatedId(prefix, isoDate) {
  return `${prefix}-${isoDate.slice(2).replace(/-/g, "")}-${randomSerial(4)}`;
}

/** 기수 코드 정규화. 2~5자 영문·숫자가 아니면 null */
export function normalizeCohort(cohort) {
  const value = normalizeCodeInput(cohort);
  return /^[0-9A-Z]{2,5}$/.test(value) ? value : null;
}

export function makeStudentCode(cohort, serial = randomSerial()) {
  const c = normalizeCohort(cohort);
  const s = normalizeCodeInput(serial);
  if (!c || !SERIAL_RE.test(s)) return null;
  return buildCode(c, s);
}

export const DEMO_CODE = buildCode("DEMO", "2345");
