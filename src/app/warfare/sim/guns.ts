/**
 * guns.ts — every gun is one physical item with its own history (owner, 2026-12-18: "leaving a history
 * inside a gun is what's really good... collect stats for everything").
 *
 * Each gun gets a serial when it is made and keeps, for ever: Kill Points (KP), its tier, kills by target
 * type, its three most valuable kills (trophies), the longest kill, shots, hits and damage, its fitted
 * attachments, its name, and its lineage: every owner in order, when they held it, what they called it, the
 * kills they added and how it reached them (start kit, found, taken). Whoever owns a gun may name it (owner,
 * 2026-12-24; before, only the first to bring it to Veteran could).
 *
 * Every change of hands, tier-up and naming is also a ledger row (sim/ledger.ts), and shots, hits and kills
 * rows carry the gun's serial, so the whole record can be rebuilt from the rows alone.
 *
 * Numbers from the design doc (Veteran guns, What every kill is worth). Pure TypeScript, no DOM.
 */
import { record, type Ledger } from './ledger';
import { WEAPONS, type WeaponId } from './rules';

// ── Tiers and Kill Points (design doc) ─────────────────────────────────────

export interface TierDef { id: 'fresh' | 'blooded' | 'veteran' | 'elite' | 'champion' | 'legend'; kp: number; dmgPct: number }
export const GUN_TIERS: readonly TierDef[] = [
  { id: 'fresh', kp: 0, dmgPct: 0 },
  { id: 'blooded', kp: 250, dmgPct: 5 },
  { id: 'veteran', kp: 1_000, dmgPct: 10 },
  { id: 'elite', kp: 5_000, dmgPct: 20 },
  { id: 'champion', kp: 20_000, dmgPct: 30 },
  { id: 'legend', kp: 100_000, dmgPct: 40 },
];
export const VETERAN_TIER = 2;
export const ELITE_TIER = 3;
/** Gun tier and attachments together never add more than this much damage. */
export const DAMAGE_CAP_PCT = 60;

/** Kill Points per target type. Only Walkers roam today; the rest are ready for when they arrive. */
export const KILL_KP = { walker: 1, runner: 2, bloater: 3, crawler: 1, howler: 5, lamplighter: 100, brute: 100, legendaryZombie: 500, player: 10, machine: 5 } as const;
export type KillType = keyof typeof KILL_KP;
/** Player bonuses: per 10 career levels of the victim, victim holding an Elite gun or better, victim with a bounty. */
export const KP_PER_10_LEVELS = 2;
export const KP_ELITE_VICTIM = 25;
export const KP_BOUNTY_VICTIM = 50;
/** The same victim pays Kill Points once per 10 minutes, so nobody farms a gun with a friend. */
export const SAME_VICTIM_COOLDOWN_S = 10 * 60;

export function tierFor(kp: number): number {
  let t = 0;
  for (let i = 0; i < GUN_TIERS.length; i++) if (kp >= GUN_TIERS[i].kp) t = i;
  return t;
}

/** Kill Points for a player kill: 10, +2 per 10 victim levels, +25 if they held an Elite+ gun, +50 with a bounty. */
export function playerKillKp(victimLevel: number, victimGunTier: number, bounty = false): number {
  return KILL_KP.player + KP_PER_10_LEVELS * Math.floor(Math.max(0, victimLevel) / 10)
    + (victimGunTier >= ELITE_TIER ? KP_ELITE_VICTIM : 0) + (bounty ? KP_BOUNTY_VICTIM : 0);
}

// ── The record ─────────────────────────────────────────────────────────────

export type HandOver = 'start' | 'found' | 'taken' | 'bought';

export interface OwnerSpan {
  id: string;
  name: string;
  from: number;
  /** null while they still hold it. */
  to: number | null;
  kills: number;
  kp: number;
  how: HandOver;
  /** For 'taken': whose dead hands it came from. For 'bought': who sold it. */
  fromOwner?: string;
  /** How it left them: taken by their killer, dropped (they died or kept a better gun), sold on the Exchange, or still held. */
  end?: 'taken' | 'dropped' | 'sold';
  /** What they called it. */
  named?: string;
}

