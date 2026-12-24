/** Whole zone battles between bots only, to see that no side wins them all. */
import { type Battle, battleStart, SEATS, SIDES } from '../../../src/app/warfare/sim/battle';
import { createWorld, drainEvents, step } from '../../../src/app/warfare/sim/world';

export interface BattleScore { win: string; zones: number[]; kills: number[]; minutes: number }

export function playBattle(seed: number): BattleScore {
  const w = createWorld(20261218, SEATS, battleStart(1_782_300_000 + seed * 777), 'battle');
  let r = seed * 7919 + 13;
  w.rand = () => { r = (r * 16807) % 2147483647; return (r - 1) / 2147483646; };
  const b: Battle = w.battle!, from = b.until;
  while (b.phase !== 'over') { step(w, 1 / 30); drainEvents(w); }
  return {
    win: b.win ?? 'draw', minutes: (w.time - from) / 60,
    zones: SIDES.map(side => b.zones.filter(z => z.owner === side).length),
    kills: SIDES.map(side => b.board!.filter(row => row[2] === side).reduce((sum, row) => sum + row[3], 0)),
  };
}
