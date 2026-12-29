// 두 화면이 함께 쓰는 DOM 도우미(복사·문자 보내기·상태글·테마·파일).
import { CONTACT } from "./data/curriculum.js";
import { buildSmsHref, isIOS } from "./core/sms.js";

export const THEME_KEY = "hansol_academy_theme";
export const $ = (id) => document.getElementById(id);

/** el("p", {class:"x", text:"..."}, ...자식) — 글자는 항상 textContent로 넣는다 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") node.textContent = value;
    else if (key === "class") node.className = value;
    else if (key === "checked" || key === "value") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

export function list(items, className) {
  return el("ul", { class: className }, ...items.map((item) => (typeof item === "string" ? el("li", { text: item }) : item)));
}

/** kind: "ok" | "warn" | "" */
export function setState(target, message, kind = "") {
  target.textContent = message;
  target.classList.toggle("is-warn", kind === "warn");
  target.classList.toggle("is-ok", kind === "ok");
}

export function showInputError(state, input, message) {
  setState(state, message, "warn");
  if (!input) return;
  if (input.tagName !== "BUTTON") input.setAttribute("aria-invalid", "true");
  input.scrollIntoView({ behavior: "smooth", block: "center" });
  input.focus({ preventScroll: true });
  input.addEventListener("input", () => input.removeAttribute("aria-invalid"), { once: true });
}

/** 숨은 textarea로 복사. 끝나면 원래 초점을 되돌린다. */
export function fallbackCopy(text) {
  const active = document.activeElement;
  const area = el("textarea", { class: "copy-helper", readonly: true, "aria-hidden": "true", tabindex: "-1" });
  area.value = text;
  document.body.append(area);
  area.focus({ preventScroll: true });
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  if (active && typeof active.focus === "function") active.focus({ preventScroll: true });
  return ok;
}

export async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 권한이 막힌 앱 안 화면에서는 아래 방식으로 복사한다
    }
  }
  return fallbackCopy(text);
}

export async function copyWithState(text, state, okMessage, failMessage) {
  const ok = await copyText(text);
  setState(state, ok ? okMessage : failMessage, ok ? "ok" : "warn");
}

/**
 * 문자 앵커 연결. prepare()는 { message, phone?, status? }를 돌려주거나,
 * 입력이 모자라면 스스로 오류를 표시하고 null을 돌려준다.
 */
export function bindSmsLink(anchor, state, prepare) {
  anchor.addEventListener("click", (event) => {
    const ready = prepare();
    if (!ready) {
      event.preventDefault();
      return;
    }
    fallbackCopy(ready.message);
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(ready.message).catch(() => {});
    anchor.setAttribute("href", buildSmsHref(ready.message, isIOS(), ready.phone));
    setState(
      state,
      ready.status ||
        `문자 앱을 열고 있어요. 문안도 복사해 두었으니, 앱이 안 열리거나 내용이 비면 ${CONTACT.phoneDisplay}로 붙여넣어 보내 주세요.`,
      "ok",
    );
  });
}

export function bindCopyNumber(button, state) {
  button.addEventListener("click", () =>
    copyWithState(
      CONTACT.phoneDigits,
      state,
      "번호를 복사했어요. 받는 사람 칸에 붙여넣어 주세요.",
      `복사하지 못했어요. 번호 ${CONTACT.phoneDigits}을(를) 직접 적어 주세요.`,
    ),
  );
}

/** 저장소 접근 자체가 막힌 브라우저에서도 화면이 뜨도록 감싼다. */
export const safeStorage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};

export function initTheme(button) {
  const apply = (dark) => {
    document.body.classList.toggle("dark", dark);
    button.setAttribute("aria-pressed", String(dark));
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111a16" : "#253931");
  };
  let dark = false;
  try {
    dark = safeStorage.getItem(THEME_KEY) === "dark";
  } catch {
    // 밝은 화면으로 시작
  }
  apply(dark);
  button.addEventListener("click", () => {
    dark = !dark;
    apply(dark);
    try {
      safeStorage.setItem(THEME_KEY, dark ? "dark" : "light");
    } catch {
      // 저장이 안 되면 이번 화면에서만 적용
    }
  });
}

export function downloadFile(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = el("a", { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * 탭 묶음. tabs는 [버튼 id, 패널 id] 목록. 좌우 화살표·Home·End로 옮길 수 있다.
 * 돌려주는 함수에 패널 id를 넘기면 그 탭을 연다.
 */
export function initTabs(tabs) {
  const select = (index, focus) => {
    tabs.forEach(([tab, panel], i) => {
      $(tab).setAttribute("aria-selected", String(i === index));
      $(tab).tabIndex = i === index ? 0 : -1;
      $(panel).hidden = i !== index;
    });
    if (focus) $(tabs[index][0]).focus();
  };
  const last = tabs.length - 1;
  tabs.forEach(([tab], i) => {
    $(tab).addEventListener("click", () => select(i));
    $(tab).addEventListener("keydown", (e) => {
      const target = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[e.key];
      if (target === undefined) return;
      e.preventDefault();
      select(target, true);
    });
  });
  return (panelId) => select(tabs.findIndex(([, panel]) => panel === panelId));
}

/** UTF-8로 읽고, 아니면 한국어 엑셀이 저장한 CSV(EUC-KR)로 읽는다. */
async function readText(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

/** 파일을 고르면 글자로 읽어 넘기고, 같은 파일을 다시 고를 수 있게 비운다. */
export function bindTextFile(input, onText) {
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    let text = "";
    try {
      text = await readText(file);
    } catch {
      text = "";
    }
    input.value = "";
    onText(text);
  });
}