export interface Trophy { victim: string; victimName: string; kp: number; level: number; victimTier: number; t: number; dist: number }

export interface Attachment { id: string; dmgPct: number }

export interface GunRecord {
  serial: string;
  weapon: WeaponId;
  createdAt: number;
  /** What it is called now; the next owner may change it, and the lineage keeps what each one called it. */
  name: string | null;
  kp: number;
  tier: number;
  kills: Partial<Record<KillType, number>>;
  shots: number;
  hits: number;
  damage: number;
  longestKill: number;
  /** Player kills per victim id. */
  victims: Record<string, number>;
  /** The three most valuable kills, best first. */
  trophies: Trophy[];
  attachments: Attachment[];
  /** Its finish (sim/skins.ts), or none for factory. Stays on the gun when it changes hands. */
  skin?: string;
  /** Zombies vs Humans: the Anvil's level, 1 to 3 (sim/anvil.ts). Lasts the night. */
  forged?: 1 | 2 | 3;
  owners: OwnerSpan[];
  /** Current holder, or null when it lies dropped. */
  holder: string | null;
  /** Last time each victim paid Kill Points (farming guard). */
  lastPaid: Record<string, number>;
}

/** Every gun ever made on this front, kept for ever (dropped ones too). */
export interface Armory { guns: Map<string, GunRecord>; nextSerial: number }
export const createArmory = (): Armory => ({ guns: new Map(), nextSerial: 1 });

/** What a gun needs from the sim: a holder with id, name and place. */
export interface Holder { id: string; name: string; x: number; y: number; level?: number }

/** Serial like "RB-000123" (weapon code + number on this front). */
export function serialFor(weapon: WeaponId, n: number): string {
  const code: Record<WeaponId, string> = { ridgeback: 'RB', warden: 'WD', hornet: 'HN', mule12: 'MU', longreach: 'LR', gravedigger: 'GD', vigil: 'VG', stag: 'ST' };
  return `${code[weapon] ?? String(weapon).slice(0, 2).toUpperCase()}-${String(n).padStart(6, '0')}`;
}

export function gunRecord(a: Armory, serial: string): GunRecord | undefined {
  return a.guns.get(serial);
}

/** Make a new gun in someone's hands (start kit, crate, …) and log it. */
export function issueGun(a: Armory, l: Ledger, t: number, weapon: WeaponId, to: Holder, how: HandOver = 'start'): GunRecord {
  const g: GunRecord = {
    serial: serialFor(weapon, a.nextSerial++), weapon, createdAt: t, name: null, kp: 0, tier: 0,
    kills: {}, shots: 0, hits: 0, damage: 0, longestKill: 0, victims: {}, trophies: [], attachments: [],
    owners: [{ id: to.id, name: to.name, from: t, to: null, kills: 0, kp: 0, how }], holder: to.id, lastPaid: {},
  };
  a.guns.set(g.serial, g);
  record(l, { t, kind: 'gunIssued', actor: to.id, weapon, serial: g.serial, how, x: to.x, y: to.y });
  return g;
}

function closeSpan(g: GunRecord, t: number, end: 'taken' | 'dropped'): OwnerSpan | undefined {
  const cur = g.owners[g.owners.length - 1];
  if (cur && cur.to === null) { cur.to = t; cur.end = end; }
  return cur;
}

/** Hand a gun to someone new ('found' on the ground, 'taken' off a body). */
export function transferGun(a: Armory, l: Ledger, t: number, serial: string, to: Holder, how: Exclude<HandOver, 'start'>): void {
  const g = a.guns.get(serial);
  if (!g) return;
  const prev = closeSpan(g, t, how === 'taken' ? 'taken' : 'dropped');
  const fromOwner = prev?.id;
  g.owners.push({ id: to.id, name: to.name, from: t, to: null, kills: 0, kp: 0, how, ...(fromOwner ? { fromOwner } : {}) });
  g.holder = to.id;
  record(l, { t, kind: 'gunTaken', actor: to.id, target: fromOwner, weapon: g.weapon, serial, how, x: to.x, y: to.y });
}

