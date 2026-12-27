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
import type { UndeadKind } from './zombies';

export type LedgerKind =
  | 'spawn' | 'shot' | 'hit' | 'kill' | 'zombieKill' | 'death' | 'bite'
  | 'reload' | 'swap' | 'enterSafe' | 'leaveSafe' | 'stance'
  // A gun's life (sim/guns.ts): made, changed hands, dropped, tiered up, named, fitted.
  | 'gunIssued' | 'gunTaken' | 'gunDropped' | 'gunTier' | 'gunNamed' | 'gunAttach'
  // The dead (sim/zombies.ts): rose as a zombie, the risen minute ended, caught in a Bloater's burst,
  // the restless dead found a camper, and the day/night clock turning (actor 'world').
  | 'infected' | 'riseEnd' | 'blast' | 'restless' | 'nightfall' | 'dawn'
  // Bitten and still alive: the three-minute infection started, Doc Ivy cured it, or it ran out ('turned').
  | 'bitten' | 'cured' | 'turned'
  // Parties and chat (sim/party.ts, sim/chat.ts). A chat row keeps the channel and the length only;
  // the words themselves go to the server's separate moderation log, never to the ledger.
  | 'partyCreate' | 'partyInvite' | 'partyJoin' | 'partyLeave' | 'chat'
  // Houses (sim/openings.ts): a door or window opened, shut, boarded, torn at or broken (name = kind:what).
  | 'opening'
  // Items (sim/loot.ts, sim/bag.ts): a crate searched, loot spilled on the ground, picked up, dropped,
  // worn or held, an attachment fitted or taken off, medicine used, valuables banked for Scrap
  // (name = item id, n = quantity or Scrap banked).
  | 'search' | 'loot' | 'pickup' | 'drop' | 'equip' | 'gunDetach' | 'use' | 'bank'
  // Mags' store (sim/shop.ts): name = item id, n = Scrap paid or received.
  | 'buy' | 'sell'
  // The stash (sim/stash.ts): put in and taken out (name = item id, `n` = how many), a page bought (`n` = Scrap), a saved kit put on (`n` = which).
  | 'stash' | 'unstash' | 'stashPage' | 'kit'
  // Gun skins (sim/skins.ts): one bought (`name`, `n` kills spent, the gun), one put on a gun.
  | 'buySkin' | 'paint'
  // Rounds Mags fronted a soldier with none and no Scrap (sim/shop.ts RATION); `n` = rounds.
  | 'ration'
  // Bounties (sim/bounty.ts), n = Scrap: a price put up (actor 'judge' or whoever paid) and its fee, a head taken off
  // a body, paid for at the Judge, or gone (what was posted is back on the board).
  | 'bountyPost' | 'bountyFee' | 'headTaken' | 'bountyPaid' | 'bountyBack'
  // Supply drops (sim/supply.ts): name = inbound, landed, opened, gone, or how the marked minute ended (kept, lost).
  | 'supplyDrop'
  // Thrown and swung (sim/arms.ts), name = item id: a throw (`dist` = how far), what it did when it went off, a swing.
  | 'throw' | 'burst' | 'swing'
  // The Zombie King (sim/king.ts): name = warn, rose, slam, charge, roar, stun, slain or gone; `kingSlain` = whoever landed
  // the killing shot, with their gun: the Hall of Fame's rows.
  | 'king' | 'kingSlain'
  // Blinded by a flash (sim/arms.ts): actor = who, target = who threw it, `n` = seconds.
  | 'blinded'
  // The sky turned (sim/weather.ts): name = clear, rain, fog, storm or ash.
  | 'weather'
  // A daily challenge finished (sim/challenges.ts): name = its id, n = Scrap paid.
  | 'challenge'
  // Scrap from their base, once a day (sim/basepay.ts); `n` = how much.
  | 'basePay'
  // Territories (sim/territory.ts): name = taken, lost or left and which point; Scrap banked for the points held this
  // minute (`n`); another banner put up.
  | 'territory' | 'territoryPay' | 'banner'
  // A day at the top of the board (sim/fame.ts): name = the skin won, `n` = the place.
  | 'dayPrize'
  // A pet found (sim/pets.ts): name = which.
  | 'pet'
  // The Exchange (sim/exchange.ts), name = item or pet id: an offer put up (`how` = sell or buy, n = price), a deal
  // (actor bought it from target for n), the part of it that left the game, and an offer taken back.
  | 'offer' | 'deal' | 'dealTax' | 'offerBack'
  // A new level (`n`), a skill taken (name) and one taken back (name, or all) (sim/skills.ts).
  | 'rank' | 'perk' | 'unlearn' | 'build'
  // Creatures (sim/forms.ts), name = which: turned into one, its big move, and back (`how` = time, key or broke; `n` = hits made).
  | 'form' | 'formMove' | 'formEnd'
  // A horde on its way or beaten (sim/horde.ts): name = which, `n` = how many of the dead.
  | 'horde'
  // The Arena (sim/arena.ts), n = Scrap: a bet put down, paid out or handed back; a fight begun and a round won (`n` =
  // which fight); a soldier won one (`n` = the house's prize, 0 when it paid none).
  | 'arenaBet' | 'arenaPaid' | 'arenaBack' | 'arenaFight' | 'arenaRound' | 'arenaWin'
  // A new rank this season (sim/season.ts): name = which, `n` = the season.
  | 'seasonRank'
  // The melted Power Plant (sim/meltdown.ts): somebody walked into the glow; its Foreman (name = rose, vent or slain), and
  // whoever landed the killing shot, with their gun.
  | 'radiation' | 'foreman' | 'foremanSlain'
  // Zombies vs Humans (sim/siege.ts): name = first, turned, wave, last or over:<who won>, `n` = the wave or the humans left; a howler's scream.
  | 'siege' | 'howl'
  // The machines (sim/machines.ts): name = boot, aim, stomp, sweep, mark or mend (`n` = health welded back); one hit somebody
  // (actor = the soldier, name = how) or was bitten (actor 'world'); and one was broken, by whom and with what.
  | 'machine' | 'machineHit' | 'machineKill'
  // Its Anvil (sim/anvil.ts): a gun made level `n`; its secret (sim/secret.ts): name = the step, `n` = how many so far.
  | 'gunForged' | 'secret'
  // The Raid (sim/raid.ts): name = in, late, home or lost, `n` = the Scrap that came home or was lost.
  | 'raid'
  // A night or a battle over, paid onto the soldier kept in Haven (sim/trip.ts): name = siege or battle, `n` = Scrap.
  | 'tripPay'
  // The zone battle (sim/battle.ts): name = start, taken:<zone> or over:<who won>, `n` = zones held. A building put up or made better (`n` = its level), and brought down.
  | 'battle' | 'build' | 'razed';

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
  /** Shot length in pixels (range of the fight). For 'restless': seconds the soldier stood still. */
  dist?: number;
  /** The gun's serial (sim/guns.ts) on shot, hit, kill and gun rows: its lineage is rebuilt from these. */
  serial?: string;
  /** How a gun reached its holder: 'start' kit, 'found', 'taken' off a body. */
  how?: string;
  /** Kill Points paid by a kill, or the gun's total on a tier-up. */
  kp?: number;
  /** Gun tier reached (0 Fresh … 5 Legend). */
  tier?: number;
  /** Gun name given, attachment id fitted, or on hit and kill rows what did it when it was not a gun (sim/arms.ts). */
  name?: string;
  /** Which kind of zombie bit, burst, was hit or was killed (`risen` = a soldier playing a zombie). */
  zombieType?: UndeadKind;
  /** A kill or bite made by a soldier playing a zombie. */
  asZombie?: boolean;
  /** A count: zombies pulled ('restless'), kills made while risen ('riseEnd'), characters in a chat line ('chat'),
   *  seconds carried before the cure ('cured'). */
  n?: number;
  /** The party a party row is about (sim/party.ts). */
  party?: string;
  /** Where a chat line went: 'front', 'nearby' or 'party' (sim/chat.ts). */
  channel?: string;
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
  /** Times this soldier died to the dead and rose as a zombie. */
  infections: number;
  /** Bites lived through that infected you, cures at Doc Ivy, and infections that ran out. */
  bitten: number;
  cured: number;
  turned: number;
  /** As a risen zombie: players bitten to death, bites landed, damage done. */
  risenKills: number;
  /** Buildings put up and made better (sim/buildings.ts). */
  built?: number;
  risenBites: number;
  risenDamage: number;
  blastsTaken: number;
  /** Times the restless dead were pulled to this soldier for standing still. */
  restless: number;
  /** Grenades, bottles and lures thrown, swings taken, and kills by what made them (item id or 'butt'). */
  throws: number;
  swings: number;
  killsByTool: Record<string, number>;
  /** Heads handed to the Judge and the Scrap they paid. */
  headsPaid: number;
  bountyScrap: number;
  zombieKillsByType: Partial<Record<UndeadKind, number>>;
  deathsByZombieType: Partial<Record<UndeadKind, number>>;
  /** Machines broken, by kind, and deaths to them (sim/machines.ts); missing until the first. */
  machineKills?: Partial<Record<UndeadKind, number>>;
  deathsToMachines?: number;
}

