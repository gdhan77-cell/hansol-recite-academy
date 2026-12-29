// index.html 진입점: 테마·랜딩·신청 도우미·수강코드 게이트·학생 포털·백업·PWA 등록.
import { CURRICULUM, LINKS, MAX_WEEK, getWeek } from "./data/curriculum.js";
import { DEMO_CODE, validateCode } from "./core/codes.js";
import { recordToCsvLine, tableToCsv } from "./core/csv.js";
import {
  SCORE_LABELS, decodeFeedback, formatScores, isForeignFeedback, mergeFeedback, overallAverage, scoreAverage,
} from "./core/feedback.js";
import { compactDate, smsBytes } from "./core/format.js";
import { markWeekAnswered, myFeedback, mySubmissions, nextTask, weekPercent } from "./core/progress.js";
import { buildSubmissionMessage } from "./core/sms.js";
import {
  STUDENT_KEY, countDone, createProfile, emptyProfile, exportStudentBackup,
  loadStudentState, mergeStudentState, parseStudentBackup, saveStudentState,
} from "./core/storage.js";
import { SELF_LABELS, createSubmission, describeSubmission, encodeSubmissionShort } from "./core/submission.js";
import {
  $, bindCopyNumber, bindSmsLink, bindTextFile, copyWithState, downloadFile, el,
  initTabs, initTheme, list, safeStorage, setState, showInputError,
} from "./dom.js";

let state = loadStudentState(safeStorage);
let beforeImport = null;
let currentWeek = 1;  // 커리큘럼 화면에서 고른 주차
let draft = null;     // 지금 폼으로 만든 제출(문안·저장이 같은 번호를 쓰도록 보관)
let openView = null;

function commit(next) {
  state = next;
  const ok = saveStudentState(safeStorage, state);
  $("storageWarn").textContent = ok ? "" : "이 브라우저에 저장하지 못했어요. 화면을 닫기 전에 ‘내 기록 내보내기’로 보관해 주세요.";
  return ok;
}

const isUnlocked = () => Boolean(state.profile.code);
const poemLine = (p) => el("li", {}, el("strong", { text: `「${p.title}」` }), ` — ${p.poet}(${p.years}), ${p.note}`);

/* ---------- 랜딩 ---------- */

function renderLanding() {
  const { sample } = CURRICULUM[0];
  $("sampleTitle").textContent = sample.title;
  $("sampleBody").textContent = sample.body;
  $("sampleTip").textContent = sample.tip;
  $("demoCodeText").textContent = DEMO_CODE;

  $("weekCards").replaceChildren(
    ...CURRICULUM.map((w) =>
      el("article", { class: "card week-card", "data-week": w.week },
        el("span", { class: "badge", text: `${w.week}주차` }),
        el("h3", { text: w.title }),
        el("p", { class: "subtitle", text: w.subtitle }),
        el("p", { text: w.summary }),
        el("h4", { text: "학습 목표" }), list(w.goals),
        el("h4", { text: "연습 드릴" }), list(w.drills),
        el("h4", { text: "추천 시" }), list(w.poems.map(poemLine)),
        el("h4", { text: "자기점검" }), list(w.rubric, "check-list"),
      ),
    ),
  );
}

/* ---------- 게이트 ---------- */

function goToPortal() {
  $("portal").scrollIntoView({ behavior: "smooth", block: "start" });
  $("portalGreeting").focus({ preventScroll: true });
}

function unlock(checked, name) {
  commit({ ...state, profile: createProfile(checked, name) });
  setState($("gateState"), state.profile.demo ? "체험 모드로 열었어요. 아래에서 둘러보세요." : "수강코드를 확인했어요. 아래 포털에서 시작해 주세요.", "ok");
  $("codeInput").removeAttribute("aria-invalid");
  openView("view-dashboard");
  renderPortal();
  goToPortal();
}