/** The gun leaves its holder's hands and lies on the ground (kept in the armory). */
export function dropGun(a: Armory, l: Ledger, t: number, serial: string, at: { x: number; y: number }): void {
  const g = a.guns.get(serial);
  if (!g || g.holder === null) return;
  const by = g.holder;
  closeSpan(g, t, 'dropped');
  g.holder = null;
  record(l, { t, kind: 'gunDropped', actor: by, weapon: g.weapon, serial, x: at.x, y: at.y });
}

export function gunShot(a: Armory, serial: string): void {
  const g = a.guns.get(serial);
  if (g) g.shots++;
}

export function gunHit(a: Armory, serial: string, dmg: number): void {
  const g = a.guns.get(serial);
  if (g) { g.hits++; g.damage += dmg; }
}

function addKp(a: Armory, l: Ledger, t: number, g: GunRecord, kp: number, at: { x: number; y: number }): void {
  const span = g.owners[g.owners.length - 1];
  span.kills++;
  span.kp += kp;
  g.kp += kp;
  const tier = tierFor(g.kp);
  while (g.tier < tier) {
    g.tier++;
    record(l, { t, kind: 'gunTier', actor: span.id, weapon: g.weapon, serial: g.serial, tier: g.tier, kp: g.kp, x: at.x, y: at.y });
  }
}

/** A zombie kill: KP by type (Walkers today). Returns the KP paid. */
export function gunZombieKill(a: Armory, l: Ledger, t: number, serial: string, type: KillType, dist: number, at: { x: number; y: number }): number {
  const g = a.guns.get(serial);
  if (!g) return 0;
  g.kills[type] = (g.kills[type] ?? 0) + 1;
  const kp = KILL_KP[type];
  addKp(a, l, t, g, kp, at);
  g.longestKill = Math.max(g.longestKill, dist);
  return kp;
}

/**
 * A player kill. KP from the victim's level and gun; the same victim pays once per 10 minutes (the kill
 * still counts). Returns the KP paid.
 */
export function gunPlayerKill(a: Armory, l: Ledger, t: number, serial: string, victim: Holder, victimGunTier: number, dist: number, bounty = false): number {
  const g = a.guns.get(serial);
  if (!g) return 0;
  g.kills.player = (g.kills.player ?? 0) + 1;
  g.victims[victim.id] = (g.victims[victim.id] ?? 0) + 1;
  g.longestKill = Math.max(g.longestKill, dist);
  const last = g.lastPaid[victim.id];
  const level = victim.level ?? 1;
  // A last time ahead of the clock is from a front that ran later than this one: it does not count.
  const kp = last !== undefined && t >= last && t - last < SAME_VICTIM_COOLDOWN_S ? 0 : playerKillKp(level, victimGunTier, bounty);
  if (kp > 0) g.lastPaid[victim.id] = t;
  addKp(a, l, t, g, kp, victim);
  if (kp > 0) {
    g.trophies.push({ victim: victim.id, victimName: victim.name, kp, level, victimTier: victimGunTier, t, dist });
    g.trophies.sort((x, y) => y.kp - x.kp || x.t - y.t);
    g.trophies.length = Math.min(3, g.trophies.length);
  }
  return kp;
}

export const GUN_NAME_MAX = 24;

/** Its owner names a gun, or takes the name off with an empty one. */
export function nameGun(a: Armory, l: Ledger, t: number, serial: string, by: Holder, name: string): boolean {
  const g = a.guns.get(serial);
  const span = g?.owners[g.owners.length - 1];
  const clean = name.trim().slice(0, GUN_NAME_MAX).trim() || null;
  if (!g || !span || g.holder !== by.id || g.name === clean) return false;
  // A name from before lineages kept them goes to whoever had it first.
  if (g.name && !g.owners.some(o => o.named)) g.owners[0].named = g.name;
  g.name = clean;
  if (clean) span.named = clean; else delete span.named;
  record(l, { t, kind: 'gunNamed', actor: by.id, weapon: g.weapon, serial, name: clean ?? '', x: by.x, y: by.y });
  return true;
}

