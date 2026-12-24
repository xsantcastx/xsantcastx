/**
 * buildings.ts: what players put up themselves. In a zone battle (sim/battle.ts) a soldier builds on the marked spots of
 * ground their side holds; each side has a gun, something heavier and something that heals, and the hive hatches.
 *
 * The rules are data (`BUILDS`): a new side or building is a new row. A building is solid and low cover, takes damage from
 * the other side, and does its one job by itself.
 *
 * Pure TypeScript, no DOM. What it needs of the world (sight, damage) world.ts lends through `BuildHooks`.
 */
import type { Side } from './battle-map';
import { record } from './ledger';
import { newGround } from './machines';
import { attachCover, circleFree, type WarMap } from './map';
import { replan } from './nav';
import type { Cover } from './props';
import { SOLDIER_RADIUS, TILE } from './rules';
import type { Soldier, World, Zombie } from './world';
import type { ZombieKind } from './zombies';

export type BuildKind = 'turret' | 'cannon' | 'medpost' | 'nest' | 'spitter' | 'pod' | 'assembler' | 'lance' | 'relay';

export interface BuildDef {
  side: Side;
  cost: number;
  hp: number;
  /** Seconds between two of what it does. */
  every: number;
  /** How far it reaches (px). */
  reach: number;
  does:
    | { as: 'shoot'; dmg: number }
    | { as: 'blast'; dmg: number; radius: number }
    | { as: 'heal'; hp: number }
    | { as: 'hatch'; brood: readonly ZombieKind[]; keep: number; boss: ZombieKind };
}

/** Prices against BATTLE's pay (sim/battle.ts): the start money buys one, a good minute the next. */
export const BUILDS: Readonly<Record<BuildKind, BuildDef>> = {
  // A rifle that never sleeps: it stops a handful of hatchlings, not a push.
  turret: { side: 'humans', cost: 80, hp: 600, every: 0.25, reach: 9 * TILE, does: { as: 'shoot', dmg: 15 } },
  // Slow and wide: for the crowd the hive sends.
  cannon: { side: 'humans', cost: 110, hp: 520, every: 2.4, reach: 11 * TILE, does: { as: 'blast', dmg: 60, radius: 2 * TILE } },
  medpost: { side: 'humans', cost: 60, hp: 300, every: 1, reach: 5 * TILE, does: { as: 'heal', hp: 9 } },
  // The hive's own answer to a gun: more of them. Five at a time from each, and it hatches the next when one falls.
  nest: { side: 'hive', cost: 80, hp: 400, every: 3.5, reach: 0, does: { as: 'hatch', brood: ['runner', 'crawler', 'walker', 'runner', 'howler'], keep: 5, boss: 'brute' } },
  spitter: { side: 'hive', cost: 80, hp: 380, every: 0.9, reach: 8 * TILE, does: { as: 'shoot', dmg: 14 } },
  pod: { side: 'hive', cost: 60, hp: 300, every: 1, reach: 5 * TILE, does: { as: 'heal', hp: 12 } },
  // Two machines from each, and slowly: an Android is worth four or five of the hive's. They come in the order a squad needs them.
  assembler: { side: 'robots', cost: 120, hp: 480, every: 16, reach: 0, does: { as: 'hatch', brood: ['android', 'drone', 'android', 'mender', 'sentinel'], keep: 2, boss: 'colossus' } },
  // One long beam where the turret has a stream of bullets: it outreaches everything, and whoever gets close has time between two.
  lance: { side: 'robots', cost: 100, hp: 380, every: 2.2, reach: 10.5 * TILE, does: { as: 'shoot', dmg: 32 } },
  relay: { side: 'robots', cost: 60, hp: 300, every: 1, reach: 5 * TILE, does: { as: 'heal', hp: 9 } },
};
export const BUILD_KINDS = Object.keys(BUILDS) as BuildKind[];
export const kindsOf = (side: Side): BuildKind[] => BUILD_KINDS.filter(k => BUILDS[k].side === side);

export const BUILDING = {
  /** Solid this far from its middle (px), and this tall in soldiers: you shoot over it, and hide behind it. */
  radius: 0.62 * TILE, height: 0.62,
  /** What a bullet does to one, of what it does to a body: three rifles must not undo in a second what took a minute to pay. Claws do all of theirs. */
  bullets: 0.5,
  /** Best level, and what each one after the first adds to its health and its work. */
  levels: 3, step: 0.6,
} as const;

export interface Building {
  id: number;
  kind: BuildKind;
  /** Who put it up: a player's id, for as long as an account has one. */
  owner: string;
  side: Side;
  x: number; y: number;
  /** Which way it looks (radians). */
  rot: number;
  hp: number;
  level: number;
  /** World time at which it does its job next. */
  nextAt: number;
}

export interface Buildings { list: Building[]; next: number; /** The city's own cover, without them. */ ground: Cover[] }
export const createBuildings = (map: WarMap): Buildings => ({ list: [], next: 1, ground: map.cover ?? [] });

export const strength = (b: Building): number => 1 + BUILDING.step * (b.level - 1);
export const maxHpOf = (b: Building): number => Math.round(BUILDS[b.kind].hp * strength(b));
export const upgradeCost = (b: Building): number => BUILDS[b.kind].cost * b.level;

/** What stands is solid. Call after every change of the list; the browser does it with the list the server sent. */
export function solids(w: World, all: Buildings): void {
  attachCover(w.map, [...all.ground, ...all.list.map(b => ({ x: b.x, y: b.y, r: BUILDING.radius, h: BUILDING.height }))]);
  newGround(w.map);
}

