// Spaced repetition, Leitner style, ported unchanged from v1.
// A miss comes back next round. Correct answers push a question 2, 4, 8... rounds out.
// A question you missed only counts as mastered after 3 correct in a row in different rounds,
// then it resurfaces now and then as a check.
import type { Answer, Rng, State } from "./types";

export const GAP = [1, 2, 4, 8, 16, 32] as const;
const MAX_MISTAKES_PER_ROUND = 7;
const MAX_CHECKS_PER_ROUND = 2;

export const streakOf = (a: Answer | undefined): number =>
  !a ? 0 : a[3] != null ? a[3] : a[2] ? 1 : 0;

/** Correct answers in a row needed to master: 3 if it was ever missed, otherwise 2. */
const needed = (a: Answer) => (a[1] > 0 ? 3 : 2);

export const isPending = (s: State, id: string) => {
  const a = s.ans[id];
  return !!a && a[1] > 0 && streakOf(a) < 3;
};
export const isMastered = (s: State, id: string) => {
  const a = s.ans[id];
  return !!a && streakOf(a) >= needed(a);
};
/** +1 because rounds are picked before the round counter moves. */
export const isDue = (s: State, id: string) => {
  const a = s.ans[id];
  return !a || (a[4] || 0) <= (s.round || 0) + 1;
};

/** Returns a new state with this answer recorded. */
export function record(s: State, id: string, ok: boolean): State {
  const a: Answer = [...(s.ans[id] ?? [0, 0, 0, 0, 0])] as Answer;
  const st = streakOf(a);
  a[ok ? 0 : 1]++;
  a[2] = ok ? 1 : 0;
  a[3] = ok ? st + 1 : 0;
  const r = s.round || 0;
  a[4] = ok ? r + (a[1] > 0 ? GAP[Math.min(a[3], 5)] : 3 * a[3]) : r + 1;
  return { ...s, ans: { ...s.ans, [id]: a } };
}

export function shuffle<T>(list: T[], rng: Rng): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Picks a practice round of n questions from pool, in this order of priority:
 * due mistakes (max 7, weakest first), checks on mastered mistakes (max 2), unseen,
 * seen-but-not-mastered that are due, then everything else by due round.
 */
export function pickRound(s: State, pool: string[], n: number, rng: Rng): string[] {
  const st = (id: string) => streakOf(s.ans[id]);
  const mistakes = shuffle(pool.filter((id) => isPending(s, id) && isDue(s, id)), rng)
    .sort((a, b) => st(a) - st(b))
    .slice(0, MAX_MISTAKES_PER_ROUND);
  const checks = shuffle(
    pool.filter((id) => isMastered(s, id) && s.ans[id][1] > 0 && isDue(s, id)),
    rng,
  ).slice(0, MAX_CHECKS_PER_ROUND);
  const unseen = shuffle(pool.filter((id) => !s.ans[id]), rng);
  const learning = shuffle(
    pool.filter((id) => s.ans[id] && !isPending(s, id) && !isMastered(s, id) && isDue(s, id)),
    rng,
  );
  const rest = shuffle(pool.filter((id) => s.ans[id]), rng).sort(
    (a, b) => (s.ans[a][4] || 0) - (s.ans[b][4] || 0),
  );
  const out = [...mistakes];
  for (const list of [checks, unseen, learning, rest])
    for (const id of list) {
      if (out.length >= n) break;
      if (!out.includes(id)) out.push(id);
    }
  return shuffle(out, rng);
}

export function topicStats(s: State, ids: string[]) {
  let ok = 0, ko = 0, seen = 0, mastered = 0;
  for (const id of ids) {
    const a = s.ans[id];
    if (!a) continue;
    seen++;
    ok += a[0];
    ko += a[1];
    if (isMastered(s, id)) mastered++;
  }
  return { total: ids.length, seen, mastered, pct: ok + ko ? Math.round((ok * 100) / (ok + ko)) : null };
}