/** Fit an attachment to the gun for good (it travels with the gun). */
export function fitAttachment(a: Armory, l: Ledger, t: number, serial: string, att: Attachment, at: Holder): void {
  const g = a.guns.get(serial);
  if (!g || g.attachments.some(x => x.id === att.id)) return;
  g.attachments.push(att);
  record(l, { t, kind: 'gunAttach', actor: at.id, weapon: g.weapon, serial, name: att.id, x: at.x, y: at.y });
}

/** Damage bonus in percent from tier plus attachments, capped at +60%. */
export function damageBonusPct(g: GunRecord | undefined): number {
  if (!g) return 0;
  const raw = GUN_TIERS[g.tier].dmgPct + g.attachments.reduce((s, x) => s + x.dmgPct, 0);
  return Math.min(DAMAGE_CAP_PCT, raw);
}

/** A shot's damage with this gun. */
export function gunDamage(a: Armory, serial: string, weapon: WeaponId): number {
  return Math.round(WEAPONS[weapon].damage * (1 + damageBonusPct(a.guns.get(serial)) / 100));
}

/**
 * On a death by a bot: the killer takes the gun from the victim's hands, with its record and
 * attachments. Their matching slot keeps whichever gun has more Kill Points (ties keep their own);
 * the other is dropped. Returns the serial the killer now holds in that slot.
 */
export function settleKillLoot(a: Armory, l: Ledger, t: number, killerSlotSerial: string, victimSerial: string, killer: Holder): string {
  const mine = a.guns.get(killerSlotSerial), theirs = a.guns.get(victimSerial);
  if (!theirs) return killerSlotSerial;
  if (!mine || theirs.kp > mine.kp) {
    if (mine) dropGun(a, l, t, killerSlotSerial, killer);
    transferGun(a, l, t, victimSerial, killer, 'taken');
    return victimSerial;
  }
  dropGun(a, l, t, victimSerial, killer);
  return killerSlotSerial;
}

// ── What the HUD and the gun card read ─────────────────────────────────────

export interface GunSummary {
  serial: string;
  weapon: WeaponId;
  name: string | null;
  tier: number;
  tierId: TierDef['id'];
  kp: number;
  /** KP needed for the next tier, or null at Legend. */
  nextTierKp: number | null;
  dmgBonusPct: number;
  playerKills: number;
  zombieKills: number;
  kills: Partial<Record<KillType, number>>;
  shots: number;
  hits: number;
  /** 0..1, or 0 before the first shot. */
  accuracy: number;
  longestKill: number;
  trophies: Trophy[];
  owners: number;
  /** Who first held it, and kills added by the current holder. */
  firstOwner: string;
  killsThisOwner: number;
  attachments: string[];
}

export function gunSummary(a: Armory, serial: string): GunSummary | null {
  const g = a.guns.get(serial);
  if (!g) return null;
  const zombieKills = Object.entries(g.kills).reduce((s, [k, n]) => s + (k === 'player' ? 0 : n ?? 0), 0);
  const next = GUN_TIERS[g.tier + 1];
  const cur = g.owners[g.owners.length - 1];
  return {
    serial: g.serial, weapon: g.weapon, name: g.name,
    tier: g.tier, tierId: GUN_TIERS[g.tier].id, kp: g.kp, nextTierKp: next ? next.kp : null,
    dmgBonusPct: damageBonusPct(g), playerKills: g.kills.player ?? 0, zombieKills, kills: { ...g.kills },
    shots: g.shots, hits: g.hits, accuracy: g.shots ? g.hits / g.shots : 0, longestKill: g.longestKill,
    trophies: g.trophies.map(x => ({ ...x })), owners: g.owners.length, firstOwner: g.owners[0]?.name ?? '',
    killsThisOwner: g.holder && cur?.id === g.holder ? cur.kills : 0, attachments: g.attachments.map(x => x.id),
  };
}