function startDemo() {
  // 이미 수강 중인 분이 체험 버튼을 눌러 수강코드를 잃지 않게 한다
  if (isUnlocked() && !state.profile.demo) {
    setState($("gateState"), "이미 내 수강코드로 이용 중이에요. 체험하려면 포털의 [수강코드 변경]을 먼저 눌러 주세요.", "ok");
    goToPortal();
    return;
  }
  unlock(validateCode(DEMO_CODE), "");
}

function initGate() {
  $("gateForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const checked = validateCode($("codeInput").value);
    if (checked.ok) unlock(checked, $("studentName").value);
    else showInputError($("gateState"), $("codeInput"), checked.reason);
  });
  $("demoBtn").addEventListener("click", startDemo);
  $("demoBtnSample").addEventListener("click", startDemo);
  $("logoutBtn").addEventListener("click", () => {
    commit({ ...state, profile: emptyProfile() });
    $("codeInput").value = "";
    $("studentName").value = "";
    renderPortal();
    setState($("gateState"), "포털을 닫았어요. 진도와 메모는 이 브라우저에 남아 있습니다.");
    $("gate").scrollIntoView({ behavior: "smooth", block: "start" });
    $("codeInput").focus({ preventScroll: true });
  });
}

/* ---------- 포털: 화면 전환 ---------- */

function showView(name) {
  openView(`view-${name}`);
  $("portalTabs").scrollIntoView({ behavior: "smooth", block: "start" });
  $(`viewBtn-${name}`).focus({ preventScroll: true });
}

function showWeek(week) {
  currentWeek = week;
  renderDetail();
  showView("curriculum");
}

function initViews() {
  openView = initTabs(["dashboard", "curriculum", "assignment", "feedback", "backup"].map((v) => [`viewBtn-${v}`, `view-${v}`]));
  $("quickAssign").addEventListener("click", (e) => {
    e.preventDefault();
    showView("assignment");
  });
  for (const { week } of CURRICULUM) {
    $(`curWeek-${week}`).addEventListener("click", () => {
      currentWeek = week;
      renderDetail();
    });
  }
}

const button = (text, className, onClick, props = {}) => {
  const node = el("button", { type: "button", class: `btn ${className}`, text, ...props });
  node.addEventListener("click", onClick);
  return node;
};

/* ---------- 포털: 대시보드 ---------- */

function buildModules() {
  $("modules").replaceChildren(
    ...CURRICULUM.map((w) =>
      el("article", { class: "card module-card", id: `week-${w.week}`, "data-week": w.week },
        el("div", { class: "module-head" },
          el("span", { class: "badge", text: `${w.week}주차` }),
          el("h3", { class: "module-title", text: w.title }),
          el("span", { class: "module-done", id: `done-mark-${w.week}`, text: "완료", hidden: true })),
        el("p", { class: "subtitle", text: w.subtitle }),
        el("p", { text: w.summary }),
        el("div", { class: "btn-row" },
          button("자세히 보기", "btn-line btn-small", () => showWeek(w.week), { "aria-label": `${w.week}주차 자세히 보기` })))),
  );
}

/** 숫자와 글자만 고친다. 입력 중인 칸은 건드리지 않는다. */
function renderProgress() {
  const done = countDone(state);
  $("progressbar").setAttribute("aria-valuenow", String(done));
  $("progressFill").style.width = `${(done / MAX_WEEK) * 100}%`;
  $("progressText").textContent = `${MAX_WEEK}주 중 ${done}주 완료`;
  $("statDone").textContent = `${done}/${MAX_WEEK}`;
  $("statSubs").textContent = `${mySubmissions(state).length}건`;
  $("statFeedback").textContent = `${myFeedback(state).length}건`;
  $("nextTaskText").textContent = nextTask(state);
  for (const { week } of CURRICULUM) $(`done-mark-${week}`).hidden = !state.progress.done[week];

  const percent = weekPercent(state, currentWeek);
  $(`curProgress-${currentWeek}`).textContent = `이 주차 진행률 ${percent}%`;
  $("curProgressFill").style.width = `${percent}%`;
}

/* ---------- 포털: 커리큘럼 상세 ---------- */

