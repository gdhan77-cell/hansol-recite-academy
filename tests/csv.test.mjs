import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateCode } from "../js/core/codes.js";
import { CURRICULUM } from "../js/data/curriculum.js";
import {
  HEADER_ERROR, TABLES, csvToRecords, curriculumFromRow, curriculumRow, feedbackFromRow, feedbackRow, parseCsv, recordToCsvLine,
  serializeCsv, splitList, studentFromRow, studentRow, submissionFromRow, submissionRow, tableToCsv, withBom,
} from "../js/core/csv.js";

const template = (name) => readFileSync(new URL(`../sheets-template/${name}`, import.meta.url), "utf8");
const FEEDBACK = { feedbackId: "FB-261229-X2M", code: "C", name: "홍길동", week: 2, scores: { breath: 4, pronunciation: 5, interpretation: 4, rhythm: 3, finish: 2 }, comment: "좋아요,\n\"정말\"", mentor: "한경동", at: "2026-12-29" };

test("4개 표의 열 이름과 순서", () => {
  assert.equal(TABLES.students.headers.join(), "코드,수강생명,기수,연락처,입금확인,발급일,만료,메모");
  assert.equal(TABLES.submissions.headers.join(), "제출ID,수강코드,수강생명,주차,시제목,녹음링크,과제메모,자기점검,제출일,상태");
  assert.equal(TABLES.feedback.headers.join(), "피드백ID,수강코드,수강생명,주차,호흡발성,표준발음,해석감정,휴지강약,완성도,코멘트,강사,작성일");
  assert.equal(TABLES.curriculum.headers.join(), "주차,제목,부제,요약,학습목표,연습드릴,추천시,자기점검");
});
test("쉼표·따옴표·줄바꿈·빈 칸·BOM 왕복", () => {
  const rows = [["가,나", '따"옴"표', "줄\r\n바꿈\n둘", ""], ["", "", "", ""], ["끝", " 공백 ", '"', ","]];
  const csv = serializeCsv(rows);
  assert.ok(csv.endsWith("\r\n"));
  assert.deepEqual(parseCsv(withBom(csv)), rows);
  assert.deepEqual(parseCsv("a,b\n\nc,d"), [["a", "b"], ["c", "d"]]);
  assert.deepEqual(parseCsv(""), []);
});
test("행과 레코드 왕복", () => {
  const s = { code: "C", name: "홍길동", cohort: "2612", contact: "010-0000-0000", paid: true, createdAt: "2026-12-29", expiryLabel: "2027년 2월", note: "" };
  assert.deepEqual(studentFromRow(studentRow(s)), s);
  const sub = { id: "SUB-1", code: "C", name: "홍길동", week: 2, poem: "서시", url: "", note: "n", self: 4, date: "2026-12-29", status: "검토중" };
  assert.deepEqual(submissionFromRow(submissionRow(sub)), sub);
  assert.deepEqual(feedbackFromRow(feedbackRow(FEEDBACK)), FEEDBACK);
  assert.deepEqual(csvToRecords("feedback", tableToCsv("feedback", [FEEDBACK])).records, [FEEDBACK]);
});
test("커리큘럼 왕복: 괄호 속 빗금에서 나뉘지 않는다", () => {
  for (const w of CURRICULUM) {
    const back = curriculumFromRow(curriculumRow(w));
    assert.deepEqual([back.goals, back.drills, back.rubric], [w.goals, w.drills, w.rubric]);
    assert.deepEqual(back.poems, w.poems.map(({ title, poet, years }) => ({ title, poet, years })));
  }
  assert.deepEqual(splitList("끊어( / )와 이어( // ) / 둘"), ["끊어( / )와 이어( // )", "둘"]);
  assert.equal(curriculumRow(CURRICULUM[0])[6], "진달래꽃 — 김소월 (1902–1934) / 서시 — 윤동주 (1917–1945)");
});
test("수식으로 읽힐 값을 막고 읽을 때 되돌린다", () => {
  const evil = { ...FEEDBACK, comment: '=IMPORTXML("x")' };
  const csv = tableToCsv("feedback", [evil]);
  assert.ok(csv.includes(`"'=IMPORTXML`));
  assert.equal(csvToRecords("feedback", csv).records[0].comment, evil.comment);
});
test("머리글이 다르거나 순서가 바뀌면 거부한다", () => {
  for (const csv of ["", "이름,코드\n1,2", tableToCsv("feedback", []), "수강생명,코드,기수,연락처,입금확인,발급일,만료,메모\r\n"]) {
    assert.deepEqual(csvToRecords("students", csv), { ok: false, records: [], error: HEADER_ERROR });
  }
  assert.equal(csvToRecords("students", "코드,수강생명,기수,연락처,입금확인,발급일,만료,메모").ok, true);
});
test("시트용 한 줄은 10칸이다", () => {
  const line = recordToCsvLine("submissions", { id: "SUB-1", code: "C", name: "홍", week: 1, poem: "가,나", url: "", note: "첫\n둘", self: 3, date: "2026-12-29", status: "제출됨" });
  const rows = parseCsv(line);
  assert.deepEqual([rows.length, rows[0].length, rows[0][6]], [1, 10, "첫\n둘"]);
});
test("curriculum.csv 템플릿은 커리큘럼 데이터와 같다", () => {
  const [head, ...rows] = parseCsv(template("curriculum.csv"));
  assert.deepEqual(head, TABLES.curriculum.headers);
  assert.deepEqual(rows, CURRICULUM.map(curriculumRow));
});
test("더미 CSV: 머리글·건수·유효한 수강코드", () => {
  for (const [table, count] of [["students", 2], ["submissions", 2], ["feedback", 1]]) {
    const { ok, records } = csvToRecords(table, template(`${table}.csv`));
    assert.equal(ok, true);
    assert.equal(records.length, count);
    for (const r of records) assert.equal(validateCode(r.code).ok, true);
  }
});
