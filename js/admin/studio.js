// 강사 스튜디오 진입점: 수강코드 발급·수강생 대장·피드백 만들기·제출 검토·시트 연동·백업.
import { CURRICULUM } from "../data/curriculum.js";
import { OPEN_TEMPLATE } from "./internal.js";
import { makeDatedId, validateCode } from "../core/codes.js";
import { TABLES, csvToRecords, tableToCsv } from "../core/csv.js";
import { buildFeedback, encodeFeedbackBlock, encodeFeedbackShort, feedbackKey, scoreAverage } from "../core/feedback.js";
import { compactDate, normalizeSheetUrl, todayISO } from "../core/format.js";
import { buildApplyMessage, buildCodeMessage, buildFeedbackMessage, phoneDigits } from "../core/sms.js";
import { offlineNotice, runPing, runPull, runPush, toSyncPayload } from "../core/sheets.js";
import { STATUS, decodeSubmission, encodeSubmissionShort } from "../core/submission.js";
import {
  ADMIN_KEY, addStudent, completeSubmissions, deleteFeedbackRecord, deleteStudent, deleteSubmission, exportAdminBackup,
  feedbackProgressLabel, feedbackTargets, filterStudents, filterSubmissions, loadAdminState, mergePulledState,
  normalizePulled, normalizeSettings, parseAdminBackup, receiveSubmission, saveAdminState, saveFeedbackRecord,
  setSubmissionStatus, studentsToCsv, summarizeAdmin, summarizeSubmissions, updateStudent,
} from "../core/admin-store.js";
import {
  $, bindCopyNumber, bindSmsLink, bindTextFile, copyWithState, downloadFile, el,
  initTabs, initTheme, safeStorage, setState, showInputError,
} from "../dom.js";

let state = loadAdminState(safeStorage);
let issuedId = "";      // 지금 안내 문안이 가리키는 수강생
let editingId = "";     // 표에서 수정 중인 수강생
let madeFeedback = null; // 마지막으로 만든 피드백(입력을 고치면 비움)
let beforeImport = null; // 가져오기 직전 대장. 다른 저장이 생기면 비운다
let targetId = "";       // [피드백 만들기]로 고른 제출
let openTab = null;

const COPY_FAIL = "복사하지 못했어요. 위 문안을 길게 눌러 직접 복사해 주세요.";
const SMS_STATUS = "문자 앱을 열고 있어요. 문안도 복사해 두었으니, 앱이 안 열리거나 내용이 비면 수강생과의 대화방에 붙여넣어 보내 주세요.";

/** 대장을 바꾸는 유일한 길. undo를 넘기면 그 상태로 되돌리는 버튼을 보여 준다. */
function commit(next, undo = null) {
  state = next;
  beforeImport = undo;
  for (const id of ["undoAdminImport", "undoSheetBtn"]) $(id).hidden = !undo;
  const ok = saveAdminState(safeStorage, state);
  $("storageWarn").textContent = ok ? "" : "이 브라우저에 저장하지 못했어요. 화면을 닫기 전에 ② 탭에서 대장 JSON을 내보내 주세요.";
  renderAll();
}

const findStudent = (code) => state.students.find((s) => s.code === code);
const cell = (label, className, ...children) => el("td", { "data-label": label, class: className }, ...children);

const button = (text, className, onClick, label) => {
  const node = el("button", { type: "button", class: `btn btn-line btn-small ${className}`.trim(), text, "aria-label": label });
  node.addEventListener("click", onClick);
  return node;
};

/* ---------- ① 수강코드 발급 ---------- */

