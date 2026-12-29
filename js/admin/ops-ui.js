// 강사 스튜디오의 ⑥ 일정 관리와 ⑦ 자료실 화면. 상태는 studio.js가 갖고, 여기서는 읽고 바꾸기만 한다.
import { todayISO } from "../core/format.js";
import {
  SAMPLE_MARK, addResource, addSchedule, clearResourceSamples, clearScheduleSamples, deleteResource, deleteSchedule, filterResources,
  hasResourceSamples, hasScheduleSamples, monthMatrix, sortSchedule, summarizeOps, toggleScheduleStatus, upcomingSchedule,
  updateResource, updateSchedule,
} from "../core/ops-store.js";
import { $, copyWithState, el, setState, showInputError } from "../dom.js";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const COPY_FAIL = "복사하지 못했어요. 내용을 길게 눌러 직접 복사해 주세요.";
const NO_STUDENTS = { students: [], submissions: [] };

const empty = (text) => el("p", { class: "empty", text });
const tag = (className, text, data = {}) => el("span", { class: className, text, ...data });
const sampleBadge = (item) => (item.sample ? tag("sample-badge", "예시") : null);

/** 2026-12-31 → 2026년 12월 31일 (목) */
function dayLabel(iso, withYear = true) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${withYear ? `${y}년 ` : ""}${m}월 ${d}일 (${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

function button(text, className, label, onClick) {
  const node = el("button", { type: "button", class: `btn btn-line btn-small ${className}`, text, "aria-label": label });
  node.addEventListener("click", onClick);
  return node;
}

/**
 * 추가·수정 겸용 폼. 수정 중에는 같은 번호의 항목을 바꾼다.
 * fields는 { 항목 필드: 입력칸 id }.
 */
function bindForm({ form, heading, submit, cancel, line, noun, object, fields, getOps, commitOps, table, add, update }) {
  let editingId = "";
  const inputs = Object.fromEntries(Object.entries(fields).map(([key, id]) => [key, $(id)]));

  const show = (item) => {
    editingId = item ? item.id : "";
    $(form).reset();
    for (const [key, input] of Object.entries(inputs)) {
      if (item) input.value = item[key];
      input.removeAttribute("aria-invalid");
    }
    $(heading).textContent = item ? `${noun} 수정` : `${noun} 추가`;
    $(submit).textContent = item ? `${noun} 저장` : `${noun} 추가`;
    $(cancel).hidden = !item;
  };

  $(form).addEventListener("submit", (e) => {
    e.preventDefault();
    const values = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]));
    // 제목의 (예시)를 지우고 저장하면 실제 항목이 된다
    if (editingId && !values.title.includes(SAMPLE_MARK)) values.sample = false;
    const result = editingId ? update(getOps(), editingId, values) : add(getOps(), values);
    if (!result.ok) return showInputError($(line), inputs[result.field], result.error);
    const done = editingId ? `${object} 고쳤어요.` : `${object} 추가했어요.`;
    show(null);
    commitOps(result.ops);
    setState($(line), done, "ok");
  });
  $(cancel).addEventListener("click", () => {
    show(null);
    setState($(line), "");
  });

  return {
    edit(item) {
      show(item);
      setState($(line), "");
      $(form).scrollIntoView({ behavior: "smooth", block: "start" });
      inputs.title.focus({ preventScroll: true });
    },
    /** 고치던 항목이 지워졌거나 다른 탭에서 사라졌으면 추가 모드로 돌아간다. */
    sync() {
      if (editingId && !getOps()[table].some((item) => item.id === editingId)) show(null);
    },
  };
}

