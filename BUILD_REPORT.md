# BUILD_REPORT — 한솔 시낭송 아카데미 LMS 2단계 · 2.1 내부 운영 보드

## 2.1.0 — 내부 운영 보드 (2026-12-29 · push와 배포는 하지 않음)

- 강사 화면에 운영 요약, ② 수강생 검색·상태·출석·메모, ⑥ 일정 관리, ⑦ 자료실을 더했습니다. 공개 `index.html`은 그대로입니다.
- 새 데이터는 `hansol_academy_ops_v1`에 따로 저장하고, 운영 보드 JSON과 `students-ops.csv`로 백업합니다.
- 구글 시트 표는 여섯 개입니다. `schedule`·`resources`는 처음 보낼 때 만들어집니다.

| 검사 | 결과 |
|---|---|
| `node --test tests/` (Node 20) | 201개 통과(기존 148 + 신규 53), 실패 0 |
| Chromium 자동 조작 점검 | 220개 통과, 콘솔 오류·경고 0건 |
| 가로 넘침 | 강사 화면 탭 7개, 폭 320·390·821·1280, 밝은 화면·다크 화면 모두 0 |
| 조작 요소 높이 | 48px 이상 |

실제 구글 계정에서의 배포와 실제 휴대폰은 확인하지 못했습니다. 아래는 2.0.0 때의 기록이며 숫자와 파일 용량도 그때 값입니다.

---

# 2.0.0 기록

작성일 2026-12-29 · 버전 2.0.0 · 1단계와 2단계 전체 포함 · push와 배포는 하지 않음

## 1단계에서 달라진 것

**새 파일**

- `js/core/textcode.js`(HSF1·HSS1 공통 부호화), `csv.js`(표 네 개의 열과 변환), `sheets.js`(웹앱 요청·응답·병합), `progress.js`(진행률과 추천 할 일)
- `sheets-template/` 6개, `docs/google-sheets-setup.md`
- `tests/submission`, `csv`, `sheets`, `apps-script` 네 개

**넓힌 것**

- 학생 포털: 화면 5개, 차시별 강의 안내, 자기점검 저장, 제출 코드, 과제 상태 배지, 점수 막대
- 강사 화면: ④ 제출·검토, ⑤ 시트 연동, 피드백 번호와 기록에서 다시 복사
- 저장 형식: `progress.rubric`, 제출의 `code·name·selfChecks`, 대장의 `submissions·settings`. 1단계 저장본과 백업도 그대로 읽습니다.
- CSP는 `admin.html`의 `connect-src`만 구글 두 주소로 넓혔고 `index.html`은 그대로입니다.

## 검증 결과

| 검사 | 결과 |
|---|---|
| `node --test tests/` (Node 20) | 148개 통과, 실패 0 (2단계 146 + 법률 문구 테스트 2) |
| Chromium 자동 조작 점검 | 352개 통과, 실패 0 |
| 콘솔 오류·경고 | 0건(연결을 일부러 끊거나 막은 구간 제외) |
| 가로 넘침 | 두 화면의 모든 탭이 390×844, 1280×800에서 0. 320·821 폭도 0 |
| 조작 요소 높이·글자 대비 | 48px 이상, 4.5:1 이상(큰 글자 3:1), 밝은 화면과 다크 화면 |
| `index.html`의 강사 화면 주소 / 금지한 개인정보 문자열 | 0건 / 0건 |

브라우저 점검은 배포와 같은 하위 경로에서 했습니다. 1단계 흐름을 새 화면 구조에 맞춰 다시 돌렸고, 학생 제출 → 강사 접수 → 피드백 → 상태 변경, CSV 왕복(한국어 엑셀의 EUC-KR 파일 포함), 가짜 구글 응답을 이용한 연결·보내기·가져오기·토큰 오류를 더했습니다. Apps Script는 실제 `.gs` 코드를 가짜 시트에서 실행해 대장 → 시트 → 대장 왕복까지 확인했습니다.

## 아직 확인하지 못한 것

- **실제 구글 계정**에서의 웹앱 배포, 권한 승인, 시트 쓰기, 메일 발송
- 실제 아이폰·안드로이드의 문자 앱, 카카오톡·네이버 인앱 브라우저, 사파리

## 사양을 해석하거나 조정한 것

