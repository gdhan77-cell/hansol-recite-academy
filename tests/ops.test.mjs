import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { HEADER_ERROR, TABLES, csvToRecords, parseCsv, tableToCsv } from "../js/core/csv.js";
import { addStudent, defaultAdminState, exportAdminBackup } from "../js/core/admin-store.js";
import {
  OPS_BACKUP_ERROR, OPS_KEY, RESOURCE_CATEGORIES, addDays, addResource, addSchedule, clearResourceSamples, clearScheduleSamples,
  defaultOpsState, deleteResource, deleteSchedule, deleteStudentMeta, exportOpsBackup, filterResources, filterStudentRows,
  getStudentMeta, hasResourceSamples, hasScheduleSamples, inThisWeek, loadOpsState, mergeStudentOps, monthMatrix, normalizeOpsState,
  parseOpsBackup, parseStudentOpsCsv, resourcesToCsv, saveOpsState, scheduleToCsv, seedOps, setStudentMeta, sortSchedule,
  studentOpsToCsv, summarizeOps, toggleScheduleStatus, upcomingSchedule, updateResource, updateSchedule, weekRange,
} from "../js/core/ops-store.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NOW = new Date(2026, 11, 29, 9, 0);
const SC = { date: "2026-12-30", time: "19:00", type: "수업", title: "1주차 수업", cohort: "2612", owner: "김예시", status: "예정", memo: "첫 줄\n둘째 줄" };
const RS = { title: "발음표", category: "발음·호흡 드릴", url: "https://example.com/a", body: "받침 연습", cohort: "2612", week: "1주차", visibility: "내부 전용" };
const withSchedule = (...items) => items.reduce((ops, item) => addSchedule(ops, { ...SC, ...item }).ops, defaultOpsState());
const withResources = (...items) => items.reduce((ops, item) => addResource(ops, { ...RS, ...item }).ops, defaultOpsState());
const memory = (initial = {}) => {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};
const roster = () => ["홍길동", "김예시"].reduce((s, name, i) =>
  addStudent(s, { name, cohort: ["2612", "2701"][i], contact: `010-0000-000${i}` }).state, defaultAdminState());

/* ---------- 상태·저장 ---------- */

test("운영 보드 기본값과 저장 키", () => {
  assert.deepEqual(defaultOpsState(), { v: 1, schedule: [], resources: [], studentMeta: {}, seeded: false, seq: 1 });
  assert.equal(OPS_KEY, "hansol_academy_ops_v1");
});
test("이상한 저장값에도 throw하지 않는다", () => {
  for (const raw of [null, undefined, 3, "x", [], { schedule: "x", resources: 1, studentMeta: [] }, { schedule: [null, 1], resources: [{}] }]) {
    const ops = normalizeOpsState(raw);
    assert.deepEqual([ops.schedule, ops.resources, ops.studentMeta], [[], [], {}]);
  }
});
test("정규화: 잘못된 날짜·빈 제목은 빼고 목록 밖 값은 고친다", () => {
  const ops = normalizeOpsState({
    schedule: [{ ...SC, id: "a", type: "파티", status: "?", time: "99:99" }, { ...SC, date: "2026-02-30" }, { ...SC, title: " " }],
    resources: [{ ...RS, id: "r", category: "?", visibility: "?", url: "javascript:alert(1)" }],
    studentMeta: { c1: { status: "?", attendance: 3 } },
  });
  assert.equal(ops.schedule.length, 1);
  assert.deepEqual([ops.schedule[0].type, ops.schedule[0].status, ops.schedule[0].time], ["수업", "예정", ""]);
  assert.deepEqual([ops.resources[0].category, ops.resources[0].visibility, ops.resources[0].url], [RESOURCE_CATEGORIES[0], "내부 전용", ""]);
  assert.deepEqual(ops.studentMeta, { C1: { status: "준비중", attendance: "3", memo: "" } });
});
test("겹친 번호는 새 번호로 바꿔 두 항목을 모두 지킨다", () => {
  const ops = normalizeOpsState({ schedule: [{ ...SC, id: "a" }, { ...SC, id: "a", title: "둘" }] });
  assert.equal(new Set(ops.schedule.map((s) => s.id)).size, 2);
});
test("저장하고 다시 읽으며 깨진 원문은 따로 보관한다", () => {
  const storage = memory();
  const ops = setStudentMeta(seedOps(defaultOpsState(), NOW), "C1", { status: "진행" });
  assert.equal(saveOpsState(storage, ops), true);
  assert.deepEqual(loadOpsState(storage), ops);
  const broken = memory({ [OPS_KEY]: "{깨짐" });
  assert.deepEqual(loadOpsState(broken), defaultOpsState());
  assert.equal(broken.data[`${OPS_KEY}.broken`], "{깨짐");
});

