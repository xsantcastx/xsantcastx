/**
 * meltdown.ts — Season 1: the Power Plant has melted down. Its streets glow, breathing them costs health, the crates
 * there hold more, and the plant's Foreman walks them still.
 *
 * As the genre does it (researched 2026-12-23: the zone's anomalies in S.T.A.L.K.E.R., Fortnite's storm, Dark Souls'
 * poison swamps): a line on the ground you can see, a slow steady toll that a bandage or two answers, something to
 * wear against it, and a reason to go in. The toll takes about a minute and a half to kill: a visit, never a camp.
 *
 * Every step in, death by it and vent is told and written down. Pure TypeScript, no DOM. Only types come from world.ts.
 */
import { equipped } from './inventory';
import { bossPrize, KING, type KingHooks } from './king';
import { record } from './ledger';
import { circleFree, Tile, tileAt } from './map';
import { HEAT_HP_STEP, heatAt, TILE, ZOMBIE_RADIUS } from './rules';
import { TERRITORIES } from './territory';
import type { GunState, Soldier, World, Zombie } from './world';
import { zombieHp } from './zombies';

const plant = TERRITORIES.find(d => d.id === 'plant')!;
export const MELTDOWN = {
  /** From the first day of Season 1 (sim/season.ts), and for good: a reactor does not mend. */
  from: Date.UTC(2026, 11, 1) / 1000,
  /** The plant's district: nine tiles round its point, so the street crossing and the blocks on it, and no Outpost. */
  x: plant.x, y: plant.y, radius: 9 * TILE,
  /** Health a second, straight through armour. A whole soldier lasts 80 s; a bandage buys about 20 more. */
  toll: 1.25,
  /** A cloth over the face stops this share of it: what the shemagh is for. */
  mask: 0.6, maskId: 'mask_shemagh',
  /** Crates here are rolled this many times more. */
  crates: 1,
} as const;

export const FOREMAN = {
  /** First seen this long after a front wakes, and back this long after he falls: three an hour at most. */
  first: 60, back: 20 * 60,
  /** He never walks further than this from the point: leave the glow and he turns back. */
  leash: MELTDOWN.radius - TILE,
  /** Shots land on a body this wide. */
  radius: 16,
  /** Vent: he swells and glows, then steam bursts round him. Out of the circle in the time it takes, at a run. */
  vent: { every: 7, reach: 3 * TILE, radius: 3.2 * TILE, wind: 1.3, damage: 40 },
} as const;

/** What the killing shot pays, straight into the bag; `foreman` (sim/loot.ts) falls at his feet for everybody. */
export const FOREMAN_PRIZE = 'foremanPrize';

export interface ForemanState {
  /** His place in w.zombies; 0 = not up. */
  id: number;
  /** When he is next up. */
  at: number;
  vent: { at: number; lands: number } | null;
  nextVent: number;
}
export const createForeman = (t: number): ForemanState => ({ id: 0, at: t + FOREMAN.first, vent: null, nextVent: 0 });
export type ForemanNews = 'rose' | 'vent' | 'slain';

export const melted = (t: number): boolean => t >= MELTDOWN.from;
/** Is this spot in the glow? */
export const irradiated = (t: number, x: number, y: number): boolean => melted(t) && Math.hypot(x - MELTDOWN.x, y - MELTDOWN.y) < MELTDOWN.radius;
export const masked = (s: Soldier): boolean => equipped(s.inv, 'face')?.id === MELTDOWN.maskId;

/** Once a step for a living soldier: the toll, a second at a time. Returns what it takes now. */
export function radiation(w: World, s: Soldier, dt: number): number {
  if (s.risen || s.inSafe || s.pit || !irradiated(w.time, s.x, s.y)) { s.dose = undefined; return 0; }
  if (s.dose === undefined) { s.dose = 0; record(w.ledger, { t: w.time, kind: 'radiation', actor: s.id, x: s.x, y: s.y }); }
  s.dose += dt;
  if (s.dose < 1) return 0;
  s.dose -= 1;
  return w.time < s.shieldUntil ? 0 : MELTDOWN.toll * (masked(s) ? 1 - MELTDOWN.mask : 1);
}

export const foremanBody = (w: World): Zombie | undefined => (w.foreman.id ? w.zombies.find(z => z.id === w.foreman.id) : undefined);