function renderDetail() {
  const w = getWeek(currentWeek);
  const id = w.week;
  for (const { week } of CURRICULUM) {
    $(`curWeek-${week}`).setAttribute("aria-pressed", String(week === id));
    $(`curWeek-${week}`).classList.toggle("is-active", week === id);
  }

  const rubric = w.rubric.map((text, index) => {
    const input = el("input", { type: "checkbox", class: "rubric-check", "data-week": id, "data-index": index, checked: state.progress.rubric[id][index] });
    input.addEventListener("change", () => {
      const checks = state.progress.rubric[id].map((value, i) => (i === index ? input.checked : value));
      commit(mergeStudentState(state, { progress: { rubric: { [id]: checks } } }));
      renderProgress();
      if (Number($("subWeek").value) === id && !draft) renderSubChecks();
    });
    return el("label", { class: "check-row" }, input, el("span", { text }));
  });
  const done = el("input", { type: "checkbox", class: "week-done", id: `done-week-${id}`, checked: state.progress.done[id] });
  done.addEventListener("change", () => {
    commit(mergeStudentState(state, { progress: { done: { [id]: done.checked } } }));
    renderProgress();
  });
  const memo = el("textarea", { id: `memo-week-${id}`, class: "week-memo", rows: 3, value: state.progress.memo[id], placeholder: "이번 주 연습 기록·느낀 점을 적어 두세요." });
  memo.addEventListener("input", () => commit(mergeStudentState(state, { progress: { memo: { [id]: memo.value } } })));
  const external = (text, href) => el("a", { class: "btn btn-line", href, target: "_blank", rel: "noopener", text });

  $("curDetail").replaceChildren(
    el("div", { class: "module-head" },
      el("span", { class: "badge", text: `${id}주차` }),
      el("h3", { text: w.title })),
    el("p", { class: "subtitle", text: w.subtitle }),
    el("p", { class: "hint", text: `강의 ${w.lessonCount}개 · ${w.duration}` }),
    el("p", { text: w.summary }),
    el("div", { class: "progress progress-week", "aria-hidden": "true" }, el("span", { id: "curProgressFill" })),
    el("p", { class: "progress-label", id: `curProgress-${id}`, role: "status" }),
    el("h4", { text: "차시별 강의 안내" }),
    el("ol", { class: "lesson-list" }, ...w.steps.map((step) => el("li", { class: "lesson-card" }, el("h5", { text: step.title }), el("p", { text: step.body })))),
    el("div", { class: "grid-2" },
      el("div", {}, el("h4", { text: "학습 목표" }), list(w.goals)),
      el("div", {}, el("h4", { text: "연습 드릴" }), list(w.drills))),
    el("h4", { text: "추천 시" }), list(w.poems.map(poemLine)),
    el("h4", { text: "자기점검" }), ...rubric,
    el("label", { class: "check-row done-row" }, done, el("span", { text: "이 주차 학습을 마쳤어요" })),
    el("div", { class: "field" }, el("label", { for: `memo-week-${id}`, text: "연습 메모" }), memo),
    el("div", { class: "btn-row" },
      external("연습실 열기", LINKS.practice),
      external("영상 스튜디오 열기", LINKS.studio),
      button("이 주차 과제 내기", "btn-main", () => {
        if ($("subWeek").value !== String(id)) {
          $("subWeek").value = String(id);
          clearDraft();
          renderSubChecks();
        }
        showView("assignment");
      })),
    el("h4", { text: "강사 피드백" }),
    el("div", { id: `week-feedback-${id}` }),
  );
  renderWeekFeedback();
  renderProgress();
}

function feedbackMeta(fb) {
  return el("p", { class: "feedback-meta" }, `${fb.at} · ${fb.mentor || "담당"} 선생님 `,
    state.profile.demo ? el("span", { class: "badge", text: "체험용" }) : null);
}

