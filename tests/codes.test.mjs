import test from "node:test";
import assert from "node:assert/strict";
import {
  CODE_ALPHABET, DEMO_CODE, buildCode, checksum3, fnv1a32, makeStudentCode, normalizeCodeInput, normalizeCohort, randomSerial, validateCode,
} from "../js/core/codes.js";

test("알파벳은 31자이고 헷갈리는 글자가 없다", () => {
  assert.equal(CODE_ALPHABET.length, 31);
  assert.equal(new Set(CODE_ALPHABET).size, 31);
  assert.doesNotMatch(CODE_ALPHABET, /[01ILO]/);
});
test("FNV-1a 32비트 표준값과 일치한다", () => {
  assert.equal(fnv1a32(""), 0x811c9dc5);
  assert.equal(fnv1a32("a"), 0xe40c292c);
  assert.equal(fnv1a32("foobar"), 0xbf9cf968);
});
test("checksum3은 h%31부터 앞글자로 뽑는다", () => {
  const h = fnv1a32("abc");
  const expected = [h % 31, Math.floor(h / 31) % 31, Math.floor(h / 961) % 31].map((i) => CODE_ALPHABET[i]).join("");
  assert.equal(checksum3("abc"), expected);
});
test("buildCode는 형식이 맞고 결정적이다", () => {
  const code = buildCode("2612", "7K3M");
  assert.match(code, /^HSA-2612-7K3M-[2-9A-HJKMNP-Z]{3}$/);
  assert.equal(code, buildCode("2612", "7K3M"));
  assert.notEqual(code, buildCode("2612", "7K3N"));
});
test("정상 코드 검증", () => {
  const code = buildCode("2612", "7K3M");
  assert.deepEqual(validateCode(code), { ok: true, code, cohort: "2612", serial: "7K3M", reason: "" });
});
test("소문자와 공백을 정규화해 통과시킨다", () => {
  const code = buildCode("2612", "7K3M");
  assert.equal(normalizeCodeInput("  hsa-26 12 "), "HSA-2612");
  assert.equal(validateCode(`  ${code.toLowerCase().replace("-", " - ")}\n`).code, code);
  assert.equal(validateCode(`  ${code.toLowerCase()} `).ok, true);
});
test("체크섬 한 글자를 바꾸면 모두 실패한다", () => {
  const code = buildCode("2612", "7K3M");
  for (let i = code.length - 3; i < code.length; i += 1) {
    for (const ch of CODE_ALPHABET) {
      if (ch === code[i]) continue;
      const r = validateCode(code.slice(0, i) + ch + code.slice(i + 1));
      assert.equal(r.ok, false);
      assert.equal(r.reason, "코드가 올바르지 않아요. 한 글자씩 다시 확인해 주세요.");
    }
  }
});
test("형식이 틀린 입력을 거부한다", () => {
  for (const bad of ["ABC", "HSA-2612-7K3M", "HSA-2-7K3M-ABC", "HSA-261234-7K3M-ABC", "HSA-2612-7K0M-ABC", "한글코드"]) {
    assert.equal(validateCode(bad).reason, "코드 형식이 맞지 않아요. HSA-로 시작하는 코드를 확인해 주세요.");
  }
});
test("빈 입력 안내", () => {
  for (const empty of ["", "   ", null, undefined]) assert.equal(validateCode(empty).reason, "수강코드를 입력해 주세요.");
});
test("체험용 코드가 유효하고 기수가 DEMO다", () => {
  assert.equal(DEMO_CODE, buildCode("DEMO", "2345"));
  assert.equal(validateCode(DEMO_CODE).ok, true);
  assert.equal(validateCode(DEMO_CODE).cohort, "DEMO");
});
test("randomSerial은 길이와 알파벳을 지킨다", () => {
  for (let i = 0; i < 300; i += 1) {
    const s = randomSerial();
    assert.equal(s.length, 4);
    assert.ok([...s].every((c) => CODE_ALPHABET.includes(c)));
  }
  assert.equal(randomSerial(9).length, 9);
});
test("기수 코드는 2~5자 영문·숫자만 받는다", () => {
  assert.equal(normalizeCohort(" a 1b "), "A1B");
  assert.equal(validateCode(makeStudentCode("ab12")).cohort, "AB12");
  for (const bad of ["", "1", "123456", "26-12", "겨울"]) assert.equal(makeStudentCode(bad), null);
  assert.equal(makeStudentCode("2612", "0000"), null);
});
