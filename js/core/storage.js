// 학생 상태: 기본값·정규화·병합·손상 처리·백업. DOM과 window를 쓰지 않는다.
import { DEMO_CODE, validateCode } from "./codes.js";
import { buildFeedback, mergeFeedback } from "./feedback.js";
import { createSubmission } from "./submission.js";
import { cleanText, isPlainObject } from "./format.js";
import { getWeek, MAX_WEEK } from "../data/curriculum.js";

export const STUDENT_KEY = "hansol_academy_v1";
export const APP_ID = "hansol-recite-academy";
export const BACKUP_ERROR = "한솔 시낭송 아카데미 백업 파일이 아니에요. 내보낸 JSON 파일을 그대로 올려 주세요.";

const WEEKS = Array.from({ length: MAX_WEEK }, (_, i) => String(i + 1));

export function emptyProfile() {
  return { code: "", name: "", cohort: "", demo: false, unlockedAt: "" };
}

export function defaultStudentState() {
  return {
    v: 1,
    profile: emptyProfile(),
    progress: {
      done: Object.fromEntries(WEEKS.map((w) => [w, false])),
      memo: Object.fromEntries(WEEKS.map((w) => [w, ""])),
      rubric: Object.fromEntries(WEEKS.map((w) => [w, getWeek(w).rubric.map(() => false)])),
    },
    submissions: [],
    feedback: [],
  };
}

/** 검증된 코드와 성함으로 프로필을 만든다. 체험용 코드는 항상 체험 모드. */
export function createProfile(checked, name, now = new Date()) {
  const demo = checked.code === DEMO_CODE;
  return {
    code: checked.code,
    name: demo ? "체험 수강생" : cleanText(name, 20) || "수강생",
    cohort: demo ? "체험반" : checked.cohort,
    demo,
    unlockedAt: now.toISOString(),
  };
}

function normalizeProfile(raw) {
  if (!isPlainObject(raw)) return emptyProfile();
  const checked = validateCode(typeof raw.code === "string" ? raw.code : "");
  if (!checked.ok) return emptyProfile();
  return { ...createProfile(checked, raw.name), unlockedAt: cleanText(raw.unlockedAt, 40) };
}

export function normalizeStudentState(raw) {
  const state = defaultStudentState();
  if (!isPlainObject(raw)) return state;
  state.profile = normalizeProfile(raw.profile);

  const progress = isPlainObject(raw.progress) ? raw.progress : {};
  const done = isPlainObject(progress.done) ? progress.done : {};
  const memo = isPlainObject(progress.memo) ? progress.memo : {};
  const rubric = isPlainObject(progress.rubric) ? progress.rubric : {};
  for (const w of WEEKS) {
    state.progress.done[w] = done[w] === true;
    state.progress.memo[w] = typeof memo[w] === "string" ? memo[w] : "";
    const checks = Array.isArray(rubric[w]) ? rubric[w] : [];
    state.progress.rubric[w] = state.progress.rubric[w].map((_, i) => checks[i] === true);
  }

  if (Array.isArray(raw.submissions)) {
    const seen = new Set();
    for (const item of raw.submissions) {
      const made = createSubmission(item);
      if (!made.ok || seen.has(made.submission.id)) continue;
      seen.add(made.submission.id);
      state.submissions.push(made.submission);
    }
  }
  if (Array.isArray(raw.feedback)) {
    for (const item of raw.feedback) {
      const built = buildFeedback(item);
      if (built.ok) state.feedback = mergeFeedback(state.feedback, built.feedback);
    }
  }
  return state;
}

/** 일부 필드만 바꾼 새 상태를 만든다(원본 불변, 결과는 항상 정규화). */
export function mergeStudentState(state, patch) {
  const p = isPlainObject(patch) ? patch : {};
  return normalizeStudentState({
    ...state,
    ...p,
    profile: { ...state.profile, ...(p.profile || {}) },
    progress: {
      done: { ...state.progress.done, ...(p.progress?.done || {}) },
      memo: { ...state.progress.memo, ...(p.progress?.memo || {}) },
      rubric: { ...state.progress.rubric, ...(p.progress?.rubric || {}) },
    },
  });
}

export function countDone(state) {
  return WEEKS.filter((w) => state.progress.done[w]).length;
}

/** 공통 불러오기: 깨진 원문은 `<key>.broken`에 보관하고 기본값으로 복구한다. */
export function loadJsonState(storage, key, normalize) {
  let text = null;
  try {
    text = storage.getItem(key);
  } catch {
    return normalize(null);
  }
  if (text === null || text === undefined) return normalize(null);
  try {
    const raw = JSON.parse(text);
    if (isPlainObject(raw)) return normalize(raw);
  } catch {
    // 아래에서 원문을 보관한다
  }
  try {
    storage.setItem(`${key}.broken`, text);
  } catch {
    // 보관할 공간이 없어도 화면은 떠야 한다
  }
  return normalize(null);
}

export function saveJsonState(storage, key, state) {
  try {
    storage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadStudentState(storage) {
  return loadJsonState(storage, STUDENT_KEY, normalizeStudentState);
}

export function saveStudentState(storage, state) {
  return saveJsonState(storage, STUDENT_KEY, state);
}

/** 공통 백업 판독: 앱·종류가 맞고 본문이 객체일 때만 돌려준다. */
export function readBackup(text, kind, field) {
  try {
    const raw = JSON.parse(String(text ?? "").replace(/^\uFEFF/, ""));
    if (isPlainObject(raw) && raw.app === APP_ID && raw.kind === kind && isPlainObject(raw[field])) return raw[field];
  } catch {
    // 아래에서 null
  }
  return null;
}

export function exportStudentBackup(state) {
  const { profile, progress, submissions, feedback } = state;
  return {
    app: APP_ID,
    v: 1,
    kind: "student-backup",
    exportedAt: new Date().toISOString(),
    student: { profile, progress, submissions, feedback },
  };
}

export function parseStudentBackup(text) {
  const student = readBackup(text, "student-backup", "student");
  if (!student) return { ok: false, student: null, error: BACKUP_ERROR };
  return { ok: true, student: normalizeStudentState(student), error: "" };
}
