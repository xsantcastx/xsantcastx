/**
 * ranks.ts — growing during a life: kills raise your rank, and every rank lets you take one of three powers.
 *
 * Design doc, "In-life rank": every life starts at Rank 1, kills raise it up to Rank 10, death takes it all. The choice of
 * one in three is the level-up of Vampire Survivors and Hades: a small reward every minute that changes how you play, so
 * no two lives feel the same. The first come fast and each asks for more. A new rank also closes your wounds a
 * little and fills the gun in your hands, so it lands in the middle of the fight that earned it.
 *
 * Players only: a bot's strength is its Heat (sim/bots.ts). Pure TypeScript, no DOM; only types come from world.ts.
 */
import { record } from './ledger';
import { SOLDIER_HP } from './rules';
import type { Soldier, World } from './world';
import type { UndeadKind } from './zombies';
import { MACHINES } from './machines';

export const PERKS = ['hands', 'drum', 'trigger', 'steady', 'legs', 'hide', 'leech', 'clean', 'hollow', 'pierce', 'burst', 'pockets'] as const;
export type PerkId = (typeof PERKS)[number];

/** What each power does. Every one is big enough to notice in the next fight, or it is not a reward. */
export const POWER = {
  /** Reloads take this share of the time. */
  hands: 0.65,
  /** Magazines hold this many times the rounds. */
  drum: 1.4,
  /** Time between shots, times this. */
  trigger: 0.85,
  /** Spread, times this. */
  steady: 0.6,
  /** Walking speed, times this. */
  legs: 1.1,
  /** Damage taken, times this. */
  hide: 0.85,
  /** Health back for one of the dead, and for a soldier. */
  leech: 5, leechSoldier: 30,
  /** Damage to the dead, times this. */
  hollow: 1.35,
  /** Bodies a bullet goes on through once it has hit one of the dead. */
  pierce: 2,
  /** One of the dead you shoot bursts: this much to the dead within reach (tiles), and those burst no further. */
  burst: 40, burstReach: 2.2,
  /** Loot rolls when one of the dead falls to you, times this. */
  pockets: 2,
} as const;

/** Points a kill is worth: a soldier is six of the dead; the King and the Foreman are most of a life's work. */
export const POINTS: Readonly<Record<UndeadKind, number>> & { soldier: number } = { walker: 1, runner: 1, bloater: 2, risen: 2, king: 25, foreman: 25, soldier: 6,
  android: MACHINES.android.worth, drone: MACHINES.drone.worth, sentinel: MACHINES.sentinel.worth, mender: MACHINES.mender.worth, colossus: MACHINES.colossus.worth };
/**
 * Points to reach each rank, from Rank 1. A newcomer makes about eight a minute (studio `gameplay newcomer`), so the first
 * power comes in half a minute, the fifth rank in four, and the tenth takes about a quarter of an hour alive.
 */
export const RANKS = [0, 4, 10, 18, 28, 40, 55, 73, 95, 120] as const;
export const MAX_RANK = RANKS.length;
/** A new rank gives this much health back. */
export const RANK_HEAL = 40;
export const OFFERED = 3;

/** This life so far. `offer` = the powers to choose from now (none while nothing is owed). */
export interface Growth { points: number; perks: PerkId[]; offer: PerkId[] }

export const rankAt = (points: number): number => RANKS.filter(p => points >= p).length;
export const rankOf = (s: Soldier): number => rankAt(s.growth?.points ?? 0);
/** How far to the next rank, 0 to 1; 1 at the top. */
export function toNext(s: Soldier): number {
  const r = rankOf(s), from = RANKS[r - 1], to = RANKS[r];
  return to === undefined ? 1 : ((s.growth?.points ?? 0) - from) / (to - from);
}
/** Not in the Arena's pit: the odds there are for two equal fighters (sim/arena.ts). */
export const has = (s: Soldier, p: PerkId): boolean => !s.pit && !!s.growth?.perks.includes(p);

/** `s` killed something worth `points`. True when it was a new rank. */
export function grow(w: World, s: Soldier, points: number): boolean {
  if (s.bot || !s.alive || s.risen || s.pit) return false;
  const g = s.growth ??= { points: 0, perks: [], offer: [] }, was = rankAt(g.points);
  g.points += points;
  const rank = rankAt(g.points);
  if (rank === was) return false;
  s.hp = Math.min(SOLDIER_HP, s.hp + RANK_HEAL);
  offer(w, s);
  w.events.push({ type: 'rank', who: s.id, n: rank, x: s.x, y: s.y });
  record(w.ledger, { t: w.time, kind: 'rank', actor: s.id, n: rank, x: s.x, y: s.y });
  return true;
}

/** Three you do not have, while a choice is owed. */
function offer(w: World, s: Soldier): void {
  const g = s.growth!;
  if (g.offer.length || rankAt(g.points) - 1 <= g.perks.length) return;
  const left = PERKS.filter(p => !g.perks.includes(p));
  while (g.offer.length < OFFERED && left.length) g.offer.push(...left.splice(Math.floor(w.rand() * left.length), 1));
}

/** Take one of the powers offered. */
export function takePerk(w: World, s: Soldier, id: PerkId): boolean {
  const g = s.growth;
  if (!g || !s.alive || s.risen || !g.offer.includes(id)) return false;
  g.perks.push(id);
  g.offer = [];
  offer(w, s);
  record(w.ledger, { t: w.time, kind: 'perk', actor: s.id, name: id, n: g.perks.length, x: s.x, y: s.y });
  return true;
}

/** Growth from a save or the wire (untrusted), or undefined when there is none. */
export function readGrowth(raw: unknown): Growth | undefined {
  const g = raw as Partial<Growth> | null | undefined;
  if (!g || typeof g !== 'object' || typeof g.points !== 'number' || !Number.isFinite(g.points) || g.points <= 0) return undefined;
  const known = (v: unknown): PerkId[] => (Array.isArray(v) ? [...new Set(v)].filter(p => PERKS.includes(p)) : []);
  const points = Math.min(1e6, Math.floor(g.points)), perks = known(g.perks).slice(0, rankAt(points) - 1);
  return { points, perks, offer: rankAt(points) - 1 > perks.length ? known(g.offer).filter(p => !perks.includes(p)).slice(0, OFFERED) : [] };
}