export interface BuildHooks {
  /** Can something standing at (x, y) shoot whoever stands at (x2, y2)? */
  clear: (w: World, x: number, y: number, x2: number, y2: number) => boolean;
  hurtSoldier: (w: World, s: Soldier, dmg: number, by: Building) => void;
  hurtZombie: (w: World, z: Zombie, dmg: number, by: Building) => void;
  /** One more of its own, beside it. */
  hatch: (w: World, b: Building, kind: ZombieKind) => void;
  sideOf: (w: World, s: Soldier) => Side;
  canBeHurt: (w: World, s: Soldier) => boolean;
}

/** Put one up. Whoever stands on the spot is moved off it. */
export function place(w: World, all: Buildings, owner: string, kind: BuildKind, x: number, y: number, rot: number): Building {
  const def = BUILDS[kind];
  const b: Building = { id: all.next++, kind, owner, side: def.side, x, y, rot, hp: def.hp, level: 1, nextAt: w.time + Math.max(1, def.every) };
  all.list.push(b);
  solids(w, all);
  replan(w.map, x, y, BUILDING.radius);
  const off = BUILDING.radius + SOLDIER_RADIUS + 2;
  for (const s of [...w.soldiers.values(), ...w.zombies]) {
    if (Math.hypot(s.x - x, s.y - y) >= off) continue;
    const from = Math.atan2(s.y - y, s.x - x);
    for (let k = 0; k < 16; k++) {
      const a = from + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 8, nx = x + Math.cos(a) * off, ny = y + Math.sin(a) * off;
      if (circleFree(w.map, nx, ny, SOLDIER_RADIUS)) { s.x = nx; s.y = ny; break; }
    }
  }
  record(w.ledger, { t: w.time, kind: 'build', actor: owner, name: kind, n: 1, x, y });
  return b;
}

export function upgrade(w: World, b: Building, by: string): void {
  const was = maxHpOf(b);
  b.level++;
  b.hp += maxHpOf(b) - was;
  record(w.ledger, { t: w.time, kind: 'build', actor: by, name: b.kind, n: b.level, x: b.x, y: b.y });
}

/** True when that was the end of it. */
export function hurtBuilding(w: World, all: Buildings, b: Building, dmg: number, by: string): boolean {
  if (b.hp <= 0) return false;
  b.hp -= dmg;
  if (b.hp > 0) return false;
  b.hp = 0;
  all.list.splice(all.list.indexOf(b), 1);
  solids(w, all);
  replan(w.map, b.x, b.y, BUILDING.radius);
  w.events.push({ type: 'razed', x: b.x, y: b.y, build: b.kind });
  record(w.ledger, { t: w.time, kind: 'razed', actor: by, target: b.owner, name: b.kind, n: b.level, x: b.x, y: b.y });
  return true;
}

const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Everything that stands does its job. */
export function buildingsTick(w: World, all: Buildings, hooks: BuildHooks): void {
  for (const b of [...all.list]) {
    if (w.time < b.nextAt || b.hp <= 0) continue;
    const def = BUILDS[b.kind], k = strength(b), does = def.does;
    if (does.as === 'heal') {
      b.nextAt = w.time + def.every;
      for (const s of w.soldiers.values()) if (s.alive && hooks.sideOf(w, s) === b.side && far(s, b) < def.reach) s.healed = Math.max(s.healed ?? 0, does.hp * k * def.every);
      continue;
    }
    if (does.as === 'hatch') {
      b.nextAt = w.time + def.every;
      const own = w.zombies.filter(z => z.nest === b.id), keep = does.keep + b.level - 1;
      if (own.length >= keep) continue;
      const boss = b.level >= BUILDING.levels && !own.some(z => z.kind === does.boss);
      hooks.hatch(w, b, boss ? does.boss : does.brood[Math.floor(w.rand() * does.brood.length)]);
      continue;
    }
    // A gun: the nearest of the others it has a clear line to.
    let best = def.reach, s: Soldier | null = null, z: Zombie | null = null;
    const from = { x: b.x, y: b.y };
    for (const o of w.soldiers.values()) {
      const d = far(o, b);
      if (d < best && o.alive && hooks.sideOf(w, o) !== b.side && hooks.canBeHurt(w, o) && hooks.clear(w, from.x, from.y, o.x, o.y)) { best = d; s = o; z = null; }
    }
    for (const o of w.zombies) {
      const d = far(o, b);
      if (d < best && (o.side ?? 'hive') !== b.side && hooks.clear(w, from.x, from.y, o.x, o.y)) { best = d; z = o; s = null; }
    }
    const prey = z ?? s;
    if (!prey) { b.nextAt = w.time + 0.2; continue; }
    b.nextAt = w.time + def.every;
    b.rot = Math.atan2(prey.y - b.y, prey.x - b.x);
    w.events.push({ type: 'fired', build: b.kind, x1: b.x + Math.cos(b.rot) * BUILDING.radius, y1: b.y + Math.sin(b.rot) * BUILDING.radius, x2: prey.x, y2: prey.y });
    if (does.as === 'shoot') { if (z) hooks.hurtZombie(w, z, does.dmg * k, b); else hooks.hurtSoldier(w, s!, does.dmg * k, b); continue; }
    const at = { x: prey.x, y: prey.y };
    for (const o of [...w.zombies]) if ((o.side ?? 'hive') !== b.side && far(o, at) < does.radius) hooks.hurtZombie(w, o, does.dmg * k, b);
    for (const o of w.soldiers.values()) if (o.alive && hooks.sideOf(w, o) !== b.side && hooks.canBeHurt(w, o) && far(o, at) < does.radius) hooks.hurtSoldier(w, o, does.dmg * k, b);
  }
}
