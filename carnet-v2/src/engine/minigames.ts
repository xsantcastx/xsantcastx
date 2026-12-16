// Mini-games: quick, timed rounds on road signs. Pure helpers (round building, rewards) so they can be tested.
import type { Rng, State } from "./types";
import { recordXp } from "./streak";
import { recordActivity } from "./gems";

export type GameId = "senal" | "grupo";
export const GAME_SECS = 60;
/** XP for a game: 1 per correct answer, capped so games never replace lessons. */
export const GAME_XP_CAP = 15;

export interface SignLike { kind: string; group: string }

export function shuffle<T>(a: T[], rng: Rng): T[] {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}

/** A name-the-sign round: the sign plus three options (distractors from the same group first). */
export function nameRound<T extends SignLike>(pool: T[], rng: Rng, avoid?: string): { sign: T; options: T[] } {
  const cands = pool.filter((x) => x.kind !== avoid);
  const sign = cands[Math.floor(rng() * cands.length)];
  const same = shuffle(pool.filter((x) => x.kind !== sign.kind && x.group === sign.group), rng);
  const other = shuffle(pool.filter((x) => x.kind !== sign.kind && x.group !== sign.group), rng);
  const options = shuffle([sign, ...same.concat(other).slice(0, 2)], rng);
  return { sign, options };
}

/** A sort-the-sign round: any sign whose group is one of the given buttons. */
export function groupRound<T extends SignLike>(pool: T[], groups: string[], rng: Rng, avoid?: string): T {
  const cands = pool.filter((x) => groups.includes(x.group) && x.kind !== avoid);
  return cands[Math.floor(rng() * cands.length)];
}

/** Ends a game: XP (capped), today's activity, best score. Returns the new state and the XP given. */
export function finishGame(s: State, id: GameId, score: number, now: Date): { state: State; xp: number; best: boolean } {
  const xp = Math.min(GAME_XP_CAP, Math.max(0, score));
  const prev = s.mg?.[id] ?? 0;
  const g = s.g ? { ...s.g, xp: s.g.xp + xp } : s.g;
  let next: State = { ...s, g, mg: { ...s.mg, [id]: Math.max(prev, score) } };
  if (xp > 0) next = recordActivity(recordXp(next, now, xp), now, score);
  return { state: next, xp, best: score > prev && score > 0 };
}
