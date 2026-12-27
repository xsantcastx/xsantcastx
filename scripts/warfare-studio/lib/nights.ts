/**
 * nights.ts — whole nights at the fence and battles at the front between bots, with one player among them who does nothing at
 * all, and what each of them would be paid (sim/trip.ts). The bots stand for people who play; the idler is what must not pay.
 */
import { BATTLE, type BattleRow, battleStart, SEATS } from '../../../src/app/warfare/sim/battle';
import { SIEGE, type SiegeRow, type SiegeSide, siegeStart } from '../../../src/app/warfare/sim/siege';
import { battlePay, siegePay, type TripPay } from '../../../src/app/warfare/sim/trip';
import { addSoldier, createWorld, drainEvents, step, type World } from '../../../src/app/warfare/sim/world';

const NOON = 1_782_300_000, IDLE = 'idle';
export interface Paid<Row> { row: Row; pay: TripPay; side: string; won: boolean; idle: boolean }
export interface Round<Row> { win: string; /** With the count before it and the result after it: what it takes out of an evening. */ minutes: number; rows: Paid<Row>[] }

function dice(w: World, seed: number): void {
  let r = seed * 7919 + 13;
  w.rand = () => { r = (r * 16807) % 2147483647; return (r - 1) / 2147483646; };
}

export function playNight(seed: number): Round<SiegeRow> {
  const w = createWorld(7, SIEGE.seats - 1, siegeStart(NOON + seed * 777), 'siege'), from = w.time;
  dice(w, seed);
  addSoldier(w, IDLE, 'Idle', false);
  while (w.siege!.phase !== 'over') { step(w, 1 / 30); drainEvents(w); }
  const g = w.siege!, ended = w.time;
  return {
    win: g.win!, minutes: (ended - from + SIEGE.overS) / 60,
    rows: g.board!.map(row => {
      const side: SiegeSide = w.soldiers.get(row[0])!.risen || g.turned.has(row[0]) ? 'dead' : 'humans';
      return { row, pay: siegePay(row, g.win, side), side, won: side === g.win, idle: row[0] === IDLE };
    }),
  };
}

export function playFront(seed: number): Round<BattleRow> {
  const w = createWorld(20261218, SEATS - 1, battleStart(NOON + seed * 777), 'battle'), from = w.time;
  dice(w, seed);
  addSoldier(w, IDLE, 'Idle', false);
  while (w.battle!.phase !== 'over') { step(w, 1 / 30); drainEvents(w); }
  const b = w.battle!;
  return {
    win: b.win ?? 'draw', minutes: (w.time - from + BATTLE.overS) / 60,
    rows: b.board!.map(row => ({ row, pay: battlePay(row, b.win), side: row[2], won: row[2] === b.win, idle: row[0] === IDLE })),
  };
}
