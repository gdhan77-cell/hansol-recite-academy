// index.html 진입점: 테마·랜딩·신청 도우미·수강코드 게이트·학생 포털·백업·PWA 등록.
import { CONTACT, CURRICULUM, MAX_WEEK, getWeek } from "./data/curriculum.js";
import { DEMO_CODE, validateCode } from "./core/codes.js";
import { decodeFeedback, formatScores, isForeignFeedback, mergeFeedback, sortFeedback } from "./core/feedback.js";
import { compactDate } from "./core/format.js";
import { buildApplyMessage, buildSubmissionMessage } from "./core/sms.js";
import {
  STUDENT_KEY, countDone, createProfile, emptyProfile, exportStudentBackup,
  loadStudentState, mergeStudentState, parseStudentBackup, saveStudentState,
} from "./core/storage.js";
import { SELF_LABELS, createSubmission, describeSubmission } from "./core/submission.js";
import {
  $, bindCopyNumber, bindSmsLink, bindTextFile, copyWithState, downloadFile, el,
  initTheme, list, safeStorage, setState, showInputError,
} from "./dom.js";

let state = loadStudentState(safeStorage);
let beforeImport = null;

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

function initApply() {
  const name = $("applyName");
  const contact = $("applyContact");
  const message = () => buildApplyMessage({ name: name.value, contact: contact.value });
  const refresh = () => { $("applyMsg").value = message(); };
  const hasName = () => {
    if (name.value.trim()) return true;
    showInputError($("applyState"), name, "먼저 위의 ‘신청자명’을 입력해 주세요.");
    return false;
  };

  for (const input of [name, contact]) {
    input.addEventListener("input", () => {
      refresh();
      setState($("applyState"), "");
    });
  }
  refresh();
  $("applyForm").addEventListener("submit", (e) => e.preventDefault());
  $("copyAcct").addEventListener("click", () =>
    copyWithState(CONTACT.accountDigits, $("acctState"),
      "계좌번호를 복사했어요. 카카오뱅크 앱에 붙여넣어 주세요.",
      `복사하지 못했어요. 계좌번호 ${CONTACT.accountDigits}을(를) 직접 적어 주세요.`));
  $("copyApplyMsg").addEventListener("click", () => {
    if (!hasName()) return;
    refresh();
    copyWithState(message(), $("applyState"),
      "문안을 복사했어요. 문자나 카카오톡 대화방에 붙여넣어 주세요.",
      "복사하지 못했어요. 위 문안을 길게 눌러 직접 복사해 주세요.");
  });
  bindSmsLink($("smsApply"), $("applyState"), () => {
    if (!hasName()) return null;
    refresh();
    return { message: message() };
  });
  bindCopyNumber($("copyNum"), $("numState"));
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

/* ---------- 포털 ---------- */

function buildModules() {
  $("modules").replaceChildren(
    ...CURRICULUM.map((w) => {
      const id = w.week;
      return el("article", { class: "card module-card", id: `week-${id}`, "data-week": id },
        el("details", { open: id === 1 },
          el("summary", {},
            el("span", { class: "badge", text: `${id}주차` }),
            el("span", { class: "module-title", text: w.title }),
            el("span", { class: "module-done", id: `done-mark-${id}`, text: "완료", hidden: true })),
          el("div", { class: "module-body" },
            el("p", { class: "subtitle", text: w.subtitle }),
            el("p", { text: w.summary }),
            el("h4", { text: "학습 목표" }), list(w.goals),
            el("h4", { text: "연습 드릴" }), list(w.drills),
            el("h4", { text: "추천 시" }), list(w.poems.map(poemLine)),
            el("h4", { text: "자기점검" }),
            el("p", { class: "hint", text: "스스로 확인하는 용도라 새로고침하면 지워집니다." }),
            ...w.rubric.map((text) =>
              el("label", { class: "check-row" }, el("input", { type: "checkbox", class: "rubric-check" }), el("span", { text }))),
            el("label", { class: "check-row done-row" },
              el("input", { type: "checkbox", class: "week-done", id: `done-week-${id}` }),
              el("span", { text: "이 주차 학습을 마쳤어요" })),
            el("div", { class: "field" },
              el("label", { for: `memo-week-${id}`, text: "연습 메모" }),
              el("textarea", { id: `memo-week-${id}`, class: "week-memo", rows: 3, placeholder: "이번 주 연습 기록·느낀 점을 적어 두세요." })),
            el("h4", { text: "강사 피드백" }),
            el("div", { id: `week-feedback-${id}` }))));
    }),
  );

  for (const { week } of CURRICULUM) {
    $(`done-week-${week}`).addEventListener("change", (e) => {
      commit(mergeStudentState(state, { progress: { done: { [week]: e.target.checked } } }));
      renderProgress();
    });
    $(`memo-week-${week}`).addEventListener("input", (e) => {
      commit(mergeStudentState(state, { progress: { memo: { [week]: e.target.value } } }));
    });
  }
}

function renderProgress() {
  const done = countDone(state);
  $("progressbar").setAttribute("aria-valuenow", String(done));
  $("progressFill").style.width = `${(done / MAX_WEEK) * 100}%`;
  $("progressText").textContent = `${MAX_WEEK}주 중 ${done}주 완료`;
  for (const { week } of CURRICULUM) {
    $(`done-week-${week}`).checked = state.progress.done[week];
    $(`done-mark-${week}`).hidden = !state.progress.done[week];
  }
}

function feedbackCard(fb, withWeek) {
  return el("article", { class: "feedback-card" },
    el("p", { class: "feedback-meta" },
      withWeek ? el("strong", { text: `${fb.week}주차 · ` }) : null,
      `${fb.at} · ${fb.mentor || "담당"} 선생님 `,
      state.profile.demo ? el("span", { class: "badge", text: "체험용" }) : null),
    el("p", { class: "feedback-scores", text: formatScores(fb.scores) }),
    el("p", { class: "feedback-comment", text: fb.comment }));
}

function renderFeedback() {
  // 다른 수강코드로 받은 피드백은 지우지 않되 지금 화면에는 보이지 않게 한다
  const mine = sortFeedback(state.feedback.filter((fb) => !isForeignFeedback(state.profile, fb)));
  $("feedbackCards").replaceChildren(...mine.map((fb) => feedbackCard(fb, true)));
  for (const { week } of CURRICULUM) {
    const cards = mine.filter((fb) => fb.week === week).map((fb) => feedbackCard(fb, false));
    $(`week-feedback-${week}`).replaceChildren(
      ...(cards.length ? cards : [el("p", { class: "empty", text: "아직 등록된 피드백이 없어요. 강사에게 받은 피드백 코드를 아래 ‘강사 피드백 받기’에 붙여넣어 주세요." })]),
    );
  }
}

function renderSubmissions() {
  const items = [...state.submissions].reverse();
  $("subHistory").replaceChildren(
    ...(items.length
      ? items.map((item) => {
          const label = describeSubmission(item);
          const remove = el("button", { type: "button", class: "btn btn-line btn-small", text: "삭제", "aria-label": `${label} 삭제` });
          remove.addEventListener("click", () => {
            if (!window.confirm(`‘${label}’ 기록을 지울까요?`)) return;
            commit({ ...state, submissions: state.submissions.filter((s) => s.id !== item.id) });
            renderSubmissions();
            setState($("subState"), "제출 기록을 지웠어요.");
          });
          return el("div", { class: "history-row" },
            el("div", { class: "history-text" },
              el("p", { text: label }),
              item.url ? el("a", { class: "text-link", href: item.url, target: "_blank", rel: "noopener", text: "제출한 링크 열기" }) : null),
            remove);
        })
      : [el("p", { class: "empty", text: "아직 제출한 과제가 없어요." })]),
  );
}

function renderPortal() {
  const open = isUnlocked();
  $("portal").hidden = !open;
  $("heroPortalBtn").hidden = !open;
  if (!open) return;
  const { profile } = state;
  $("portalGreeting").textContent = profile.demo ? "체험 수강생 님 (체험 모드)" : `${profile.name} 님, 안녕하세요`;
  $("portalCohort").textContent = `${profile.cohort} · 4주 과정`;
  for (const { week } of CURRICULUM) {
    const memo = $(`memo-week-${week}`);
    if (memo.value !== state.progress.memo[week]) memo.value = state.progress.memo[week];
  }
  $("subOut").value = "";
  renderProgress();
  renderFeedback();
  renderSubmissions();
}

/* ---------- 과제 ---------- */

function initAssignment() {
  $("subWeek").replaceChildren(...CURRICULUM.map((w) => el("option", { value: String(w.week), text: `${w.week}주차 — ${w.title}` })));
  $("subSelf").replaceChildren(...[1, 2, 3, 4, 5].map((n) => el("option", { value: String(n), text: `${n}점 (${SELF_LABELS[n]})` })));
  $("subSelf").value = "3";
  const inputs = { week: $("subWeek"), poem: $("subPoem"), url: $("subUrl"), note: $("subNote"), self: $("subSelf") };

  const read = () => {
    const made = createSubmission(Object.fromEntries(Object.entries(inputs).map(([k, node]) => [k, node.value])));
    if (made.ok) return made.submission;
    showInputError($("subState"), inputs[made.field], made.error);
    return null;
  };
  const makeMessage = () => {
    const sub = read();
    if (!sub) return null;
    const message = buildSubmissionMessage({ ...sub, name: state.profile.name, code: state.profile.code, weekTitle: getWeek(sub.week).title });
    $("subOut").value = message;
    return message;
  };

  // 입력을 고치면 예전 문안을 비워 잘못 보내지 않게 한다
  for (const node of Object.values(inputs)) {
    node.addEventListener("input", () => {
      $("subOut").value = "";
      setState($("subState"), "");
    });
  }
  $("subForm").addEventListener("submit", (e) => e.preventDefault());
  $("makeSubBtn").addEventListener("click", () => {
    if (makeMessage()) setState($("subState"), "제출 문안을 만들었어요. 문자나 카카오톡으로 보내 주세요.", "ok");
  });
  $("copySubBtn").addEventListener("click", () => {
    const message = makeMessage();
    if (message) {
      copyWithState(message, $("subState"), "문안을 복사했어요. 문자나 카카오톡 대화방에 붙여넣어 주세요.",
        "복사하지 못했어요. 위 문안을 길게 눌러 직접 복사해 주세요.");
    }
  });
  bindSmsLink($("smsSubBtn"), $("subState"), () => {
    const message = makeMessage();
    return message ? { message } : null;
  });
  $("saveSubBtn").addEventListener("click", () => {
    const sub = read();
    if (!sub) return;
    const ok = commit({ ...state, submissions: [...state.submissions, sub] });
    renderSubmissions();
    setState($("subState"),
      ok ? "제출 기록에 저장했어요. 강사에게는 문자나 카카오톡으로 따로 보내 주세요." : "이 브라우저에 저장하지 못했어요.",
      ok ? "ok" : "warn");
  });
  bindCopyNumber($("copySubNum"), $("subNumState"));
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
    commit({ ...state, feedback: mergeFeedback(state.feedback, decoded.feedback) });
    input.value = "";
    input.removeAttribute("aria-invalid");
    renderFeedback();
    setState($("feedbackState"), `${decoded.feedback.week}주차 피드백을 불러왔어요.${state.profile.demo ? " (체험용)" : ""}`, "ok");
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
initApply();
initGate();
buildModules();
initAssignment();
initFeedback();
initBackup();
renderPortal();

// 다른 탭에서 기록이 바뀌면 이 탭도 최신 내용으로 맞춘다
window.addEventListener("storage", (e) => {
  if (e.key !== STUDENT_KEY && e.key !== null) return;
  state = loadStudentState(safeStorage);
  renderPortal();
});

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