function renderWeekFeedback() {
  const cards = myFeedback(state).filter((fb) => fb.week === currentWeek).map((fb) =>
    el("article", { class: "feedback-card" }, feedbackMeta(fb),
      el("p", { class: "feedback-scores", text: formatScores(fb.scores) }),
      el("p", { class: "feedback-comment", text: fb.comment })));
  $(`week-feedback-${currentWeek}`).replaceChildren(...(cards.length ? cards : [
    el("p", { class: "empty", text: "아직 등록된 피드백이 없어요. 강사에게 받은 피드백 코드를 아래 ‘강사 피드백 받기’에 붙여넣어 주세요." }),
    button("강사 피드백 받기", "btn-line btn-small", () => showView("feedback")),
  ]));
}

/* ---------- 포털: 내 피드백 ---------- */

function scoreTable(scores) {
  return el("table", { class: "score-table" },
    el("caption", { class: "sr-only", text: "다섯 가지 기준 점수" }),
    el("tbody", {}, ...Object.entries(SCORE_LABELS).map(([key, label]) =>
      el("tr", {}, el("th", { scope: "row", text: label }), el("td", { text: `${scores[key]}점` }),
        el("td", { "aria-hidden": "true" },
          el("span", { class: "score-bar" }, ...[1, 2, 3, 4, 5].map((n) => el("i", { class: n <= scores[key] ? "is-on" : "" }))))))));
}

function renderFeedback() {
  // 다른 수강코드로 받은 피드백은 지우지 않되 지금 화면에는 보이지 않게 한다
  const mine = myFeedback(state);
  $("feedbackSummary").textContent = mine.length
    ? `받은 피드백 ${mine.length}건 · 평균 ${overallAverage(mine)}점`
    : "아직 받은 피드백이 없어요.";
  $("feedbackCards").replaceChildren(...mine.map((fb) =>
    el("article", { class: "feedback-card" },
      el("h3", { text: `${fb.week}주차 — ${getWeek(fb.week).title}` }),
      feedbackMeta(fb),
      scoreTable(fb.scores),
      el("p", { class: "feedback-scores", text: `평균 ${scoreAverage(fb.scores)}점` }),
      el("p", { class: "feedback-comment", text: fb.comment }),
      el("div", { class: "btn-row" },
        button("이 주차로 이동", "btn-line btn-small", () => showWeek(fb.week), { "aria-label": `${fb.week}주차로 이동` })))));
  renderWeekFeedback();
}

/* ---------- 포털: 과제 ---------- */

function renderSubmissions() {
  const items = mySubmissions(state).reverse();
  $("subHistory").replaceChildren(
    ...(items.length
      ? items.map((item) => {
          const label = describeSubmission(item);
          return el("div", { class: "history-row" },
            el("div", { class: "history-text" },
              el("p", {}, `${item.week}주차 · ${item.poem} · ${item.date} · `, el("span", { class: "status-badge", "data-status": item.status, text: item.status })),
              item.url ? el("a", { class: "text-link", href: item.url, target: "_blank", rel: "noopener", text: "제출한 링크 열기" }) : null),
            el("div", { class: "row-actions" },
              button("제출 코드 복사", "btn-line btn-small", () =>
                copyWithState(encodeSubmissionShort(withProfile(item)), $("historyState"), `${item.week}주차 제출 코드를 복사했어요.`, "복사하지 못했어요. 위에서 문안을 다시 만들어 주세요."),
              { "aria-label": `${label} 제출 코드 복사` }),
              button("삭제", "btn-line btn-small", () => {
                if (!window.confirm(`‘${label}’ 기록을 지울까요?`)) return;
                commit({ ...state, submissions: state.submissions.filter((s) => s.id !== item.id) });
                renderSubmissions();
                renderProgress();
                setState($("historyState"), "제출 기록을 지웠어요.");
              }, { "aria-label": `${label} 삭제` })));
        })
      : [el("p", { class: "empty", text: "아직 제출한 과제가 없어요." })]),
  );
  $("exportSubCsvBtn").hidden = !items.length;
}

/** 1단계에서 저장한 기록에는 이름과 코드가 없어 지금 프로필로 채운다. */
function withProfile(item) {
  return { ...item, code: item.code || state.profile.code, name: item.name || state.profile.name };
}

