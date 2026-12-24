/**
 * anvil.ts — making a gun stronger during a night of Zombies vs Humans (sim/siege.ts).
 *
 * Hurting and killing the dead pays Ash. One black Anvil stands somewhere in the district, never in the same place two
 * nights running; whoever has the Ash presses Use there and the gun in their hands comes out a level better, three
 * times over. It is what wave shooters settled on (points for hits and kills, one machine worth crossing the map for,
 * prices that climb faster than the gun does), with one change: a press is the whole menu.
 *
 * The level sits on the gun (guns.ts GunRecord.forged), so a gun taken from somebody who turned keeps it, and it is
 * gone in the morning with the rest of the night's guns. Pure TypeScript, no DOM.
 */
import type { MachineKind } from './machines';
import { gunRecord, type GunRecord } from './guns';
import type { GunStats } from './items';
import { record } from './ledger';
import { circleFree } from './map';
import { centreOf, floorKind, tileOf } from './nav';
import { SOLDIER_RADIUS, TILE } from './rules';
import type { Soldier, World } from './world';
import type { ZombieKind } from './zombies';

export const ANVIL = {
  /** Ash for each level. Bots alone reach the first about wave 3 and the second about wave 6; the third is for a good night, or for whoever lays the Lamplighter (sim/secret.ts). */
  cost: [250, 700, 1500] as readonly number[],
  /** Damage to Ashfall's dead at each level: waves grow by almost half of the first one's health each minute (SIEGE.tougher), and whoever never comes here falls behind. */
  dmg: [1, 1.5, 2.2, 3.2],
  /** To the soldiers who turned it is worth far less: they are players, and three shots must not become one. */
  turned: [1, 1.1, 1.2, 1.3],
  mag: [1, 1.25, 1.5, 2],
  reload: [1, 0.9, 0.8, 0.7],
  /** Bodies a bullet goes through. */
  pierce: [0, 0, 1, 2],
  /** Ash per point of health shot off the dead, and for the kill on top: two who shoot the same one both earn. */
  perHp: 0.35,
  /** How close you stand to use it (px), and what it takes up of the street. */
  reach: 1.9 * TILE, radius: 0.5 * TILE,
} as const;
export type Forged = 0 | 1 | 2 | 3;
export const TOP = 3;

/** For the killing shot. */
const KILL_ASH: Readonly<Record<Exclude<ZombieKind, MachineKind> | 'risen', number>> = {
  walker: 20, runner: 20, bloater: 35, crawler: 20, brute: 90, howler: 45, risen: 60, king: 0, foreman: 0, lamplighter: 150,
};

export const forgedOf = (g: Pick<GunRecord, 'forged'> | undefined): Forged => g?.forged ?? 0;
/** The level of the gun in hand. */
export const levelInHand = (w: World, s: Soldier): Forged => forgedOf(gunRecord(w.armory, s.guns[s.active].serial));

/** A gun's numbers with the Anvil's work on it (sim/bag.ts handStats). */
export function tempered(g: GunRecord | undefined, st: GunStats): GunStats {
  const k = forgedOf(g);
  return k ? { ...st, magazine: Math.round(st.magazine * ANVIL.mag[k]), reloadS: st.reloadS * ANVIL.reload[k] } : st;
}

export const ashOf = (w: World, id: string): number => Math.floor(w.siege?.told?.ash ?? w.siege?.ash.get(id) ?? 0);
export function payAsh(w: World, s: Soldier, n: number): void {
  if (w.siege && !s.risen) w.siege.ash.set(s.id, (w.siege.ash.get(s.id) ?? 0) + n);
}
/** `left` is its health before the shot: nobody is paid for shooting a corpse. */
export const ashForHit = (w: World, s: Soldier, dmg: number, left: number): void => { if (w.siege) payAsh(w, s, Math.min(dmg, Math.max(0, left)) * ANVIL.perHp); };
export const ashForKill = (w: World, s: Soldier, kind: Exclude<ZombieKind, MachineKind> | 'risen'): void => { if (w.siege) payAsh(w, s, KILL_ASH[kind]); };

/** Where it stands tonight, as far as this world knows. */
export const anvilAt = (w: World): { x: number; y: number } | null => {
  const g = w.siege;
  return g?.secret?.anvil ?? (g?.told?.anvil ? { x: g.told.anvil[0], y: g.told.anvil[1] } : null);
};
export const atAnvil = (w: World, s: Soldier): boolean => {
  const a = anvilAt(w);
  return !!a && s.alive && !s.risen && w.siege!.phase !== 'over' && Math.hypot(a.x - s.x, a.y - s.y) < ANVIL.reach;
};
/** What the next level of the gun in hand costs, or null when there is none. */
export const nextCost = (w: World, s: Soldier): number | null => { const k = levelInHand(w, s); return ANVIL.cost[k] ?? null; };

/** Use, at the Anvil. True when the press was for it, whether or not the Ash was there. */
export function useAnvil(w: World, s: Soldier): boolean {
  if (!atAnvil(w, s)) return false;
  const cost = nextCost(w, s);
  if (cost === null || ashOf(w, s.id) < cost) return true;
  w.siege!.ash.set(s.id, w.siege!.ash.get(s.id)! - cost);
  forge(w, s, (levelInHand(w, s) + 1) as 1 | 2 | 3);
  return true;
}

/** The gun in this soldier's hands becomes this level, its magazine full. */
export function forge(w: World, s: Soldier, to: 1 | 2 | 3): void {
  const gun = s.guns[s.active], g = gunRecord(w.armory, gun.serial);
  if (!g || forgedOf(g) >= to) return;
  gun.ammo = Math.max(gun.ammo, Math.round(gun.ammo * ANVIL.mag[to]));
  g.forged = to;
  s.invRev = (s.invRev ?? 0) + 1;
  w.events.push({ type: 'secret', what: 'forged', who: s.id, name: s.name, n: to, x: s.x, y: s.y });
  record(w.ledger, { t: w.time, kind: 'gunForged', actor: s.id, weapon: g.weapon, serial: g.serial, n: to, x: s.x, y: s.y });
}

/** Nobody walks through it: whoever is in it is put beside it. */
export function roundAnvil(w: World, o: { x: number; y: number }, r = SOLDIER_RADIUS): void {
  const a = anvilAt(w);
  if (!a) return;
  const dx = o.x - a.x, dy = o.y - a.y, d = Math.hypot(dx, dy), clear = ANVIL.radius + r;
  if (d >= clear) return;
  // A step to the side as well, or two walking straight at it would push for ever.
  const out = Math.atan2(dy, dx) + (d < 1 ? 0 : 0.12), x = a.x + Math.cos(out) * clear, y = a.y + Math.sin(out) * clear;
  if (circleFree(w.map, x, y, r)) { o.x = x; o.y = y; }
}

/** Room for a crowd: open street all round it. */
export function anvilSpot(w: World, near: { x: number; y: number }, from: number, to: number): { x: number; y: number } | null {
  for (let k = 0; k < 200; k++) {
    const a = w.rand() * Math.PI * 2, r = (from + w.rand() * (to - from)) * TILE;
    const i = tileOf(w.map, near.x + Math.cos(a) * r, near.y + Math.sin(a) * r);
    if (floorKind(w.map, i) !== 1 || w.map.houseOf?.[i]) continue;
    const c = centreOf(w.map, i);
    if (circleFree(w.map, c.x, c.y, 1.4 * TILE)) return c;
  }
  return null;
}