export const emptyStats = (): SoldierStats => ({
  shots: 0, hits: 0, hitsOnPlayers: 0, hitsOnZombies: 0, damageDealt: 0, damageTaken: 0,
  kills: 0, zombieKills: 0, deaths: 0, deathsToZombies: 0, bitesTaken: 0, reloads: 0, swaps: 0, spawns: 0,
  killsByVictim: {}, deathsByKiller: {}, byWeapon: {}, longestKill: 0,
  infections: 0, bitten: 0, cured: 0, turned: 0, risenKills: 0, risenBites: 0, risenDamage: 0, blastsTaken: 0, restless: 0, headsPaid: 0, bountyScrap: 0, throws: 0, swings: 0, killsByTool: {},
  zombieKillsByType: {}, deathsByZombieType: {},
});

/** Kills somebody made with their own hands since a round began: what the Long Night and the Front write home (sim/trip-deeds.ts). */
export interface Kills { dead: number; runners: number; /** Soldiers, with a gun. */ soldiers: number; guns: Partial<Record<WeaponId, number>> }
export function killsOf(st: SoldierStats, before?: Kills): Kills {
  const by = Object.entries(st.byWeapon) as [WeaponId, { kills: number; zombieKills: number }][];
  return {
    dead: st.zombieKills - (before?.dead ?? 0), runners: (st.zombieKillsByType.runner ?? 0) - (before?.runners ?? 0),
    soldiers: by.reduce((n, [, g]) => n + g.kills, 0) - (before?.soldiers ?? 0),
    guns: Object.fromEntries(by.map(([id, g]) => [id, g.kills + g.zombieKills - (before?.guns[id] ?? 0)])),
  };
}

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
      if (e.asZombie) a.risenKills++; else a.kills++;
      if (e.target) a.killsByVictim[e.target] = (a.killsByVictim[e.target] ?? 0) + 1;
      if (e.weapon) gunOf(a, e.weapon).kills++;
      else if (e.name) a.killsByTool[e.name] = (a.killsByTool[e.name] ?? 0) + 1;
      a.longestKill = Math.max(a.longestKill, e.dist ?? 0);
      break;
    case 'zombieKill':
      a.zombieKills++;
      if (e.weapon) gunOf(a, e.weapon).zombieKills++;
      else if (e.name) a.killsByTool[e.name] = (a.killsByTool[e.name] ?? 0) + 1;
      if (e.zombieType) a.zombieKillsByType[e.zombieType] = (a.zombieKillsByType[e.zombieType] ?? 0) + 1;
      break;
    case 'machineKill': if (e.zombieType) (a.machineKills ??= {})[e.zombieType] = (a.machineKills[e.zombieType] ?? 0) + 1; break;
    case 'machineHit': a.damageTaken += e.dmg ?? 0; break;
    case 'death': {
      a.deaths++;
      const by = e.target ?? 'zombie';
      // One of w.zombies with a name on the row is a machine: an ordinary death.
      if (by.startsWith('z:') && e.name) a.deathsToMachines = (a.deathsToMachines ?? 0) + 1;
      else if (by.startsWith('z:') || by === 'zombie' || e.zombieType) a.deathsToZombies++;
      if (e.zombieType) a.deathsByZombieType[e.zombieType] = (a.deathsByZombieType[e.zombieType] ?? 0) + 1;
      a.deathsByKiller[by] = (a.deathsByKiller[by] ?? 0) + 1;
      break;
    }
    case 'bite':
      a.bitesTaken++;
      a.damageTaken += e.dmg ?? 0;
      if (e.asZombie && e.target) {
        const r = statsOf(l, e.target);
        r.risenBites++;
        r.risenDamage += e.dmg ?? 0;
      }
      break;
    case 'blast':
      a.blastsTaken++;
      a.damageTaken += e.dmg ?? 0;
      break;
    case 'throw': a.throws++; break;
    case 'swing': a.swings++; break;
    case 'infected': a.infections++; break;
    case 'bitten': a.bitten++; break;
    case 'cured': a.cured++; break;
    case 'turned': a.turned++; break;
    case 'restless': a.restless++; break;
    case 'bountyPaid': a.headsPaid++; a.bountyScrap += e.n ?? 0; break;
    case 'gunIssued': case 'gunTaken': case 'gunDropped': case 'gunTier': case 'gunNamed': case 'gunAttach': break;
    case 'build': if (e.name !== 'boost') a.built = (a.built ?? 0) + 1; break;
    case 'stance': break;
    case 'enterSafe': case 'leaveSafe': case 'riseEnd': case 'nightfall': case 'dawn': break;
    case 'partyCreate': case 'partyInvite': case 'partyJoin': case 'partyLeave': case 'chat': break;
  }
}

/** Rows still in memory that came after `seq`, oldest first: how a system reads along, once a step. */
export function rowsAfter(l: Ledger, seq: number): LedgerEntry[] {
  let i = l.pending.length;
  while (i > 0 && l.pending[i - 1].seq > seq) i--;
  return l.pending.slice(i);
}

/** Hand the rows since the last call to storage (the server batches these to the database). */
export function drainLedger(l: Ledger): LedgerEntry[] {
  const rows = l.pending;
  l.pending = [];
  return rows;
}
