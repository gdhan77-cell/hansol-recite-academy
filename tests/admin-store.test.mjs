import test from "node:test";
import assert from "node:assert/strict";
import { buildCode, validateCode } from "../js/core/codes.js";
import { buildFeedback } from "../js/core/feedback.js";
import { BACKUP_ERROR } from "../js/core/storage.js";
import {
  ADMIN_KEY, addStudent, defaultAdminState, deleteFeedbackRecord, deleteStudent, exportAdminBackup, feedbackProgressLabel, filterStudents,
  loadAdminState, normalizeAdminState, parseAdminBackup, parseStudentsCsv, saveFeedbackRecord, studentsToCsv, summarizeAdmin, updateStudent,
} from "../js/core/admin-store.js";

const add = (state, over) => addStudent(state, { name: "홍길동", cohort: "2612", ...over });
const three = () => {
  let s = add(defaultAdminState(), { serial: "AAAA", contact: "010-0000-0000" }).state;
  s = add(s, { name: "김하나", cohort: "2701" }).state;
  return add(s, { name: "이둘" }).state;
};
const feedback = (code, week) => buildFeedback({ code, week, name: "홍길동", scores: { breath: 4, pronunciation: 4, interpretation: 4, rhythm: 4, finish: 4 }, comment: "좋아요" }).feedback;

test("빈 대장", () => {
  assert.deepEqual(defaultAdminState(), { v: 1, students: [], feedback: [], seq: 1 });
  assert.deepEqual(normalizeAdminState("x"), defaultAdminState());
});
test("수강생을 추가하면 유효한 코드가 생기고 원본은 그대로다", () => {
  const before = defaultAdminState();
  const r = add(before, { cohort: " ab1 " });
  assert.equal(r.ok, true);
  assert.equal(validateCode(r.student.code).ok, true);
  assert.equal(r.student.cohort, "AB1");
  assert.equal(r.student.paid, false);
  assert.equal(before.students.length, 0);
});
test("중복 serial이면 새 serial을 뽑는다", () => {
  const a = add(defaultAdminState(), { serial: "AAAA" });
  const b = add(a.state, { serial: "AAAA" });
  assert.equal(a.student.code, buildCode("2612", "AAAA"));
  assert.notEqual(b.student.code, a.student.code);
  assert.equal(b.state.students.length, 2);
});
test("체험용 코드는 수강생에게 발급하지 않는다", () => {
  assert.notEqual(add(defaultAdminState(), { cohort: "DEMO", serial: "2345" }).student.code, buildCode("DEMO", "2345"));
});
test("이름과 기수를 검사한다", () => {
  assert.equal(add(defaultAdminState(), { name: " " }).error, "먼저 수강생 이름을 입력해 주세요.");
  for (const cohort of ["", "1", "겨울반"]) assert.equal(add(defaultAdminState(), { cohort }).error, "기수 코드는 영문·숫자 2~5자로 적어 주세요.");
});
test("코드 직접 입력: 통과·중복·위조·기수 불일치", () => {
  const code = buildCode("2612", "BBBB");
  const ok = add(defaultAdminState(), { code: code.toLowerCase(), cohort: "" });
  assert.equal(ok.student.code, code);
  assert.equal(add(ok.state, { code }).ok, false);
  assert.equal(add(defaultAdminState(), { code: "HSA-2612-BBBB-222" }).field, "code");
  assert.equal(add(defaultAdminState(), { code, cohort: "2701" }).field, "cohort");
});
test("입금 확인을 바꾸고 코드는 바꾸지 못한다", () => {
  const s = three();
  const next = updateStudent(s, s.students[0].id, { paid: true, code: "X", name: " " });
  assert.equal(next.students[0].paid, true);
  assert.equal(next.students[0].code, s.students[0].code);
  assert.equal(next.students[0].name, "홍길동");
  assert.equal(s.students[0].paid, false);
});
test("삭제", () => {
  const s = three();
  assert.deepEqual(deleteStudent(s, s.students[1].id).students.map((x) => x.name), ["홍길동", "이둘"]);
});
test("기수 필터와 요약", () => {
  let s = three();
  s = updateStudent(s, s.students[0].id, { paid: true });
  assert.equal(filterStudents(s, "ALL").length, 3);
  assert.deepEqual(filterStudents(s, "2701").map((x) => x.name), ["김하나"]);
  assert.deepEqual(summarizeAdmin(s), { total: 3, paid: 1, unpaid: 2, cohorts: ["2612", "2701"] });
});
test("피드백 진도는 서로 다른 주차 수다", () => {
  let s = three();
  const { code } = s.students[0];
  for (const w of [1, 1, 3]) s = saveFeedbackRecord(s, feedback(code, w));
  assert.equal(s.feedback.length, 2);
  assert.ok(s.feedback[0].savedAt);
  assert.equal(feedbackProgressLabel(s, code), "2/4");
  assert.equal(feedbackProgressLabel(deleteFeedbackRecord(s, `${code}|3`), code), "1/4");
});
test("CSV는 BOM과 정해진 헤더로 시작하고 특수문자를 감싼다", () => {
  const s = add(defaultAdminState(), { name: '홍,길"동', note: "첫 줄\n둘째 줄" }).state;
  const csv = studentsToCsv(s);
  assert.ok(csv.startsWith("\uFEFF코드,수강생명,기수,연락처,입금확인,발급일,만료,메모\r\n"));
  assert.ok(csv.includes('"홍,길""동"'));
  assert.ok(csv.includes('"첫 줄\n둘째 줄"'));
});
test("CSV 왕복(헤더 유무 모두)", () => {
  let s = add(three(), { name: '쉼,"표', note: "=1+1\n끝", expiryLabel: "2027년 2월 말", contact: "+82 10-0000-0000" }).state;
  s = updateStudent(s, s.students[3].id, { paid: true });
  const strip = (list) => list.map(({ id, ...rest }) => rest);
  const csv = studentsToCsv(s);
  assert.ok(csv.includes("'=1+1"));
  assert.deepEqual(strip(parseStudentsCsv(csv)), strip(s.students));
  assert.deepEqual(strip(parseStudentsCsv(csv.split("\r\n").slice(1).join("\r\n"))), strip(s.students));
});
test("CSV의 예·아니오도 읽는다", () => {
  const rows = parseStudentsCsv("A,가,2612,,예,,,\nB,나,2612,,아니오,,,");
  assert.deepEqual(rows.map((r) => r.paid), [true, false]);
});
test("대장 백업 왕복과 거부", () => {
  let s = three();
  s = saveFeedbackRecord(s, feedback(s.students[0].code, 2));
  assert.deepEqual(parseAdminBackup(JSON.stringify(exportAdminBackup(s))).admin, s);
  for (const bad of ["{", "{}", '{"app":"hansol-recite-academy","kind":"student-backup","student":{}}']) {
    assert.deepEqual(parseAdminBackup(bad), { ok: false, admin: null, error: BACKUP_ERROR });
  }
});
test("깨진 대장을 .broken에 보관한다", () => {
  const data = { [ADMIN_KEY]: "{깨짐" };
  const st = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
  assert.deepEqual(loadAdminState(st), defaultAdminState());
  assert.equal(data[`${ADMIN_KEY}.broken`], "{깨짐");
});
