/**
 * 한솔 시낭송 아카데미 — 구글 시트 연결 스크립트
 *
 * 설정 순서(자세한 설명은 docs/google-sheets-setup.md)
 * 1. 시트 준비: 새 스프레드시트에서 확장 프로그램 → Apps Script를 엽니다.
 * 2. 붙여넣기: 이 파일 내용을 모두 붙여넣고 저장합니다. 스프레드시트를 새로고침하면
 *    ‘한솔 아카데미’ 메뉴가 생깁니다. ‘시트 준비(머리글)’를 한 번 누르세요.
 * 3. 토큰: 아래 CONFIG.SHARED_TOKEN에 길고 임의인 글자를 넣고 저장합니다.
 * 4. 배포: 배포 → 새 배포 → 웹 앱, 실행 계정 ‘나’, 액세스 권한 ‘모든 사용자’.
 *    코드를 고친 뒤에는 배포 관리에서 새 버전으로 다시 배포해야 반영됩니다.
 *
 * 실제 토큰과 이메일은 이 스크립트 안에만 적고, 저장소·문서·대화에는 적지 마세요.
 */
const CONFIG = {
  SPREADSHEET_ID: '',   // 비우면 이 스크립트가 붙은 스프레드시트 사용 (또는 시트 ID 직접 입력)
  SHARED_TOKEN: '',     // TODO: 길고 임의인 문자열 (실제 값은 저장소·문서·대화에 적지 말 것)
  NOTIFY_EMAIL: '',     // TODO: 새 제출 알림 받을 이메일 (비우면 알림 안 보냄)
  TIMEZONE: 'Asia/Seoul',
  TABLES: {
    students:    { sheet: 'students',    key: '코드',     headers: ['코드','수강생명','기수','연락처','입금확인','발급일','만료','메모'] },
    submissions: { sheet: 'submissions', key: '제출ID',   headers: ['제출ID','수강코드','수강생명','주차','시제목','녹음링크','과제메모','자기점검','제출일','상태'] },
    feedback:    { sheet: 'feedback',    key: '피드백ID', headers: ['피드백ID','수강코드','수강생명','주차','호흡발성','표준발음','해석감정','휴지강약','완성도','코멘트','강사','작성일'] },
    curriculum:  { sheet: 'curriculum',  key: '주차',     headers: ['주차','제목','부제','요약','학습목표','연습드릴','추천시','자기점검'] },
    schedule:    { sheet: 'schedule',    key: '일정ID',   headers: ['일정ID','날짜','시간','종류','제목','기수','담당','상태','메모'] },
    resources:   { sheet: 'resources',   key: '자료ID',   headers: ['자료ID','제목','분류','링크','내용','기수','주차','공개범위','메모'] }
  }
};

// ‘시트 준비’로 만드는 핵심 표. 일정·자료실 표는 처음 보내거나 CSV로 주고받을 때 만든다.
const CORE_TABLES = ['students','submissions','feedback','curriculum'];
const OPS_TABLES = ['schedule','resources'];

// 시트 열 순서와 같은 영문 필드 이름
const FIELDS = {
  students:    ['code','name','cohort','contact','paid','createdAt','expiryLabel','note'],
  submissions: ['id','code','name','week','poem','url','note','self','date','status'],
  feedback:    ['feedbackId','code','name','week','breath','pronunciation','interpretation','rhythm','finish','comment','mentor','at'],
  curriculum:  ['week','title','subtitle','summary','goals','drills','poems','rubric'],
  schedule:    ['id','date','time','type','title','cohort','owner','status','memo'],
  // 자료의 주차는 ‘1주차’ 같은 글이라 숫자 열 week와 이름을 나눈다
  resources:   ['id','title','category','url','body','cohort','weekTag','visibility','note']
};
const NUMBER_FIELDS = ['week','self','breath','pronunciation','interpretation','rhythm','finish'];
const LIST_FIELDS = ['goals','drills','poems','rubric'];
const IMPORT_SHEET = 'CSV가져오기';
const EXPORT_SHEET_PREFIX = 'CSV내보내기_';

