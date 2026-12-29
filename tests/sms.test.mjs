import test from "node:test";
import assert from "node:assert/strict";
import { buildApplyMessage, buildCodeMessage, buildFeedbackMessage, buildSmsHref, buildSubmissionMessage, isIOS, phoneDigits } from "../js/core/sms.js";
import { buildFeedback, encodeFeedbackBlock } from "../js/core/feedback.js";
import { createSubmission, describeSubmission } from "../js/core/submission.js";
import { todayISO } from "../js/core/format.js";

test("Android는 ?body=, iOS는 &body=", () => {
  assert.equal(buildSmsHref("안녕 & 1", false), `sms:01087109935?body=${encodeURIComponent("안녕 & 1")}`);
  assert.equal(buildSmsHref("안녕 & 1", true), `sms:01087109935&body=${encodeURIComponent("안녕 & 1")}`);
  assert.ok(!buildSmsHref("가\n나").includes("\n"));
});
test("받는 번호를 바꾸거나 비울 수 있다", () => {
  assert.equal(buildSmsHref("a", false, "01000000000"), "sms:01000000000?body=a");
  assert.equal(buildSmsHref("a", true, ""), "sms:&body=a");
});
test("전화번호 정리", () => {
  assert.equal(phoneDigits("010-0000-0000"), "01000000000");
  assert.equal(phoneDigits("+82 10 0000 0000"), "+821000000000");
  for (const bad of ["", undefined, "카톡 아이디", "123", "010-0000-0000?body=x"]) assert.equal(phoneDigits(bad), "");
});
test("iOS 판별", () => {
  assert.equal(isIOS({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)" }), true);
  assert.equal(isIOS({ userAgent: "Mozilla/5.0 (iPad; CPU OS 16_0)" }), true);
  assert.equal(isIOS({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5 }), true);
  assert.equal(isIOS({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 0 }), false);
  assert.equal(isIOS({ userAgent: "Mozilla/5.0 (Linux; Android 15)" }), false);
  assert.equal(isIOS({ userAgent: "Windows NT 10.0", platform: "Win32" }), false);
  assert.equal(isIOS(null), false);
});
test("신청 문안", () => {
  assert.equal(buildApplyMessage({ name: " 홍길동 ", contact: " 010-0000-0000 " }),
    "안녕하세요, 한솔 시낭송 아카데미 무서버 베타 수강을 신청합니다.\n신청자: 홍길동\n연락처: 010-0000-0000");
  assert.ok(buildApplyMessage({ name: "홍길동", contact: " " }).endsWith("연락처: (적지 않음)"));
  assert.ok(buildApplyMessage({}).includes("(이름을 적어 주세요)"));
});
test("수강코드 안내 문안", () => {
  const msg = buildCodeMessage({ name: "홍길동", code: "HSA-X", cohort: "2612", expiryLabel: "" });
  assert.equal(msg, [
    "안녕하세요, 한솔 시낭송 아카데미입니다. 홍길동 님의 수강코드를 보내드립니다.",
    "수강코드: HSA-X",
    "수강 안내: https://gdhan77-cell.github.io/hansol-recite-academy/",
    "첫 화면의 ‘수강코드 입력’에 코드를 넣어 주세요.",
    "수강 기간: 베타 기간 동안",
  ].join("\n"));
  assert.ok(buildCodeMessage({ name: "a", code: "b", expiryLabel: "2027-03-31" }).endsWith("수강 기간: 2027-03-31"));
});
test("제출 문안", () => {
  const msg = buildSubmissionMessage({ name: "홍길동", code: "HSA-X", week: 2, weekTitle: "표준발음·장단음", poem: "진달래꽃", url: "", note: "천천히 읽었다", self: 4, date: "2026-12-29" });
  assert.equal(msg, [
    "[한솔 시낭송 아카데미 과제 제출]", "수강생: 홍길동 (HSA-X)", "주차: 2주차 — 표준발음·장단음", "시 제목: 진달래꽃",
    "녹음·영상 링크: 없음", "과제 메모: 천천히 읽었다", "자기 점검: 4/5", "제출일: 2026-12-29",
  ].join("\n"));
});
test("피드백 문안은 블록과 같다", () => {
  const { feedback } = buildFeedback({ week: 1, scores: { breath: 1, pronunciation: 1, interpretation: 1, rhythm: 1, finish: 1 }, comment: "x" });
  assert.equal(buildFeedbackMessage(feedback), encodeFeedbackBlock(feedback));
});
test("제출 기록 생성과 표시", () => {
  const r = createSubmission({ week: "2", poem: " 진달래꽃 ", url: "", note: "", self: "4" });
  assert.equal(r.ok, true);
  assert.equal(r.submission.week, 2);
  assert.equal(describeSubmission(r.submission), `2주차 · 진달래꽃 · ${todayISO()} · 제출됨`);
});
test("시 제목과 링크를 검사한다", () => {
  const base = { week: 1, poem: "서시", url: "", self: 3 };
  assert.deepEqual([createSubmission({ ...base, poem: " " }).field, createSubmission({ ...base, poem: "" }).error], ["poem", "시 제목을 입력해 주세요."]);
  for (const url of ["youtu.be/x", "javascript:alert(1)", "https://", "https://a b"]) {
    assert.equal(createSubmission({ ...base, url }).error, "링크는 https://로 시작해야 해요.");
  }
  assert.equal(createSubmission({ ...base, url: "https://youtu.be/x" }).ok, true);
});