function initCodes() {
  const fields = { cohort: $("cCohort"), name: $("cName") };
  $("codeForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const made = addStudent(state, {
      name: $("cName").value, cohort: $("cCohort").value, expiryLabel: $("cExpiry").value, contact: $("cContact").value,
    });
    if (!made.ok) return showInputError($("codeState"), fields[made.field], made.error);
    issuedId = made.student.id;
    commit(made.state);
    // 다음 수강생에게 앞사람 정보가 섞이지 않도록 이름과 연락처만 비운다
    $("cName").value = "";
    $("cContact").value = "";
    setState($("sendState"), "");
    setState($("codeState"), `${made.student.name} 님의 수강코드를 만들었어요. 아래에서 안내 문안을 보내 주세요.`, "ok");
    $("issuedCard").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  const issued = () => {
    const student = state.students.find((s) => s.id === issuedId);
    if (student) return student;
    if (!$("cName").value.trim()) showInputError($("codeState"), $("cName"), "먼저 수강생 이름을 입력해 주세요.");
    else showInputError($("codeState"), $("genCodeBtn"), "먼저 [수강코드 만들기]를 눌러 주세요.");
    return null;
  };
  $("copyCodeMsgBtn").addEventListener("click", () => {
    const student = issued();
    if (student) copyWithState(buildCodeMessage(student), $("sendState"), "안내 문안을 복사했어요. 수강생 대화방에 붙여넣어 주세요.", COPY_FAIL);
  });
  bindSmsLink($("smsCodeBtn"), $("sendState"), () => {
    const student = issued();
    return student && { message: buildCodeMessage(student), phone: phoneDigits(student.contact), status: SMS_STATUS };
  });
  bindCopyNumber($("copyAdminNum"), $("adminNumState"));
}

function renderIssued() {
  const student = state.students.find((s) => s.id === issuedId);
  if (!student) issuedId = "";
  $("issuedCode").textContent = student ? student.code : "코드를 만들면 여기에 나타납니다";
  $("issuedCode").classList.toggle("is-empty", !student);
  $("codeMsg").value = student ? buildCodeMessage(student) : "";
}

function paidToggle(student) {
  const input = el("input", { type: "checkbox", class: "paid-check", "data-id": student.id, checked: student.paid, "aria-label": `${student.name} 입금 확인` });
  input.addEventListener("change", () => {
    const fromList = Boolean(input.closest("#codeList"));
    commit(updateStudent(state, student.id, { paid: input.checked }));
    document.querySelector(`${fromList ? "#codeList" : "#studentTable"} .paid-check[data-id="${CSS.escape(student.id)}"]`)?.focus();
  });
  return el("label", { class: "paid-label" }, input, el("span", { text: student.paid ? "확인" : "미확인" }));
}

function renderCodeList() {
  if (!state.students.length) {
    $("codeList").replaceChildren(el("p", { class: "empty", text: "아직 발급한 수강코드가 없어요." }));
    return;
  }
  const heads = ["수강코드", "이름", "기수", "수강 기간", "입금 확인", "복사"];
  $("codeList").replaceChildren(
    el("table", { class: "data-table" },
      el("thead", {}, el("tr", {}, ...heads.map((text) => el("th", { scope: "col", text })))),
      el("tbody", {}, ...[...state.students].reverse().map((s) => {
        const copy = el("button", { type: "button", class: "btn btn-line btn-small", text: "복사", "aria-label": `${s.name} 수강코드 복사` });
        copy.addEventListener("click", () =>
          copyWithState(s.code, $("codeListState"), `${s.name} 님의 수강코드를 복사했어요.`, `복사하지 못했어요. 코드 ${s.code}을(를) 직접 적어 주세요.`));
        return el("tr", {},
          cell("수강코드", "code-cell", s.code), cell("이름", "", s.name), cell("기수", "", s.cohort || "—"),
          cell("수강 기간", "", s.expiryLabel || "베타 기간"), cell("입금 확인", "", paidToggle(s)), cell("복사", "", copy));
      }))),
  );
}

/* ---------- ② 수강생·진도 ---------- */