/* ---------- 일정 ---------- */

test("일정 추가는 원본을 바꾸지 않고 sc_ 번호를 준다", () => {
  const before = defaultOpsState();
  const made = addSchedule(before, SC);
  assert.equal(made.ok, true);
  assert.match(made.item.id, /^sc_/);
  assert.deepEqual(made.item, { ...SC, id: made.item.id, sample: false });
  assert.deepEqual(before, defaultOpsState());
});
test("일정 검증 오류의 칸과 문구", () => {
  const check = (patch, field, error) => {
    const made = addSchedule(defaultOpsState(), { ...SC, ...patch });
    assert.deepEqual([made.ok, made.field, made.error], [false, field, error]);
  };
  for (const date of ["", "2026-02-30", "2026/12/29"]) check({ date }, "date", "날짜를 YYYY-MM-DD 형식으로 골라 주세요.");
  check({ title: "  " }, "title", "일정 제목을 입력해 주세요.");
  for (const time of ["25:00", "9시", "12:60"]) check({ time }, "time", "시간은 HH:MM 형식으로 적어 주세요.");
  assert.equal(addSchedule(defaultOpsState(), { ...SC, time: "" }).ok, true);
});
test("일정 글자 수 제한", () => {
  const { item } = addSchedule(defaultOpsState(), { ...SC, title: "가".repeat(99), cohort: "나".repeat(99), owner: "다".repeat(99), memo: "라".repeat(999) });
  assert.deepEqual([item.title.length, item.cohort.length, item.owner.length, item.memo.length], [60, 20, 20, 300]);
});
test("일정 수정은 번호를 지키고 틀리면 그대로 둔다", () => {
  const ops = withSchedule({});
  const { id } = ops.schedule[0];
  const next = updateSchedule(ops, id, { title: "바뀐 제목" });
  assert.deepEqual([next.item.id, next.item.title, next.item.memo, ops.schedule[0].title], [id, "바뀐 제목", SC.memo, SC.title]);
  assert.equal(updateSchedule(ops, id, { date: "x" }).ops, ops);
  assert.equal(updateSchedule(ops, "없음", {}).ok, false);
});
test("예시 일정은 상태를 바꿔도 예시이고 sample을 끄면 실제 일정이 된다", () => {
  const ops = seedOps(defaultOpsState(), NOW);
  const { id } = ops.schedule[0];
  assert.equal(toggleScheduleStatus(ops, id).schedule[0].sample, true);
  assert.equal(updateSchedule(ops, id, { title: "실제", sample: false }).item.sample, false);
});
test("일정 삭제와 완료 전환", () => {
  const ops = withSchedule({}, { status: "보류" });
  const [a, b] = ops.schedule.map((s) => s.id);
  assert.deepEqual(deleteSchedule(ops, a).schedule.map((s) => s.id), [b]);
  const once = toggleScheduleStatus(toggleScheduleStatus(ops, a), b);
  assert.deepEqual(once.schedule.map((s) => s.status), ["완료", "완료"]);
  assert.equal(toggleScheduleStatus(once, a).schedule[0].status, "예정");
  assert.equal(ops.schedule[0].status, "예정");
});
test("날짜·시간 순 정렬, 시간 없는 항목은 그날 맨 뒤", () => {
  const ops = withSchedule({ title: "c", time: "" }, { title: "b", time: "20:00" }, { title: "a", time: "08:00" }, { title: "z", date: "2026-12-01" });
  assert.deepEqual(sortSchedule(ops.schedule).map((s) => s.title), ["z", "a", "b", "c"]);
  assert.equal(ops.schedule[0].title, "c");
});
test("앞으로 7일: 양끝 포함, 완료 제외, 보류 포함", () => {
  const ops = withSchedule(
    { title: "어제", date: "2026-12-28" }, { title: "7일", date: "2027-01-05" }, { title: "8일", date: "2027-01-06" },
    { title: "오늘", date: "2026-12-29", status: "보류" }, { title: "끝난 일", status: "완료" },
  );
  assert.deepEqual(upcomingSchedule(ops, NOW).map((s) => s.title), ["오늘", "7일"]);
  assert.deepEqual(upcomingSchedule(ops, NOW, 0).map((s) => s.title), ["오늘"]);
});
test("한 주는 월요일~일요일이며 해를 넘긴다", () => {
  for (const day of ["2026-12-28", "2026-12-29", "2027-01-03"]) assert.deepEqual(weekRange(day), { start: "2026-12-28", end: "2027-01-03" });
  assert.deepEqual(weekRange("2027-01-04"), { start: "2027-01-04", end: "2027-01-10" });
  assert.deepEqual(["2026-12-27", "2026-12-28", "2027-01-03", "2027-01-04"].map((d) => inThisWeek(d, NOW)), [false, true, true, false]);
});
test("날짜 더하기는 윤년과 월말을 지난다", () => {
  assert.deepEqual([addDays("2028-02-28", 1), addDays("2027-02-28", 1), addDays("2027-01-01", -1)], ["2028-02-29", "2027-03-01", "2026-12-31"]);
});
test("월간 격자: 일요일 시작 42칸과 그날 일정", () => {
  const cells = monthMatrix(2026, 12, withSchedule({}, { time: "08:00" }).schedule);
  assert.deepEqual([cells.length, cells[0].date, cells[41].date], [42, "2026-11-29", "2027-01-09"]);
  assert.equal(cells.filter((c) => c.inMonth).length, 31);
  assert.deepEqual(cells.find((c) => c.date === "2026-12-30").items.map((s) => s.time), ["08:00", "19:00"]);
  assert.equal(monthMatrix(2028, 2).filter((c) => c.inMonth).length, 29);
});

