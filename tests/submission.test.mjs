import test from "node:test";
import assert from "node:assert/strict";
import { buildCode } from "../js/core/codes.js";
import { todayISO } from "../js/core/format.js";
import { SUBMISSION_HEADER, buildSubmission, buildSubmissionMessage, createSubmission, decodeSubmission, encodeSubmissionBlock, encodeSubmissionShort } from "../js/core/submission.js";

const CODE = buildCode("2612", "7K3M");
const raw = (over = {}) => ({
  id: "SUB-261229-A7K", code: CODE, name: "홍길동", week: 2, poem: "진달래꽃", url: "https://youtu.be/xxxx",
  note: "2연 끊어 읽기를\n길게 했습니다. {여운} 🙂", self: 4, selfChecks: ["연음·비음화가 일어난 단어를 바르게 읽었다"], date: "2026-12-29", ...over,
});
const sub = (over) => buildSubmission(raw(over)).submission;
const MSG_FORMAT = "제출 코드를 읽지 못했어요. 복사한 내용을 그대로 붙여넣어 주세요.";
const MSG_CHECKSUM = "제출 코드가 올바르지 않아요. 다시 복사해 주세요.";

test("정본 제출 객체와 기본값", () => {
  assert.deepEqual(Object.keys(sub()), ["v", "kind", "id", "code", "name", "week", "poem", "url", "note", "self", "selfChecks", "date"]);
  const made = buildSubmission({ week: 1, poem: "서시", self: 3 }).submission;
  assert.match(made.id, new RegExp(`^SUB-${todayISO().slice(2).replace(/-/g, "")}-[0-9A-Z]{3,4}$`));
  assert.equal(made.date, todayISO());
  assert.equal(made.code, "");
});
test("검증 오류", () => {
  const first = (over) => buildSubmission(raw(over)).errors;
  for (const week of [0, 5, 1.5, "2"]) assert.deepEqual(first({ week }), ["주차는 1~4 사이여야 해요."]);
  assert.deepEqual(first({ poem: " " }), ["시 제목을 입력해 주세요."]);
  for (const url of ["youtu.be/x", "javascript:alert(1)"]) assert.deepEqual(first({ url }), ["링크는 https://로 시작해야 해요."]);
  for (const self of [0, 6, 2.5, "4"]) assert.equal(first({ self }).length, 1);
  assert.equal(buildSubmission(raw({ note: "가".repeat(2000) })).ok, true);
  assert.equal(first({ note: "가".repeat(2001) }).length, 1);
  assert.deepEqual(first({ code: "HSA-2612-7K3M-222" }), ["수강코드 형식이 맞지 않아요."]);
  for (const bad of [null, "x", []]) assert.equal(buildSubmission(bad).ok, false);
});
test("짧은 코드 왕복과 앞뒤 글·줄바꿈 허용", () => {
  const short = encodeSubmissionShort(sub());
  assert.match(short, /^HSS1-[A-Za-z0-9_-]+-[2-9A-HJKMNP-Z]{4}$/);
  assert.deepEqual(decodeSubmission(short), { ok: true, submission: sub(), error: "" });
  assert.deepEqual(decodeSubmission(`선생님\n${short.slice(0, 50)}\n${short.slice(50)}\n확인 부탁드려요`).submission, sub());
});
test("짧은 코드의 한 글자 변조를 거부한다", () => {
  const short = encodeSubmissionShort(sub());
  for (const i of [5, 60, short.length - 6, short.length - 1]) {
    assert.equal(decodeSubmission(short.slice(0, i) + (short[i] === "A" ? "B" : "A") + short.slice(i + 1)).error, MSG_CHECKSUM);
  }
});
test("피드백 코드를 제출로 읽지 않는다", () => {
  assert.equal(decodeSubmission(encodeSubmissionShort(sub()).replace("HSS1", "HSF1")).error, MSG_FORMAT);
});
test("헤더 블록과 맨 JSON", () => {
  const block = encodeSubmissionBlock(sub());
  assert.equal(block.split("\n").length, 2);
  assert.ok(block.startsWith(`${SUBMISSION_HEADER}\n{"v":1,"kind":"submission",`));
  assert.deepEqual(decodeSubmission(`[Web발신]\n${block}\n감사합니다`).submission, sub());
  assert.deepEqual(decodeSubmission(JSON.stringify(sub())).submission, sub());
});
test("1단계 평문 문안을 읽는다", () => {
  const plain = ["[한솔 시낭송 아카데미 과제 제출]", `수강생: 홍길동 (${CODE})`, "주차: 2주차 — 표준발음·장단음", "시 제목: 진달래꽃",
    "녹음·영상 링크: 없음", "과제 메모: 첫 줄", "주차: 메모 속 글", "둘째 줄", "자기 점검: 4/5", "제출일: 2026-12-29"].join("\r\n");
  const { ok, submission } = decodeSubmission(plain);
  assert.equal(ok, true);
  assert.deepEqual([submission.name, submission.code, submission.week, submission.url, submission.self, submission.date], ["홍길동", CODE, 2, "", 4, "2026-12-29"]);
  assert.equal(submission.note, "첫 줄\n주차: 메모 속 글\n둘째 줄");
});
test("수강코드 괄호가 없는 평문도 접수한다", () => {
  const { submission } = decodeSubmission("수강생: 홍길동\n주차: 1주차\n시 제목: 서시\n과제 메모: (적지 않음)\n자기 점검: 3/5");
  assert.deepEqual([submission.name, submission.code, submission.note, submission.date], ["홍길동", "", "", todayISO()]);
});
test("제출 코드 줄이 있으면 그 코드를 우선한다", () => {
  const message = buildSubmissionMessage(sub()).replace("시 제목: 진달래꽃", "시 제목: 고친 제목");
  assert.deepEqual(decodeSubmission(message).submission, sub());
});
test("코드 줄이 잘려도 평문으로 접수한다", () => {
  const { ok, submission } = decodeSubmission(buildSubmissionMessage(sub()).slice(0, -20));
  assert.equal(ok, true);
  assert.deepEqual([submission.poem, submission.note, submission.selfChecks], ["진달래꽃", sub().note, sub().selfChecks]);
});
test("빈 입력과 알 수 없는 글", () => {
  for (const empty of ["", "  \n", null, undefined]) assert.equal(decodeSubmission(empty).error, "제출 내용을 붙여넣어 주세요.");
  for (const bad of ["안녕하세요", "{깨짐}", "{}", SUBMISSION_HEADER, JSON.stringify({ ...sub(), week: 9 })]) assert.equal(decodeSubmission(bad).error, MSG_FORMAT);
});
test("제출 문안은 1단계 형식에 점검 항목과 제출 코드를 더한다", () => {
  const lines = buildSubmissionMessage(sub({ note: "한 줄" })).split("\n");
  assert.deepEqual(lines.slice(0, 9), [SUBMISSION_HEADER, `수강생: 홍길동 (${CODE})`, "주차: 2주차 — 표준발음·장단음", "시 제목: 진달래꽃",
    "녹음·영상 링크: https://youtu.be/xxxx", "과제 메모: 한 줄", "자기 점검: 4/5", "점검 항목: 연음·비음화가 일어난 단어를 바르게 읽었다", "제출일: 2026-12-29"]);
  assert.equal(lines.at(-1), `제출 코드: ${encodeSubmissionShort(sub({ note: "한 줄" }))}`);
});
test("화면 기록은 숫자 글자를 받고 상태를 붙인다", () => {
  const r = createSubmission({ ...raw(), week: "2", self: "4", status: "엉뚱함" });
  assert.deepEqual([r.submission.week, r.submission.status, "v" in r.submission], [2, "제출됨", false]);
  assert.equal(createSubmission(raw({ code: "깨짐" })).submission.code, "");
});