function studentRow(s) {
  const editing = s.id === editingId;
  const actions = el("div", { class: "row-actions" });
  const action = (text, handler) => {
    const button = el("button", { type: "button", class: "btn btn-line btn-small", text, "aria-label": `${s.name} ${text}` });
    button.addEventListener("click", handler);
    actions.append(button);
  };
  const input = (key, label) => el("input", { type: "text", value: s[key], maxlength: key === "expiryLabel" ? 40 : 20, "aria-label": label, "data-edit": key });

  const name = editing ? input("name", "이름") : s.name;
  // 자동 등록된 수강생은 기수가 비어 있어 이때만 채울 수 있다
  const cohort = editing && !s.cohort
    ? el("input", { type: "text", value: validateCode(s.code).cohort, maxlength: 5, "aria-label": "기수", "data-edit": "cohort" })
    : s.cohort || "—";
  const contact = editing ? input("contact", "연락처") : s.contact || "—";
  const expiry = editing ? input("expiryLabel", "수강 기간") : s.expiryLabel || "베타 기간";

  if (editing) {
    action("저장", () => {
      if (!name.value.trim()) return showInputError($("studentState"), name, "이름을 입력해 주세요.");
      editingId = "";
      commit(updateStudent(state, s.id, { name: name.value, cohort: cohort.value, contact: contact.value, expiryLabel: expiry.value }));
      setState($("studentState"), "수강생 정보를 고쳤어요.", "ok");
    });
    action("취소", () => {
      editingId = "";
      renderStudents();
    });
  } else {
    action("수정", () => {
      editingId = s.id;
      renderStudents();
      document.querySelector('#studentTable [data-edit="name"]')?.focus();
    });
    action("삭제", () => {
      if (!window.confirm(`${s.name} 님(${s.code})을 대장에서 지울까요?\n이미 보낸 수강코드는 계속 쓸 수 있고, 제출과 피드백 기록은 ③·④ 탭에 남습니다.`)) return;
      commit(deleteStudent(state, s.id));
      setState($("studentState"), `${s.name} 님을 대장에서 지웠어요.`);
    });
  }
  return el("tr", {},
    cell("이름", "", name), cell("수강코드", "code-cell", s.code), cell("기수", "", cohort), cell("연락처", "", contact),
    cell("입금 확인", "", paidToggle(s)), cell("수강 기간", "", expiry),
    cell("피드백", "", feedbackProgressLabel(state, s.code)), cell("관리", "", actions));
}

function renderStudents() {
  const sum = summarizeAdmin(state);
  $("studentSummary").textContent = `총 ${sum.total}명 · 입금 확인 ${sum.paid}명 · 미확인 ${sum.unpaid}명`;
  const filter = $("cohortFilter");
  const chosen = sum.cohorts.includes(filter.value) ? filter.value : "ALL";
  filter.replaceChildren(el("option", { value: "ALL", text: "전체" }), ...sum.cohorts.map((c) => el("option", { value: c, text: c })));
  filter.value = chosen;
  $("studentRows").replaceChildren(...filterStudents(state, chosen).reverse().map(studentRow));
  $("studentTable").hidden = sum.total === 0;
  $("studentEmpty").hidden = sum.total > 0;
}

function initStudents() {
  $("cohortFilter").addEventListener("change", renderStudents);
  const fields = { name: $("sName"), cohort: $("sCohort"), code: $("sCode") };
  $("studentForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const made = addStudent(state, {
      name: $("sName").value, cohort: $("sCohort").value, contact: $("sContact").value, expiryLabel: $("sExpiry").value, code: $("sCode").value,
    });
    if (!made.ok) {
      setState($("studentState"), made.error, "warn");
      return showInputError($("addState"), fields[made.field], made.error);
    }
    commit(made.state);
    for (const id of ["sName", "sContact", "sCode"]) $(id).value = "";
    const message = `${made.student.name} 님을 추가했어요. 수강코드는 ${made.student.code}입니다.`;
    setState($("studentState"), message, "ok");
    setState($("addState"), message, "ok");
  });
}

/* ---------- ③ 피드백 ---------- */

