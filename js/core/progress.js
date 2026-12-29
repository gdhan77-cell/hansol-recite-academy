// 학생 화면에 보여 줄 진행 계산(순수).
import { getWeek, MAX_WEEK } from "../data/curriculum.js";
import { isForeignFeedback, sortFeedback } from "./feedback.js";
import { countDone } from "./storage.js";
import { STATUS } from "./submission.js";

/** 지금 수강코드로 낸 과제만(코드가 없던 1단계 기록은 포함) */
export function mySubmissions(state) {
  return state.submissions.filter((s) => !s.code || s.code === state.profile.code);
}

/** 지금 수강코드의 피드백만, 최신순 */
export function myFeedback(state) {
  return sortFeedback(state.feedback.filter((fb) => !isForeignFeedback(state.profile, fb)));
}

/** 자기점검 체크 수와 완료 표시를 합친 주차 진행률(0~100) */
export function weekPercent(state, week) {
  const checks = state.progress.rubric[week];
  const done = checks.filter(Boolean).length + (state.progress.done[week] ? 1 : 0);
  return Math.round((done / (getWeek(week).rubric.length + 1)) * 100);
}

export function nextTask(state) {
  if (countDone(state) === MAX_WEEK) return "모든 주차를 마쳤어요. 최종 영상을 올려 보세요.";
  const submitted = new Set(mySubmissions(state).map((s) => s.week));
  const answered = new Set(myFeedback(state).map((fb) => fb.week));
  for (let week = 1; week <= MAX_WEEK; week += 1) {
    const done = state.progress.done[week];
    if (!done && answered.has(week)) return `${week}주차 피드백을 확인해 보세요.`;
    if (!done && submitted.has(week)) return `${week}주차 과제를 냈어요. 학습을 마쳤으면 완료로 표시해 보세요.`;
    if (!done) return `${week}주차 학습을 마치고 과제를 내 보세요.`;
    if (!submitted.has(week) && !answered.has(week)) return `${week}주차 과제를 내 보세요.`;
  }
  return "";
}

/** 피드백이 들어온 주차의 내 과제를 ‘피드백 완료’로 바꾼 새 목록 */
export function markWeekAnswered(state, week) {
  const mine = new Set(mySubmissions(state).map((s) => s.id));
  return state.submissions.map((s) => (mine.has(s.id) && s.week === week ? { ...s, status: STATUS.done } : s));
}
