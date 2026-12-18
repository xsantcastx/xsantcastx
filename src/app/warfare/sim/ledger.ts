/**
 * The war ledger: every thing that happens on a front, kept (owner, 2026-12-18: "collect stats for everything").
 *
 * Two layers, both written only by the sim (so only by the server once it exists):
 *  - `LedgerEntry`: an append-only log, one row per shot, hit, kill, death, bite, reload, swap, spawn and
 *    safe-zone crossing, with time, place, who, what and which gun. Rows are never edited. The server drains
 *    them in batches to storage (`drainLedger`), so a gun's lineage, a player's full kill record or a replay
 *    of a fight can always be rebuilt from the rows later, including stats nobody has thought of yet.
 *  - `SoldierStats`: running totals per soldier for the HUD and boards, derived from the same rows.
 *
 * Pure TypeScript, no DOM: it runs in the browser now and on the game server later.
 */
import type { WeaponId } from './rules';

export type LedgerKind =
  | 'spawn' | 'shot' | 'hit' | 'kill' | 'zombieKill' | 'death' | 'bite'
  | 'reload' | 'swap' | 'enterSafe' | 'leaveSafe'
  // A gun's life (sim/guns.ts): made, changed hands, dropped, tiered up, named, fitted.
  | 'gunIssued' | 'gunTaken' | 'gunDropped' | 'gunTier' | 'gunNamed' | 'gunAttach';

export interface LedgerEntry {
  /** Order on this front; never reused. */
  seq: number;
  /** Sim time in seconds (wall clock on the server). */
  t: number;
  kind: LedgerKind;
  /** Soldier who did it (for a bite or a zombie hit: the soldier it happened to). */
  actor: string;
  /** Soldier id, or `z:<id>` for a zombie. */
  target?: string;
  weapon?: WeaponId;
  /** Where it happened, in map pixels. */
  x: number;
  y: number;
  dmg?: number;
  /** Victim's remaining hp after a hit. */
  hpAfter?: number;
  /** Shot length in pixels (range of the fight). */
  dist?: number;
  /** The gun's serial (sim/guns.ts) on shot, hit, kill and gun rows: its lineage is rebuilt from these. */
  serial?: string;
  /** How a gun reached its holder: 'start' kit, 'found', 'taken' off a body. */
  how?: string;
  /** Kill Points paid by a kill, or the gun's total on a tier-up. */
  kp?: number;
  /** Gun tier reached (0 Fresh … 5 Legend). */
  tier?: number;
  /** Gun name given, or attachment id fitted. */
  name?: string;
}

export interface SoldierStats {
  shots: number;
  hits: number;
  hitsOnPlayers: number;
  hitsOnZombies: number;
  damageDealt: number;
  damageTaken: number;
  kills: number;
  zombieKills: number;
  deaths: number;
  deathsToZombies: number;
  bitesTaken: number;
  reloads: number;
  swaps: number;
  spawns: number;
  /** Per victim id: how many times this soldier killed them (top-3 victims, rivals). */
  killsByVictim: Record<string, number>;
  /** Per killer id: who killed this soldier and how often. */
  deathsByKiller: Record<string, number>;
  /** Per gun: shots, hits and kills (a gun's record travels with the gun later). */
  byWeapon: Partial<Record<WeaponId, { shots: number; hits: number; kills: number; zombieKills: number }>>;
  longestKill: number;
}

export const emptyStats = (): SoldierStats => ({
  shots: 0, hits: 0, hitsOnPlayers: 0, hitsOnZombies: 0, damageDealt: 0, damageTaken: 0,
  kills: 0, zombieKills: 0, deaths: 0, deathsToZombies: 0, bitesTaken: 0, reloads: 0, swaps: 0, spawns: 0,
  killsByVictim: {}, deathsByKiller: {}, byWeapon: {}, longestKill: 0,
});

export interface Ledger {
  /** Rows not yet drained to storage. */
  pending: LedgerEntry[];
  nextSeq: number;
  stats: Map<string, SoldierStats>;
}

export const createLedger = (): Ledger => ({ pending: [], nextSeq: 1, stats: new Map() });

/** Most rows kept in memory if nobody drains them (the browser-only build); totals are never dropped. */
export const LEDGER_MEMORY_CAP = 20000;

export function statsOf(l: Ledger, id: string): SoldierStats {
  let s = l.stats.get(id);
  if (!s) { s = emptyStats(); l.stats.set(id, s); }
  return s;
}

function gunOf(s: SoldierStats, w: WeaponId) {
  return (s.byWeapon[w] ??= { shots: 0, hits: 0, kills: 0, zombieKills: 0 });
}

/** Append one row and fold it into the running totals. */
export function record(l: Ledger, e: Omit<LedgerEntry, 'seq'>): void {
  const row: LedgerEntry = { seq: l.nextSeq++, ...e };
  l.pending.push(row);
  if (l.pending.length > LEDGER_MEMORY_CAP) l.pending.splice(0, l.pending.length - LEDGER_MEMORY_CAP);

  const a = statsOf(l, e.actor);
  switch (e.kind) {
    case 'spawn': a.spawns++; break;
    case 'reload': a.reloads++; break;
    case 'swap': a.swaps++; break;
    case 'shot':
      a.shots++;
      if (e.weapon) gunOf(a, e.weapon).shots++;
      break;
    case 'hit': {
      a.hits++;
      a.damageDealt += e.dmg ?? 0;
      if (e.weapon) gunOf(a, e.weapon).hits++;
      if (e.target?.startsWith('z:')) a.hitsOnZombies++;
      else if (e.target) { a.hitsOnPlayers++; statsOf(l, e.target).damageTaken += e.dmg ?? 0; }
      break;
    }
    case 'kill':
      a.kills++;
      if (e.target) a.killsByVictim[e.target] = (a.killsByVictim[e.target] ?? 0) + 1;
      if (e.weapon) gunOf(a, e.weapon).kills++;
      a.longestKill = Math.max(a.longestKill, e.dist ?? 0);
      break;
    case 'zombieKill':
      a.zombieKills++;
      if (e.weapon) gunOf(a, e.weapon).zombieKills++;
      break;
    case 'death': {
      a.deaths++;
      const by = e.target ?? 'zombie';
      if (by.startsWith('z:') || by === 'zombie') a.deathsToZombies++;
      a.deathsByKiller[by] = (a.deathsByKiller[by] ?? 0) + 1;
      break;
    }
    case 'bite':
      a.bitesTaken++;
      a.damageTaken += e.dmg ?? 0;
      break;
    case 'enterSafe': case 'leaveSafe': break;
    case 'gunIssued': case 'gunTaken': case 'gunDropped': case 'gunTier': case 'gunNamed': case 'gunAttach': break;
  }
}

/** Hand the rows since the last call to storage (the server batches these to the database). */
export function drainLedger(l: Ledger): LedgerEntry[] {
  const rows = l.pending;
  l.pending = [];
  return rows;
}