function clearDraft() {
  draft = null;
  $("subOut").value = "";
  $("subCodeOut").value = "";
  setState($("subState"), "");
}

/** 고른 주차의 자기점검 문장. 커리큘럼 화면에서 체크한 것은 미리 골라 둔다. */
function renderSubChecks() {
  const week = Number($("subWeek").value);
  $("subChecks").replaceChildren(...getWeek(week).rubric.map((text, i) =>
    el("label", { class: "check-row" },
      el("input", { type: "checkbox", class: "sub-check", value: text, checked: state.progress.rubric[week][i] }),
      el("span", { text }))));
}

function initAssignment() {
  $("subWeek").replaceChildren(...CURRICULUM.map((w) => el("option", { value: String(w.week), text: `${w.week}주차 — ${w.title}` })));
  $("subSelf").replaceChildren(...[1, 2, 3, 4, 5].map((n) => el("option", { value: String(n), text: `${n}점 (${SELF_LABELS[n]})` })));
  $("subSelf").value = "3";
  const inputs = { week: $("subWeek"), poem: $("subPoem"), url: $("subUrl"), note: $("subNote"), self: $("subSelf") };

  /** 폼을 검사해 제출 한 건과 문안을 만든다. 폼을 고치기 전까지는 같은 것을 돌려준다. */
  const prepare = () => {
    if (draft) return draft;
    const made = createSubmission({
      ...Object.fromEntries(Object.entries(inputs).map(([k, node]) => [k, node.value])),
      code: state.profile.code,
      name: state.profile.name,
      selfChecks: [...document.querySelectorAll(".sub-check:checked")].map((node) => node.value),
    });
    if (!made.ok) {
      showInputError($("subState"), inputs[made.field], made.error);
      return null;
    }
    draft = { sub: made.submission, message: buildSubmissionMessage(made.submission) };
    $("subOut").value = draft.message;
    $("subCodeOut").value = encodeSubmissionShort(made.submission);
    return draft;
  };
  const longNote = () => (smsBytes(draft.message) > 2000 ? " 문안이 길어 문자로는 잘릴 수 있으니 카카오톡으로 보내 주세요." : "");

  // 입력을 고치면 예전 문안을 비워 잘못 보내지 않게 한다
  $("subForm").addEventListener("input", (e) => {
    if (e.target.readOnly) return;
    clearDraft();
    if (e.target === inputs.week) renderSubChecks();
  });
  $("subForm").addEventListener("submit", (e) => e.preventDefault());
  $("makeSubBtn").addEventListener("click", () => {
    if (prepare()) setState($("subState"), `제출 문안을 만들었어요. 문자나 카카오톡으로 보내 주세요.${longNote()}`, "ok");
  });
  const bindCopy = (id, pick, okMessage) => $(id).addEventListener("click", () => {
    if (prepare()) copyWithState(pick(draft), $("subState"), okMessage, "복사하지 못했어요. 위 문안을 길게 눌러 직접 복사해 주세요.");
  });
  bindCopy("copySubBtn", (d) => d.message, "문안을 복사했어요. 문자나 카카오톡 대화방에 붙여넣어 주세요.");
  bindCopy("copySubCodeBtn", (d) => encodeSubmissionShort(d.sub), "제출 코드를 복사했어요. 강사에게 보내 주세요.");
  bindCopy("copySubRowBtn", (d) => recordToCsvLine("submissions", d.sub), "시트용 한 줄을 복사했어요. submissions.csv의 맨 아래 줄에 붙여넣어 주세요.");
  bindSmsLink($("smsSubBtn"), $("subState"), () => prepare() && { message: draft.message });

  $("saveSubBtn").addEventListener("click", () => {
    if (!prepare()) return;
    const { sub } = draft;
    // 같은 내용을 두 번 눌러도 한 건만 남는다
    const saved = state.submissions.some((s) => s.id === sub.id);
    const ok = saved || commit({ ...state, submissions: [...state.submissions, sub] });
    renderSubmissions();
    renderProgress();
    setState($("subState"),
      ok ? "제출 기록에 저장했어요. 강사에게는 문자나 카카오톡으로 따로 보내 주세요." : "이 브라우저에 저장하지 못했어요.",
      ok ? "ok" : "warn");
  });
  $("exportSubCsvBtn").addEventListener("click", () => {
    downloadFile("submissions.csv", tableToCsv("submissions", mySubmissions(state).map(withProfile)), "text/csv;charset=utf-8");
    setState($("historyState"), "제출 기록 CSV를 내려받았어요.", "ok");
  });
  bindCopyNumber($("copySubNum"), $("subNumState"));
}

