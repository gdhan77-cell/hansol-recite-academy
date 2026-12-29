import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const index = read("index.html");
const admin = read("admin.html");
const walk = (dir = "") => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]);
const textFiles = walk().filter((f) => /\.(html|css|js|mjs|json|webmanifest|md|txt|gs|csv)$/.test(f));
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

/** 진입 스크립트에서 import로 이어지는 모든 모듈 */
function moduleGraph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const m of read(entry).matchAll(/from "(\.[^"]+)"/g)) moduleGraph(join(dirname(entry), m[1]), seen);
  return seen;
}

test("두 화면 모두 noindex와 지정한 CSP를 갖는다", () => {
  const adminCsp = CSP.replace("connect-src 'none'", "connect-src https://script.google.com https://script.googleusercontent.com");
  for (const [html, csp] of [[index, CSP], [admin, adminCsp]]) {
    assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'));
    assert.ok(html.includes(`content="${csp}"`));
  }
  assert.ok(!index.includes("script.google"));
  assert.equal(read("robots.txt"), "User-agent: *\nDisallow: /\n");
});
test("고객 화면이 읽는 어떤 파일에도 강사 화면 주소가 없다", () => {
  const name = ["admin", "html"].join(".");
  for (const file of ["index.html", "css/academy.css", "sw.js", "manifest.webmanifest", ...moduleGraph("js/academy.js")]) {
    assert.ok(!read(file).includes(name), file);
    assert.ok(!read(file).includes("js/admin"), file);
  }
});
test("개인정보와 비밀값 모양이 없다", () => {
  const banned = [["시흥", "대로"], ["렉스", "빌"], ["086", "52"], ["gdhan7", "@"], ["gdhan77", "@"]].map((p) => p.join(""));
  const keys = /AIza[\w-]{30,}|sk-[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|\d{6}-[1-4]\d{6}/;
  for (const file of textFiles) {
    const text = read(file);
    for (const word of banned) assert.ok(!text.includes(word), `${file}: ${word}`);
    assert.doesNotMatch(text, keys, file);
  }
});
test("고객 화면의 필수 id", () => {
  const ids = ["themeToggle", "sample", "demoBtnSample", "curriculum", "apply", "gate", "codeInput", "studentName", "unlockBtn", "demoBtn", "gateState", "portal", "portalGreeting", "portalCohort", "progressbar", "progressText", "logoutBtn", "quickPractice", "quickStudio", "quickAssign", "modules", "assignment", "subWeek", "subPoem", "subUrl", "subNote", "subSelf", "makeSubBtn", "subOut", "copySubBtn", "smsSubBtn", "subState", "saveSubBtn", "subHistory", "feedback", "feedbackInput", "importFeedbackBtn", "feedbackState", "feedbackCards", "backup", "exportBackupBtn", "importBackupFile", "backupState", "faq"];
  for (const id of ids) assert.ok(index.includes(`id="${id}"`), id);
  assert.match(index, /<section[^>]*id="portal"[^>]*hidden>/);
  assert.equal(index.match(/<details class="faq">/g).length, 7);
});
test("강사 화면의 필수 id와 계좌·전화", () => {
  const ids = ["tabBtnCodes", "tabBtnStudents", "tabBtnFeedback", "panel-codes", "panel-students", "panel-feedback", "cCohort", "cName", "cExpiry", "cContact", "genCodeBtn", "codeState", "issuedCode", "codeMsg", "copyCodeMsgBtn", "smsCodeBtn", "copyAdminNum", "adminNumState", "codeList", "studentSummary", "cohortFilter", "studentTable", "sName", "sCohort", "sContact", "sExpiry", "sCode", "addStudentBtn", "studentState", "exportStudentsCsv", "exportAdminJson", "importAdminFile", "fbStudent", "fbWeek", "scoreBreath", "scorePron", "scoreInterp", "scoreRhythm", "scoreFinish", "fbComment", "fbMentor", "fbCodeManual", "genFeedbackBtn", "feedbackOut", "copyFeedbackBtn", "copyShortFeedbackBtn", "smsFeedbackBtn", "feedbackState", "fbHistory"];
  for (const id of ids) assert.ok(admin.includes(`id="${id}"`), id);
  assert.ok(admin.includes("3333 0616 7490 8") && admin.includes("010-8710-9935"));
  for (const id of ["openTemplateCard", "copyTplAcct", "tplApplyMsg", "copyTplMsgBtn"]) assert.ok(admin.includes(`id="${id}"`), id);
  assert.ok(admin.includes("정식 오픈 전 내부 준비용 템플릿"));
});
test("공개 화면은 내부 준비·비공개 베타 상태를 밝히고 모집·수납 문구를 노출하지 않는다", () => {
  assert.ok(index.includes("내부 준비 · 비공개 베타"));
  assert.ok(index.includes("가처분 결정 전 실제 모집·개설·수납 미오픈"));
  for (const word of ["3333", "입금", "수강료", "모집 중", "계좌", "sms:01087109935", "copyAcct", "smsApply"]) {
    assert.ok(!index.includes(word), `index.html: ${word}`);
  }
  assert.ok(admin.includes("내부 준비 · 비공개 베타"));
});
test("고객 화면 모듈에는 계좌·입금·수강료 문구가 없다", () => {
  for (const file of ["index.html", ...moduleGraph("js/academy.js")]) {
    // csv.js의 "입금확인"은 시트(students.csv) 열 이름이라 공개 화면 문구가 아니다
    const words = file.endsWith("csv.js") ? ["3333", "수강료", "계좌"] : ["3333", "입금", "수강료", "계좌"];
    for (const word of words) assert.ok(!read(file).includes(word), `${file}: ${word}`);
  }
});
test("id가 겹치지 않고 label이 실제 입력칸을 가리킨다", () => {
  for (const html of [index, admin]) {
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const m of html.matchAll(/(?:for|aria-controls|aria-labelledby)="([^"]+)"/g)) assert.ok(ids.includes(m[1]), m[1]);
  }
});
test("인라인 스크립트·스타일·이벤트가 없다", () => {
  for (const html of [index, admin]) {
    assert.doesNotMatch(html, /<style|\sstyle="|\son[a-z]+="/);
    for (const m of html.matchAll(/<script([^>]*)>([^<]*)<\/script>/g)) {
      assert.match(m[1], /type="module" src="\.\//);
      assert.equal(m[2], "");
    }
  }
});
test("내부 경로는 상대 경로이고 파일이 있으며 외부 링크는 안전하다", () => {
  for (const html of [index, admin]) {
    for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(https:|tel:|#)/.test(m[1])) continue;
      assert.ok(m[1].startsWith("./"), m[1]);
      assert.ok(existsSync(join(root, m[1])), m[1]);
    }
    for (const m of html.matchAll(/<a [^>]*href="https:[^>]*>/g)) assert.match(m[0], /target="_blank" rel="noopener"/);
  }
});
test("네트워크는 강사 화면의 시트 연동 한 곳에서만 쓰고 core는 DOM을 쓰지 않는다", () => {
  const scripts = textFiles.filter((f) => f.startsWith("js"));
  for (const f of scripts) {
    const calls = read(f).match(/\bfetch\(/g) || [];
    assert.equal(calls.length, f === join("js", "admin", "studio.js") ? 1 : 0, f);
    assert.doesNotMatch(read(f), /XMLHttpRequest|WebSocket|sendBeacon|EventSource|innerHTML/, f);
  }
  assert.ok(![...moduleGraph("js/academy.js")].some((f) => f.includes("sheets") || f.includes("admin")));
  for (const f of scripts.filter((f) => f.includes("core"))) assert.doesNotMatch(read(f), /\b(document|window)\./, f);
});
test("매니페스트와 아이콘", () => {
  const m = JSON.parse(read("manifest.webmanifest"));
  assert.deepEqual([m.name, m.short_name, m.start_url, m.scope, m.display, m.theme_color, m.background_color],
    ["한솔 시낭송 아카데미", "시낭송 아카데미", "./index.html", "./", "standalone", "#253931", "#fcfbf6"]);
  for (const icon of m.icons) {
    const png = readFileSync(join(root, icon.src));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
});
test("서비스워커가 고객 화면 모듈을 빠짐없이 미리 담는다", () => {
  const sw = read("sw.js");
  for (const file of moduleGraph("js/academy.js")) assert.ok(sw.includes(`"./${file}"`), file);
  assert.ok(sw.includes('request.method !== "GET"'));
});
test("수강료 숫자를 적지 않는다", () => {
  for (const html of [index, admin]) assert.doesNotMatch(html, /\d[\d,]*\s*(원|만원|만 원)/);
});
test("2단계 고객 화면 id와 1단계 구역이 알맞은 패널에 있다", () => {
  const views = ["dashboard", "curriculum", "assignment", "feedback", "backup"];
  for (const v of views) assert.ok(index.includes(`id="viewBtn-${v}" aria-controls="view-${v}"`) && index.includes(`id="view-${v}" role="tabpanel"`), v);
  for (const id of ["nextTaskText", "curWeek-1", "curWeek-4", "curDetail", "subChecks", "subCodeOut", "copySubCodeBtn", "copySubRowBtn", "exportSubCsvBtn", "feedbackSummary"]) assert.ok(index.includes(`id="${id}"`), id);
  const at = (text) => index.indexOf(text);
  for (const [view, inside] of [["dashboard", 'id="modules"'], ["assignment", 'id="subHistory"'], ["feedback", 'id="feedbackInput"'], ["backup", 'id="importBackupFile"']]) {
    const next = at(`id="view-${views[views.indexOf(view) + 1]}"`);
    assert.ok(at(inside) > at(`id="view-${view}"`) && (next < 0 || at(inside) < next), view);
  }
});
test("2단계 강사 화면 id", () => {
  for (const id of ["tabBtnReview", "panel-review", "reviewSummary", "submissionPasteInput", "importSubmissionBtn", "reviewState", "reviewStatusFilter", "reviewQueue", "exportSubmissionsCsv", "exportFeedbackCsv", "impSubmissionsFile", "impFeedbackFile", "tabBtnSheets", "panel-sheets", "sheetWebAppUrl", "sheetToken", "saveSheetSettingsBtn", "sheetSettingsState", "sheetModeBadge", "sheetPingBtn", "sheetPushBtn", "sheetPullBtn", "sheetState", "csvStudentsBtn", "csvSubmissionsBtn", "csvFeedbackBtn", "csvCurriculumBtn", "impStudentsFile"]) {
    assert.ok(admin.includes(`id="${id}"`), id);
  }
});
test("시트 템플릿이 있고 비밀값 자리는 비어 있다", () => {
  for (const f of ["apps-script-bridge.gs", "schema.md", "students.csv", "submissions.csv", "feedback.csv", "curriculum.csv"]) assert.ok(existsSync(join(root, "sheets-template", f)), f);
  assert.ok(existsSync(join(root, "docs", "google-sheets-setup.md")));
  const gs = read("sheets-template/apps-script-bridge.gs");
  for (const key of ["SPREADSHEET_ID", "SHARED_TOKEN", "NOTIFY_EMAIL"]) assert.match(gs, new RegExp(`${key}: '',`));
  for (const f of textFiles) assert.doesNotMatch(read(f), /[\w.+-]+@(gmail|naver|daum|kakao)\.|macros\/s\/[\w-]{20,}/, f);
});
