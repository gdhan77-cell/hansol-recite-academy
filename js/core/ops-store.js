// 운영 보드: 일정·자료실·수강생 운영 메타. 대장(admin-store)과 다른 키에 저장한다. 모든 함수는 원본을 바꾸지 않는다.
import { normalizeCodeInput } from "./codes.js";
import { HEADER_ERROR, guard, parseCsv, serializeCsv, tableToCsv, unguard, withBom } from "./csv.js";
import { cleanText, isISODate, isPlainObject, makeId, todayISO } from "./format.js";
import { APP_ID, loadJsonState, readBackup, saveJsonState } from "./storage.js";
import { STATUS } from "./submission.js";

export const OPS_KEY = "hansol_academy_ops_v1";
export const SCHEDULE_TYPES = ["수업", "리허설", "피드백", "행정", "마감"];
export const SCHEDULE_STATUSES = ["예정", "완료", "보류"];
export const RESOURCE_CATEGORIES = ["교재·커리큘럼", "낭송시(퍼블릭 도메인)", "발음·호흡 드릴", "양식·안내문", "영상·참고링크"];
export const RESOURCE_VISIBILITY = ["내부 전용", "수강생 배포 예정"];
export const STUDENT_STATUSES = ["준비중", "진행", "수료", "보류"];
export const STUDENT_OPS_FILE = "students-ops.csv";
export const STUDENT_OPS_HEADERS = ["수강코드", "수강생명", "기수", "상태", "출석메모", "운영메모"];
export const SAMPLE_MARK = "(예시)";
export const OPS_BACKUP_ERROR = "한솔 시낭송 아카데미 운영 보드 백업 파일이 아니에요. 내보낸 JSON 파일을 그대로 올려 주세요.";

const MAX_URL = 2000;
const oneOf = (list, value) => (list.includes(value) ? value : list[0]);
const textOf = (value) => cleanText(value, Infinity);
const asISO = (now) => (typeof now === "string" ? now : todayISO(now));

export function defaultOpsState() {
  return { v: 1, schedule: [], resources: [], studentMeta: {}, seeded: false, seq: 1 };
}

/* ---------- 날짜 계산(시간대 영향이 없도록 UTC로만 센다) ---------- */

const toDate = (iso) => new Date(`${iso}T00:00:00Z`);
const weekday = (iso) => toDate(iso).getUTCDay();

export function addDays(iso, days) {
  const date = toDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 그 날짜가 든 월요일~일요일 */
export function weekRange(iso) {
  const start = addDays(iso, -((weekday(iso) + 6) % 7));
  return { start, end: addDays(start, 6) };
}

export function inThisWeek(iso, now = new Date()) {
  const { start, end } = weekRange(asISO(now));
  return isISODate(iso) && iso >= start && iso <= end;
}

/** 일요일부터 시작하는 6주(42칸). month는 1~12. */
export function monthMatrix(year, month, items = []) {
  const prefix = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
  const start = addDays(`${prefix}-01`, -weekday(`${prefix}-01`));
  const sorted = sortSchedule(items);
  return Array.from({ length: 42 }, (_, i) => {
    const date = addDays(start, i);
    return { date, inMonth: date.startsWith(prefix), items: sorted.filter((item) => item.date === date) };
  });
}

/* ---------- 항목 만들기: 틀린 칸이 있으면 field와 error를 돌려준다 ---------- */

const isTime = (text) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text);

/** 시트가 바꿔 놓은 9:00, 19:00:00을 HH:MM으로 되돌린다. */
const tidyTime = (value) => textOf(value).replace(/^(\d{1,2}):(\d{2})(?::\d{2})?$/, (_, h, m) => `${h.padStart(2, "0")}:${m}`);

function buildSchedule(raw) {
  const fail = (field, error) => ({ item: null, field, error });
  const date = textOf(raw.date);
  const time = textOf(raw.time);
  const title = cleanText(raw.title, 60);
  if (!isISODate(date)) return fail("date", "날짜를 YYYY-MM-DD 형식으로 골라 주세요.");
  if (time && !isTime(time)) return fail("time", "시간은 HH:MM 형식으로 적어 주세요.");
  if (!title) return fail("title", "일정 제목을 입력해 주세요.");
  return {
    item: {
      id: cleanText(raw.id, 60) || makeId("sc"),
      date,
      time,
      type: oneOf(SCHEDULE_TYPES, raw.type),
      title,
      cohort: cleanText(raw.cohort, 20),
      owner: cleanText(raw.owner, 20),
      status: oneOf(SCHEDULE_STATUSES, raw.status),
      memo: cleanText(raw.memo, 300),
      sample: raw.sample === true,
    },
    field: "",
    error: "",
  };
}