function renderFeedbackStudents() {
  const select = $("fbStudent");
  const previous = select.value;
  const students = feedbackTargets(state).reverse();
  select.replaceChildren(
    ...(students.length
      ? students.map((s) => el("option", { value: s.code, text: `${s.name} · ${s.code}` }))
      : [el("option", { value: "", text: "수강생 없음" })]),
  );
  if (students.some((s) => s.code === previous)) select.value = previous;
  $("fbStudentHint").hidden = students.length > 0;
  // 고른 수강생이 바뀌었으면 앞서 만든 문안도 비운다
  if (previous !== select.value && !$("fbCodeManual").value.trim()) clearFeedbackOut();
}

function renderHistory() {
  const items = state.feedback
    .map((fb, index) => ({ fb, index }))
    .sort((a, b) => (b.fb.savedAt || "").localeCompare(a.fb.savedAt || "") || b.index - a.index);
  $("fbHistory").replaceChildren(
    ...(items.length
      ? items.map(({ fb }) => {
          const label = `${fb.name || "수강생"} · ${fb.week}주차 · 평균 ${scoreAverage(fb.scores)} · ${fb.at}`;
          const copy = (text, code) => button(text, "", () => copyWithState(code(fb), $("fbHistoryState"), `${label} 코드를 복사했어요.`, COPY_FAIL), `${label} ${text}`);
          return el("div", { class: "history-row" },
            el("p", { class: "history-text", text: label }),
            el("div", { class: "row-actions" },
              copy("피드백 코드 복사", encodeFeedbackBlock),
              copy("짧은 코드 복사", encodeFeedbackShort),
              button("삭제", "", () => {
                if (window.confirm(`‘${label}’ 피드백 기록을 지울까요?`)) commit(deleteFeedbackRecord(state, feedbackKey(fb)));
              }, `${label} 삭제`)));
        })
      : [el("p", { class: "empty", text: "아직 만든 피드백이 없어요." })]),
  );
}

function clearFeedbackOut() {
  if (!madeFeedback) return;
  madeFeedback = null;
  $("feedbackOut").value = "";
  setState($("feedbackState"), "");
}