/* ---------- 메뉴 ---------- */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('한솔 아카데미')
    .addItem('시트 준비(머리글)', 'setupSheets')
    .addItem('CSV 가져오기(CSV가져오기 시트)', 'menuImportCsv')
    .addItem('CSV 내보내기(CSV내보내기 시트)', 'menuExportCsv')
    .addItem('새 제출 알림 메일 보내기', 'menuNotify')
    .addToUi();
}

function menuImportCsv() { importFromCsvSheet_(); }
function menuExportCsv() { exportToCsvSheet_(); }

/** 상태가 ‘제출됨’인 과제를 모아 알림 메일 한 통으로 보낸다. */
function menuNotify() {
  const waiting = readTable_('submissions').filter(function (s) { return s.status === '제출됨'; });
  let message = '검토를 기다리는 제출이 없어요.';
  if (waiting.length) {
    message = sendNewSubmissionMail_(waiting)
      ? '제출 ' + waiting.length + '건의 알림 메일을 보냈어요.'
      : '메일을 보내지 못했어요. CONFIG.NOTIFY_EMAIL을 확인해 주세요.';
  }
  SpreadsheetApp.getUi().alert(message);
}

/* ---------- 시트 준비 ---------- */

function getBook_() {
  return CONFIG.SPREADSHEET_ID ? SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID) : SpreadsheetApp.getActive();
}

/** 핵심 4개 시트와 머리글을 준비한다. 있던 데이터는 그대로 두고, 머리글이 다르면 멈춘다. */
function setupSheets() {
  CORE_TABLES.forEach(ensureSheet_);
}

function ensureSheet_(table) {
  const spec = CONFIG.TABLES[table];
  const book = getBook_();
  const sheet = book.getSheetByName(spec.sheet) || book.insertSheet(spec.sheet);
  const head = sheet.getRange(1, 1, 1, spec.headers.length);
  const current = head.getValues()[0].map(cleanHeader_);
  if (current.every(function (h) { return h === ''; })) {
    if (sheet.getLastRow() > 1) throw new Error(spec.sheet + ' 시트의 1행이 비어 있어요. 1행에 템플릿 머리글을 넣어 주세요.');
    head.setValues([spec.headers]);
  } else if (!sameHeaders_(current, spec.headers)) {
    throw new Error(spec.sheet + ' 시트의 머리글이 템플릿과 달라요. 1행을 확인해 주세요.');
  }
  head.setFontWeight('bold').setBackground('#f5eddd');
  sheet.setFrozenRows(1);
  return sheet;
}

function cleanHeader_(value) {
  return String(value === null || value === undefined ? '' : value).replace(/^\uFEFF/, '').trim();
}

function sameHeaders_(row, headers) {
  const cells = row.map(cleanHeader_);
  while (cells.length > headers.length && cells[cells.length - 1] === '') cells.pop();
  return cells.length === headers.length && cells.every(function (h, i) { return h === headers[i]; });
}

/* ---------- CSV ---------- */

function parseCsv_(text) {
  const src = String(text === null || text === undefined ? '' : text).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  function endRow() {
    row.push(cell);
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
    cell = '';
  }
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') endRow();
    else if (ch !== '\r') cell += ch;
  }
  if (cell !== '' || row.length) endRow();
  return rows;
}

function toCsv_(rows) {
  return rows.map(function (row) {
    return row.map(function (value) {
      const text = String(value === null || value === undefined ? '' : value);
      return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }).join(',') + '\r\n';
  }).join('');
}

/* ---------- 레코드와 행 ---------- */

/** 시트가 날짜·시간으로 바꿔 둔 칸을 다시 글자로 되돌린다. */
function formatDate_(date, timezone, pattern) {
  if (typeof Utilities !== 'undefined') return Utilities.formatDate(date, timezone, pattern);
  const iso = new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString(); // 시험 환경 전용(한국 시간)
  if (pattern === 'HH:mm') return iso.slice(11, 16);
  return pattern.length > 10 ? iso.slice(0, 19).replace('T', ' ') : iso.slice(0, 10);
}

function cellText_(value, field) {
  if (value === null || value === undefined) return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    // 날짜 칸은 스프레드시트의 시간대로 읽어야 하루가 밀리지 않는다
    const book = getBook_();
    const zone = book && book.getSpreadsheetTimeZone ? book.getSpreadsheetTimeZone() : CONFIG.TIMEZONE;
    return formatDate_(value, zone, field === 'time' ? 'HH:mm' : 'yyyy-MM-dd');
  }
  return String(value);
}