/* ---------- 자료 ---------- */

test("자료 추가·수정·삭제는 원본을 바꾸지 않는다", () => {
  const ops = withResources({});
  const { id } = ops.resources[0];
  assert.deepEqual(ops.resources[0], { ...RS, id, sample: false });
  assert.equal(updateResource(ops, id, { title: "새 제목" }).item.title, "새 제목");
  assert.deepEqual(deleteResource(ops, id).resources, []);
  assert.equal(ops.resources[0].title, RS.title);
});
test("자료 링크 허용과 거부", () => {
  const url = (value) => addResource(defaultOpsState(), { ...RS, url: value });
  for (const good of ["", "https://example.com/x?a=1", "http://example.com", "./docs/google-sheets-setup.md"]) assert.equal(url(good).ok, true, good);
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "//example.com", "/docs", "../x", "example.com", "https://", "https://a b"]) {
    assert.deepEqual([url(bad).field, url(bad).error], ["url", "링크는 https:// 주소이거나 ./로 시작하는 내부 문서 주소여야 해요."], bad);
  }
});
test("자료는 제목과, 링크나 내용 중 하나가 필요하다", () => {
  assert.equal(addResource(defaultOpsState(), { ...RS, title: "" }).error, "자료 제목을 입력해 주세요.");
  assert.equal(addResource(defaultOpsState(), { ...RS, url: "", body: " " }).error, "링크나 내용 중 하나는 적어 주세요.");
  assert.equal(addResource(defaultOpsState(), { ...RS, body: "" }).ok, true);
  assert.deepEqual([addResource(defaultOpsState(), { ...RS, category: "?" }).item.category, addResource(defaultOpsState(), { ...RS, visibility: "?" }).item.visibility], [RESOURCE_CATEGORIES[0], "내부 전용"]);
});
test("분류 칩과 검색은 함께 적용된다", () => {
  const ops = withResources({ title: "ABC 표" }, { title: "둘", category: "양식·안내문", week: "2주차", body: "abc 안내" }, { title: "셋", body: "" });
  const titles = (options) => filterResources(ops, options).map((r) => r.title);
  assert.deepEqual(titles(), ["ABC 표", "둘", "셋"]);
  assert.deepEqual(titles({ query: " abc " }), ["ABC 표", "둘"]);
  assert.deepEqual(titles({ query: "abc", category: "양식·안내문" }), ["둘"]);
  assert.deepEqual([titles({ query: "2주차" }), titles({ query: "드릴" }), titles({ query: "없음" })], [["둘"], ["ABC 표", "셋"], []]);
});

/* ---------- 시드 ---------- */

