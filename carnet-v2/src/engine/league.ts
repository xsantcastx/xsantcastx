// Weekly league. CONTRACT (other screens rely on it): standing and settle. Implementation is being filled in.
import type { State } from "./types";

export const GROUP_SIZE = 20;
export const PROMOTE = 5;
export const DEMOTE = 3;

export interface Standing {
  tier: number; // 0 Hierro .. 6 Diamante
  pos: number; // 1-based
  rows: { alias: string; xp: number; me: boolean }[];
  endsAt: Date; // Sunday 23:59 Madrid of this week
  zone: "up" | "stay" | "down";
  /** XP gap to the place above (0 if first). */ gapUp: number;
}

export function standing(s: State, now: Date): Standing {
  void s;
  return { tier: 0, pos: 1, rows: [], endsAt: now, zone: "stay", gapUp: 0 };
}

/** Settles any finished week into s.lg (tier change + s.lg.last). Pure. */
export function settle(s: State, now: Date): State {
  void now;
  return s;
}
