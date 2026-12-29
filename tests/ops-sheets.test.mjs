import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TABLES } from "../js/core/csv.js";
import { defaultAdminState } from "../js/core/admin-store.js";
import {
  addResource, addSchedule, defaultOpsState, mergePulledOpsState, normalizePulledOps, seedOps, setStudentMeta, toOpsSyncPayload,
} from "../js/core/ops-store.js";
import { buildSyncRequest, runPush, toSyncPayload } from "../js/core/sheets.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const SOURCE = read("sheets-template/apps-script-bridge.gs");
const NAMES = ["CONFIG", "setupSheets", "recordToRow_", "rowToRecord_", "mergeRows_", "importFromCsvSheet_", "exportToCsvSheet_", "readTable_", "doGet", "doPost"];
const URL_ = "https://script.google.com/macros/s/TEST/exec";
const SC = { id: "sc_1", date: "2026-12-30", time: "09:30", type: "수업", title: "1주차 수업", cohort: "2612", owner: "김예시", status: "예정", memo: "첫 줄\n둘" };
const RS = { id: "rs_1", title: "발음표", category: "발음·호흡 드릴", url: "https://example.com/a", body: "=1+1", cohort: "2612", week: "1주차", visibility: "내부 전용" };
const NOW = new Date(2026, 11, 29);
const board = () => addResource(addSchedule(seedOps(defaultOpsState(), NOW), SC).ops, RS).ops;

/** 앞의 '를 떼고 격자 밖 쓰기를 막는 가짜 시트(apps-script.test.mjs와 같은 방식) */
class FakeSheet {
  constructor(rows = []) {
    this.cells = rows.map((r) => [...r]);
    this.maxRows = Math.max(5, rows.length);
    this.formats = {};
  }
  getLastRow() { return this.cells.reduce((last, r, i) => (r.some((v) => v !== "" && v !== undefined) ? i + 1 : last), 0); }
  getMaxRows() { return this.maxRows; }
  insertRowsAfter(_, n) { this.maxRows += n; }
  setFrozenRows() {}
  clear() { this.cells = []; }
  getDataRange() { return this.getRange(1, 1, this.getLastRow(), Math.max(...this.cells.map((r) => r.length))); }
  getRange(row, col, rows = 1, cols = 1) {
    if (row + rows - 1 > this.maxRows) throw new Error("범위를 벗어남");
    const range = {
      getValues: () => Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => this.cells[row - 1 + i]?.[col - 1 + j] ?? "")),
      setValues: (values) => {
        values.forEach((line, i) => {
          assert.equal(line.length, cols);
          this.cells[row - 1 + i] ??= [];
          line.forEach((v, j) => {
            assert.ok(!/^[=+]/.test(v), "수식이 그대로 들어감");
            this.cells[row - 1 + i][col - 1 + j] = typeof v === "string" ? v.replace(/^'/, "") : v;
          });
        });
        return range;
      },
      setNumberFormat: (f) => { this.formats[col] = f; return range; },
      setFontWeight: () => range,
      setBackground: () => range,
    };
    return range;
  }
}

function load(sheets = {}) {
  const env = { sheets, alerts: [] };
  const book = {
    getSheetByName: (name) => env.sheets[name] || null,
    insertSheet: (name) => (env.sheets[name] = new FakeSheet()),
    getSpreadsheetTimeZone: () => "Asia/Seoul",
  };
  const SpreadsheetApp = { getActive: () => book, getUi: () => ({ alert: (m) => env.alerts.push(m) }) };
  const ContentService = { MimeType: { JSON: "json" }, createTextOutput: (text) => ({ text, setMimeType() { return this; } }) };
  const LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  const api = new Function("SpreadsheetApp", "ContentService", "MailApp", "LockService", `${SOURCE}\nreturn { ${NAMES.join(", ")} };`)(SpreadsheetApp, ContentService, {}, LockService);
  api.CONFIG.SHARED_TOKEN = "test-token";
  return {
    ...api,
    env,
    list: () => JSON.parse(api.doGet({ parameter: { action: "list", token: "test-token" } }).text),
    sync: (payload) => JSON.parse(api.doPost({ postData: { contents: JSON.stringify({ token: "test-token", action: "sync", payload }) } }).text),
  };
}

/* ---------- 앱 쪽 ---------- */