function initFeedback() {
  $("fbWeek").replaceChildren(...CURRICULUM.map((w) => el("option", { value: String(w.week), text: `${w.week}주차 — ${w.title}` })));
  for (const select of document.querySelectorAll("select.score")) {
    select.replaceChildren(...[1, 2, 3, 4, 5].map((n) => el("option", { value: String(n), text: `${n}점` })));
    select.value = "4";
  }
  $("feedbackForm").addEventListener("input", (e) => {
    if (e.target.id !== "feedbackOut") clearFeedbackOut();
    if (["fbStudent", "fbWeek", "fbCodeManual"].includes(e.target.id)) setTarget(null);
  });

  $("feedbackForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const stateLine = $("feedbackState");
    const manual = $("fbCodeManual").value.trim();
    if (!manual && !$("fbStudent").value) return showInputError(stateLine, $("fbStudent"), "먼저 수강코드를 발급해 주세요.");
    if (manual && !validateCode(manual).ok) return showInputError(stateLine, $("fbCodeManual"), validateCode(manual).reason);
    if (!$("fbComment").value.trim()) return showInputError(stateLine, $("fbComment"), "강사 한마디를 입력해 주세요.");

    const code = manual ? validateCode(manual).code : $("fbStudent").value;
    const week = Number($("fbWeek").value);
    const student = feedbackTargets(state).find((s) => s.code === code);
    // 같은 수강생·주차를 다시 쓰면 번호를 이어받아 시트에서도 같은 줄이 바뀐다
    const previous = state.feedback.find((f) => f.code === code && f.week === week);
    const built = buildFeedback({
      feedbackId: previous?.feedbackId || makeDatedId("FB", todayISO()),
      code,
      name: student ? student.name : "수강생",
      cohort: student ? student.cohort : "",
      week,
      scores: {
        breath: Number($("scoreBreath").value),
        pronunciation: Number($("scorePron").value),
        interpretation: Number($("scoreInterp").value),
        rhythm: Number($("scoreRhythm").value),
        finish: Number($("scoreFinish").value),
      },
      comment: $("fbComment").value,
      mentor: $("fbMentor").value.trim() || "한경동",
    });
    if (!built.ok) return setState(stateLine, built.errors[0], "warn");
    let next = completeSubmissions(saveFeedbackRecord(state, built.feedback), code, week);
    // 수강코드 없이 온 제출은 [피드백 만들기]로 고른 것만 완료로 바꾼다
    if (targetId) next = setSubmissionStatus(next, targetId, STATUS.done);
    commit(next);
    madeFeedback = built.feedback;
    $("feedbackOut").value = encodeFeedbackBlock(madeFeedback);
    setState(stateLine, "피드백 코드를 만들었어요. 학생에게 문자·카카오톡으로 보내 주세요.", "ok");
  });

  const ready = () => {
    if (madeFeedback) return madeFeedback;
    showInputError($("feedbackState"), $("genFeedbackBtn"), "먼저 [피드백 코드 만들기]를 눌러 주세요.");
    return null;
  };
  $("copyFeedbackBtn").addEventListener("click", () => {
    const fb = ready();
    if (fb) copyWithState(encodeFeedbackBlock(fb), $("feedbackState"), "피드백 코드를 복사했어요. 학생 대화방에 붙여넣어 주세요.", COPY_FAIL);
  });
  $("copyShortFeedbackBtn").addEventListener("click", () => {
    const fb = ready();
    if (fb) copyWithState(encodeFeedbackShort(fb), $("feedbackState"), "짧은 코드를 복사했어요. 학생 대화방에 붙여넣어 주세요.", "복사하지 못했어요. [피드백 코드 복사]를 써 주세요.");
  });
  bindSmsLink($("smsFeedbackBtn"), $("feedbackState"), () => {
    const fb = ready();
    return fb && { message: buildFeedbackMessage(fb), phone: phoneDigits(findStudent(fb.code)?.contact), status: SMS_STATUS };
  });
}

/* ---------- ④ 제출·검토 ---------- */

/** ③ 탭 위에 어느 제출의 피드백인지 보여 준다. null이면 지운다. */
function setTarget(sub) {
  targetId = sub ? sub.id : "";
  $("fbTarget").hidden = !sub;
  $("fbTarget").textContent = sub ? `${sub.name || "수강생"} 님의 ${sub.week}주차 「${sub.poem}」 제출에 대한 피드백입니다.` : "";
}

function startFeedback(sub) {
  const changed = $("fbStudent").value !== sub.code || $("fbWeek").value !== String(sub.week);
  $("fbCodeManual").value = "";
  $("fbWeek").value = String(sub.week);
  if (sub.code) $("fbStudent").value = sub.code;
  // 다른 사람에게 쓰던 글이 섞이지 않게 하되, 같은 제출로 돌아온 경우는 쓰던 글을 지킨다
  if (changed) {
    $("fbComment").value = "";
    for (const select of document.querySelectorAll("select.score")) select.value = "4";
  }
  clearFeedbackOut();
  setTarget(sub);
  openTab("panel-feedback");
  if (!sub.code) return showInputError($("feedbackState"), $("fbStudent"), "이 제출에는 수강코드가 없어요. 수강생이 맞는지 확인해 주세요.");
  setState($("feedbackState"), "");
  $("fbComment").scrollIntoView({ behavior: "smooth", block: "center" });
  $("fbComment").focus({ preventScroll: true });
}

const NEXT_STATUS = {
  [STATUS.submitted]: ["검토 시작", STATUS.reviewing],
  [STATUS.reviewing]: ["제출됨으로 되돌리기", STATUS.submitted],
  [STATUS.done]: ["검토중으로 되돌리기", STATUS.reviewing],
};