test("시드는 처음 한 번만, 오늘 기준 날짜로 넣는다", () => {
  const ops = seedOps(defaultOpsState(), NOW);
  assert.deepEqual(ops.schedule.map((s) => [s.date, s.time, s.type, s.title, s.status, s.sample]), [
    ["2026-12-31", "19:00", "리허설", "내부 리허설 점검(예시)", "예정", true],
    ["2027-01-03", "18:00", "마감", "1주차 피드백 정리 마감(예시)", "예정", true],
    ["2026-12-28", "10:00", "행정", "내부 운영 점검 회의(예시)", "완료", true],
  ]);
  assert.equal(ops.seeded, true);
  assert.equal(seedOps(ops, NOW), ops);
  assert.deepEqual(normalizeOpsState(ops), ops);
});
test("시드 참고 자료 4건은 예시가 아니며 번호가 늘 같다", () => {
  const real = () => seedOps(defaultOpsState(), NOW).resources.filter((r) => !r.sample);
  assert.deepEqual(real().map((r) => r.url), [
    "https://hansoltalk.kr/practice/", "https://gdhan77-cell.github.io/hansol-recite-studio/",
    "https://gdhan77-cell.github.io/hansol-bookshop/", "./docs/google-sheets-setup.md",
  ]);
  assert.deepEqual(real().map((r) => r.id), real().map((r) => r.id));
  assert.ok(real().every((r) => r.week === "공통"));
  assert.ok(existsSync(new URL("../docs/google-sheets-setup.md", import.meta.url)));
});
test("예시 비우기는 예시만 지운다", () => {
  const ops = addSchedule(seedOps(defaultOpsState(), NOW), SC).ops;
  assert.deepEqual([hasScheduleSamples(ops), hasResourceSamples(ops)], [true, true]);
  assert.deepEqual(clearScheduleSamples(ops).schedule.map((s) => s.title), [SC.title]);
  const cleared = clearResourceSamples(ops);
  assert.deepEqual([cleared.resources.length, hasResourceSamples(cleared), hasScheduleSamples(cleared)], [4, false, true]);
});

/* ---------- 수강생 운영 메타 ---------- */

test("학생 메타 기본값과 설정", () => {
  const before = defaultOpsState();
  assert.deepEqual(getStudentMeta(before, "C1"), { status: "준비중", attendance: "", memo: "" });
  assert.equal(getStudentMeta(before, "constructor").status, "준비중");
  const ops = setStudentMeta(setStudentMeta(before, "c1", { status: "진행", memo: "가\n나" }), "C1", { attendance: "1회 결석" });
  assert.deepEqual(getStudentMeta(ops, "C1"), { status: "진행", attendance: "1회 결석", memo: "가\n나" });
  assert.equal(getStudentMeta(setStudentMeta(ops, "C1", { status: "진행중" }), "C1").status, "진행");
  assert.deepEqual([before.studentMeta, deleteStudentMeta(ops, "C1").studentMeta], [{}, {}]);
});
test("수강생 검색·상태·기수는 AND", () => {
  const { students } = roster();
  const ops = setStudentMeta(defaultOpsState(), students[0].code, { status: "진행" });
  const names = (f) => filterStudentRows(students, ops, f).map((s) => s.name);
  assert.deepEqual(names(), ["홍길동", "김예시"]);
  assert.deepEqual([names({ query: " 홍길 " }), names({ query: students[1].code.toLowerCase() }), names({ query: "0000-0001" }), names({ query: "01000000001" })], [["홍길동"], ["김예시"], ["김예시"], ["김예시"]]);
  assert.deepEqual([names({ status: "진행" }), names({ status: "준비중" }), names({ status: "수료" })], [["홍길동"], ["김예시"], []]);
  assert.deepEqual([names({ status: "진행", cohort: "2701" }), names({ status: "진행", cohort: "2612", query: "010" })], [[], ["홍길동"]]);
});
test("students-ops.csv 왕복과 수식 방지", () => {
  const { students } = roster();
  const ops = setStudentMeta(defaultOpsState(), students[0].code, { status: "수료", attendance: "=1+1", memo: '쉼표, "따옴표"\n줄바꿈' });
  const csv = studentOpsToCsv(students, ops);
  assert.ok(csv.startsWith("\uFEFF수강코드,수강생명,기수,상태,출석메모,운영메모\r\n"));
  assert.ok(csv.includes(",'=1+1,"));
  const parsed = parseStudentOpsCsv(csv);
  assert.deepEqual(parsed.records[0], { code: students[0].code, name: "홍길동", cohort: "2612", status: "수료", attendance: "=1+1", memo: '쉼표, "따옴표"\n줄바꿈' });
  assert.deepEqual(getStudentMeta(mergeStudentOps(defaultOpsState(), students, parsed.records).ops, students[0].code), getStudentMeta(ops, students[0].code));
  for (const bad of ["", "수강코드,상태\r\n", tableToCsv("students", students)]) assert.deepEqual(parseStudentOpsCsv(bad), { ok: false, records: [], error: HEADER_ERROR });
});
test("students-ops.csv는 대장에 있는 수강코드만 합친다", () => {
  const { students } = roster();
  const merged = mergeStudentOps(defaultOpsState(), students, [{ code: students[0].code, status: "진행", attendance: "", memo: "" }, { code: "없음", status: "진행" }]);
  assert.deepEqual([merged.count, merged.skipped, Object.keys(merged.ops.studentMeta)], [1, 1, [students[0].code]]);
});