test("toSyncPayload: ops가 없으면 예전 키만, 있으면 예시를 뺀 일정·자료를 더한다", () => {
  assert.deepEqual(toSyncPayload(defaultAdminState()), { students: [], submissions: [], feedback: [] });
  const payload = toSyncPayload(defaultAdminState(), setStudentMeta(board(), "C1", { memo: "비밀 메모" }));
  assert.deepEqual(Object.keys(payload), ["students", "submissions", "feedback", "schedule", "resources"]);
  assert.deepEqual([payload.schedule.length, payload.resources.length], [1, 5]);
  assert.deepEqual(Object.keys(payload.schedule[0]), ["id", "date", "time", "type", "title", "cohort", "owner", "status", "memo"]);
  assert.deepEqual(Object.keys(payload.resources[0]), ["id", "title", "category", "url", "body", "cohort", "week", "visibility"]);
  assert.doesNotMatch(JSON.stringify(payload), /\(예시\)|비밀 메모|sample/);
});
test("보내는 요청 본문에 일정·자료가 실제로 담긴다", () => {
  const body = JSON.parse(buildSyncRequest(URL_, "t", toSyncPayload(defaultAdminState(), board())).body);
  assert.deepEqual([body.payload.schedule.length, body.payload.resources.length], [1, 5]);
  assert.deepEqual(Object.keys(JSON.parse(buildSyncRequest(URL_, "t", toSyncPayload(defaultAdminState())).body).payload), ["students", "submissions", "feedback"]);
});
test("runPush 메시지는 응답에 일정·자료 건수가 있을 때만 늘어난다", async () => {
  const push = async (counts) => (await runPush(URL_, "t", {}, async () => ({ ok: true, json: async () => ({ ok: true, counts }) }))).message;
  assert.equal(await push({ students: 1, submissions: 2, feedback: 3 }), "시트로 보냈어요. (학생 1 · 제출 2 · 피드백 3)");
  assert.equal(await push({ students: 1, submissions: 2, feedback: 3, schedule: 0, resources: 5 }), "시트로 보냈어요. (학생 1 · 제출 2 · 피드백 3 · 일정 0 · 자료 5)");
});
test("normalizePulledOps: 건수·건너뛴 줄·시트가 바꾼 시간", () => {
  const pulled = normalizePulledOps({
    schedule: [{ ...SC, time: "9:30:00" }, { ...SC, date: "2026. 12. 30" }, null],
    resources: [{ ...RS, week: undefined, weekTag: "2주차" }, { ...RS, url: "javascript:x" }],
    students: [{}],
  });
  assert.deepEqual([pulled.count, pulled.skipped, pulled.schedule[0].time, pulled.resources[0].week], [2, 3, "09:30", "2주차"]);
  for (const bad of [null, "x", {}, { schedule: "x" }]) assert.deepEqual(normalizePulledOps(bad), { schedule: [], resources: [], count: 0, skipped: 0 });
});
test("mergePulledOpsState: 추가·갱신·유지·원본 불변", () => {
  const ops = addSchedule(defaultOpsState(), { ...SC, title: "앱에만" }).ops;
  const [local] = ops.schedule;
  const merged = mergePulledOpsState(ops, { schedule: [{ ...SC, id: local.id, title: "시트 값" }, { ...SC, id: "" }], resources: [RS] });
  assert.deepEqual(merged.schedule.map((s) => s.title), ["시트 값", SC.title]);
  assert.match(merged.schedule[1].id, /^sc_/);
  assert.deepEqual([merged.resources.length, ops.schedule[0].title, ops.resources.length], [1, "앱에만", 0]);
  assert.deepEqual(mergePulledOpsState(ops, {}), ops);
});

/* ---------- Apps Script ---------- */

