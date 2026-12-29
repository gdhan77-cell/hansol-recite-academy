import test from "node:test";
import assert from "node:assert/strict";
import { BRAND, CONTACT, CURRICULUM, LINKS, MAX_WEEK, SITE_URL, getWeek } from "../js/data/curriculum.js";
import { average, charCount, formatKoreanDate, isISODate, todayISO } from "../js/core/format.js";
import { OPEN_TEMPLATE } from "../js/admin/internal.js";

test("1~4주차가 순서대로 있다", () => {
  assert.equal(MAX_WEEK, 4);
  assert.deepEqual(CURRICULUM.map((w) => w.week), [1, 2, 3, 4]);
  assert.equal(getWeek("2").title, "표준발음·장단음");
  assert.equal(getWeek(5), null);
});
test("각 주차의 필드와 개수", () => {
  for (const w of CURRICULUM) {
    for (const key of ["title", "subtitle", "summary"]) assert.ok(w[key].length > 0);
    assert.ok(w.goals.length >= 3 && w.goals.length <= 4);
    assert.ok(w.drills.length >= 3 && w.drills.length <= 4);
    assert.ok(w.rubric.length >= 4 && w.rubric.length <= 5);
    assert.ok(w.rubric.every((r) => r.endsWith("다")));
  }
});
test("추천 시는 사후 70년이 지난 다섯 시인만 쓴다", () => {
  const poets = { 김소월: "1902–1934", 한용운: "1879–1944", 이육사: "1904–1944", 윤동주: "1917–1945", 김영랑: "1903–1950" };
  for (const p of CURRICULUM.flatMap((w) => w.poems)) {
    assert.equal(p.years, poets[p.poet]);
    assert.ok(Number(p.years.slice(-4)) <= 1955);
    assert.ok(p.note.length < 40, "감상 포인트 한 줄만");
  }
});
test("맛보기 강의는 1주차에 있다", () => {
  assert.equal(CURRICULUM[0].sample.title, "맛보기 1강 · 복식호흡 4-4-4");
  assert.ok(CURRICULUM[0].sample.body && CURRICULUM[0].sample.tip);
});
test("연락처·계좌·링크 상수", () => {
  assert.equal(BRAND.name, "한솔 시낭송 아카데미");
  assert.equal(CONTACT.phoneDigits, "01087109935");
  assert.equal(CONTACT.phoneDisplay.replace(/-/g, ""), CONTACT.phoneDigits);
  assert.equal(CONTACT.accountDigits, undefined);
  assert.equal(OPEN_TEMPLATE.accountDigits, "3333061674908");
  assert.equal(OPEN_TEMPLATE.accountDisplay.replace(/ /g, ""), OPEN_TEMPLATE.accountDigits);
  assert.equal(OPEN_TEMPLATE.holder, "한경동");
  assert.equal(LINKS.site, SITE_URL);
  assert.equal(LINKS.practice, "https://hansoltalk.kr/practice/");
  assert.ok(Object.values(LINKS).every((u) => u.startsWith("https://")));
});
test("날짜·글자 수·평균", () => {
  assert.equal(todayISO(new Date(2026, 0, 5)), "2026-01-05");
  assert.equal(isISODate("2026-02-29"), false);
  assert.equal(formatKoreanDate("2026-12-29"), "2026년 12월 29일");
  assert.equal(charCount("시🙂"), 2);
  assert.equal(average([4, 5, 4, 4, 4]), 4.2);
});
test("차시별 강의 안내·소요 시간·강의 수", () => {
  for (const w of CURRICULUM) {
    assert.ok(w.steps.length >= 3 && w.steps.length <= 4);
    assert.equal(w.lessonCount, w.steps.length);
    assert.match(w.duration, /^약 \d+분$/);
    assert.ok(w.steps.every((s) => s.title && s.body.length > 30));
  }
});
