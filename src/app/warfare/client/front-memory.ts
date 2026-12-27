/**
 * front-memory.ts: against the bots, the war you come back to is the war you left.
 *
 * What a returning player finds: the same front. The bag they dropped still lies there if its five minutes are not over,
 * their points fly their banner, the bots are where they were: online a front does the same for whoever stays on it.
 * Nobody fights on it meanwhile (nothing is computed for a place nobody sees), but its clock runs on, so if you leave in the
 * afternoon and stay away for half an hour you come home in the dark. It lasts as long as this page: a new visit begins in the
 * morning, as always, because a first night after ten seconds is no welcome.
 */
import { arenaGone } from '../sim/arena';
import { leave } from '../sim/party';
import { takeOff } from '../sim/road';
import { drainEvents, type Soldier, type World } from '../sim/world';
import { drainLedger } from '../sim/ledger';

/** How far the world's clock is ahead of the wall's (s), for this visit. */
let ahead: number | null = null;
let front: World | null = null;

/** What time it is in the war and on a raid: `start(now)` when this visit begins, running on from there. */
export function worldTime(now: number, start: (now: number) => number): number {
  ahead ??= start(now) - now;
  return now + ahead;
}

/** You go through a gate, already written down (sim/save.ts): the front is put away without you. */
export function leaveFront(w: World, me: Soldier): void {
  arenaGone(w, me.id);
  leave(w, me.id);
  takeOff(w, me);
  drainEvents(w); // seen and read already
  drainLedger(w.ledger);
  front = w;
}

/** The front as you left it, at this time; null when there is none yet. */
export function sameFront(time: number): World | null {
  const w = front;
  front = null;
  if (w) w.time = Math.max(w.time, time);
  return w;
}
