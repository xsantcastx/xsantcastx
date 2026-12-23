/** arena-view.ts — what Lucky's screen shows (arena.component.ts), read from the sim ten times a second at most. */
import { ARENA, arenaLeft, type ArenaPhase, joins, mayBet, pays, pitDay, seatOf, type Side } from '../sim/arena';
import { inPit, type WeaponId } from '../sim/rules';
import type { Soldier, World } from '../sim/world';

export interface ArenaSide {
  names: string[];
  /** What each has left, 0 to 1. */
  left: number[];
  wins: number;
  /** Yours on this side, and what it comes back as if they win. */
  stake: number;
  back: number;
  /** For each chip: what the lot comes back as with that chip on top, or 0 when you may not. */
  chips: number[];
  mine: boolean;
}
export interface ArenaView {
  phase: ArenaPhase;
  /** You are one of the two in the pit. */
  inside: boolean;
  gun: WeaponId;
  /** Until the betting ends, or the round does. */
  secs: number;
  /** Three, two, one; 0 once shots count. */
  count: number;
  sides: [ArenaSide, ArenaSide];
  winner: Side | null;
  /** The whole fight is decided, not only a round. */
  over: boolean;
  scrap: number;
  seated: boolean;
  queued: boolean;
  /** What beating the house pays you now; 0 once today's are used up. */
  prize: number;
  /** What the last fight won you, your own stake not counted. */
  got: number;
  /** Your bet came back: nobody bet against it, or the fighters changed (`moved`). */
  returned: Returned | null;
  /** The friend with a place free beside them. */
  join: string | null;
}
export interface Returned { n: number; side: Side; moved: boolean }

export function arenaView(w: World, me: Soldier, got: number, you: string, returned: Returned | null = null): ArenaView {
  const a = w.arena, left = arenaLeft(w), scrap = me.scrap ?? 0, open = a.phase === 'bets' && w.time < a.until, had = a.bets.find(b => b.id === me.id);
  const side = (k: Side): ArenaSide => {
    const stake = had?.side === k ? had.n : 0, may = open && mayBet(w, me.id, k) && (!had || had.side === k);
    return {
      names: a.sides[k].map(q => (q.id === me.id ? you : q.name)), left: left[k], wins: a.wins[k], stake, back: stake ? pays(a, k, stake) : 0, mine: a.sides[k].some(q => q.id === me.id),
      chips: ARENA.chips.map(n => (may && n <= scrap && stake + n <= ARENA.cap ? pays(a, k, stake, n) : 0)),
    };
  };
  const until = a.phase === 'fight' ? (w.time < a.goAt ? a.goAt + ARENA.round : a.ends) : a.until;
  return {
    phase: a.phase, inside: inPit(me.x, me.y), gun: a.gun, secs: Math.max(0, Math.ceil(Math.min(until - w.time, ARENA.round))), count: a.phase === 'fight' && w.time < a.goAt ? Math.ceil(a.goAt - w.time) : 0,
    sides: [side(0), side(1)], winner: a.phase === 'result' || a.next ? a.winner : null, over: a.phase === 'result',
    scrap, seated: seatOf(a, me.id) !== null, queued: a.queue.some(q => q.id === me.id), prize: pitDay(w, me).wins < ARENA.prizes ? ARENA.prize : 0, got, returned, join: joins(w, me.id),
  };
}