/** 수강생이 적은 =IMPORTXML(...) 같은 글이 수식으로 실행되지 않게 앞에 '를 붙인다. */
function guardFormula_(text) { return /^'*[=+\-@]/.test(text) ? "'" + text : text; }
function unguardFormula_(text) { return /^'+[=+\-@]/.test(text) ? text.slice(1) : text; }

/** ‘끊어 읽기( / )’의 빗금에서는 나누지 않는다. */
function splitList_(text) {
  return String(text).replace(/\( \/ \)/g, '(\u0000)').split(' / ')
    .map(function (s) { return s.replace(/\u0000/g, ' / ').trim(); })
    .filter(function (s) { return s !== ''; });
}

function poemText_(poem) {
  return typeof poem === 'string' ? poem : poem.title + ' — ' + poem.poet + ' (' + poem.years + ')';
}

function recordToRow_(table, record) {
  return FIELDS[table].map(function (field) {
    let value = record[field];
    if (value === undefined && record.scores) value = record.scores[field];
    if (value === undefined && field === 'weekTag') value = record.week;
    if (field === 'paid') return value === true ? 'Y' : 'N';
    if (LIST_FIELDS.indexOf(field) >= 0 && Array.isArray(value)) return guardFormula_(value.map(poemText_).join(' / '));
    if (NUMBER_FIELDS.indexOf(field) >= 0) return value === undefined || value === null || value === '' ? '' : Number(value);
    return guardFormula_(cellText_(value, field));
  });
}

function rowToRecord_(table, row) {
  const record = {};
  FIELDS[table].forEach(function (field, i) {
    const text = unguardFormula_(cellText_(row[i], field));
    if (field === 'paid') record[field] = /^(y|yes|예|true)$/i.test(text.trim());
    else if (LIST_FIELDS.indexOf(field) >= 0) record[field] = splitList_(text);
    else if (NUMBER_FIELDS.indexOf(field) >= 0) record[field] = text.trim() === '' ? '' : Number(text);
    else record[field] = text;
  });
  return record;
}

/* ---------- 표 읽기·합치기 ---------- */

/** 머리글을 뺀 시트 값. 키가 빈 줄은 건너뛴다. */
function readRows_(table) {
  const width = CONFIG.TABLES[table].headers.length;
  const sheet = ensureSheet_(table);
  const count = sheet.getLastRow() - 1;
  if (count < 1) return [];
  return sheet.getRange(2, 1, count, width).getValues();
}

function readTable_(table) {
  return readRows_(table)
    .filter(function (row) { return cellText_(row[0]).trim() !== ''; })
    .map(function (row) { return rowToRecord_(table, row); });
}

/** 첫 줄이 머리글이면 true, 데이터면 false, 다른 표의 머리글이면 null */
function detectHeader_(table, row) {
  const headers = CONFIG.TABLES[table].headers;
  if (sameHeaders_(row, headers)) return true;
  const known = Object.keys(CONFIG.TABLES).reduce(function (all, t) { return all.concat(CONFIG.TABLES[t].headers, FIELDS[t]); }, []);
  const looksLikeHeader = row.map(cleanHeader_).some(function (h) { return known.indexOf(h) >= 0; });
  return row.length !== headers.length || looksLikeHeader ? null : false;
}

/** 키 열 기준으로 합친다. 같은 키는 새 값으로 바꾸고, 새 키는 뒤에 더한다. */
function mergeRows_(table, rows) {
  if (!rows || !rows.length) return { ok: true, added: 0, updated: 0, total: readTable_(table).length };
  const width = CONFIG.TABLES[table].headers.length;
  const header = detectHeader_(table, rows[0]);
  if (header === null) return { ok: false, error: '머리글이 템플릿과 달라요.' };

  // 있던 줄과 새 줄을 같은 모양으로 맞춘다(날짜 글자·수식 방지)
  const tidy = function (row) { return recordToRow_(table, rowToRecord_(table, row)); };
  const merged = readRows_(table).map(tidy);
  const position = {};
  merged.forEach(function (row, i) { if (row[0] !== '') position['k:' + row[0]] = i; });
  let added = 0;
  let updated = 0;
  rows.slice(header ? 1 : 0).forEach(function (raw) {
    const row = tidy(raw);
    if (row[0] === '') return;
    const key = 'k:' + row[0];
    if (key in position) {
      merged[position[key]] = row;
      updated++;
    } else {
      position[key] = merged.length;
      merged.push(row);
      added++;
    }
  });

  if (added + updated) writeRows_(ensureSheet_(table), table, merged, width);
  return { ok: true, added: added, updated: updated, total: Object.keys(position).length };
}

function writeRows_(sheet, table, rows, width) {
  const needed = rows.length + 1;
  if (sheet.getMaxRows && sheet.getMaxRows() < needed) sheet.insertRowsAfter(sheet.getMaxRows(), needed - sheet.getMaxRows());
  // 글자 열은 ‘일반 텍스트’로 두어 전화번호의 0과 날짜가 바뀌지 않게 한다
  FIELDS[table].forEach(function (field, i) {
    if (NUMBER_FIELDS.indexOf(field) < 0) sheet.getRange(2, i + 1, rows.length, 1).setNumberFormat('@');
  });
  sheet.getRange(2, 1, rows.length, width).setValues(rows);
}

/* ---------- 메뉴 동작: CSV 시트 ---------- */

function importFromCsvSheet_() {
  const ui = SpreadsheetApp.getUi();
  const book = getBook_();
  let sheet = book.getSheetByName(IMPORT_SHEET);
  if (!sheet) {
    book.insertSheet(IMPORT_SHEET);
    ui.alert('‘' + IMPORT_SHEET + '’ 시트를 만들었어요. A1 칸부터 CSV 내용을 머리글까지 붙여넣은 뒤 다시 눌러 주세요.');
    return;
  }
  let rows = sheet.getLastRow() ? sheet.getDataRange().getValues() : [];
  // CSV 글을 그대로 붙여넣어 한 칸에 한 줄씩 들어간 경우
  if (rows.length && rows[0].slice(1).every(function (v) { return cleanHeader_(v) === ''; })) {
    rows = parseCsv_(rows.map(function (r) { return cellText_(r[0]); }).join('\n'));
  }
  const table = rows.length ? Object.keys(CONFIG.TABLES).filter(function (t) { return sameHeaders_(rows[0], CONFIG.TABLES[t].headers); })[0] : null;
  if (!table) {
    ui.alert('어느 표인지 알 수 없어요. 첫 줄에 템플릿의 머리글이 그대로 있는지 확인해 주세요.');
    return;
  }
  const result = mergeRows_(table, rows);
  ui.alert(result.ok
    ? table + ' 시트에 넣었어요. 추가 ' + result.added + '건, 수정 ' + result.updated + '건, 모두 ' + result.total + '건입니다.'
    : result.error);
}

/** 표마다 ‘CSV내보내기_이름’ 시트를 새로 채운다. 그 시트를 열고 파일 → 다운로드 → CSV를 고르면 된다. */
function exportToCsvSheet_() {
  const book = getBook_();
  const tables = Object.keys(CONFIG.TABLES);
  tables.forEach(function (table) {
    const headers = CONFIG.TABLES[table].headers;
    const rows = readTable_(table).map(function (record) { return recordToRow_(table, record); });
    const name = EXPORT_SHEET_PREFIX + table;
    const sheet = book.getSheetByName(name) || book.insertSheet(name);
    sheet.clear();
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    if (rows.length) writeRows_(sheet, table, rows, headers.length);
  });
  SpreadsheetApp.getUi().alert('CSV내보내기 시트 ' + tables.length + '개를 새로 채웠어요. 필요한 시트를 열고 파일 → 다운로드 → 쉼표로 구분된 값(.csv)을 고르세요.');
}

/* ---------- 알림 메일 ---------- */

/** 제출 한 건 또는 여러 건을 메일 한 통으로 알린다. 못 보내면 false */
function sendNewSubmissionMail_(sub) {
  const list = Array.isArray(sub) ? sub : [sub];
  if (!CONFIG.NOTIFY_EMAIL || !list.length || !list[0]) return false;
  const body = list.map(function (s) {
    return [
      '수강생: ' + (s.name || ''),
      '주차: ' + (s.week || '') + '주차',
      '시 제목: ' + (s.poem || ''),
      '제출일: ' + (s.date || ''),
      '과제 메모: ' + (s.note || '(적지 않음)'),
      '녹음·영상 링크: ' + (s.url || '없음')
    ].join('\n');
  }).join('\n\n----------\n\n');
  try {
    MailApp.sendEmail({ to: CONFIG.NOTIFY_EMAIL, subject: '[한솔 시낭송 아카데미] 새 과제 제출', body: body });
    return true;
  } catch (error) {
    return false;
  }
}

/* ---------- 웹앱 ---------- */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function checkToken_(token) {
  return CONFIG.SHARED_TOKEN !== '' && String(token) === CONFIG.SHARED_TOKEN;
}

function tokenError_(token) {
  if (CONFIG.SHARED_TOKEN === '') return 'token_not_configured';
  return checkToken_(token) ? '' : 'unauthorized';
}

function doGet(e) {
  const parameter = (e && e.parameter) || {};
  const action = parameter.action || 'ping';
  if (action === 'ping') {
    return json_({
      ok: true,
      action: 'ping',
      tables: CORE_TABLES,
      opsTables: OPS_TABLES,
      time: formatDate_(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
      timezone: CONFIG.TIMEZONE
    });
  }
  if (action !== 'list') return json_({ ok: false, error: 'unknown_action' });

  const denied = tokenError_(parameter.token);
  if (denied) return json_({ ok: false, error: denied });
  try {
    const result = { ok: true };
    CORE_TABLES.forEach(function (table) { result[table] = readTable_(table); });
    // 아직 만들지 않은 일정·자료실 시트는 읽기만으로 만들지 않는다
    OPS_TABLES.forEach(function (table) {
      if (getBook_().getSheetByName(CONFIG.TABLES[table].sheet)) result[table] = readTable_(table);
    });
    return json_(result);
  } catch (error) {
    return json_({ ok: false, error: 'sheet_error', detail: String(error.message || error) });
  }
}

function doPost(e) {
  let request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (error) {
    return json_({ ok: false, error: 'bad_json' });
  }
  if (!request || typeof request !== 'object') return json_({ ok: false, error: 'bad_json' });
  const denied = tokenError_(request.token);
  if (denied) return json_({ ok: false, error: denied });

  const data = request.payload || request;
  if (request.action === 'notify') {
    return json_({ ok: true, notified: sendNewSubmissionMail_(data.submission) });
  }
  if (request.action !== 'sync') return json_({ ok: false, error: 'unknown_action' });
  return sync_(data);
}

/** 두 곳에서 동시에 보내도 줄이 섞이지 않게 잠그고 합친다. */
function sync_(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (error) {
    return json_({ ok: false, error: 'busy' });
  }
  const counts = {};
  let fresh = [];
  try {
    // 일정·자료는 보낸 쪽이 배열로 담았을 때만 다룬다
    const tables = ['students', 'submissions', 'feedback'].concat(OPS_TABLES.filter(function (table) { return Array.isArray(data[table]); }));
    // 쓰기 전에 다룰 시트의 머리글을 모두 확인해 일부만 저장되는 일을 막는다
    tables.forEach(ensureSheet_);
    const known = readTable_('submissions').map(function (s) { return s.id; });
    fresh = (Array.isArray(data.submissions) ? data.submissions : []).filter(function (s) { return known.indexOf(String(s.id)) < 0; });
    tables.forEach(function (table) {
      const records = Array.isArray(data[table]) ? data[table] : [];
      const rows = records.map(function (record) { return recordToRow_(table, record); });
      const result = mergeRows_(table, [CONFIG.TABLES[table].headers].concat(rows));
      if (!result.ok) throw new Error(result.error);
      counts[table] = result.added + result.updated;
    });
  } catch (error) {
    return json_({ ok: false, error: 'sheet_error', detail: String(error.message || error) });
  } finally {
    lock.releaseLock();
  }
  if (fresh.length) sendNewSubmissionMail_(fresh); // 메일 실패는 저장 결과에 영향을 주지 않는다
  return json_({ ok: true, counts: counts });
}