test("Apps Script의 표 6개가 앱과 글자까지 같다", () => {
  const { CONFIG } = load();
  assert.deepEqual(Object.keys(CONFIG.TABLES), Object.keys(TABLES));
  assert.equal(Object.keys(TABLES).length, 6);
  for (const [table, { headers, key }] of Object.entries(TABLES)) assert.deepEqual([CONFIG.TABLES[table].headers, CONFIG.TABLES[table].key], [headers, key]);
});
test("schema.md에 여섯 표의 모든 열이 순서대로 있다", () => {
  const sections = read("sheets-template/schema.md").split(/^## /m);
  for (const [table, { headers, key }] of Object.entries(TABLES)) {
    const section = sections.find((s) => s.startsWith(`${table} — 키: \`${key}\``));
    assert.ok(section, table);
    const columns = [...section.matchAll(/^\| ([^|]+) \|/gm)].map((m) => m[1]).slice(1).flatMap((c) => c.split(", "));
    assert.deepEqual(columns, headers, table);
  }
});
test("시트 준비는 핵심 4개만 만들고 ping은 일정·자료를 따로 알린다", () => {
  const app = load();
  app.setupSheets();
  assert.deepEqual(Object.keys(app.env.sheets), ["students", "submissions", "feedback", "curriculum"]);
  const ping = JSON.parse(app.doGet({ parameter: {} }).text);
  assert.deepEqual([ping.tables.length, ping.opsTables], [4, ["schedule", "resources"]]);
});
test("list는 일정·자료 시트가 생긴 뒤에만 그 표를 담는다", () => {
  const app = load();
  assert.deepEqual(Object.keys(app.list()), ["ok", "students", "submissions", "feedback", "curriculum"]);
  assert.equal(app.env.sheets.schedule, undefined);
  app.sync({ schedule: [SC] });
  const list = app.list();
  assert.deepEqual([list.schedule, "resources" in list], [[SC], false]);
});
test("sync는 같은 번호를 바꾸고 배열이 있는 표만 센다", () => {
  const app = load();
  assert.deepEqual(app.sync({ students: [] }).counts, { students: 0, submissions: 0, feedback: 0 });
  assert.deepEqual(app.sync({ schedule: [SC], resources: [RS] }).counts, { students: 0, submissions: 0, feedback: 0, schedule: 1, resources: 1 });
  app.sync({ schedule: [{ ...SC, status: "완료" }, { ...SC, id: "sc_2" }], resources: [] });
  assert.deepEqual(app.readTable_("schedule").map((s) => [s.id, s.status]), [["sc_1", "완료"], ["sc_2", "예정"]]);
  assert.equal(app.readTable_("resources").length, 1);
  assert.equal(app.env.sheets.schedule.formats[3], "@");
});
test("일정이나 자료 시트의 머리글이 다르면 아무 시트에도 쓰지 않는다", () => {
  const app = load({ resources: new FakeSheet([["다른", "머리글"]]) });
  const student = { code: "C1", name: "홍길동", paid: true };
  assert.equal(app.sync({ students: [student], schedule: [SC], resources: [RS] }).error, "sheet_error");
  assert.deepEqual([app.env.sheets.students.getLastRow(), app.env.sheets.schedule.getLastRow()], [1, 1]);
});
test("레코드와 행 왕복: 주차 글·수식 방지·시트가 바꾼 날짜와 시간", () => {
  const { recordToRow_, rowToRecord_ } = load();
  assert.deepEqual(rowToRecord_("schedule", recordToRow_("schedule", SC)), SC);
  const row = recordToRow_("resources", RS);
  assert.deepEqual([row[4], row[6], row[8]], ["'=1+1", "1주차", ""]);
  const { week, ...rest } = RS;
  assert.deepEqual(rowToRecord_("resources", row), { ...rest, weekTag: "1주차", note: "" });
  assert.equal(recordToRow_("resources", { ...RS, week: undefined, weekTag: "공통" })[6], "공통");
  const converted = rowToRecord_("schedule", ["sc_1", new Date("2026-12-30T00:00:00+09:00"), new Date("2026-12-30T09:30:00+09:00"), ...recordToRow_("schedule", SC).slice(3)]);
  assert.deepEqual([converted.date, converted.time], ["2026-12-30", "09:30"]);
});
test("CSV가져오기 시트로 일정·자료 템플릿을 넣는다", () => {
  const app = load();
  for (const table of ["schedule", "resources"]) {
    app.env.sheets["CSV가져오기"] = new FakeSheet(read(`sheets-template/${table}.csv`).trim().split("\r\n").map((line) => [line]));
    app.importFromCsvSheet_();
    assert.match(app.env.alerts.at(-1), new RegExp(`^${table} 시트에 넣었어요\\. 추가 2건`));
    assert.equal(app.readTable_(table).length, 2);
  }
});
test("CSV 내보내기는 여섯 시트를 만든다", () => {
  const app = load();
  app.sync({ schedule: [SC], resources: [RS] });
  app.exportToCsvSheet_();
  assert.equal(Object.keys(app.env.sheets).filter((n) => n.startsWith("CSV내보내기_")).length, 6);
  assert.deepEqual(app.env.sheets["CSV내보내기_schedule"].cells[0], TABLES.schedule.headers);
  assert.equal(app.env.sheets["CSV내보내기_resources"].cells[1][6], "1주차");
  assert.match(app.env.alerts.at(-1), /시트 6개를/);
});
test("운영 보드 → 시트 → 운영 보드 전체 왕복", () => {
  const app = load();
  const ops = board();
  app.sync(toSyncPayload(defaultAdminState(), ops));
  const pulled = app.list();
  assert.deepEqual(mergePulledOpsState(ops, pulled), ops);
  assert.deepEqual(toOpsSyncPayload(mergePulledOpsState(defaultOpsState(), pulled)), toOpsSyncPayload(ops));
});
