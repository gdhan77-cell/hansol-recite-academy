// 구글 시트 웹앱 연동: 요청 만들기·응답 읽기·실행. 실제 네트워크 함수는 밖에서 넣어 준다.
import { mergePulledState } from "./admin-store.js";
import { SCORE_KEYS } from "./feedback.js";
import { isPlainObject, normalizeSheetUrl } from "./format.js";
import { toOpsSyncPayload } from "./ops-store.js";

export { mergePulledState, normalizeSheetUrl };

export const TIMEOUT_MS = 15000;
const MSG_PING = "연결하지 못했어요. 웹앱 배포 주소와 ‘모든 사용자’ 액세스를 확인해 주세요.";
const MSG_PUSH = "보내지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.";
const MSG_PULL = "가져오지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.";
const ERROR_MESSAGES = {
  unauthorized: "토큰이 맞지 않아요. Apps Script의 SHARED_TOKEN을 확인해 주세요.",
  token_not_configured: "Apps Script에 SHARED_TOKEN을 먼저 넣어 주세요.",
};

export function offlineNotice() {
  return "구글 시트 웹앱 주소를 먼저 넣어 주세요. 또는 아래 CSV 내보내기·가져오기로 주고받을 수 있어요.";
}

export function buildPingRequest(url) {
  return { method: "GET", url: `${url}?action=ping` };
}

export function buildListRequest(url, token) {
  return { method: "GET", url: `${url}?action=list&token=${encodeURIComponent(token)}` };
}

export function buildSyncRequest(url, token, { students, submissions, feedback, schedule, resources }) {
  return {
    method: "POST",
    url,
    // text/plain이라야 브라우저가 사전 확인 요청 없이 Apps Script로 보낸다
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    // 일정·자료가 없으면(undefined) 글로 바꿀 때 빠져 예전과 같은 요청이 된다
    body: JSON.stringify({ token, action: "sync", payload: { students, submissions, feedback, schedule, resources } }),
  };
}

/** 대장을 시트 레코드 모양으로. 내부 번호와 저장 시각, 연결 설정은 보내지 않는다. ops를 넘기면 일정·자료도 담는다(예시 제외). */
export function toSyncPayload(state, ops) {
  return {
    students: state.students.map(({ code, name, cohort, contact, paid, createdAt, expiryLabel, note }) =>
      ({ code, name, cohort, contact, paid, createdAt, expiryLabel, note })),
    submissions: state.submissions.map(({ id, code, name, week, poem, url, note, self, date, status }) =>
      ({ id, code, name, week, poem, url, note, self, date, status })),
    feedback: state.feedback.map((f) => ({
      feedbackId: f.feedbackId, code: f.code, name: f.name, week: f.week,
      ...Object.fromEntries(SCORE_KEYS.map((k) => [k, f.scores[k]])),
      comment: f.comment, mentor: f.mentor, at: f.at,
    })),
    ...(ops ? toOpsSyncPayload(ops) : {}),
  };
}

export function parseSheetResponse(json) {
  if (isPlainObject(json) && json.ok === true) return { ok: true, error: "", data: json };
  const code = isPlainObject(json) ? json.error : "";
  return { ok: false, error: Object.keys(ERROR_MESSAGES).includes(code) ? ERROR_MESSAGES[code] : "구글 시트가 오류를 돌려주었어요.", data: null };
}

/** 시간 제한이 있는 요청. 어떤 실패에도 throw하지 않고 { ok:false }를 돌려준다. */
export async function fetchWithTimeout(url, options = {}, ms = TIMEOUT_MS, fetchImpl = globalThis.fetch) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, reason: "timeout" });
    }, ms);
  });
  const work = (async () => {
    try {
      const response = await fetchImpl(url, { ...options, credentials: "omit", signal: controller.signal });
      if (!response.ok) return { ok: false, reason: "http", status: response.status };
      return { ok: true, json: await response.json() };
    } catch {
      return { ok: false, reason: "network" };
    }
  })();
  const result = await Promise.race([work, timeout]);
  clearTimeout(timer);
  return result;
}

async function run(url, request, fetchImpl, ms, failMessage) {
  if (!normalizeSheetUrl(url)) return { ok: false, message: offlineNotice(), data: null };
  const { url: target, ...options } = request;
  const reply = await fetchWithTimeout(target, options, ms, fetchImpl);
  if (!reply.ok) return { ok: false, message: failMessage, data: null };
  const parsed = parseSheetResponse(reply.json);
  const known = Object.values(ERROR_MESSAGES).includes(parsed.error);
  return { ok: parsed.ok, message: parsed.ok ? "" : known ? parsed.error : failMessage, data: parsed.data };
}

export async function runPing(url, fetchImpl, ms = TIMEOUT_MS) {
  const result = await run(url, buildPingRequest(url), fetchImpl, ms, MSG_PING);
  const tables = Array.isArray(result.data?.tables) ? result.data.tables.join(", ") : "확인됨";
  return result.ok ? { ...result, message: `연결되었어요. (시트: ${tables})` } : result;
}

export async function runPush(url, token, payload, fetchImpl, ms = TIMEOUT_MS) {
  const result = await run(url, buildSyncRequest(url, token, payload), fetchImpl, ms, MSG_PUSH);
  if (!result.ok) return result;
  const n = (key) => Number(result.data.counts?.[key]) || 0;
  const { schedule, resources } = result.data.counts || {};
  const extra = schedule === undefined && resources === undefined ? "" : ` · 일정 ${n("schedule")} · 자료 ${n("resources")}`;
  return { ...result, message: `시트로 보냈어요. (학생 ${n("students")} · 제출 ${n("submissions")} · 피드백 ${n("feedback")}${extra})` };
}

/** 성공하면 data에 시트 내용이 들어 있다. 병합은 부르는 쪽에서 최신 대장에 한다. */
export async function runPull(url, token, fetchImpl, ms = TIMEOUT_MS) {
  return run(url, buildListRequest(url, token), fetchImpl, ms, MSG_PULL);
}