/** http(s) 주소이거나 ./로 시작하는 내부 문서 주소만 */
export function isResourceUrl(url) {
  return url.length <= MAX_URL && /^(https?:\/\/[^\s/]\S*|\.\/\S*)$/i.test(url);
}

function buildResource(raw) {
  const fail = (field, error) => ({ item: null, field, error });
  const title = cleanText(raw.title, 80);
  const url = textOf(raw.url);
  const body = cleanText(raw.body, 2000);
  if (!title) return fail("title", "자료 제목을 입력해 주세요.");
  if (url && !isResourceUrl(url)) return fail("url", "링크는 https:// 주소이거나 ./로 시작하는 내부 문서 주소여야 해요.");
  if (!url && !body) return fail("url", "링크나 내용 중 하나는 적어 주세요.");
  return {
    item: {
      id: cleanText(raw.id, 60) || makeId("rs"),
      title,
      category: oneOf(RESOURCE_CATEGORIES, raw.category),
      url,
      body,
      cohort: cleanText(raw.cohort, 20),
      week: cleanText(raw.week, 20),
      visibility: oneOf(RESOURCE_VISIBILITY, raw.visibility),
      sample: raw.sample === true,
    },
    field: "",
    error: "",
  };
}

/* ---------- 정규화·저장 ---------- */

function normalizeMeta(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return { status: oneOf(STUDENT_STATUSES, src.status), attendance: cleanText(src.attendance, 200), memo: cleanText(src.memo, 300) };
}

export function normalizeOpsState(raw) {
  const ops = defaultOpsState();
  if (!isPlainObject(raw)) return ops;
  const collect = (items, prefix, build) => {
    const ids = new Set();
    return (Array.isArray(items) ? items : []).flatMap((source) => {
      const { item } = isPlainObject(source) ? build(source) : { item: null };
      if (!item) return [];
      if (ids.has(item.id)) item.id = makeId(prefix);
      ids.add(item.id);
      return [item];
    });
  };
  // 저장된 항목은 시간·링크 한 칸이 깨졌다고 통째로 버리지 않는다
  ops.schedule = collect(raw.schedule, "sc", (s) => buildSchedule({ ...s, time: isTime(tidyTime(s.time)) ? tidyTime(s.time) : "" }));
  ops.resources = collect(raw.resources, "rs", (r) => buildResource({ ...r, url: isResourceUrl(textOf(r.url)) ? r.url : "" }));
  ops.studentMeta = Object.fromEntries(Object.entries(isPlainObject(raw.studentMeta) ? raw.studentMeta : {})
    .map(([code, meta]) => [normalizeCodeInput(code), normalizeMeta(meta)])
    .filter(([code]) => code));
  ops.seeded = raw.seeded === true;
  ops.seq = Number.isInteger(raw.seq) && raw.seq > 0 ? raw.seq : ops.schedule.length + ops.resources.length + 1;
  return ops;
}

export function loadOpsState(storage) {
  return loadJsonState(storage, OPS_KEY, normalizeOpsState);
}

export function saveOpsState(storage, ops) {
  return saveJsonState(storage, OPS_KEY, ops);
}

/* ---------- 일정·자료 공통 추가·수정·삭제 ---------- */

function addItem(ops, table, build, input) {
  const { item, field, error } = build({ ...(isPlainObject(input) ? input : {}), id: "" });
  if (!item) return { ok: false, ops, item: null, field, error };
  return { ok: true, ops: { ...ops, [table]: [...ops[table], item], seq: ops.seq + 1 }, item, field, error };
}

function updateItem(ops, table, build, id, patch) {
  const old = ops[table].find((item) => item.id === id);
  if (!old) return { ok: false, ops, item: null, field: "", error: "고칠 항목을 찾지 못했어요. 목록을 다시 확인해 주세요." };
  const { item, field, error } = build({ ...old, ...(isPlainObject(patch) ? patch : {}), id });
  if (!item) return { ok: false, ops, item: null, field, error };
  return { ok: true, ops: { ...ops, [table]: ops[table].map((other) => (other === old ? item : other)) }, item, field, error };
}

