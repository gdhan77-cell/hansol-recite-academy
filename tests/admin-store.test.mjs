import test from "node:test";
import assert from "node:assert/strict";
import { buildCode, validateCode } from "../js/core/codes.js";
import { buildFeedback } from "../js/core/feedback.js";
import { buildSubmission } from "../js/core/submission.js";
import { DEMO_CODE } from "../js/core/codes.js";
import { BACKUP_ERROR } from "../js/core/storage.js";
import {
  ADMIN_KEY, addStudent, defaultAdminState, deleteFeedbackRecord, deleteStudent, exportAdminBackup, feedbackProgressLabel, filterStudents,
  loadAdminState, mergePulledState, normalizeAdminState, normalizeSettings, receiveSubmission, setSubmissionStatus, completeSubmissions, feedbackTargets, summarizeSubmissions, filterSubmissions, deleteSubmission, parseAdminBackup, parseStudentsCsv, saveFeedbackRecord, studentsToCsv, summarizeAdmin, updateStudent,
} from "../js/core/admin-store.js";

const add = (state, over) => addStudent(state, { name: "홍길동", cohort: "2612", ...over });
const three = () => {
  let s = add(defaultAdminState(), { serial: "AAAA", contact: "010-0000-0000" }).state;
  s = add(s, { name: "김하나", cohort: "2701" }).state;
  return add(s, { name: "이둘" }).state;
};
const feedback = (code, week) => buildFeedback({ code, week, name: "홍길동", scores: { breath: 4, pronunciation: 4, interpretation: 4, rhythm: 4, finish: 4 }, comment: "좋아요" }).feedback;

test("빈 대장", () => {
  assert.deepEqual(defaultAdminState(), { v: 1, students: [], submissions: [], feedback: [], settings: { webAppUrl: "", token: "" }, seq: 1 });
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

/* ---------- 2단계 ---------- */

const CODE = buildCode("2612", "AAAA");
const sub = (over) => buildSubmission({ code: CODE, name: "홍길동", week: 2, poem: "서시", note: "n", self: 4, date: "2026-12-29", ...over }).submission;

test("1단계 대장(제출·설정·피드백 번호 없음)도 읽고 피드백 번호는 늘 같다", () => {
  const old = JSON.stringify({ v: 1, students: three().students, feedback: [feedback(CODE, 1)], seq: 4 });
  const a = normalizeAdminState(JSON.parse(old));
  assert.equal(a.students.length, 3);
  assert.deepEqual(a.submissions, []);
  assert.match(a.feedback[0].feedbackId, /^FB-\d{6}-/);
  assert.equal(normalizeAdminState(JSON.parse(old)).feedback[0].feedbackId, a.feedback[0].feedbackId);
});
test("제출을 접수하면 대장에 없는 수강생이 자동 등록된다", () => {
  const r = receiveSubmission(defaultAdminState(), sub());
  assert.equal(r.registered, true);
  const [s] = r.state.students;
  assert.deepEqual([s.name, s.code, s.cohort, s.paid, s.note], ["홍길동", CODE, "", false, "제출 접수로 자동 등록"]);
  assert.equal(r.state.submissions[0].status, "제출됨");
  assert.equal(normalizeAdminState(JSON.parse(JSON.stringify(r.state))).students[0].cohort, "");
  assert.equal(updateStudent(r.state, s.id, { cohort: "2612" }).students[0].cohort, "2612");
  assert.equal(receiveSubmission(three(), sub()).registered, false);
});
test("체험용 코드의 제출은 수강생으로 등록하지 않는다", () => {
  const r = receiveSubmission(defaultAdminState(), sub({ code: DEMO_CODE }));
  assert.equal(r.state.students.length, 0);
  assert.equal(r.state.submissions.length, 1);
});
test("같은 제출은 번호와 상태를 지키며 덮어쓴다", () => {
  const first = receiveSubmission(three(), sub());
  const id = first.submission.id;
  const reviewing = setSubmissionStatus(first.state, id, "검토중");
  const again = receiveSubmission(reviewing, sub({ id, note: "고침" }));
  assert.deepEqual([again.updated, again.state.submissions.length, again.submission.status, again.submission.note], [true, 1, "검토중", "고침"]);
  // 번호가 달라도 코드·주차·시·날짜가 같으면 같은 제출
  const plain = receiveSubmission(reviewing, sub({ id: undefined, note: "평문" }));
  assert.deepEqual([plain.updated, plain.submission.id], [true, id]);
  assert.equal(receiveSubmission(reviewing, sub({ poem: "산유화" })).state.submissions.length, 2);
});
test("제출 상태 변경·필터·요약·삭제", () => {
  let s = receiveSubmission(three(), sub()).state;
  s = receiveSubmission(s, sub({ week: 3 })).state;
  s = setSubmissionStatus(s, s.submissions[1].id, "검토중");
  assert.equal(setSubmissionStatus(s, s.submissions[0].id, "이상한 값"), s);
  assert.deepEqual(summarizeSubmissions(completeSubmissions(s, CODE, 2)), { total: 2, submitted: 0, reviewing: 1, done: 1 });
  assert.equal(filterSubmissions(s, "검토중").length, 1);
  assert.equal(deleteSubmission(s, s.submissions[0].id).submissions.length, 1);
});
test("피드백 대상에는 제출에만 있는 수강코드도 들어간다", () => {
  const s = { ...defaultAdminState(), submissions: receiveSubmission(defaultAdminState(), sub()).state.submissions };
  assert.deepEqual(feedbackTargets(s), [{ code: CODE, name: "홍길동", cohort: "" }]);
});
test("설정은 구글 주소만 남기고 백업 파일에는 넣지 않는다", () => {
  assert.deepEqual(normalizeSettings({ webAppUrl: "https://evil.example/exec", token: " t " }), { webAppUrl: "", token: "t" });
  const s = { ...three(), settings: { webAppUrl: "https://script.google.com/macros/s/x/exec", token: "비밀값" } };
  assert.doesNotMatch(JSON.stringify(exportAdminBackup(s)), /비밀값|script\.google/);
});
test("mergePulledState: 추가·갱신·유지하고 원본은 그대로", () => {
  let s = receiveSubmission(three(), sub({ selfChecks: ["점검"] })).state;
  s = saveFeedbackRecord(s, feedback(CODE, 2));
  const before = JSON.stringify(s);
  const flat = { feedbackId: "FB-260101-ZZZ", code: CODE, name: "홍길동", week: "2", breath: "5", pronunciation: 5, interpretation: 5, rhythm: 5, finish: 5, comment: "새 글", mentor: "한경동", at: "2026-12-30" };
  const next = mergePulledState(s, {
    students: [{ ...s.students[0], id: undefined, name: "바뀐이름", paid: true }, { code: buildCode("2612", "ZZZZ"), name: "새사람", cohort: "2612" }, { code: "깨짐", name: "x" }],
    submissions: [{ ...s.submissions[0], selfChecks: undefined, week: "2", self: "5", status: "검토중" }],
    feedback: [flat],
  });
  assert.equal(JSON.stringify(s), before);
  assert.deepEqual(next.students.map((x) => x.name), ["바뀐이름", "김하나", "이둘", "새사람"]);
  assert.equal(next.students[0].id, s.students[0].id);
  assert.deepEqual([next.submissions.length, next.submissions[0].self, next.submissions[0].status, next.submissions[0].selfChecks[0]], [1, 5, "검토중", "점검"]);
  assert.deepEqual([next.feedback.length, next.feedback[0].comment, next.feedback[0].scores.breath], [1, "새 글", 5]);
  assert.deepEqual(mergePulledState(s, null), s);
});
