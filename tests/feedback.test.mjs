import test from "node:test";
import assert from "node:assert/strict";
import { buildCode } from "../js/core/codes.js";
import { todayISO } from "../js/core/format.js";
import {
  FEEDBACK_HEADER, SCORE_LABELS, buildFeedback, decodeFeedback, encodeFeedbackBlock, encodeFeedbackShort,
  feedbackKey, formatScores, isForeignFeedback, mergeFeedback, scoreAverage, sortFeedback,
} from "../js/core/feedback.js";

const CODE = buildCode("2612", "7K3M");
const raw = (over = {}) => ({
  code: CODE, name: "홍길동", cohort: "2612", week: 2,
  scores: { breath: 4, pronunciation: 5, interpretation: 4, rhythm: 4, finish: 4 },
  comment: "호흡이 안정되었습니다.\n2연을 “조금 더” 길게 — {여운} 🙂", mentor: "한경동", at: "2026-12-29", ...over,
});
const fb = (over) => buildFeedback(raw(over)).feedback;

test("정본 객체로 정규화하고 모르는 필드는 버린다", () => {
  const r = buildFeedback(raw({ code: ` ${CODE.toLowerCase()} `, name: "  홍길동 ", extra: "x" }));
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.feedback), ["v", "kind", "code", "name", "cohort", "week", "scores", "comment", "mentor", "at"]);
  assert.equal(r.feedback.code, CODE);
  assert.equal(r.feedback.name, "홍길동");
});
test("범위 밖 점수와 정수가 아닌 점수를 거부한다", () => {
  for (const bad of [0, 6, 3.5, "4", null, undefined, NaN]) {
    const r = buildFeedback(raw({ scores: { ...raw().scores, rhythm: bad } }));
    assert.deepEqual(r.errors, ["점수는 1~5 사이여야 해요."]);
  }
});
test("주차는 1~4 정수만 받는다", () => {
  for (const bad of [0, 5, 1.5, "2", null]) assert.deepEqual(buildFeedback(raw({ week: bad })).errors, ["주차는 1~4 사이여야 해요."]);
});
test("코멘트는 필수다", () => {
  assert.deepEqual(buildFeedback(raw({ comment: "  \n " })).errors, ["코멘트를 입력해 주세요."]);
});
test("코드는 비어도 되지만 있으면 형식이 맞아야 한다", () => {
  assert.equal(buildFeedback(raw({ code: "" })).ok, true);
  assert.deepEqual(buildFeedback(raw({ code: "HSA-2612-7K3M-222" })).errors, ["수강코드 형식이 맞지 않아요."]);
});
test("at이 없거나 날짜가 아니면 오늘로 채운다", () => {
  assert.equal(fb({ at: undefined }).at, todayISO());
  assert.equal(fb({ at: "2026-02-31" }).at, todayISO());
});
test("객체가 아닌 입력에도 throw하지 않는다", () => {
  for (const bad of [null, undefined, 3, "x", []]) assert.equal(buildFeedback(bad).ok, false);
});
test("블록 왕복과 두 줄 형식", () => {
  const block = encodeFeedbackBlock(fb());
  assert.equal(block.split("\n").length, 2);
  assert.ok(block.startsWith(`${FEEDBACK_HEADER}\n{"v":1,"kind":"feedback",`));
  assert.deepEqual(decodeFeedback(block), { ok: true, feedback: fb(), error: "" });
});
test("짧은 코드 왕복", () => {
  for (const comment of ["a", "ab", "abc", "가나다??>>", raw().comment]) {
    const short = encodeFeedbackShort(fb({ comment }));
    assert.match(short, /^HSF1-[A-Za-z0-9_-]+-[2-9A-HJKMNP-Z]{4}$/);
    assert.deepEqual(decodeFeedback(short).feedback, fb({ comment }));
  }
});
test("짧은 코드의 한 글자만 바뀌어도 실패한다", () => {
  const short = encodeFeedbackShort(fb());
  for (const i of [5, 40, short.length - 6, short.length - 1]) {
    const broken = short.slice(0, i) + (short[i] === "A" ? "B" : "A") + short.slice(i + 1);
    assert.equal(decodeFeedback(broken).error, "피드백 코드가 올바르지 않아요. 다시 복사해 주세요.");
  }
});
test("짧은 코드 앞뒤 글과 중간 줄바꿈을 견딘다", () => {
  const short = encodeFeedbackShort(fb());
  assert.equal(decodeFeedback(`선생님 피드백\n${short}\n확인하세요`).ok, true);
  assert.equal(decodeFeedback(`${short.slice(0, 60)}\n${short.slice(60)}`).ok, true);
});
test("헤더 블록 앞뒤 잡문을 허용한다", () => {
  assert.deepEqual(decodeFeedback(`[Web발신]\n안녕하세요\n${encodeFeedbackBlock(fb())}\n감사합니다`).feedback, fb());
});
test("맨 JSON을 허용한다", () => {
  assert.deepEqual(decodeFeedback(JSON.stringify(fb())).feedback, fb());
});
test("빈 입력과 깨진 입력의 안내가 다르다", () => {
  assert.equal(decodeFeedback("  ").error, "피드백 코드를 붙여넣어 주세요.");
  for (const bad of ["안녕하세요", "{깨짐}", `${FEEDBACK_HEADER}\n{"v":1`, '{"v":1,"kind":"other"}', "{}", JSON.stringify({ ...fb(), week: 9 })]) {
    assert.equal(decodeFeedback(bad).error, "피드백 코드를 읽지 못했어요. 복사한 내용을 그대로 붙여넣어 주세요.");
  }
});
test("mergeFeedback은 같은 키를 교체하고 원본을 바꾸지 않는다", () => {
  const list = [fb()];
  const replaced = mergeFeedback(list, fb({ comment: "새 글" }));
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].comment, "새 글");
  assert.equal(list[0].comment, fb().comment);
  assert.equal(mergeFeedback(list, fb({ week: 3 })).length, 2);
  assert.equal(feedbackKey(fb()), `${CODE}|2`);
});
test("평균과 점수 표시", () => {
  assert.equal(scoreAverage(fb().scores), 4.2);
  assert.equal(formatScores(fb().scores), "호흡·발성 4 / 표준발음 5 / 해석·감정 4 / 휴지·강약 4 / 완성도 4 · 평균 4.2");
  assert.equal(Object.keys(SCORE_LABELS).length, 5);
});
test("최신 날짜가 먼저 온다", () => {
  const sorted = sortFeedback([fb({ week: 1, at: "2026-12-01" }), fb({ week: 2, at: "2026-12-20" }), fb({ week: 3, at: "2026-12-20" })]);
  assert.deepEqual(sorted.map((f) => f.week), [3, 2, 1]);
});
test("다른 수강코드의 피드백만 걸러낸다", () => {
  const other = buildCode("2612", "AAAA");
  assert.equal(isForeignFeedback({ code: other, demo: false }, fb()), true);
  assert.equal(isForeignFeedback({ code: CODE, demo: false }, fb()), false);
  assert.equal(isForeignFeedback({ code: other, demo: false }, fb({ code: "" })), false);
  assert.equal(isForeignFeedback({ code: other, demo: true }, fb()), false);
});
