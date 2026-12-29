import test from "node:test";
import assert from "node:assert/strict";
import { DEMO_CODE, buildCode, validateCode } from "../js/core/codes.js";
import {
  BACKUP_ERROR, STUDENT_KEY, countDone, createProfile, defaultStudentState, exportStudentBackup,
  loadStudentState, mergeStudentState, normalizeStudentState, parseStudentBackup, saveStudentState,
} from "../js/core/storage.js";

const CODE = buildCode("2612", "7K3M");
const fakeStorage = (init = {}) => {
  const data = { ...init };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
};
const sample = () => normalizeStudentState({
  profile: createProfile(validateCode(CODE), "홍길동"),
  progress: { done: { 1: true }, memo: { 1: "숨을 길게\n" } },
  submissions: [{ id: "a", week: 1, poem: "서시", url: "https://youtu.be/x", note: "n", self: 4, date: "2026-12-29" }],
  feedback: [{ code: CODE, week: 1, scores: { breath: 4, pronunciation: 4, interpretation: 4, rhythm: 4, finish: 4 }, comment: "좋아요", at: "2026-12-29" }],
});

test("기본 상태", () => {
  const s = defaultStudentState();
  assert.equal(s.v, 1);
  assert.equal(s.profile.code, "");
  assert.deepEqual(s.progress.done, { 1: false, 2: false, 3: false, 4: false });
  assert.notEqual(defaultStudentState().submissions, s.submissions);
});
test("이상한 값은 모두 기본값이 되고 throw하지 않는다", () => {
  for (const bad of [null, undefined, 1, "x", [], { profile: 1, progress: [], submissions: {}, feedback: "x" }]) {
    assert.deepEqual(normalizeStudentState(bad), defaultStudentState());
  }
});
test("모르는 필드와 주차, 잘못된 타입을 걸러낸다", () => {
  const s = normalizeStudentState({ hack: 1, progress: { done: { 1: "yes", 2: true, 5: true }, memo: { 1: 3, 9: "x" } } });
  assert.deepEqual(s.progress.done, { 1: false, 2: true, 3: false, 4: false });
  assert.deepEqual(s.progress.memo, { 1: "", 2: "", 3: "", 4: "" });
  assert.equal("hack" in s, false);
});
test("위조된 코드의 프로필은 비우고 위험한 링크의 기록은 버린다", () => {
  const s = normalizeStudentState({ profile: { code: "HSA-2612-7K3M-222", name: "x" }, submissions: [{ week: 1, poem: "p", url: "javascript:1", self: 3 }] });
  assert.equal(s.profile.code, "");
  assert.equal(s.submissions.length, 0);
});
test("프로필: 이름 기본값과 체험 모드", () => {
  assert.equal(createProfile(validateCode(CODE), "  ").name, "수강생");
  const demo = createProfile(validateCode(DEMO_CODE), "홍길동");
  assert.deepEqual([demo.name, demo.cohort, demo.demo], ["체험 수강생", "체험반", true]);
});
test("저장 후 불러오면 같다", () => {
  const st = fakeStorage();
  const s = sample();
  assert.equal(saveStudentState(st, s), true);
  assert.deepEqual(loadStudentState(st), s);
});
test("깨진 저장본은 .broken에 보관하고 기본값으로 복구한다", () => {
  for (const broken of ["{깨짐", "[1,2]", "3"]) {
    const st = fakeStorage({ [STUDENT_KEY]: broken });
    assert.deepEqual(loadStudentState(st), defaultStudentState());
    assert.equal(st.data[`${STUDENT_KEY}.broken`], broken);
  }
});
test("저장소 예외에도 throw하지 않는다", () => {
  const boom = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } };
  assert.deepEqual(loadStudentState(boom), defaultStudentState());
  assert.equal(saveStudentState(boom, sample()), false);
  assert.deepEqual(loadStudentState({ getItem: () => "{깨짐", setItem: boom.setItem }), defaultStudentState());
});
test("병합은 원본을 바꾸지 않고 한 주차만 고친다", () => {
  const a = sample();
  const b = mergeStudentState(a, { progress: { done: { 3: true }, memo: { 2: "둘" } } });
  assert.equal(countDone(a), 1);
  assert.equal(countDone(b), 2);
  assert.equal(b.progress.memo[1], "숨을 길게\n");
  assert.equal(b.progress.memo[2], "둘");
  assert.equal(b.profile.name, "홍길동");
});
test("백업 왕복", () => {
  const s = sample();
  const backup = exportStudentBackup(s);
  assert.deepEqual([backup.app, backup.v, backup.kind], ["hansol-recite-academy", 1, "student-backup"]);
  const r = parseStudentBackup("\uFEFF" + JSON.stringify(backup));
  assert.equal(r.ok, true);
  assert.deepEqual(r.student, s);
});
test("다른 파일과 깨진 JSON을 거부한다", () => {
  for (const bad of ["", "{", "null", "{}", '{"app":"other","kind":"student-backup","student":{}}', '{"app":"hansol-recite-academy","kind":"admin-backup","admin":{}}', '{"app":"hansol-recite-academy","kind":"student-backup","student":[]}']) {
    assert.deepEqual(parseStudentBackup(bad), { ok: false, student: null, error: BACKUP_ERROR });
  }
});