function reviewCard(sub) {
  const who = `${sub.name || "수강생"} 님 · ${sub.week}주차 · 「${sub.poem}」`;
  const [label, next] = NEXT_STATUS[sub.status];
  return el("article", { class: "review-card", "data-id": sub.id },
    el("div", { class: "module-head" },
      el("span", { class: "status-badge", "data-status": sub.status, text: sub.status }),
      el("h3", { text: who })),
    el("p", { text: `제출일 ${sub.date} · 자기점검 ${sub.self}/5` }),
    sub.note ? el("p", { class: "review-note", text: sub.note }) : null,
    sub.selfChecks.length ? el("ul", { class: "check-list is-checked" }, ...sub.selfChecks.map((text) => el("li", { text }))) : null,
    sub.url ? el("a", { class: "text-link", href: sub.url, target: "_blank", rel: "noopener", text: "녹음·영상 열기" }) : null,
    el("p", { class: "hint", text: `${sub.code || "수강코드 없음"} · ${sub.id} · ${encodeSubmissionShort(sub).slice(0, 14)}…` }),
    el("div", { class: "row-actions" },
      button(label, "start-review", () => {
        commit(setSubmissionStatus(state, sub.id, next));
        setState($("reviewState"), `${who} 제출을 ‘${next}’으로 바꿨어요.`, "ok");
        document.querySelector(`.review-card[data-id="${CSS.escape(sub.id)}"] .start-review`)?.focus();
      }, `${who} ${label}`),
      button("피드백 만들기", "make-feedback", () => startFeedback(sub), `${who} 피드백 만들기`),
      button("삭제", "", () => {
        if (!window.confirm(`${who} 제출을 검토함에서 지울까요?`)) return;
        commit(deleteSubmission(state, sub.id));
        setState($("reviewState"), "제출을 지웠어요.");
      }, `${who} 삭제`)));
}

function renderReview() {
  const sum = summarizeSubmissions(state);
  $("reviewSummary").textContent = `제출 ${sum.total}건 · 검토중 ${sum.reviewing}건 · 피드백 완료 ${sum.done}건`;
  const items = filterSubmissions(state, $("reviewStatusFilter").value)
    .map((sub, index) => ({ sub, index }))
    .sort((a, b) => b.sub.date.localeCompare(a.sub.date) || b.index - a.index);
  $("reviewQueue").replaceChildren(...(items.length
    ? items.map(({ sub }) => reviewCard(sub))
    : [el("p", { class: "empty", text: sum.total ? "이 상태의 제출이 없어요." : "아직 접수된 제출이 없어요. 학생이 보낸 제출 문자나 코드를 위에 붙여넣어 보세요." })]));
}

function initReview() {
  $("reviewStatusFilter").addEventListener("change", renderReview);
  $("importSubmissionBtn").addEventListener("click", () => {
    const input = $("submissionPasteInput");
    const decoded = decodeSubmission(input.value);
    if (!decoded.ok) return showInputError($("reviewState"), input, decoded.error);
    const result = receiveSubmission(state, decoded.submission);
    if (!result.ok) return showInputError($("reviewState"), input, result.error);
    commit(result.state);
    input.value = "";
    input.removeAttribute("aria-invalid");
    const { name, week, code } = result.submission;
    setState($("reviewState"),
      `${name || "수강생"} 님의 ${week}주차 제출을 ${result.updated ? "새 내용으로 바꿨어요." : "접수했어요."}`
      + (result.registered ? " 대장에 없던 수강코드라 수강생도 자동 등록했어요." : "")
      + (code ? "" : " 수강코드가 없는 제출이에요."), "ok");
  });
  $("reviewImportSubmissions").addEventListener("click", () => $("impSubmissionsFile").click());
  $("reviewImportFeedback").addEventListener("click", () => $("impFeedbackFile").click());
}

/* ---------- ⑤ 시트 연동 ---------- */

/** CSV 결과는 ④·⑤ 탭 어디서 눌렀든 보이도록 두 곳에 적는다. */
function reportTables(message, kind) {
  setState($("sheetState"), message, kind);
  setState($("reviewState"), message, kind);
}

