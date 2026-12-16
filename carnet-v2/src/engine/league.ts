// Leagues, on real players only. A tier is a rank earned from total XP (like a ladder).
// The weekly table comes from the shared online ranking; nothing here invents players or numbers.
import type { State } from "./types";
import { weekId } from "./game";

/** Total XP needed for each tier: Hierro, Bronce, Plata, Oro, Platino, Esmeralda, Diamante. */
export const TIER_XP = [0, 300, 1000, 2500, 5000, 9000, 15000] as const;
export const TIER_COUNT = TIER_XP.length;
export const TOP_TIER = TIER_COUNT - 1;
/** A weekly table with fewer players than this gets the honest small-numbers note. */
export const SMALL_TABLE = 5;

/** Tier index 0..6 for a total XP. */
export function tierFor(xp: number): number {
  let t = 0;
  for (let i = 1; i < TIER_COUNT; i++) if (xp >= TIER_XP[i]) t = i;
  return t;
}

/** The next tier and the XP still missing for it; null at the top tier. */
export function nextTier(xp: number): { tier: number; need: number } | null {
  const t = tierFor(xp);
  return t >= TOP_TIER ? null : { tier: t + 1, need: TIER_XP[t + 1] - Math.max(0, xp) };
}

/** A row of the online ranking. */
export interface RankRow { id: string; alias: string; xp: number; weekXp: number; level?: number; best?: number }
export type Ranked = RankRow & { pos: number; me: boolean };

function rankBy(rows: RankRow[], meUid: string | null | undefined, key: "weekXp" | "xp") {
  const other = key === "weekXp" ? "xp" : "weekXp";
  const sorted = [...rows].sort((a, b) => b[key] - a[key] || b[other] - a[other] || a.id.localeCompare(b.id));
  const ranked: Ranked[] = sorted.map((r, i) => ({ ...r, pos: i + 1, me: !!meUid && r.id === meUid }));
  return { rows: ranked, me: ranked.find((r) => r.me) ?? null, count: ranked.length };
}

/** Weekly table: by weekXp (then total XP), with positions and the learner's own row. */
export const rankWeek = (rows: RankRow[], meUid: string | null | undefined) => rankBy(rows, meUid, "weekXp");
/** All-time table: by total XP. */
export const rankAll = (rows: RankRow[], meUid: string | null | undefined) => rankBy(rows, meUid, "xp");

/** Monday 00:00 (local) of the week containing d. */
export function weekStart(d: Date): Date {
  const idx = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - idx, 0, 0, 0, 0);
}
/** Sunday 23:59 (local) of the week containing d. */
export function weekEnd(d: Date): Date {
  const idx = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (6 - idx), 23, 59, 0, 0);
}

const totalXp = (s: State) => s.g?.xp ?? 0;

/** A promotion to celebrate: the learner's real tier is above the last one they saw. */
export function pendingResult(s: State): { from: number; to: number } | null {
  const to = tierFor(totalXp(s));
  const from = s.lg?.tier ?? 0;
  return to > from ? { from, to } : null;
}

/** Marks the current tier as seen (after the celebration). */
export function markSeen(s: State, now: Date): State {
  return { ...s, lg: { tier: tierFor(totalXp(s)), week: weekId(now) } };
}
