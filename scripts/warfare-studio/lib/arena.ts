/** arena.ts — the house's fighters against each other, thousands of rounds: how often each wins, and what a bettor gets back. */
import { ARENA, ARENA_ODDS, arenaTick, GLADIATORS, PAIRS, pays, winChance } from '../../../src/app/warfare/sim/arena';
import { SIM_HZ } from '../../../src/app/warfare/sim/protocol';
import type { WeaponId } from '../../../src/app/warfare/sim/rules';
import { addSoldier, createWorld, type World } from '../../../src/app/warfare/sim/world';

/** An empty front with one soldier at Lucky's side, so the Arena runs. */
export function emptyArena(seed: number): World {
  const w = createWorld(seed, 0, 1000);
  w.zombies = [];
  addSoldier(w, 'watcher', 'Watcher', false);
  w.arena.watching.add('watcher');
  return w;
}

/** Rounds won by fighter `a` out of `rounds` against `b`, half of them from each corner. */
export function duel(w: World, gun: WeaponId, a: number, b: number, rounds: number): { won: number; seconds: number } {
  const A = w.arena, dt = 1 / SIM_HZ, seat = (k: number, at: number) => ({ id: `pit-${at}`, name: GLADIATORS[k].name, house: k });
  let won = 0, played = 0, fought = 0;
  for (let n = 0; played < rounds; n++) {
    const turned = n % 2;
    Object.assign(A, { phase: 'bets', until: 0, gun, bets: [], house: [], wins: [0, 0], crowd: [1, 1], queue: [], sides: turned ? [[seat(b, 0)], [seat(a, 1)]] : [[seat(a, 0)], [seat(b, 1)]] });
    let over = 0;
    while (A.phase !== 'result') {
      w.time += dt;
      arenaTick(w, dt);
      if (A.phase === 'fight' && w.time > A.goAt && !A.next) fought += dt;
      if (A.next && w.time < A.next - dt) w.time = A.next - dt; // nobody needs to see them strut
      if (A.phase === 'fight' && !A.next && w.time < A.goAt - 3 * dt) w.time = A.goAt - 3 * dt;
      if (++over > 60_000) throw new Error('a fight that does not end');
    }
    won += A.wins[turned]; played += A.wins[0] + A.wins[1];
    w.events.length = 0; w.ledger.pending.length = 0;
  }
  return { won: won / played, seconds: fought / played };
}

/** Best of three from one round's chance. */
export const bestOf3 = (r: number): number => r * r * (3 - 2 * r);

/** What one Scrap comes back as on average for whoever always picks the better side, if `real(gun, pair)` were the truth. */
export function bestReturn(real: (gun: WeaponId, a: number, b: number) => number, stake: number): number {
  let best = 0;
  for (const gun of Object.keys(ARENA_ODDS) as WeaponId[]) for (const [a, b] of PAIRS) for (const all of [ARENA.crowdLeast, ARENA.crowdLeast + ARENA.crowdMore - 1]) {
    const red = Math.round(all * winChance(gun, a, b)), p = real(gun, a, b);
    const pool = { crowd: [red, all - red], bets: [] } as unknown as World['arena'];
    best = Math.max(best, p * pays(pool, 0, 0, stake) / stake, (1 - p) * pays(pool, 1, 0, stake) / stake);
  }
  return best;
}
