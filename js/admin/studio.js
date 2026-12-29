// 강사 스튜디오 진입점: 탭·수강코드 발급·수강생 대장·피드백 만들기·백업.
import { CURRICULUM } from "../data/curriculum.js";
import { validateCode } from "../core/codes.js";
import { buildFeedback, encodeFeedbackBlock, encodeFeedbackShort, feedbackKey, scoreAverage } from "../core/feedback.js";
import { compactDate } from "../core/format.js";
import { buildCodeMessage, buildFeedbackMessage, phoneDigits } from "../core/sms.js";
import {
  ADMIN_KEY, addStudent, deleteFeedbackRecord, deleteStudent, exportAdminBackup, feedbackProgressLabel,
  filterStudents, loadAdminState, parseAdminBackup, saveAdminState, saveFeedbackRecord,
  studentsToCsv, summarizeAdmin, updateStudent,
} from "../core/admin-store.js";
import {
  $, bindCopyNumber, bindSmsLink, bindTextFile, copyWithState, downloadFile, el,
  initTheme, safeStorage, setState, showInputError,
} from "../dom.js";

let state = loadAdminState(safeStorage);
let issuedId = "";      // 지금 안내 문안이 가리키는 수강생
let editingId = "";     // 표에서 수정 중인 수강생
let madeFeedback = null; // 마지막으로 만든 피드백(입력을 고치면 비움)
let beforeImport = null;

const COPY_FAIL = "복사하지 못했어요. 위 문안을 길게 눌러 직접 복사해 주세요.";
const SMS_STATUS = "문자 앱을 열고 있어요. 문안도 복사해 두었으니, 앱이 안 열리거나 내용이 비면 수강생과의 대화방에 붙여넣어 보내 주세요.";

function commit(next) {
  state = next;
  const ok = saveAdminState(safeStorage, state);
  $("storageWarn").textContent = ok ? "" : "이 브라우저에 저장하지 못했어요. 화면을 닫기 전에 ② 탭에서 대장 JSON을 내보내 주세요.";
  renderAll();
}

const findStudent = (code) => state.students.find((s) => s.code === code);
const cell = (label, className, ...children) => el("td", { "data-label": label, class: className }, ...children);

/* ---------- 탭 ---------- */

function initTabs() {
  const tabs = [
    ["tabBtnCodes", "panel-codes"],
    ["tabBtnStudents", "panel-students"],
    ["tabBtnFeedback", "panel-feedback"],
  ];
  const select = (index, focus) => {
    tabs.forEach(([tab, panel], i) => {
      $(tab).setAttribute("aria-selected", String(i === index));
      $(tab).tabIndex = i === index ? 0 : -1;
      $(panel).hidden = i !== index;
    });
    if (focus) $(tabs[index][0]).focus();
  };
  tabs.forEach(([tab], i) => {
    $(tab).addEventListener("click", () => select(i));
    $(tab).addEventListener("keydown", (e) => {
      const target = { ArrowRight: (i + 1) % 3, ArrowLeft: (i + 2) % 3, Home: 0, End: 2 }[e.key];
      if (target === undefined) return;
      e.preventDefault();
      select(target, true);
    });
  });
}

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
          cell("수강코드", "code-cell", s.code), cell("이름", "", s.name), cell("기수", "", s.cohort),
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
  const contact = editing ? input("contact", "연락처") : s.contact || "—";
  const expiry = editing ? input("expiryLabel", "수강 기간") : s.expiryLabel || "베타 기간";

  if (editing) {
    action("저장", () => {
      if (!name.value.trim()) return showInputError($("studentState"), name, "이름을 입력해 주세요.");
      editingId = "";
      commit(updateStudent(state, s.id, { name: name.value, contact: contact.value, expiryLabel: expiry.value }));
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
      if (!window.confirm(`${s.name} 님(${s.code})을 대장에서 지울까요?\n이미 보낸 수강코드는 계속 쓸 수 있고, 피드백 기록은 ③ 탭에 남습니다.`)) return;
      commit(deleteStudent(state, s.id));
      setState($("studentState"), `${s.name} 님을 대장에서 지웠어요.`);
    });
  }
  return el("tr", {},
    cell("이름", "", name), cell("수강코드", "code-cell", s.code), cell("기수", "", s.cohort), cell("연락처", "", contact),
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
  const students = [...state.students].reverse();
  select.replaceChildren(
    ...(students.length
      ? students.map((s) => el("option", { value: s.code, text: `${s.name} · ${s.code}` }))
      : [el("option", { value: "", text: "수강생 없음" })]),
  );
  if (findStudent(previous)) select.value = previous;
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
          const remove = el("button", { type: "button", class: "btn btn-line btn-small", text: "삭제", "aria-label": `${label} 삭제` });
          remove.addEventListener("click", () => {
            if (window.confirm(`‘${label}’ 피드백 기록을 지울까요?`)) commit(deleteFeedbackRecord(state, feedbackKey(fb)));
          });
          return el("div", { class: "history-row" }, el("p", { class: "history-text", text: label }), remove);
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
  });

  $("feedbackForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const stateLine = $("feedbackState");
    const manual = $("fbCodeManual").value.trim();
    if (!manual && !$("fbStudent").value) return showInputError(stateLine, $("fbStudent"), "먼저 수강코드를 발급해 주세요.");
    if (manual && !validateCode(manual).ok) return showInputError(stateLine, $("fbCodeManual"), validateCode(manual).reason);
    if (!$("fbComment").value.trim()) return showInputError(stateLine, $("fbComment"), "강사 한마디를 입력해 주세요.");

    const code = manual ? validateCode(manual).code : $("fbStudent").value;
    const student = findStudent(code);
    const built = buildFeedback({
      code,
      name: student ? student.name : "수강생",
      cohort: student ? student.cohort : "",
      week: Number($("fbWeek").value),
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
    commit(saveFeedbackRecord(state, built.feedback));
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
    beforeImport = state;
    editingId = "";
    commit(parsed.admin);
    $("undoAdminImport").hidden = false;
    report(`대장을 불러왔어요. 수강생 ${state.students.length}명, 피드백 ${state.feedback.length}건입니다.`, "ok");
  });
  $("undoAdminImport").addEventListener("click", () => {
    if (!beforeImport) return;
    commit(beforeImport);
    beforeImport = null;
    $("undoAdminImport").hidden = true;
    report("가져오기 전 대장으로 되돌렸어요.", "ok");
  });
}

/* ---------- 시작 ---------- */

function renderAll() {
  renderIssued();
  renderCodeList();
  renderStudents();
  renderFeedbackStudents();
  renderHistory();
}

initTheme($("themeToggle"));
initTabs();
initCodes();
initStudents();
initFeedback();
initBackup();
renderAll();

// 다른 탭에서 대장이 바뀌면 이 탭도 최신 내용으로 맞춰 덮어쓰기를 막는다
window.addEventListener("storage", (e) => {
  if (e.key !== ADMIN_KEY && e.key !== null) return;
  state = loadAdminState(safeStorage);
  renderAll();
});