/* ---------- 요약·백업 ---------- */

test("운영 요약: 총·진행·검토 대기·이번 주(예시 제외)", () => {
  const admin = { ...roster(), submissions: ["제출됨", "검토중", "피드백 완료"].map((status) => ({ status })) };
  let ops = seedOps(defaultOpsState(), NOW);
  assert.equal(summarizeOps(admin, ops, NOW).weekSchedule, 0);
  for (const date of ["2026-12-27", "2026-12-28", "2027-01-03", "2027-01-04"]) ops = addSchedule(ops, { ...SC, date }).ops;
  // 대장에 없는 수강코드의 상태는 세지 않는다
  ops = setStudentMeta(setStudentMeta(ops, admin.students[0].code, { status: "진행" }), "지운학생", { status: "진행" });
  const sum = summarizeOps(admin, ops, NOW);
  assert.deepEqual([sum.totalStudents, sum.activeStudents, sum.pendingReview, sum.weekSchedule], [2, 1, 2, 2]);
  assert.deepEqual(sum.scheduleSummary, { total: 4, scheduled: 4, done: 0, held: 0, samples: 3 });
  assert.deepEqual(sum.resourceSummary, { total: 4, internal: 1, toShare: 3, samples: 2 });
});
test("운영 보드 JSON 왕복과 다른 파일 거부", () => {
  const ops = setStudentMeta(seedOps(defaultOpsState(), NOW), "C1", { status: "보류", memo: "메모" });
  const backup = exportOpsBackup(ops);
  assert.deepEqual([backup.app, backup.v, backup.kind], ["hansol-recite-academy", 1, "ops-backup"]);
  assert.deepEqual(parseOpsBackup("\uFEFF" + JSON.stringify(backup)), { ok: true, ops, error: "" });
  for (const bad of ["", "{깨짐", "{}", JSON.stringify(exportAdminBackup(defaultAdminState())), JSON.stringify({ ...backup, ops: [] })]) {
    assert.deepEqual(parseOpsBackup(bad), { ok: false, ops: null, error: OPS_BACKUP_ERROR });
  }
});
test("대장 백업과 기본값에는 운영 보드 필드가 없다", () => {
  assert.deepEqual(Object.keys(defaultAdminState()), ["v", "students", "submissions", "feedback", "settings", "seq"]);
  assert.deepEqual(Object.keys(exportAdminBackup(roster()).admin), ["v", "students", "submissions", "feedback", "seq"]);
});

/* ---------- CSV ---------- */

test("일정 CSV: BOM·머리글·수식 방지·예시 제외·왕복", () => {
  const ops = addSchedule(seedOps(defaultOpsState(), NOW), { ...SC, title: "=1+1" }).ops;
  const csv = scheduleToCsv(ops);
  assert.ok(csv.startsWith("\uFEFF일정ID,날짜,시간,종류,제목,기수,담당,상태,메모\r\n"));
  assert.ok(csv.includes(",'=1+1,") && !csv.includes("(예시)"));
  const { sample, ...expected } = ops.schedule.at(-1);
  assert.deepEqual(csvToRecords("schedule", csv).records, [expected]);
});
test("자료 CSV: 머리글 9칸·예시 제외·왕복", () => {
  const ops = addResource(seedOps(defaultOpsState(), NOW), { ...RS, body: "@줄\n바꿈" }).ops;
  const csv = resourcesToCsv(ops);
  assert.ok(csv.startsWith("\uFEFF자료ID,제목,분류,링크,내용,기수,주차,공개범위,메모\r\n"));
  assert.ok(!csv.includes("(예시)"));
  const { records } = csvToRecords("resources", csv);
  const { sample, ...expected } = ops.resources.at(-1);
  assert.equal(records.length, 5);
  assert.deepEqual(records.at(-1), { ...expected, note: "" });
});
test("일정·자료 템플릿은 머리글이 같고 두 줄 모두 읽히는 더미다", () => {
  for (const table of ["schedule", "resources"]) {
    const text = read(`sheets-template/${TABLES[table].file}`);
    assert.ok(text.startsWith("\uFEFF"));
    assert.deepEqual(parseCsv(text)[0], TABLES[table].headers);
    const { records } = csvToRecords(table, text);
    assert.equal(records.length, 2);
    assert.ok(records.every((r) => r.title.includes("더미 예시")));
    assert.equal(normalizeOpsState({ [table]: records })[table].length, 2);
  }
  assert.equal(csvToRecords("schedule", read("sheets-template/resources.csv")).error, HEADER_ERROR);
});

