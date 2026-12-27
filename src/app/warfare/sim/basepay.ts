/**
 * basepay.ts — what your base sends the soldier it belongs to: Scrap once a day, more for a better heart.
 *
 * The base lives in the browser (frontier/), so the level that comes with the op is only what the browser says. That is
 * why the pay is small and fixed: whoever lies about it gets the same 60 Scrap a day as whoever built the heart up, less
 * than the day's three challenges (sim/challenges.ts) pay. The day is on the soldier's save, so it is paid once wherever
 * they play. Pure TypeScript, no DOM: the server runs it too.
 */
import { dayOf } from './challenges';
import { record } from './ledger';
import { canTrade } from './shop';
import type { Soldier, World } from './world';

/** Scrap a day for a heart of level 1, 2 and 3: from a box of rounds and a bandage to a medkit. */
export const BASE_PAY = [30, 45, 60] as const;
export type BaseLevel = 1 | 2 | 3;
export type BasePayOp = { op: 'basepay'; level: BaseLevel };

export const isBaseLevel = (v: unknown): v is BaseLevel => v === 1 || v === 2 || v === 3;

/** In Haven, once a day. Asked again the same day the answer is "had it already" (n = 0), so every device can show it. */
export function takeBasePay(w: World, s: Soldier, level: BaseLevel): boolean {
  if (s.bot || w.raid || w.siege || w.battle || !canTrade(s)) return false;
  const day = dayOf(w.time), had = (s.basePay ?? -1) >= day, n = had ? 0 : BASE_PAY[level - 1];
  w.events.push({ type: 'basePay', who: s.id, n });
  if (had) return false;
  s.basePay = day;
  s.scrap = (s.scrap ?? 0) + n;
  record(w.ledger, { t: w.time, kind: 'basePay', actor: s.id, n, x: s.x, y: s.y });
  return true;
}

/** The saved day (untrusted). One from the future would hold the pay back for ever: tomorrow is the latest it can be. */
export function readBasePay(w: World, raw: unknown): number | undefined {
  return Number.isSafeInteger(raw) && (raw as number) >= 0 ? Math.min(raw as number, dayOf(w.time) + 1) : undefined;
}
