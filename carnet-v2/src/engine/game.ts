// Motivation layer: XP, levels, daily streak, answer streak and badges. Ported from v1.
// Pure: takes the state and a clock, returns the new state plus events for the UI to celebrate.
import type { GameState, Rng } from "./types";

/** XP needed for each level; names live in i18n (level.0 ... level.9). */
export const LEVEL_XP = [0, 40, 120, 260, 500, 850, 1300, 1900, 2700, 3800] as const;
export const COMBO_MILESTONES = [5, 10, 15, 20, 30, 50] as const;
export const BADGE_IDS = ["first", "c5", "c10", "c20", "d3", "d7", "sim1", "apto", "zero", "m50", "m150", "ready"] as const;
export type BadgeId = (typeof BADGE_IDS)[number];

export type GameEvent =
  | { type: "badge"; id: BadgeId }
  | { type: "level"; level: number }
  | { type: "day"; days: number }
  | { type: "combo"; n: number }
  | { type: "lost"; n: number }
  | { type: "roast" }
  | { type: "brag" };

export const newGame = (): GameState => ({ xp: 0, combo: 0, best: 0, day: null, days: 0, b: {} });

export function levelFor(xp: number) {
  let n = 0;
  while (n + 1 < LEVEL_XP.length && xp >= LEVEL_XP[n + 1]) n++;
  const from = LEVEL_XP[n];
  const to = n + 1 < LEVEL_XP.length ? LEVEL_XP[n + 1] : null;
  return { n, from, to, pct: to === null ? 100 : Math.round(((xp - from) * 100) / (to - from)) };
}

/** v1 day key: local "YYYY-M-D" (no zero padding). */
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** ISO week id, e.g. "2026-W51". */
export function weekId(d: Date): string {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, "0")}`;
}

export const weekXp = (g: GameState, now: Date) => (g.wk && g.wk.id === weekId(now) ? g.wk.xp : 0);

/** Days in a row, counting today or yesterday as still alive. */
export function dayStreak(g: GameState, now: Date) {
  const yesterday = new Date(now.getTime() - 864e5);
  return g.day === dayKey(now) || g.day === dayKey(yesterday) ? g.days : 0;
}

class Tx {
  events: GameEvent[] = [];
  constructor(public g: GameState) {}
  award(id: BadgeId, now: Date) {
    if (this.g.b[id]) return;
    this.g.b = { ...this.g.b, [id]: now.getTime() };
    this.events.push({ type: "badge", id });
  }
  addXp(n: number, now: Date) {
    const before = levelFor(this.g.xp).n;
    this.g.xp += n;
    this.g.wk = { id: weekId(now), xp: weekXp(this.g, now) + n };
    const after = levelFor(this.g.xp).n;
    if (after > before) this.events.push({ type: "level", level: after });
  }
  touchDay(now: Date) {
    const today = dayKey(now);
    if (this.g.day === today) return;
    const yesterday = dayKey(new Date(now.getTime() - 864e5));
    this.g.days = this.g.day === yesterday ? this.g.days + 1 : 1;
    this.g.day = today;
    this.g.bd = Math.max(this.g.bd ?? 0, this.g.days);
    if (this.g.days >= 2) this.events.push({ type: "day", days: this.g.days });
    if (this.g.days >= 3) this.award("d3", now);
    if (this.g.days >= 7) this.award("d7", now);
  }
}

/**
 * Applies one answer. live = answered in practice (gets instant feedback);
 * mock-exam answers are applied afterwards with live = false and stay quiet.
 */
export function applyAnswer(
  game: GameState, ok: boolean, live: boolean, masteredCount: number, now: Date, rng: Rng,
) {
  const tx = new Tx({ ...game });
  const g = tx.g;
  tx.touchDay(now);
  tx.award("first", now);
  if (live) {
    if (!ok && g.combo < 5) tx.events.push({ type: "roast" });
    else if (ok && rng() < 0.35 && !COMBO_MILESTONES.includes((g.combo + 1) as never))
      tx.events.push({ type: "brag" });
  }
  if (ok) {
    g.combo++;
    g.best = Math.max(g.best, g.combo);
    tx.addXp(10 + Math.min(g.combo, 10), now);
    if (live && COMBO_MILESTONES.includes(g.combo as never)) tx.events.push({ type: "combo", n: g.combo });
    if (g.combo >= 5) tx.award("c5", now);
    if (g.combo >= 10) tx.award("c10", now);
    if (g.combo >= 20) tx.award("c20", now);
  } else {
    if (live && g.combo >= 5) tx.events.push({ type: "lost", n: g.combo });
    g.combo = 0;
    tx.addXp(2, now);
  }
  if (masteredCount >= 50) tx.award("m50", now);
  if (masteredCount >= 150) tx.award("m150", now);
  return { game: g, events: tx.events };
}

/** After a mock exam: badge for finishing, passing, and a perfect run; bonus XP for a pass. */
export function applyMock(game: GameState, mistakes: number, now: Date) {
  const tx = new Tx({ ...game });
  tx.award("sim1", now);
  if (mistakes <= 3) {
    tx.award("apto", now);
    tx.addXp(mistakes ? 50 : 100, now);
  }
  if (!mistakes) tx.award("zero", now);
  return { game: tx.g, events: tx.events };
}
