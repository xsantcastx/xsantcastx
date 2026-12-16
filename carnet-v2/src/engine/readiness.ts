// "Ready for the exam": 5 mock exams passed in a row (3 mistakes or fewer each)
// with an average of 2 mistakes or fewer over the last 5.
import type { MockResult } from "./types";

export const PASS_MAX_MISTAKES = 3;
export const READY_STREAK = 5;
export const READY_AVG = 2;

export function readiness(sims: MockResult[]) {
  const last = sims.slice(-READY_STREAK);
  let streak = 0;
  for (let i = sims.length - 1; i >= 0 && sims[i].e <= PASS_MAX_MISTAKES; i--) streak++;
  const avg = last.length ? last.reduce((t, s) => t + s.e, 0) / last.length : null;
  const ready = streak >= READY_STREAK && avg !== null && avg <= READY_AVG;
  /** 0..1, for the readiness ring. */
  const progress = ready ? 1 : Math.min(streak, READY_STREAK) / READY_STREAK;
  return { last, streak, avg, ready, progress };
}