1. **CSV 가져오기 칸**: `#impSubmissionsFile`과 `#impFeedbackFile`이 ④와 ⑤ 양쪽에 지정돼 있으나 한 화면에 같은 id를 둘 수 없습니다. 입력칸은 ⑤에 두고 ④의 버튼이 같은 칸을 엽니다. 결과는 `#reviewState`와 `#sheetState`에 모두 나옵니다.
2. **1단계 테스트 세 개만 고침**: 대장 기본값(`submissions·settings` 추가), 강사 화면의 CSP, 네트워크 사용 위치입니다. 나머지 1단계 테스트는 그대로 통과합니다.
3. **토큰은 백업 파일에서 제외**: 대장 JSON을 남에게 보내도 토큰이 새지 않습니다. 백업을 가져와도 지금 설정은 유지됩니다.
4. **자동 등록 수강생의 기수**: 사양대로 비워 둡니다. ② 탭 [수정]에서 코드 속 기수가 미리 채워지니 확인하고 저장하면 됩니다. 체험용 코드로 온 제출은 수강생으로 등록하지 않습니다.
5. **다시 만든 피드백은 번호를 이어받음**: 같은 수강생·주차를 다시 쓰면 시트에서도 같은 줄이 바뀝니다.
6. **제출 문안의 `점검 항목:` 줄**: 고른 문장이 있을 때만 `자기 점검` 다음에 들어갑니다. 마지막 줄은 늘 `제출 코드:`입니다.
7. **코드 줄이 잘린 문자**: 평문이 온전하면 평문으로 접수합니다. 제출 코드만 붙여넣었는데 글자가 다르면 거부합니다.
8. **Apps Script의 CSV 내보내기**: 표마다 `CSV내보내기_students` 같은 시트를 만드는 방식을 골랐습니다. 그 시트를 바로 CSV로 내려받을 수 있습니다.
9. **수식 실행 방지**: `=`, `+`, `-`, `@`로 시작하는 글은 CSV와 시트에서 앞에 `'`를 붙이고 읽을 때 뗍니다.
10. **차시별 강의 글과 소요 시간**: 사양의 예시에 맞춰 새로 썼습니다. 강사님이 내용을 한 번 읽어 봐 주세요.
11. 1단계에서 조정한 것(강사 문자의 받는 사람은 수강생 번호, 시 제목 필수 등)은 그대로입니다.

## 알려진 한계

- 수강코드·제출 코드·피드백 코드는 편의용이며 DRM이나 본인 확인 수단이 아닙니다.
- 강사 화면에 비밀번호가 없습니다. 대장과 토큰은 강사 브라우저의 localStorage에만 있으며, 같은 `gdhan77-cell.github.io`의 다른 앱도 기술적으로 읽을 수 있습니다.
- 시트 동기화는 버튼을 누를 때만 되고, 양쪽에서 고친 줄은 나중 값이 남으며, 삭제는 옮겨지지 않습니다.
- 학생이 만든 제출 CSV를 가져오면 상태가 학생 쪽 값으로 바뀔 수 있습니다. 바로 되돌리기를 누르거나 상태를 다시 고르면 됩니다.
- 점검 항목은 시트 열에 없어 시트로 가지 않습니다.
- 메모가 길면 문안이 문자 한도(약 2000바이트)를 넘습니다. 이때 카카오톡으로 보내라는 안내가 나옵니다.
- 아이폰·아이패드 사파리는 7일 넘게 쓰지 않은 사이트의 기록을 지울 수 있습니다([WebKit 안내](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)).

## 배포 전에 직접 확인할 것

1. 실제 휴대폰에서 과제 문자를 보내 보고, 받은 글을 그대로 ④ 탭에 붙여넣어 접수되는지
2. 시트를 쓰실 경우 `docs/google-sheets-setup.md`대로 연결한 뒤, 가짜 수강생 한 명으로 보내기와 가져오기
3. 더미 행을 지웠는지

## 파일 목록과 용량(바이트)