function renderPortal() {
  const open = isUnlocked();
  $("portal").hidden = !open;
  $("heroPortalBtn").hidden = !open;
  if (!open) return;
  const { profile } = state;
  $("portalGreeting").textContent = profile.demo ? "체험 수강생 님 (체험 모드)" : `${profile.name} 님, 안녕하세요`;
  $("portalCohort").textContent = `${profile.cohort} · 4주 과정`;
  clearDraft();
  renderSubChecks();
  renderDetail();
  renderFeedback();
  renderSubmissions();
}

/* ---------- 피드백·백업 ---------- */

function initFeedback() {
  $("importFeedbackBtn").addEventListener("click", () => {
    const input = $("feedbackInput");
    const decoded = decodeFeedback(input.value);
    if (!decoded.ok) return showInputError($("feedbackState"), input, decoded.error);
    if (isForeignFeedback(state.profile, decoded.feedback)) {
      return showInputError($("feedbackState"), input, "이 피드백은 다른 수강코드용이에요. 내 코드를 확인해 주세요.");
    }
    const { feedback } = decoded;
    commit({ ...state, feedback: mergeFeedback(state.feedback, feedback), submissions: markWeekAnswered(state, feedback.week) });
    input.value = "";
    input.removeAttribute("aria-invalid");
    renderFeedback();
    renderSubmissions();
    renderProgress();
    setState($("feedbackState"), `${feedback.week}주차 피드백을 불러왔어요.${state.profile.demo ? " (체험용)" : ""}`, "ok");
  });
}

function initBackup() {
  $("exportBackupBtn").addEventListener("click", () => {
    downloadFile(`hansol-academy-backup-${compactDate()}.json`, JSON.stringify(exportStudentBackup(state), null, 2), "application/json");
    setState($("backupState"), "내 기록 파일을 내려받았어요. 잘 보관해 주세요.", "ok");
  });
  const afterChange = (message) => {
    renderPortal();
    setState(isUnlocked() ? $("backupState") : $("gateState"), message, "ok");
    if (!isUnlocked()) $("gate").scrollIntoView({ behavior: "smooth", block: "start" });
  };
  bindTextFile($("importBackupFile"), (text) => {
    const parsed = parseStudentBackup(text);
    if (!parsed.ok) return setState($("backupState"), parsed.error, "warn");
    beforeImport = state;
    commit(parsed.student);
    $("undoImportBtn").hidden = false;
    afterChange("백업을 불러왔어요.");
  });
  $("undoImportBtn").addEventListener("click", () => {
    if (!beforeImport) return;
    commit(beforeImport);
    beforeImport = null;
    $("undoImportBtn").hidden = true;
    afterChange("가져오기 전 기록으로 되돌렸어요.");
  });
}

/* ---------- 시작 ---------- */

initTheme($("themeToggle"));
renderLanding();
initGate();
initViews();
buildModules();
initAssignment();
initFeedback();
initBackup();
renderPortal();

// 다른 탭에서 기록이 바뀌면 이 탭도 최신 내용으로 맞춘다
window.addEventListener("storage", (e) => {
  if (e.key !== STUDENT_KEY && e.key !== null) return;
  state = loadStudentState(safeStorage);
  // 쓰던 과제 글과 메모가 지워지지 않도록 필요한 곳만 새로 그린다
  if ($("portal").hidden === isUnlocked()) renderPortal();
  else if (isUnlocked() && !document.activeElement.classList.contains("week-memo")) {
    renderDetail();
    renderFeedback();
    renderSubmissions();
  }
});

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