const without = (ops, table, drop) => ({ ...ops, [table]: ops[table].filter((item) => !drop(item)) });

/* ---------- 일정 ---------- */

export const addSchedule = (ops, input) => addItem(ops, "schedule", buildSchedule, input);
export const updateSchedule = (ops, id, patch) => updateItem(ops, "schedule", buildSchedule, id, patch);
export const deleteSchedule = (ops, id) => without(ops, "schedule", (item) => item.id === id);

/** 완료면 예정으로, 예정·보류면 완료로 */
export function toggleScheduleStatus(ops, id) {
  return { ...ops, schedule: ops.schedule.map((s) => (s.id === id ? { ...s, status: s.status === "완료" ? "예정" : "완료" } : s)) };
}

/** 날짜·시간 순. 같은 날 시간이 없는 항목은 뒤로 보낸다. */
export function sortSchedule(items) {
  const key = (s) => `${s.date} ${s.time || "99:99"}`;
  return [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** 오늘부터 days일 뒤까지(양끝 포함) 완료하지 않은 일정 */
export function upcomingSchedule(ops, now = new Date(), days = 7) {
  const from = asISO(now);
  const to = addDays(from, days);
  return sortSchedule(ops.schedule.filter((s) => s.status !== "완료" && s.date >= from && s.date <= to));
}

/* ---------- 자료 ---------- */

export const addResource = (ops, input) => addItem(ops, "resources", buildResource, input);
export const updateResource = (ops, id, patch) => updateItem(ops, "resources", buildResource, id, patch);
export const deleteResource = (ops, id) => without(ops, "resources", (item) => item.id === id);

export function filterResources(ops, { category = "ALL", query = "" } = {}) {
  const word = textOf(query).toLowerCase();
  return ops.resources.filter((r) => (category === "ALL" || r.category === category)
    && [r.title, r.body, r.cohort, r.week, r.category].some((text) => text.toLowerCase().includes(word)));
}

/* ---------- 처음 한 번 넣는 예시와 참고 자료 ---------- */

const [, POEM, DRILL, FORM, LINK] = RESOURCE_CATEGORIES;
const [INTERNAL, TO_SHARE] = RESOURCE_VISIBILITY;
// 번호를 고정해 두어 여러 브라우저에서 시트로 보내도 같은 줄로 합쳐진다
const REFERENCES = [
  { id: "rs_ref_practice", title: "한솔 시낭송 연습실", category: DRILL, url: "https://hansoltalk.kr/practice/", visibility: TO_SHARE, body: "표준발음 드릴과 4-4-8 복식호흡, 타이머·녹음 낭송 연습실을 담은 웹앱입니다." },
  { id: "rs_ref_studio", title: "한솔 시낭송 스튜디오", category: LINK, url: "https://gdhan77-cell.github.io/hansol-recite-studio/", visibility: TO_SHARE, body: "낭송 영상·디카시·코칭을 만드는 스튜디오 웹앱입니다." },
  { id: "rs_ref_bookshop", title: "한솔 통합 서점", category: LINK, url: "https://gdhan77-cell.github.io/hansol-bookshop/", visibility: TO_SHARE, body: "한솔 통합 서점(책·전자책 안내)입니다." },
  { id: "rs_ref_sheets", title: "구글 시트 연동 가이드", category: FORM, url: "./docs/google-sheets-setup.md", visibility: INTERNAL, body: "강사용: 구글 시트로 대장·일정·자료를 주고받는 설정 안내서입니다." },
];
const SAMPLE_RESOURCES = [
  { title: "1주차 복식호흡 체크리스트(예시)", category: FORM, week: "1주차", visibility: INTERNAL, body: "4-4-4 복식호흡 5분 → 입 풀기 3분 → 첫 연 한 호흡으로 읽기. (예시 문구입니다.)" },
  { title: "진달래꽃 낭송 메모(예시)", category: POEM, week: "1주차", visibility: TO_SHARE, body: "김소월(1902–1934). 1956년 이전 사망으로 공개 도메인. 전문은 넣지 않고 발음 포인트만 메모하는 칸입니다. (예시)" },
];

export function seedOps(ops, now = new Date()) {
  if (ops.seeded) return ops;
  const day = (n) => addDays(asISO(now), n);
  const schedule = [
    { date: day(2), time: "19:00", type: "리허설", title: "내부 리허설 점검(예시)", status: "예정" },
    { date: day(5), time: "18:00", type: "마감", title: "1주차 피드백 정리 마감(예시)", status: "예정" },
    { date: day(-1), time: "10:00", type: "행정", title: "내부 운영 점검 회의(예시)", status: "완료" },
  ].map((s) => buildSchedule({ ...s, sample: true }).item);
  const known = new Set(ops.resources.map((r) => r.id));
  const resources = [
    ...REFERENCES.filter((r) => !known.has(r.id)).map((r) => buildResource({ ...r, week: "공통" }).item),
    ...SAMPLE_RESOURCES.map((r) => buildResource({ ...r, sample: true }).item),
  ];
  return {
    ...ops,
    schedule: [...ops.schedule, ...schedule],
    resources: [...ops.resources, ...resources],
    seeded: true,
    seq: ops.seq + schedule.length + resources.length,
  };
}

const isSample = (item) => item.sample;
const realOnly = (items) => items.filter((item) => !item.sample);
export const hasScheduleSamples = (ops) => ops.schedule.some(isSample);
export const hasResourceSamples = (ops) => ops.resources.some(isSample);
export const clearScheduleSamples = (ops) => without(ops, "schedule", isSample);
export const clearResourceSamples = (ops) => without(ops, "resources", isSample);

/* ---------- 수강생 운영 메타(키는 수강코드) ---------- */

export function getStudentMeta(ops, code) {
  const key = normalizeCodeInput(code);
  return normalizeMeta(Object.hasOwn(ops.studentMeta, key) ? ops.studentMeta[key] : null);
}

/** 목록에 없는 상태값은 무시하고 지금 상태를 지킨다. */
export function setStudentMeta(ops, code, patch = {}) {
  const key = normalizeCodeInput(code);
  if (!key) return ops;
  const old = getStudentMeta(ops, key);
  const next = normalizeMeta({ ...old, ...patch, status: STUDENT_STATUSES.includes(patch.status) ? patch.status : old.status });
  return { ...ops, studentMeta: { ...ops.studentMeta, [key]: next } };
}

export function deleteStudentMeta(ops, code) {
  const key = normalizeCodeInput(code);
  return { ...ops, studentMeta: Object.fromEntries(Object.entries(ops.studentMeta).filter(([k]) => k !== key)) };
}

/** 기수·상태·검색어를 모두 만족하는 수강생(원래 순서) */
export function filterStudentRows(students, ops, { cohort = "ALL", status = "ALL", query = "" } = {}) {
  const word = textOf(query).toLowerCase();
  // 하이픈 없이 친 전화번호도 찾는다
  const digits = /^[\d\s-]+$/.test(word) ? word.replace(/\D/g, "") : "";
  return students.filter((s) => (cohort === "ALL" || s.cohort === cohort)
    && (status === "ALL" || getStudentMeta(ops, s.code).status === status)
    && ([s.name, s.code, s.contact].some((text) => String(text ?? "").toLowerCase().includes(word))
      || (digits.length >= 4 && String(s.contact ?? "").replace(/\D/g, "").includes(digits))));
}

export function studentOpsToCsv(students, ops) {
  const rows = students.map((s) => {
    const { status, attendance, memo } = getStudentMeta(ops, s.code);
    return [s.code, s.name, s.cohort, status, attendance, memo].map((text) => guard(String(text ?? "")));
  });
  return withBom(serializeCsv([STUDENT_OPS_HEADERS, ...rows]));
}

export function parseStudentOpsCsv(text) {
  const [head = [], ...rows] = parseCsv(text);
  if (head.length !== STUDENT_OPS_HEADERS.length || head.some((h, i) => h.trim() !== STUDENT_OPS_HEADERS[i])) {
    return { ok: false, records: [], error: HEADER_ERROR };
  }
  const records = rows.filter((row) => row.some((c) => c.trim())).map((row) => {
    const [code, name, cohort, status, attendance, memo] = STUDENT_OPS_HEADERS.map((_, i) => unguard(row[i] ?? "").trim());
    return { code: normalizeCodeInput(code), name, cohort, status, attendance, memo };
  });
  return { ok: true, records, error: "" };
}

/** 대장에 있는 수강코드만 합친다. */
export function mergeStudentOps(ops, students, records) {
  const codes = new Set(students.map((s) => s.code));
  const known = records.filter((r) => codes.has(r.code));
  return {
    ops: known.reduce((acc, { code, status, attendance, memo }) => setStudentMeta(acc, code, { status, attendance, memo }), ops),
    count: known.length,
    skipped: records.length - known.length,
  };
}

/* ---------- 요약(예시는 세지 않는다) ---------- */

export function summarizeOps(adminState, ops, now = new Date()) {
  const schedule = realOnly(ops.schedule);
  const resources = realOnly(ops.resources);
  const count = (items, key, value) => items.filter((item) => item[key] === value).length;
  return {
    totalStudents: adminState.students.length,
    activeStudents: adminState.students.filter((s) => getStudentMeta(ops, s.code).status === "진행").length,
    pendingReview: adminState.submissions.filter((s) => [STATUS.submitted, STATUS.reviewing].includes(s.status)).length,
    weekSchedule: schedule.filter((s) => inThisWeek(s.date, now)).length,
    scheduleSummary: {
      total: schedule.length,
      scheduled: count(schedule, "status", "예정"),
      done: count(schedule, "status", "완료"),
      held: count(schedule, "status", "보류"),
      samples: ops.schedule.length - schedule.length,
    },
    resourceSummary: {
      total: resources.length,
      internal: count(resources, "visibility", INTERNAL),
      toShare: count(resources, "visibility", TO_SHARE),
      samples: ops.resources.length - resources.length,
    },
  };
}

/* ---------- CSV·시트(예시는 내보내지 않는다) ---------- */

export const scheduleToCsv = (ops) => tableToCsv("schedule", realOnly(ops.schedule));
export const resourcesToCsv = (ops) => tableToCsv("resources", realOnly(ops.resources));

export function toOpsSyncPayload(ops) {
  const strip = ({ sample, ...record }) => record;
  return { schedule: realOnly(ops.schedule).map(strip), resources: realOnly(ops.resources).map(strip) };
}

/** 밖에서 온 표를 운영 보드 형식으로 고친다. 읽을 수 없는 줄은 skipped로 센다. */
export function normalizePulledOps(data) {
  const src = isPlainObject(data) ? data : {};
  const result = { schedule: [], resources: [], count: 0, skipped: 0 };
  const readers = {
    schedule: (raw) => buildSchedule({ ...raw, time: tidyTime(raw.time), type: textOf(raw.type), status: textOf(raw.status), sample: false }),
    // 시트의 week는 숫자 열 이름이라 자료의 주차 글은 weekTag로 온다
    resources: (raw) => buildResource({ ...raw, week: raw.week ?? raw.weekTag, category: textOf(raw.category), visibility: textOf(raw.visibility), sample: false }),
  };
  for (const [table, reader] of Object.entries(readers)) {
    for (const raw of Array.isArray(src[table]) ? src[table] : []) {
      const { item } = isPlainObject(raw) ? reader(raw) : { item: null };
      if (item) result[table].push(item);
      else result.skipped += 1;
    }
    result.count += result[table].length;
  }
  return result;
}

/** 번호가 같으면 새 값으로, 없으면 추가, 운영 보드에만 있는 항목은 유지 */
export function mergePulledOpsState(ops, data) {
  const pulled = normalizePulledOps(data);
  const upsert = (items, incoming) => [...new Map([...items, ...incoming].map((item) => [item.id, item])).values()];
  return { ...ops, schedule: upsert(ops.schedule, pulled.schedule), resources: upsert(ops.resources, pulled.resources) };
}

/* ---------- 백업 ---------- */

export function exportOpsBackup(ops) {
  const { schedule, resources, studentMeta, seeded, seq } = ops;
  return { app: APP_ID, v: 1, kind: "ops-backup", exportedAt: new Date().toISOString(), ops: { v: 1, schedule, resources, studentMeta, seeded, seq } };
}

export function parseOpsBackup(text) {
  const ops = readBackup(text, "ops-backup", "ops");
  if (!ops) return { ok: false, ops: null, error: OPS_BACKUP_ERROR };
  return { ok: true, ops: normalizeOpsState(ops), error: "" };
}