| 파일 | 용량 |
|---|---:|
| `README.md` | 7267 |
| `admin.html` | 20159 |
| `css/academy.css` | 17872 |
| `css/admin.css` | 2933 |
| `docs/PRD.md` | 4157 |
| `docs/google-sheets-setup.md` | 7498 |
| `docs/roadmap.md` | 1434 |
| `icons/icon-192.png` | 16371 |
| `icons/icon-512.png` | 45697 |
| `icons/icon-maskable-512.png` | 26784 |
| `index.html` | 22406 |
| `js/academy.js` | 24294 |
| `js/admin/studio.js` | 28760 |
| `js/core/admin-store.js` | 13546 |
| `js/core/codes.js` | 3169 |
| `js/core/csv.js` | 6127 |
| `js/core/feedback.js` | 5564 |
| `js/core/format.js` | 2552 |
| `js/core/progress.js` | 2133 |
| `js/core/sheets.js` | 5364 |
| `js/core/sms.js` | 2055 |
| `js/core/storage.js` | 5826 |
| `js/core/submission.js` | 7899 |
| `js/core/textcode.js` | 2240 |
| `js/data/curriculum.js` | 11490 |
| `js/dom.js` | 6993 |
| `manifest.webmanifest` | 631 |
| `package.json` | 152 |
| `robots.txt` | 26 |
| `sheets-template/apps-script-bridge.gs` | 18616 |
| `sheets-template/curriculum.csv` | 4174 |
| `sheets-template/feedback.csv` | 308 |
| `sheets-template/schema.md` | 3043 |
| `sheets-template/students.csv` | 250 |
| `sheets-template/submissions.csv` | 383 |
| `sw.js` | 3165 |
| `tests/admin-store.test.mjs` | 11700 |
| `tests/apps-script.test.mjs` | 13279 |
| `tests/codes.test.mjs` | 3534 |
| `tests/csv.test.mjs` | 4957 |
| `tests/curriculum.test.mjs` | 2840 |
| `tests/feedback.test.mjs` | 6030 |
| `tests/html.test.mjs` | 9629 |
| `tests/sheets.test.mjs` | 6058 |
| `tests/sms.test.mjs` | 4700 |
| `tests/storage.test.mjs` | 7685 |
| `tests/submission.test.mjs` | 6598 |
| **합계(이 보고서 제외)** | **408348** |


## 배포 전 반영 — 법률(샘문 경업금지가처분) 스티어링 (2026-12-29)

가처분 결정 전에는 실제 모집·개설·수납을 하지 않는다는 최신 지시에 따라, 전달된 2단계 산출물의 문구를 다음과 같이 바꿔 배포했다. 기능·흐름은 그대로다.

- 공개 `index.html`: 상단 고지 띠·히어로 배지·운영 현황 섹션에 **「내부 준비 · 비공개 베타 — 가처분 결정 전 실제 모집·개설·수납 미오픈」** 표시. 입금 계좌 카드·계좌번호 복사·신청 문안 폼·문자 신청 버튼·"수강 신청" CTA·"계좌로 베타 수강료를 입금합니다" 안내를 모두 제거했다. FAQ 7개(지금 신청·수납할 수 있나요? → 아니요)로 교체. `js/academy.js`에서 `initApply()` 제거.
- 강사 전용 `admin.html`: 상단 배너에 같은 상태를 명시하고, 향후 정식 오픈용 계좌(`3333 0616 7490 8`, 카카오뱅크·한경동)와 신청 안내 문안을 **「정식 오픈 전 내부 준비용 템플릿」** 배지가 붙은 카드(`#openTemplateCard`)에만 두었다. 복사 버튼 2개(`#copyTplAcct`, `#copyTplMsgBtn`)는 `js/admin/studio.js`의 `initOpenTemplate()`이 연결한다.
- `tests/html.test.mjs`: 랜딩 필수 id에서 신청 폼 id 제거, FAQ 7개, 템플릿 카드 id, 공개 화면 금지어(`3333`, `입금`, `수강료`, `모집 중`, `계좌`, `sms:01087109935`, `copyAcct`, `smsApply`) 0건 검사 추가.
- 계좌 상수(`3333…`)를 공개 모듈 `js/data/curriculum.js`에서 강사 전용 `js/admin/internal.js`로 옮겨, `index.html`과 고객 화면 모듈에는 계좌·입금·수강료 문구가 없게 했다(테스트 검사).
- README·docs/PRD에 같은 운영 상태를 명시.
- 재검증: `node --test tests/` 147/147, 독립 Playwright(로컬·라이브 각각) 231/231 — 아래 "2단계 검증"에 포함.
