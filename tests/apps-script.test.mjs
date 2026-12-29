import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TABLES, curriculumRow, parseCsv } from "../js/core/csv.js";
import { addStudent, defaultAdminState, mergePulledState, receiveSubmission, saveFeedbackRecord } from "../js/core/admin-store.js";
import { buildFeedback } from "../js/core/feedback.js";
import { toSyncPayload } from "../js/core/sheets.js";
import { CURRICULUM } from "../js/data/curriculum.js";

const SOURCE = readFileSync(new URL("../sheets-template/apps-script-bridge.gs", import.meta.url), "utf8");
const NAMES = ["CONFIG", "onOpen", "setupSheets", "parseCsv_", "toCsv_", "recordToRow_", "rowToRecord_", "mergeRows_", "importFromCsvSheet_", "exportToCsvSheet_", "readTable_", "checkToken_", "doGet", "doPost", "sendNewSubmissionMail_"];

/** 구글 시트처럼 앞의 '를 떼고, 격자 밖에 쓰면 오류를 내는 가짜 시트 */
class FakeSheet {
  constructor(rows = [], maxRows = 5) {
    this.cells = rows.map((r) => [...r]);
    this.maxRows = Math.max(maxRows, rows.length);
    this.formats = {};
  }
  getLastRow() { return this.cells.reduce((last, r, i) => (r.some((v) => v !== "" && v !== undefined) ? i + 1 : last), 0); }
  getMaxRows() { return this.maxRows; }
  insertRowsAfter(_, n) { this.maxRows += n; }
  setFrozenRows(n) { this.frozen = n; }
  clear() { this.cells = []; }
  getDataRange() { return this.getRange(1, 1, this.getLastRow(), Math.max(...this.cells.map((r) => r.length))); }
  getRange(row, col, rows = 1, cols = 1) {
    if (row + rows - 1 > this.maxRows) throw new Error("범위를 벗어남");
    const range = {
      getValues: () => Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => this.cells[row - 1 + i]?.[col - 1 + j] ?? "")),
      setValues: (values) => {
        assert.equal(values.length, rows);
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
      setBackground: (c) => { this.background = c; return range; },
    };
    return range;
  }
}

function load({ token = "test-token", email = "", sheets = {}, mail } = {}) {
  const env = { sheets, mails: [], alerts: [], menu: [], locked: 0 };
  const book = {
    getSheetByName: (name) => env.sheets[name] || null,
    insertSheet: (name) => (env.sheets[name] = new FakeSheet()),
    getSpreadsheetTimeZone: () => "Asia/Seoul",
  };
  const menu = { addItem: (label, fn) => { env.menu.push([label, fn]); return menu; }, addToUi: () => {} };
  const SpreadsheetApp = { getActive: () => book, openById: () => book, getUi: () => ({ alert: (m) => env.alerts.push(m), createMenu: () => menu }) };
  const ContentService = { MimeType: { JSON: "json" }, createTextOutput: (text) => ({ text, setMimeType(type) { this.type = type; return this; } }) };
  const MailApp = { sendEmail: mail || ((m) => env.mails.push(m)) };
  const LockService = { getScriptLock: () => ({ waitLock: () => { env.locked += 1; }, releaseLock: () => { env.locked -= 1; } }) };
  const api = new Function("SpreadsheetApp", "ContentService", "MailApp", "LockService", `${SOURCE}\nreturn { ${NAMES.join(", ")} };`)(SpreadsheetApp, ContentService, MailApp, LockService);
  api.CONFIG.SHARED_TOKEN = token;
  api.CONFIG.NOTIFY_EMAIL = email;
  const get = (parameter) => JSON.parse(api.doGet({ parameter }).text);
  const post = (body) => JSON.parse(api.doPost({ postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } }).text);
  return { ...api, env, get, post };
}

const SUB = { id: "SUB-261229-A7K", code: "C1", name: "홍길동", week: 2, poem: "진달래꽃", url: "", note: "메모", self: 4, date: "2026-12-29", status: "제출됨" };
const STUDENT = { code: "C1", name: "홍길동", cohort: "2612", contact: "010-0000-0000", paid: true, createdAt: "2026-12-29", expiryLabel: "2027-03-31", note: "" };

