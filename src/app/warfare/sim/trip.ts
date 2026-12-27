/**
 * trip.ts — what a night at the fence or a battle at the front pays the soldier you left in Haven.
 *
 * In those two you fight with a copy of your gun and lose nothing (sim/bring.ts), so the soldier of the war is never loaded
 * there. The pay is written straight onto their save when the result is in: by the browser onto its own (client/profile.ts),
 * by the server onto the one it keeps (game-server). Both work it out from the same result with the same function here,
 * and so does the page that shows it. The Raid needs none of this: it is the saved soldier themselves who goes in.
 */
import type { BattleRow } from './battle';
import type { Side } from './battle-map';
import { emptyStats } from './ledger';
import { type FallenSave, SAVE_VERSION, type SoldierSave } from './save';
import type { SiegeRow, SiegeSide } from './siege';
import { readSkills } from './skills';

export interface TripPay { scrap: number; xp: number }
export const NO_PAY: TripPay = { scrap: 0, xp: 0 };

/**
 * What a whole round pays, measured with `npm run studio -- gameplay nights` and weighed in economy/model.json. Nothing of yours is at
 * stake in either, so a minute there pays less than one in the war or on a raid (docs/warfare/design/one-world.md has the table).
 *
 * Only what you did pays: each kill, zone and building, and for the dead, who have no kills to count, each bite. Whoever was
 * merely there gets `there`; the bonus for winning comes in full once the rest is worth `real`, and by its share below that.
 */
export const PAY = {
  siege: { there: 2, won: 20, real: 15, perKill: 1, perTurned: 10, perBite: 1, most: 90 },
  /** The hive's monsters do its killing and are not on the board, so its own few kills weigh more. */
  battle: { there: 2, won: 15, real: 15, perKill: { humans: 0.35, robots: 0.45, hive: 3.5 }, perZone: 6, perBuilt: 1.5, most: 100 },
  /** Experience for each Scrap: a round then teaches about what the same minutes in the war do (10 to 15 a minute, sim/skills.ts LEVELS). */
  xp: 1.75,
} as const;

/** Keeping a base pays its owner this once a day, by the level of its heart (1 to 3). Less than the day's three challenges. */
export const BASE_PAY = [40, 60, 80] as const;

function paid(did: number, won: boolean, p: { there: number; won: number; real: number; most: number }): TripPay {
  const scrap = Math.round(Math.max(0, Math.min(p.most, p.there + did + (won ? p.won * Math.min(1, did / p.real) : 0))));
  return { scrap, xp: Math.round(scrap * PAY.xp) };
}

/** A night's pay: the row on the board, and who won. */
export function siegePay(row: SiegeRow | undefined, win: SiegeSide | undefined, side: SiegeSide): TripPay {
  if (!row || !win) return NO_PAY;
  const [, , , zombies, turned, bites = 0] = row, p = PAY.siege;
  return paid(zombies * p.perKill + turned * p.perTurned + bites * p.perBite, win === side, p);
}

export function battlePay(row: BattleRow | undefined, win: Side | null | undefined): TripPay {
  if (!row || win === undefined) return NO_PAY;
  const [, , side, kills, zones, built] = row, p = PAY.battle;
  return paid(kills * p.perKill[side] + zones * p.perZone + built * p.perBuilt, win === side, p);
}

/** `raw` (a save as written, or nothing yet) with the pay on it. Everything else on it stays exactly as it was. */
export function creditSave(raw: unknown, pay: TripPay): SoldierSave | FallenSave {
  const old = raw && typeof raw === 'object' && (raw as { v?: unknown }).v === SAVE_VERSION ? raw as SoldierSave | FallenSave
    : { v: SAVE_VERSION, dead: true, scrap: 0, pity: 0, stats: emptyStats() } satisfies FallenSave;
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  // The ranks of one life, before 2026-12-24, are read only while there is no experience beside them: they become skills first.
  const book = n(old.skills?.xp) ? old.skills : readSkills(old.skills, (old as { growth?: unknown }).growth) ?? old.skills;
  return { ...old, scrap: n(old.scrap) + pay.scrap, ...(pay.xp ? { skills: { ...book, got: book?.got ?? [], xp: n(book?.xp) + pay.xp } } : {}) };
}
