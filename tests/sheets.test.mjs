import test from "node:test";
import assert from "node:assert/strict";
import { buildCode } from "../js/core/codes.js";
import { addStudent, defaultAdminState } from "../js/core/admin-store.js";
import {
  buildListRequest, buildPingRequest, buildSyncRequest, fetchWithTimeout, mergePulledState, normalizeSheetUrl, offlineNotice,
  parseSheetResponse, runPing, runPull, runPush, toSyncPayload,
} from "../js/core/sheets.js";

const URL_ = "https://script.google.com/macros/s/TEST/exec";
const reply = (json, status = 200) => {
  const calls = [];
  const fake = async (url, options) => {
    calls.push({ url, options });
    return { ok: status < 400, status, json: async () => json };
  };
  return { fake, calls };
};
const never = (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("abort"))));

test("구글 웹앱 주소만 허용한다", () => {
  assert.equal(normalizeSheetUrl(`  ${URL_}?x=1#a `), URL_);
  assert.equal(normalizeSheetUrl("https://script.googleusercontent.com/macros/echo"), "https://script.googleusercontent.com/macros/echo");
  for (const bad of ["", null, "abc", "http://script.google.com/macros/s/x/exec", "https://script.google.com.evil.example/x", "https://evil.example/script.google.com", "https://a:b@script.google.com/x", "https://script.google.com"]) {
    assert.equal(normalizeSheetUrl(bad), null, String(bad));
  }
});
test("요청 만들기", () => {
  assert.deepEqual(buildPingRequest(URL_), { method: "GET", url: `${URL_}?action=ping` });
  assert.deepEqual(buildListRequest(URL_, "a&b 가"), { method: "GET", url: `${URL_}?action=list&token=${encodeURIComponent("a&b 가")}` });
  const r = buildSyncRequest(URL_, "t", { students: [1], submissions: [], feedback: [2], settings: "x" });
  assert.deepEqual([r.method, r.url, r.headers], ["POST", URL_, { "Content-Type": "text/plain;charset=utf-8" }]);
  assert.deepEqual(JSON.parse(r.body), { token: "t", action: "sync", payload: { students: [1], submissions: [], feedback: [2] } });
});
test("응답 읽기와 오류 안내", () => {
  assert.deepEqual(parseSheetResponse({ ok: true, a: 1 }), { ok: true, error: "", data: { ok: true, a: 1 } });
  assert.equal(parseSheetResponse({ ok: false, error: "unauthorized" }).error, "토큰이 맞지 않아요. Apps Script의 SHARED_TOKEN을 확인해 주세요.");
  assert.equal(parseSheetResponse({ ok: false, error: "token_not_configured" }).error, "Apps Script에 SHARED_TOKEN을 먼저 넣어 주세요.");
  for (const bad of [null, "x", {}, { ok: "true" }, { ok: false, error: "constructor" }]) assert.equal(parseSheetResponse(bad).error, "구글 시트가 오류를 돌려주었어요.");
});
test("주소가 없으면 네트워크를 부르지 않는다", async () => {
  const { fake, calls } = reply({ ok: true });
  for (const r of [await runPing("", fake), await runPush("", "t", {}, fake), await runPull("", "t", fake)]) assert.deepEqual([r.ok, r.message], [false, offlineNotice()]);
  assert.equal(calls.length, 0);
});
test("연결 확인", async () => {
  const { fake, calls } = reply({ ok: true, tables: ["students", "feedback"] });
  assert.equal((await runPing(URL_, fake)).message, "연결되었어요. (시트: students, feedback)");
  assert.equal(calls[0].url, `${URL_}?action=ping`);
  assert.equal(calls[0].options.credentials, "omit");
});
test("시트로 보내기: 성공·토큰 오류·HTTP 401", async () => {
  const state = addStudent(defaultAdminState(), { name: "홍길동", cohort: "2612" }).state;
  const good = reply({ ok: true, counts: { students: 1, submissions: 0, feedback: 0 } });
  assert.equal((await runPush(URL_, "t", toSyncPayload(state), good.fake)).message, "시트로 보냈어요. (학생 1 · 제출 0 · 피드백 0)");
  assert.equal(JSON.parse(good.calls[0].options.body).payload.students[0].name, "홍길동");
  assert.match((await runPush(URL_, "t", {}, reply({ ok: false, error: "unauthorized" }).fake)).message, /^토큰이 맞지 않아요/);
  assert.equal((await runPush(URL_, "t", {}, reply({}, 401).fake)).message, "보내지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.");
});
test("보내는 내용에 내부 번호와 연결 설정이 없고 점수는 납작하다", () => {
  const fb = { feedbackId: "FB-1", code: "C", name: "n", cohort: "c", week: 1, scores: { breath: 1, pronunciation: 2, interpretation: 3, rhythm: 4, finish: 5 }, comment: "x", mentor: "m", at: "2026-12-29", savedAt: "s" };
  const payload = toSyncPayload({ ...addStudent(defaultAdminState(), { name: "a", cohort: "2612" }).state, feedback: [fb], settings: { token: "비밀" } });
  assert.deepEqual(payload.feedback[0], { feedbackId: "FB-1", code: "C", name: "n", week: 1, breath: 1, pronunciation: 2, interpretation: 3, rhythm: 4, finish: 5, comment: "x", mentor: "m", at: "2026-12-29" });
  assert.equal("id" in payload.students[0], false);
  assert.ok(!JSON.stringify(payload).includes("비밀"));
});
test("시트에서 가져와 병합한다", async () => {
  const code = buildCode("2612", "ABCD");
  const pulled = await runPull(URL_, "t", reply({ ok: true, students: [{ code, name: "새사람", cohort: "2612", paid: true }], submissions: [], feedback: [] }).fake);
  assert.equal(pulled.ok, true);
  const before = defaultAdminState();
  const after = mergePulledState(before, pulled.data);
  assert.deepEqual([after.students[0].name, after.students[0].paid, before.students.length], ["새사람", true, 0]);
});
test("시간 초과·끊김·JSON 아님에도 throw하지 않는다", async () => {
  assert.deepEqual(await fetchWithTimeout("u", {}, 10, never), { ok: false, reason: "timeout" });
  assert.equal((await runPing(URL_, never, 10)).message, "연결하지 못했어요. 웹앱 배포 주소와 ‘모든 사용자’ 액세스를 확인해 주세요.");
  assert.equal((await runPull(URL_, "t", async () => { throw new TypeError("network"); })).ok, false);
  assert.equal((await runPull(URL_, "t", async () => ({ ok: true, json: async () => JSON.parse("<html>") }))).ok, false);
});