test("시트 열 정의가 앱의 CSV와 글자까지 같다", () => {
  const { CONFIG } = load();
  for (const [table, { headers, key }] of Object.entries(TABLES)) assert.deepEqual([CONFIG.TABLES[table].headers, CONFIG.TABLES[table].key], [headers, key]);
});
test("메뉴 네 개", () => {
  const app = load();
  app.onOpen();
  assert.deepEqual(app.env.menu.map(([label]) => label), ["시트 준비(머리글)", "CSV 가져오기(CSV가져오기 시트)", "CSV 내보내기(CSV내보내기 시트)", "새 제출 알림 메일 보내기"]);
  for (const [, fn] of app.env.menu) assert.match(SOURCE, new RegExp(`function ${fn}\\(`));
});
test("setupSheets는 머리글을 만들고 데이터를 지키며 다른 머리글이면 멈춘다", () => {
  const app = load();
  app.setupSheets();
  assert.deepEqual(Object.keys(app.env.sheets), ["students", "submissions", "feedback", "curriculum"]);
  assert.deepEqual(app.env.sheets.students.cells[0], TABLES.students.headers);
  assert.deepEqual([app.env.sheets.students.frozen, app.env.sheets.students.background], [1, "#f5eddd"]);
  app.mergeRows_("students", [app.recordToRow_("students", STUDENT)]);
  app.setupSheets();
  assert.equal(app.readTable_("students").length, 1);
  assert.throws(() => load({ sheets: { students: new FakeSheet([["다른", "머리글"]]) } }).setupSheets(), /머리글이 템플릿과 달라요/);
});
test("ping은 토큰 없이, list는 토큰이 있어야 한다", () => {
  const app = load();
  const ping = app.get({});
  assert.deepEqual([ping.ok, ping.action, ping.tables, ping.timezone], [true, "ping", ["students", "submissions", "feedback", "curriculum"], "Asia/Seoul"]);
  assert.match(ping.time, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  assert.equal(JSON.parse(app.doGet().text).ok, true);
  assert.deepEqual(app.get({ action: "list", token: "틀림" }), { ok: false, error: "unauthorized" });
  assert.deepEqual(app.get({ action: "list" }), { ok: false, error: "unauthorized" });
  assert.deepEqual(load({ token: "" }).get({ action: "list", token: "" }), { ok: false, error: "token_not_configured" });
  assert.deepEqual(app.get({ action: "list", token: "test-token" }), { ok: true, students: [], submissions: [], feedback: [], curriculum: [] });
  assert.equal(app.get({ action: "x" }).error, "unknown_action");
});
test("sync는 추가하고, 다시 보내면 같은 줄을 바꾼다", () => {
  const app = load();
  const send = (sub) => app.post({ token: "test-token", action: "sync", payload: { students: [STUDENT], submissions: [sub], feedback: [] } });
  assert.deepEqual(send(SUB), { ok: true, counts: { students: 1, submissions: 1, feedback: 0 } });
  send({ ...SUB, status: "검토중" });
  const list = app.get({ action: "list", token: "test-token" });
  assert.deepEqual(list.students, [STUDENT]);
  assert.deepEqual(list.submissions, [{ ...SUB, status: "검토중" }]);
  assert.equal(app.env.sheets.students.formats[4], "@");
  assert.equal(app.env.locked, 0);
});
test("줄이 많아 격자를 넘으면 줄을 늘린다", () => {
  const app = load();
  const many = Array.from({ length: 30 }, (_, i) => ({ ...SUB, id: `SUB-261229-${i}` }));
  assert.equal(app.post({ token: "test-token", action: "sync", payload: { submissions: many } }).counts.submissions, 30);
  assert.equal(app.readTable_("submissions").length, 30);
});
test("doPost 거부: 토큰·JSON·알 수 없는 동작", () => {
  const app = load();
  assert.equal(app.post({ token: "x", action: "sync", payload: {} }).error, "unauthorized");
  for (const bad of ["{깨짐", "null", "3"]) assert.equal(app.post(bad).error, "bad_json");
  assert.equal(app.post({ token: "test-token", action: "지우기" }).error, "unknown_action");
  assert.deepEqual(app.env.sheets, {});
});
test("한 시트의 머리글이 다르면 아무 시트에도 쓰지 않는다", () => {
  const app = load({ sheets: { feedback: new FakeSheet([["다른"]]) } });
  assert.equal(app.post({ token: "test-token", action: "sync", payload: { students: [STUDENT] } }).error, "sheet_error");
  assert.equal(app.env.sheets.students.getLastRow(), 1);
  assert.equal(app.env.locked, 0);
});
test("새 제출만 메일 한 통으로 알리고 메일 실패는 저장을 막지 않는다", () => {
  const app = load({ email: "test@example.com" });
  const sync = (submissions) => app.post({ token: "test-token", action: "sync", payload: { submissions } });
  sync([SUB, { ...SUB, id: "SUB-2" }]);
  sync([SUB]);
  assert.equal(app.env.mails.length, 1);
  assert.equal(app.env.mails[0].subject, "[한솔 시낭송 아카데미] 새 과제 제출");
  assert.match(app.env.mails[0].body, /진달래꽃/);
  const broken = load({ email: "test@example.com", mail: () => { throw new Error("quota"); } });
  assert.equal(broken.post({ token: "test-token", action: "sync", payload: { submissions: [SUB] } }).ok, true);
});
test("notify", () => {
  const app = load({ email: "test@example.com" });
  assert.deepEqual(app.post({ token: "test-token", action: "notify", payload: { submission: SUB } }), { ok: true, notified: true });
  assert.deepEqual(load().post({ token: "test-token", action: "notify", payload: { submission: SUB } }), { ok: true, notified: false });
});
test("mergeRows_: 머리글 불일치 거부와 건수", () => {
  const app = load();
  assert.deepEqual(app.mergeRows_("students", [TABLES.feedback.headers]), { ok: false, error: "머리글이 템플릿과 달라요." });
  assert.equal(app.mergeRows_("students", [["수강생명", "코드", "기수", "연락처", "입금확인", "발급일", "만료", "메모"], app.recordToRow_("students", STUDENT)]).ok, false);
  const row = app.recordToRow_("students", STUDENT);
  assert.deepEqual(app.mergeRows_("students", [TABLES.students.headers, row, ["", "", "", "", "", "", "", ""]]), { ok: true, added: 1, updated: 0, total: 1 });
  assert.deepEqual(app.mergeRows_("students", [row, ["C2", ...row.slice(1)]]), { ok: true, added: 1, updated: 1, total: 2 });
});
test("레코드와 행 왕복, 시트가 바꾼 날짜·숫자 되돌리기", () => {
  const { recordToRow_, rowToRecord_ } = load();
  assert.deepEqual(rowToRecord_("students", recordToRow_("students", STUDENT)), STUDENT);
  assert.equal(recordToRow_("students", { ...STUDENT, paid: false })[4], "N");
  const converted = rowToRecord_("students", ["C1", "홍길동", 2612, "010-0000-0000", "Y", new Date("2026-12-29T00:00:00+09:00"), new Date("2027-03-31T00:00:00+09:00"), ""]);
  assert.deepEqual(converted, STUDENT);
  const w = { ...CURRICULUM[2], poems: CURRICULUM[2].poems.map((p) => `${p.title} — ${p.poet} (${p.years})`) };
  assert.deepEqual(recordToRow_("curriculum", CURRICULUM[2]).map(String), curriculumRow(CURRICULUM[2]));
  assert.deepEqual(rowToRecord_("curriculum", recordToRow_("curriculum", w)).goals, w.goals);
  assert.equal(recordToRow_("submissions", { ...SUB, note: "=1+1" })[6], "'=1+1");
});
test("CSV 함수가 앱의 CSV 규칙과 같다", () => {
  const { parseCsv_, toCsv_ } = load();
  const rows = [["가,나", '"', "줄\n바꿈", ""], ["1", "", "", "끝"]];
  assert.deepEqual(parseCsv_("\uFEFF" + toCsv_(rows)), rows);
  assert.deepEqual(parseCsv(toCsv_(rows)), rows);
});
test("CSV 시트로 가져오고 내보낸다", () => {
  const app = load();
  app.importFromCsvSheet_();
  assert.match(app.env.alerts[0], /시트를 만들었어요/);
  const text = readFileSync(new URL("../sheets-template/students.csv", import.meta.url), "utf8");
  app.env.sheets["CSV가져오기"] = new FakeSheet(text.trim().split("\r\n").map((line) => [line]));
  app.importFromCsvSheet_();
  assert.match(app.env.alerts[1], /^students 시트에 넣었어요\. 추가 2건/);
  app.env.sheets["CSV가져오기"] = new FakeSheet([["엉뚱한", "표"]]);
  app.importFromCsvSheet_();
  assert.match(app.env.alerts[2], /어느 표인지/);
  app.exportToCsvSheet_();
  assert.deepEqual(app.env.sheets["CSV내보내기_students"].cells[1][0], app.readTable_("students")[0].code);
});
test("앱 대장 → 시트 → 앱 대장 전체 왕복", () => {
  const app = load();
  let s = addStudent(defaultAdminState(), { name: "홍길동", cohort: "2612", contact: "+82 10-0000-0000", note: "=1+1" }).state;
  const { code } = s.students[0];
  s = receiveSubmission(s, { code, name: "홍길동", week: 2, poem: "서시", note: "- 첫 줄\n둘", self: 4, date: "2026-12-29" }).state;
  s = saveFeedbackRecord(s, buildFeedback({ code, name: "홍길동", cohort: "2612", week: 2, scores: { breath: 1, pronunciation: 2, interpretation: 3, rhythm: 4, finish: 5 }, comment: "@좋아요", mentor: "한경동", at: "2026-12-29" }).feedback);
  app.post({ token: "test-token", action: "sync", payload: toSyncPayload(s) });
  const pulled = app.get({ action: "list", token: "test-token" });
  assert.deepEqual(mergePulledState(s, pulled), s);
  const fresh = mergePulledState(defaultAdminState(), pulled);
  assert.deepEqual([fresh.students[0].note, fresh.submissions[0].note, fresh.feedback[0].scores.finish], ["=1+1", "- 첫 줄\n둘", 5]);
});