function initCsv() {
  const records = {
    students: () => state.students,
    submissions: () => state.submissions,
    feedback: () => state.feedback,
    curriculum: () => CURRICULUM,
  };
  const downloads = {
    csvStudentsBtn: "students", csvSubmissionsBtn: "submissions", csvFeedbackBtn: "feedback", csvCurriculumBtn: "curriculum",
    exportSubmissionsCsv: "submissions", exportFeedbackCsv: "feedback",
  };
  for (const [id, table] of Object.entries(downloads)) {
    $(id).addEventListener("click", () => {
      downloadFile(TABLES[table].file, tableToCsv(table, records[table]()), "text/csv;charset=utf-8");
      reportTables(`${TABLES[table].file} 파일을 내려받았어요.`, "ok");
    });
  }
  for (const [id, table] of [["impStudentsFile", "students"], ["impSubmissionsFile", "submissions"], ["impFeedbackFile", "feedback"]]) {
    bindTextFile($(id), (text) => {
      const parsed = csvToRecords(table, text);
      if (!parsed.ok) return reportTables(parsed.error, "warn");
      absorb({ [table]: parsed.records }, (n) => `${TABLES[table].file}에서 ${n}건을 가져왔어요.`);
    });
  }
}

/** 밖에서 온 표를 대장에 합치고 결과를 알린다. */
function absorb(data, describe) {
  const { count, skipped } = normalizePulled(data);
  if (count) commit(mergePulledState(state, data), state);
  reportTables(describe(count) + (skipped ? ` 읽을 수 없는 ${skipped}건은 건너뛰었어요. 수강코드와 빈칸을 확인해 주세요.` : ""), skipped ? "warn" : "ok");
}

function renderSheetMode() {
  $("sheetModeBadge").textContent = state.settings.webAppUrl ? "웹앱 연결 설정됨" : "오프라인 베타 모드 (웹앱 미설정)";
}

function showSettings() {
  $("sheetWebAppUrl").value = state.settings.webAppUrl;
  $("sheetToken").value = state.settings.token;
}

function initSheets() {
  const urlInput = $("sheetWebAppUrl");
  showSettings();
  $("sheetSettingsForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const line = $("sheetSettingsState");
    const typed = urlInput.value.trim();
    const url = typed ? normalizeSheetUrl(typed) : "";
    if (url === null) return showInputError(line, urlInput, "웹앱 주소는 https://script.google.com/ 으로 시작해야 해요.");
    if (url.endsWith("/dev")) return showInputError(line, urlInput, "/dev로 끝나는 시험용 주소예요. /exec로 끝나는 배포 주소를 넣어 주세요.");
    commit({ ...state, settings: normalizeSettings({ webAppUrl: url, token: $("sheetToken").value }) });
    showSettings();
    urlInput.removeAttribute("aria-invalid");
    setState(line, "시트 설정을 이 브라우저에 저장했어요.", "ok");
  });

  const buttons = ["sheetPingBtn", "sheetPushBtn", "sheetPullBtn"].map($);
  const fetchImpl = (url, options) => window.fetch(url, options);
  const connect = (id, waiting, action) => $(id).addEventListener("click", async () => {
    const { webAppUrl, token } = state.settings;
    if (!webAppUrl) return setState($("sheetState"), offlineNotice(), "warn");
    buttons.forEach((b) => { b.disabled = true; });
    setState($("sheetState"), waiting);
    try {
      await action(webAppUrl, token);
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  });
  const show = (result) => setState($("sheetState"), result.message, result.ok ? "ok" : "warn");

  connect("sheetPingBtn", "연결을 확인하고 있어요…", async (url) => show(await runPing(url, fetchImpl)));
  connect("sheetPushBtn", "시트로 보내고 있어요…", async (url, token) => show(await runPush(url, token, toSyncPayload(state), fetchImpl)));
  connect("sheetPullBtn", "시트에서 가져오고 있어요…", async (url, token) => {
    const result = await runPull(url, token, fetchImpl);
    if (!result.ok) return show(result);
    absorb(result.data, (n) => `시트에서 ${n}건을 가져왔어요.`);
  });
}

