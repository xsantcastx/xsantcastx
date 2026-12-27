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

/** Placeholders until the economy gate has weighed them. */
export const PAY = {
  siege: { there: 10, won: 15, perKill: 0.5, most: 60 },
  battle: { there: 10, won: 15, perKill: 1, perZone: 4, perBuilt: 1, most: 60 },
  /** Experience for each Scrap. */
  xp: 1,
} as const;

const paid = (scrap: number, most: number): TripPay => { const n = Math.max(0, Math.min(most, Math.round(scrap))); return { scrap: n, xp: Math.round(n * PAY.xp) }; };

/** A night's pay: the row on the board, and who won. Whoever was there from the start and did nothing gets the least. */
export function siegePay(row: SiegeRow | undefined, win: SiegeSide | undefined, side: SiegeSide): TripPay {
  if (!row || !win) return NO_PAY;
  const [, , , zombies, humans] = row, p = PAY.siege;
  return paid(p.there + (win === side ? p.won : 0) + (zombies + humans * 5) * p.perKill, p.most);
}

export function battlePay(row: BattleRow | undefined, win: Side | null | undefined): TripPay {
  if (!row || win === undefined) return NO_PAY;
  const [, , side, kills, zones, built] = row, p = PAY.battle;
  return paid(p.there + (win === side ? p.won : 0) + kills * p.perKill + zones * p.perZone + built * p.perBuilt, p.most);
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