/** Once a step: put him back on his feet when it is time. */
export function foremanTick(w: World): void {
  const f = w.foreman;
  if (f.id || w.time < f.at || !melted(w.time)) return;
  const at = spot(w);
  if (!at) { f.at = w.time + 5; return; }
  const hp = zombieHp('foreman', 1, HEAT_HP_STEP); // his health is his own
  const z: Zombie = { id: w.nextZombieId++, ...at, hp, maxHp: hp, heat: heatAt(at.x, at.y), targetId: null, biteAt: 0, wander: w.rand() * Math.PI * 2, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'foreman' };
  w.zombies.push(z);
  Object.assign(f, { id: z.id, vent: null, nextVent: 0 });
  tell(w, 'rose', z);
}

function spot(w: World): { x: number; y: number } | null {
  for (let i = 0; i < 60; i++) {
    const a = w.rand() * Math.PI * 2, r = w.rand() * FOREMAN.leash, x = MELTDOWN.x + Math.cos(a) * r, y = MELTDOWN.y + Math.sin(a) * r;
    if (tileAt(w.map, Math.floor(x / TILE), Math.floor(y / TILE)) === Tile.Road && circleFree(w.map, x, y, ZOMBIE_RADIUS)
      && ![...w.soldiers.values()].some(s => s.alive && Math.hypot(s.x - x, s.y - y) < 5 * TILE)) return { x, y };
  }
  return null;
}

/** His turn to move (world.ts moveZombie). True while he vents; false leaves him to walk like the rest. */
export function foremanStep(w: World, z: Zombie, hooks: KingHooks): boolean {
  const f = w.foreman;
  if (f.id !== z.id) return false;
  if (w.time < (z.dazedUntil ?? 0)) { z.dazedUntil = Math.min(z.dazedUntil!, w.time + KING.dazed); f.vent = null; return false; }
  if (f.vent) {
    if (w.time < f.vent.lands) return true;
    f.vent = null;
    f.nextVent = w.time + FOREMAN.vent.every;
    for (const s of [...w.soldiers.values()]) {
      if (s.risen || Math.hypot(s.x - z.x, s.y - z.y) >= FOREMAN.vent.radius || !hooks.canBeHurt(w, s) || !hooks.reaches(w, z, s)) continue;
      record(w.ledger, { t: w.time, kind: 'blast', actor: s.id, target: `z:${z.id}`, x: s.x, y: s.y, dmg: FOREMAN.vent.damage, zombieType: 'foreman' });
      hooks.hurt(w, s, FOREMAN.vent.damage, z);
    }
    return true;
  }
  const prey = z.targetId ? w.soldiers.get(z.targetId) : undefined;
  if (prey?.alive && w.time >= f.nextVent && Math.hypot(prey.x - z.x, prey.y - z.y) < FOREMAN.vent.reach) {
    f.vent = { at: w.time, lands: w.time + FOREMAN.vent.wind };
    tell(w, 'vent', z, undefined, undefined, f.vent);
    return true;
  }
  // Wandered to the edge of the glow: back toward the middle.
  if (!prey && Math.hypot(z.x - MELTDOWN.x, z.y - MELTDOWN.y) > FOREMAN.leash) { z.noiseX = MELTDOWN.x; z.noiseY = MELTDOWN.y; z.noiseUntil = w.time + 4; }
  return false;
}

/** Whoever is out of his reach is nobody to him. */
export const foremanMinds = (z: Zombie, s: Soldier): boolean => z.kind !== 'foreman' || Math.hypot(s.x - MELTDOWN.x, s.y - MELTDOWN.y) < FOREMAN.leash;

export function foremanFalls(w: World, z: Zombie, by: Soldier | null, gun?: GunState): void {
  if (w.foreman.id !== z.id) return;
  Object.assign(w.foreman, { id: 0, at: w.time + FOREMAN.back, vent: null });
  const got = bossPrize(w, z, by, FOREMAN_PRIZE);
  tell(w, 'slain', z, by ?? undefined, got);
  if (by) record(w.ledger, { t: w.time, kind: 'foremanSlain', actor: by.id, x: z.x, y: z.y, ...(gun ? { weapon: gun.id, serial: gun.serial } : {}) });
}

function tell(w: World, what: ForemanNews, at: { x: number; y: number }, s?: Soldier, got?: string[], vent?: { at: number; lands: number }): void {
  w.events.push({ type: 'foreman', what, x: at.x, y: at.y, ...(s ? { by: s.id, byName: s.name } : {}), ...(got ? { got } : {}), ...vent });
  record(w.ledger, { t: w.time, kind: 'foreman', actor: s?.id ?? 'world', name: what, x: at.x, y: at.y });
}