/* ---------- 백업 ---------- */

function initBackup() {
  const report = (message, kind) => {
    setState($("adminBackupState"), message, kind);
    setState($("studentState"), message, kind);
  };
  $("exportAdminJson").addEventListener("click", () => {
    downloadFile(`hansol-academy-admin-${compactDate()}.json`, JSON.stringify(exportAdminBackup(state), null, 2), "application/json");
    report("대장 파일을 내려받았어요. 잘 보관해 주세요.", "ok");
  });
  $("exportStudentsCsv").addEventListener("click", () => {
    downloadFile("students.csv", studentsToCsv(state), "text/csv;charset=utf-8");
    report("수강생 CSV를 내려받았어요.", "ok");
  });
  bindTextFile($("importAdminFile"), (text) => {
    const parsed = parseAdminBackup(text);
    if (!parsed.ok) return report(parsed.error, "warn");
    editingId = "";
    // 백업에는 연결 설정이 없으므로 지금 설정을 지킨다
    commit({ ...parsed.admin, settings: state.settings }, state);
    report(`대장을 불러왔어요. 수강생 ${state.students.length}명, 피드백 ${state.feedback.length}건입니다.`, "ok");
  });
  for (const [id, tell] of [["undoAdminImport", report], ["undoSheetBtn", reportTables]]) {
    $(id).addEventListener("click", () => {
      if (!beforeImport) return;
      commit(beforeImport);
      tell("가져오기 전 대장으로 되돌렸어요.", "ok");
    });
  }
}

/* ---------- 정식 오픈 안내 템플릿(내부 준비용) ---------- */

function initOpenTemplate() {
  const message = buildApplyMessage({ name: "", contact: "" });
  $("tplApplyMsg").value = message;
  $("copyTplAcct").addEventListener("click", () =>
    copyWithState(OPEN_TEMPLATE.accountDigits, $("tplAcctState"), "계좌번호를 복사했어요. 카카오뱅크 앱에 붙여넣어 주세요.",
      `복사하지 못했어요. 계좌번호 ${OPEN_TEMPLATE.accountDigits}을(를) 직접 적어 주세요.`));
  $("copyTplMsgBtn").addEventListener("click", () =>
    copyWithState(message, $("tplState"), "정식 오픈 시 안내 문안 템플릿을 복사했어요.", COPY_FAIL));
}

/* ---------- 시작 ---------- */

function renderAll() {
  renderIssued();
  renderCodeList();
  renderStudents();
  renderFeedbackStudents();
  renderHistory();
  renderReview();
  renderSheetMode();
}

initTheme($("themeToggle"));
openTab = initTabs([
  ["tabBtnCodes", "panel-codes"],
  ["tabBtnStudents", "panel-students"],
  ["tabBtnFeedback", "panel-feedback"],
  ["tabBtnReview", "panel-review"],
  ["tabBtnSheets", "panel-sheets"],
]);
initCodes();
initStudents();
initFeedback();
initReview();
initCsv();
initSheets();
initBackup();
initOpenTemplate();
renderAll();

// 다른 탭에서 대장이 바뀌면 이 탭도 최신 내용으로 맞춰 덮어쓰기를 막는다
window.addEventListener("storage", (e) => {
  if (e.key !== ADMIN_KEY && e.key !== null) return;
  state = loadAdminState(safeStorage);
  // 되돌리기는 이 탭의 가져오기 직전 상태라, 다른 탭이 저장한 뒤에는 쓰지 않는다
  beforeImport = null;
  for (const id of ["undoAdminImport", "undoSheetBtn"]) $(id).hidden = true;
  showSettings();
  renderAll();
});
