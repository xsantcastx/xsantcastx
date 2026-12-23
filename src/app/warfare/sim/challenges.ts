/**
 * challenges.ts — three things to do today, the same three for everyone, paid in Scrap the moment they are done.
 *
 * The daily quest as the genre settled on it (researched 2026-12-22: Hearthstone's quests, Fortnite's dailies):
 * a few small goals that nudge you to play another way (a runner, a pistol, a long shot), one easy, one medium,
 * one hard, new at midnight UTC. No streaks and nothing lost by missing a day.
 *
 * Progress is read from the war ledger, so a goal can be anything the war already writes down, and nothing in the
 * sim has to know about challenges. Pure TypeScript, no DOM: the server runs it too.
 */
import { type LedgerEntry, record } from './ledger';
import { TILE } from './rules';
import type { Soldier, World } from './world';

export interface Challenge {
  id: string;
  need: number;
  /** How much one ledger row of yours counts toward it. */
  counts: (r: LedgerEntry) => number;
}

/** A long shot: 20 m, past where a panicked spray lands. */
export const LONG_SHOT = 10 * TILE;

const undead = (r: LedgerEntry) => (r.kind === 'zombieKill' ? 1 : 0);
const soldier = (r: LedgerEntry) => (r.kind === 'kill' && !r.asZombie ? 1 : 0);
const goal = (id: string, need: number, counts: Challenge['counts']): Challenge => ({ id, need, counts });

/**
 * Scrap for each, by how hard. All three come to 150: about one trip home (sim/shop.ts measures a trip at
 * 150-250), enough to feel, never enough to live on.
 */
export const CHALLENGE_PAY = [30, 45, 75] as const;

/** Sized in minutes of play: about five for an easy one, ten for a medium, fifteen for a hard. */
export const CHALLENGES: readonly [readonly Challenge[], readonly Challenge[], readonly Challenge[]] = [
  [
    goal('dead', 15, undead),
    goal('search', 6, r => (r.kind === 'search' ? 1 : 0)),
    goal('sell', 3, r => (r.kind === 'sell' ? 1 : 0)),
    goal('bank', 60, r => (r.kind === 'bank' ? r.n ?? 0 : 0)),
  ],
  [
    goal('runner', 8, r => (undead(r) && r.zombieType === 'runner' ? 1 : 0)),
    goal('sidearm', 10, r => (r.weapon === 'warden' ? undead(r) + soldier(r) : 0)),
    goal('far', 8, r => ((r.dist ?? 0) >= LONG_SHOT ? undead(r) + soldier(r) : 0)),
  ],
  [
    goal('soldier', 3, soldier),
    goal('supply', 1, r => (r.kind === 'supplyDrop' && r.name === 'opened' ? 1 : 0)),
    goal('horde', 40, undead),
    goal('bounty', 1, r => (r.kind === 'bountyPaid' ? 1 : 0)),
  ],
];

const DAY_S = 86400;
export const dayOf = (t: number): number => Math.floor(t / DAY_S);
/** Seconds until the next three. */
export const nextDayIn = (t: number): number => (dayOf(t) + 1) * DAY_S - t;

/** Today's three, easy to hard. Each list just takes turns, so no goal comes back the next day. */
export function challengesOn(day: number): Challenge[] {
  // The hard list also shifts by one each time round, or each would always land with the same easy one.
  const at = [day, day, day + Math.floor(day / 4)];
  return CHALLENGES.map((list, i) => list[at[i] % list.length]);
}

/** How far a soldier is today: a count for each of the three, stopping at its goal. */
export interface Daily { day: number; n: number[] }

export function dailyOf(w: World, s: Soldier): Daily {
  const day = dayOf(w.time);
  if (s.daily?.day !== day) s.daily = { day, n: [0, 0, 0] };
  return s.daily;
}

/** Each step: fold the new ledger rows into every player's day, and pay what is finished. */
export function challengesTick(w: World): void {
  const rows = w.ledger.pending;
  let i = rows.length;
  while (i > 0 && rows[i - 1].seq > w.dailySeq) i--;
  if (i === rows.length) return;
  const news = rows.slice(i);
  w.dailySeq = news[news.length - 1].seq;
  const today = challengesOn(dayOf(w.time));
  for (const r of news) {
    const s = w.soldiers.get(r.actor);
    if (!s || s.bot) continue;
    const d = dailyOf(w, s);
    today.forEach((c, k) => {
      const more = d.n[k] < c.need ? c.counts(r) : 0;
      if (!more) return;
      d.n[k] = Math.min(c.need, d.n[k] + more);
      if (d.n[k] < c.need) return;
      const pay = CHALLENGE_PAY[k];
      s.scrap = (s.scrap ?? 0) + pay;
      w.events.push({ type: 'challenge', who: s.id, id: c.id, pay });
      record(w.ledger, { t: w.time, kind: 'challenge', actor: s.id, name: c.id, n: pay, x: s.x, y: s.y });
    });
  }
}

/** A saved day (untrusted): kept only while it is still today and makes sense. */
export function readDaily(w: World, raw: unknown): Daily | undefined {
  const d = raw as Daily | undefined, day = dayOf(w.time);
  if (!d || d.day !== day || !Array.isArray(d.n) || d.n.length !== 3) return undefined;
  return { day, n: challengesOn(day).map((c, k) => (Number.isFinite(d.n[k]) ? Math.max(0, Math.min(c.need, Math.floor(d.n[k]))) : 0)) };
}