/* ---------- 강사 화면·법률 가드 ---------- */

const admin = read("admin.html");
const index = read("index.html");

test("강사 화면의 새 필수 id", () => {
  const ids = `tabBtnSchedule panel-schedule tabBtnResources panel-resources opsOverview ovStudents ovActive ovPending ovWeek
    studentSearch studentStatusFilter exportStudentOpsCsv importStudentOpsFile
    scheduleForm scDate scTime scType scTitle scCohort scOwner scStatus scMemo addScheduleBtn cancelScheduleEdit scheduleState
    scheduleSummary upcomingList scheduleViewList scheduleViewMonth scheduleList scheduleCalendar calLabel calPrev calNext scheduleDayList
    clearScheduleSamples scheduleCsvDownloadBtn scheduleCsvImportBtn exportOpsJson importOpsFile opsBackupState
    resourceForm rsTitle rsCategory rsUrl rsBody rsCohort rsWeek rsVisibility addResourceBtn cancelResourceEdit resourceState
    resourceSearch resourceChips resourceSummary resourceList resourceListState clearResourceSamples resourceCsvDownloadBtn resourceCsvImportBtn
    csvScheduleBtn csvResourcesBtn impScheduleFile impResourcesFile`.trim().split(/\s+/);
  for (const id of ids) assert.equal(admin.split(`id="${id}"`).length, 2, id);
  assert.equal(admin.match(/role="tab"/g).length, 7);
  for (const c of RESOURCE_CATEGORIES) assert.ok(admin.includes(`data-category="${c}"`), c);
});
test("화면 코드가 찾는 id가 admin.html에 모두 있다", () => {
  for (const file of ["js/admin/studio.js", "js/admin/ops-ui.js"]) {
    for (const m of read(file).matchAll(/\$\("([^"]+)"\)/g)) assert.ok(admin.includes(`id="${m[1]}"`), `${file}: ${m[1]}`);
  }
});
test("새 두 패널 모두 비공개 배지가 있고 기존 고지가 남아 있다", () => {
  const mark = "내부 준비 전용 · 가처분 결정 전 외부 비공개";
  for (const id of ["panel-schedule", "panel-resources"]) {
    const start = admin.indexOf(`id="${id}"`);
    assert.ok(admin.slice(start, admin.indexOf("</section>", start)).includes(`<span class="badge badge-internal">${mark}</span>`), id);
  }
  assert.ok(admin.includes("내부 준비 · 비공개 베타 (가처분 결정 전 실제 모집·개설·수납 미오픈)"));
});
test("강사 화면: 금액·수강료·인라인 코드가 없다", () => {
  assert.doesNotMatch(admin, /\d[\d,]*\s*(원|만원|만 원)|수강료/);
  assert.doesNotMatch(admin, /<style|\sstyle="|\son[a-z]+="/);
  assert.equal(admin.match(/<script/g).length, 1);
  assert.doesNotMatch(read("js/admin/ops-ui.js"), /\bfetch\(|innerHTML|\.style\b/);
});
test("공개 화면에는 금지어도 새 기능도 없다", () => {
  for (const word of ["3333", "입금", "수강료", "모집 중", "계좌", "sms:01087109935", ["admin", "html"].join("."), "일정 관리", "자료실", "ops-store"]) {
    assert.ok(!index.includes(word), word);
  }
  assert.doesNotMatch(read("js/academy.js"), /ops-store|ops-ui/);
});