export function createOpsUi({ getOps, commitOps }) {
  let scheduleForm = null;
  let resourceForm = null;
  let monthView = false;
  let selectedDay = todayISO();
  let shownMonth = selectedDay.slice(0, 7);
  let category = "ALL";

  /** 다시 그린 뒤 같은 버튼으로 초점을 돌려준다. */
  const refocus = (selector) => document.querySelector(selector)?.focus();

  /* ---------- ⑥ 일정 ---------- */

  function toggleButton(item, className, scope) {
    const text = item.status === "완료" ? "예정으로" : "완료";
    return button(text, className, `${item.title} ${text}`, () => {
      commitOps(toggleScheduleStatus(getOps(), item.id));
      refocus(`#${scope} [data-id="${CSS.escape(item.id)}"] .${className}`);
    });
  }

  function scheduleParts(item, withYear) {
    const people = [item.cohort && `기수 ${item.cohort}`, item.owner && `담당 ${item.owner}`].filter(Boolean).join(" · ");
    return [
      el("div", { class: "module-head" },
        tag("item-date", `${dayLabel(item.date, withYear)} ${item.time || "시간 미정"}`),
        tag("type-badge", item.type, { "data-type": item.type }),
        tag("status-badge", item.status, { "data-status": item.status }),
        sampleBadge(item)),
      el("h3", { text: item.title }),
      people ? el("p", { class: "hint", text: people }) : null,
    ];
  }

  function scheduleItem(item, scope) {
    return el("article", { class: "ops-item schedule-item", "data-id": item.id },
      ...scheduleParts(item, true),
      item.memo ? el("p", { class: "item-text", text: item.memo }) : null,
      el("div", { class: "row-actions" },
        toggleButton(item, "sc-toggle", scope),
        button("수정", "sc-edit", `${item.title} 수정`, () => scheduleForm.edit(item)),
        button("삭제", "sc-delete", `${item.title} 삭제`, () => {
          if (!window.confirm(`‘${item.title}’ 일정을 지울까요?`)) return;
          commitOps(deleteSchedule(getOps(), item.id));
          setState($("scheduleState"), "일정을 지웠어요.");
        })));
  }

  function renderUpcoming() {
    const items = upcomingSchedule(getOps());
    $("upcomingList").replaceChildren(...(items.length
      ? items.map((item) => el("article", { class: "ops-item upcoming-item", "data-id": item.id },
        ...scheduleParts(item, false),
        el("div", { class: "row-actions" }, toggleButton(item, "up-toggle", "upcomingList"))))
      : [empty("앞으로 7일 안에 예정된 일정이 없어요.")]));
  }

  function calendarCell({ date, inMonth, items }) {
    const today = date === todayISO();
    const node = el("button", {
      type: "button",
      class: ["cal-cell", inMonth ? "" : "is-outside", today ? "is-today" : "", date === selectedDay ? "is-selected" : ""].filter(Boolean).join(" "),
      "data-date": date,
      "aria-pressed": String(date === selectedDay),
      "aria-label": `${dayLabel(date)}${today ? " 오늘" : ""}, 일정 ${items.length}건`,
    },
    tag("cal-day", String(Number(date.slice(8)))),
    ...items.slice(0, 2).map((item) => tag("cal-title", item.title, { "data-type": item.type })),
    items.length > 2 ? tag("cal-more", `+${items.length - 2}`) : null,
    items.length ? tag("cal-count", `${items.length}건`) : null);
    node.addEventListener("click", () => {
      selectedDay = date;
      renderSchedule();
      refocus(`.cal-cell[data-date="${date}"]`);
    });
    return node;
  }

  function renderCalendar() {
    const [year, month] = shownMonth.split("-").map(Number);
    const { schedule } = getOps();
    $("calLabel").textContent = `${year}년 ${month}월`;
    $("calGrid").replaceChildren(
      ...WEEKDAYS.map((text) => tag("cal-weekday", text)),
      ...monthMatrix(year, month, schedule).map(calendarCell),
    );
    const items = sortSchedule(schedule.filter((s) => s.date === selectedDay));
    $("scheduleDayList").replaceChildren(
      el("h3", { class: "csv-heading", text: `${dayLabel(selectedDay)} 일정` }),
      ...(items.length ? items.map((item) => scheduleItem(item, "scheduleDayList")) : [empty("이날 등록된 일정이 없어요.")]),
    );
  }

  function renderSchedule() {
    const ops = getOps();
    const { total, scheduled, done, held, samples } = summarizeOps(NO_STUDENTS, ops).scheduleSummary;
    $("scheduleSummary").textContent = `전체 ${total}건 · 예정 ${scheduled} · 완료 ${done} · 보류 ${held}${samples ? ` · 예시 ${samples}건` : ""}`;
    $("clearScheduleSamples").hidden = !hasScheduleSamples(ops);
    for (const [id, on] of [["scheduleViewList", !monthView], ["scheduleViewMonth", monthView]]) {
      $(id).classList.toggle("is-active", on);
      $(id).setAttribute("aria-pressed", String(on));
    }
    $("scheduleList").hidden = monthView;
    $("scheduleCalendar").hidden = !monthView;
    if (monthView) {
      $("scheduleList").replaceChildren();
      renderCalendar();
    } else {
      $("scheduleDayList").replaceChildren();
      $("scheduleList").replaceChildren(...(ops.schedule.length
        ? sortSchedule(ops.schedule).map((item) => scheduleItem(item, "scheduleList"))
        : [empty("아직 등록된 일정이 없어요. 위에서 첫 일정을 추가해 보세요.")]));
    }
  }

  function initSchedule() {
    scheduleForm = bindForm({
      form: "scheduleForm", heading: "scheduleFormTitle", submit: "addScheduleBtn", cancel: "cancelScheduleEdit", line: "scheduleState",
      noun: "일정", object: "일정을", table: "schedule", add: addSchedule, update: updateSchedule, getOps, commitOps,
      fields: {
        date: "scDate", time: "scTime", type: "scType", title: "scTitle", cohort: "scCohort", owner: "scOwner", status: "scStatus", memo: "scMemo",
      },
    });
    for (const [id, month] of [["scheduleViewList", false], ["scheduleViewMonth", true]]) {
      $(id).addEventListener("click", () => {
        monthView = month;
        renderSchedule();
      });
    }
    for (const [id, step] of [["calPrev", -1], ["calNext", 1]]) {
      $(id).addEventListener("click", () => {
        const [year, month] = shownMonth.split("-").map(Number);
        shownMonth = new Date(Date.UTC(year, month - 1 + step, 1)).toISOString().slice(0, 7);
        renderSchedule();
      });
    }
    $("clearScheduleSamples").addEventListener("click", () => {
      commitOps(clearScheduleSamples(getOps()));
      setState($("scheduleState"), "예시 일정을 비웠어요.", "ok");
    });
  }

  /* ---------- ⑦ 자료실 ---------- */

  function resourceLink({ url }) {
    if (/^https?:\/\//i.test(url)) return el("a", { class: "text-link", href: url, target: "_blank", rel: "noopener", text: "링크 열기" });
    return url.startsWith("./") ? el("a", { class: "text-link", href: url, text: "문서 열기" }) : null;
  }

  function resourceCard(item) {
    const line = $("resourceListState");
    const tags = [item.cohort && `기수 ${item.cohort}`, item.week].filter(Boolean);
    return el("article", { class: "ops-item resource-card", "data-id": item.id },
      el("div", { class: "module-head" },
        tag("type-badge", item.category),
        tag(`visibility-badge ${item.visibility === "내부 전용" ? "is-internal" : "is-share"}`, item.visibility),
        sampleBadge(item)),
      el("h3", { text: item.title }),
      resourceLink(item),
      item.body ? el("p", { class: "item-text", text: item.body }) : null,
      tags.length ? el("p", { class: "hint", text: tags.join(" · ") }) : null,
      el("div", { class: "row-actions" },
        // 내부 문서는 다른 곳에 붙여넣어도 열리도록 전체 주소로 복사한다
        item.url ? button("링크 복사", "rs-copy-url", `${item.title} 링크 복사`, () =>
          copyWithState(item.url.startsWith("./") ? new URL(item.url, document.baseURI).href : item.url, line, "링크를 복사했어요.", COPY_FAIL)) : null,
        item.body ? button("내용 복사", "rs-copy-body", `${item.title} 내용 복사`, () => copyWithState(item.body, line, "내용을 복사했어요.", COPY_FAIL)) : null,
        button("수정", "rs-edit", `${item.title} 수정`, () => resourceForm.edit(item)),
        button("삭제", "rs-delete", `${item.title} 삭제`, () => {
          if (!window.confirm(`‘${item.title}’ 자료를 지울까요?`)) return;
          commitOps(deleteResource(getOps(), item.id));
          setState(line, "자료를 지웠어요.");
        })));
  }

  function renderResources() {
    const ops = getOps();
    const { total, internal, toShare, samples } = summarizeOps(NO_STUDENTS, ops).resourceSummary;
    $("resourceSummary").textContent = `전체 ${total}건 · 내부 전용 ${internal} · 수강생 배포 예정 ${toShare}${samples ? ` · 예시 ${samples}건` : ""}`;
    $("clearResourceSamples").hidden = !hasResourceSamples(ops);
    for (const chip of $("resourceChips").children) {
      const on = chip.dataset.category === category;
      chip.classList.toggle("is-active", on);
      chip.setAttribute("aria-pressed", String(on));
    }
    const items = filterResources(ops, { category, query: $("resourceSearch").value });
    $("resourceList").replaceChildren(...(items.length
      ? items.map(resourceCard)
      : [empty(ops.resources.length ? "조건에 맞는 자료가 없어요." : "아직 등록된 자료가 없어요.")]));
  }

  function initResources() {
    resourceForm = bindForm({
      form: "resourceForm", heading: "resourceFormTitle", submit: "addResourceBtn", cancel: "cancelResourceEdit", line: "resourceState",
      noun: "자료", object: "자료를", table: "resources", add: addResource, update: updateResource, getOps, commitOps,
      fields: {
        title: "rsTitle", category: "rsCategory", url: "rsUrl", body: "rsBody", cohort: "rsCohort", week: "rsWeek", visibility: "rsVisibility",
      },
    });
    $("resourceSearch").addEventListener("input", renderResources);
    for (const chip of $("resourceChips").children) {
      chip.addEventListener("click", () => {
        category = chip.dataset.category;
        renderResources();
      });
    }
    $("clearResourceSamples").addEventListener("click", () => {
      commitOps(clearResourceSamples(getOps()));
      setState($("resourceListState"), "예시 자료를 비웠어요.", "ok");
    });
  }

  return {
    init() {
      initSchedule();
      initResources();
    },
    render() {
      scheduleForm.sync();
      resourceForm.sync();
      renderUpcoming();
      renderSchedule();
      renderResources();
    },
  };
}
