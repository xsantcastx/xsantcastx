/**
 * king.ts — the Zombie King: once a night he rises in the hottest streets with a horde around him and roams the
 * front until dawn. Everyone sees roughly where he is; whoever lands the killing shot takes a Legendary item.
 *
 * Owner's idea, approved in the design doc. The fight follows what works elsewhere (researched 2026-12-23): Fortnite's
 * Storm King and Left 4 Dead's Tank: few attacks, each one shown on the ground well before it lands, and a crowd
 * that keeps you moving. He walks, sees, bites and breaks doors like any of the dead (world.ts moveZombie); this
 * file adds where he goes, his three attacks and his death.
 *
 * Every rise, attack, fall and dawn is a ledger row. Pure TypeScript, no DOM: the server runs it too.
 * Only types come from world.ts (no import cycle).
 */
import { record } from './ledger';
import { materialise, rollTable, spill, takeFromPile } from './loot';
import { circleFree, Tile, tileAt } from './map';
import { centreOf, clearWalk, findPath, tileOf } from './nav';
import { HEAT_HP_STEP, heatAt, OUTPOST_RADIUS, OUTPOSTS, TILE, ZOMBIE_RADIUS } from './rules';
import { TERRITORIES, TERRITORY } from './territory';
import { givePet } from './pets';
import type { GunState, Soldier, World, Zombie } from './world';
import { clockAt, DAY_CYCLE_S, makeNoise, zombieHp, type ZombieKind } from './zombies';

export const KING = {
  /** Called out this long before he stands up: time to finish a fight and choose to go or to stay away. */
  warn: 30,
  /** A front that wakes up mid-night still gets him if this much night is left: enough to find and kill him. */
  least: 240,
  /** Where he rises: the hottest ring only (design doc). */
  heat: 5,
  /** He roams anywhere at least this hot, so beginners round Haven never meet him by accident. */
  roam: 3,
  /** Clear of the Outposts' walls by this much. */
  outpostGap: 6 * TILE,
  /** And off the territories' circles by this much: whoever is raising a banner never has him stand up under them. */
  pointGap: 5 * TILE,
  /** Shots land on a body this wide (he is half as tall again as a soldier); he still fits through streets and doors like the rest. */
  radius: 18,
  /** The walkers and runners that rise with him, and the most he keeps round him by roaring. */
  horde: 8, hordeMost: 10,
  /** Stands this long wherever he gets to, so the horde keeps up. */
  rest: 5,
  /** After an attack, this long before the next one: time to reload. */
  gap: 2.6,
  /** Slam: he lifts both arms, then everyone near him is hit. A run from the middle of the circle takes 0.6 s. */
  slam: { reach: 2.6 * TILE, radius: 3 * TILE, wind: 1.1, damage: 55 },
  /** Charge: straight down the lane shown, faster than anyone runs. A wall stops him and leaves him stunned. */
  charge: { near: 5 * TILE, far: 14 * TILE, wind: 0.9, speed: 420, length: 11 * TILE, damage: 45, stun: 1.8 },
  /** Roar: a few more dead climb out round him, and every dead thing near turns to him. */
  roar: { every: 14, wind: 0.8, raise: 4, noise: 700 },
  /** A flash grenade holds him this long: less than half of what it does to the other dead. */
  dazed: 1,
  /** Shot from further than he can see, he comes for whoever did it at a run, this long. */
  rouse: 8,
  /**
   * Bots help, players finish: a bot's hit does this share of its damage, and none below this much of his health.
   * Measured with 10 bots at full damage: they killed him every night, in 90 seconds to 8 minutes.
   */
  botHit: 0.4, botLeaves: 0.2,
  /** One killing shot in five also wins the shooter a stray: a pet from the night's boss, with odds the Pets page shows. */
  stray: 0.2,
  /** The mark on everyone's map: moved this often, and only this exact ("roughly where he is"). */
  markEvery: 5, markGrid: 8 * TILE,
} as const;

/** What the killing shot pays: always one roll of `kingPrize`; `king` (sim/loot.ts) falls at his feet for everybody. */
export const KING_PRIZE = 'kingPrize';

export type KingMove = 'slam' | 'charge' | 'roar';
export interface King {
  /** His place in w.zombies; 0 = called out but not up yet. */
  id: number;
  /** When he stands up, and when the sun takes him. */
  rises: number; until: number;
  /** Where everyone's map shows him. */
  mark: { x: number; y: number };
  markAt: number;
  horde: number[];
  path: number[];
  goalAt: number;
  act: { move: KingMove; at: number; lands: number; x: number; y: number; a: number; hit: string[] } | null;
  nextAct: number; roarAt: number; stunnedUntil: number;
  /** Shot from out of sight: he runs at them until then. */
  rousedUntil: number;
}
export interface KingState {
  /** The night last dealt with (days since the clock began), so he rises once in each. */
  night: number;
  king: King | null;
}
export const newKing = (mark: { x: number; y: number }, rises: number, until: number): King =>
  ({ id: 0, rises, until, mark, markAt: 0, horde: [], path: [], goalAt: 0, act: null, nextAct: 0, roarAt: 0, stunnedUntil: 0, rousedUntil: 0 });
export const createKing = (): KingState => ({ night: -1, king: null });

export type KingNews = 'warn' | 'rose' | 'slam' | 'charge' | 'roar' | 'stun' | 'slain' | 'gone';

/** What he needs of the world: the ways soldiers are hurt and seen. */
export interface KingHooks {
  inSafeZone: (x: number, y: number, t: number) => boolean;
  canBeHurt: (w: World, s: Soldier) => boolean;
  hurt: (w: World, s: Soldier, dmg: number, z: Zombie) => void;
  /** Nothing solid between the two. */
  reaches: (w: World, z: Zombie, s: Soldier) => boolean;
}

export const kingBody = (w: World): Zombie | undefined => (w.king.king?.id ? w.zombies.find(z => z.id === w.king.king!.id) : undefined);

/** Once per step: call him out at nightfall, raise him, move his mark, and take him at dawn. */
export function kingTick(w: World): void {
  const st = w.king, clock = clockAt(w.time), night = Math.floor(w.time / DAY_CYCLE_S);
  if (clock.night && st.night !== night) {
    st.night = night;
    const at = clock.untilChange >= KING.least ? lair(w) : null;
    if (at) {
      st.king = newKing(at, w.time + KING.warn, w.time + clock.untilChange);
      tell(w, 'warn', at);
    }
  }
  const k = st.king;
  if (!k) return;
  if (!k.id) { if (w.time >= k.rises) rise(w, k); return; }
  const z = kingBody(w);
  if (!z) { st.king = null; return; }
  if (w.time >= k.until) {
    // The sun: he and what is left of the horde round him are gone.
    w.zombies = w.zombies.filter(q => q !== z);
    st.king = null;
    tell(w, 'gone', z);
    return;
  }
  if (w.time >= k.markAt) {
    k.markAt = w.time + KING.markEvery;
    k.mark = { x: rough(z.x), y: rough(z.y) };
  }
  // The horde keeps to him unless it has somebody to eat.
  k.horde = k.horde.filter(id => w.zombies.some(q => q.id === id));
  for (const q of w.zombies) {
    if (q.targetId || w.time < q.noiseUntil || !k.horde.includes(q.id)) continue;
    const a = w.rand() * Math.PI * 2, r = (1.5 + w.rand() * 2.5) * TILE;
    q.noiseX = z.x + Math.cos(a) * r; q.noiseY = z.y + Math.sin(a) * r; q.noiseUntil = w.time + 2;
  }
}

/**
 * His turn to move (world.ts moveZombie, before anything else). True while he winds up, strikes or stands stunned;
 * false leaves him to walk like the rest, toward whoever he sees or his next street.
 */
export function kingStep(w: World, z: Zombie, dt: number, hooks: KingHooks): boolean {
  const k = w.king.king;
  if (!k || k.id !== z.id) return false;
  // A flash breaks off whatever he was about to do, and holds him for a moment only.
  if (w.time < (z.dazedUntil ?? 0)) {
    z.dazedUntil = 0;
    k.act = null;
    k.stunnedUntil = w.time + KING.dazed;
    k.nextAct = k.stunnedUntil + KING.gap;
    tell(w, 'stun', z);
  }
  if (k.act) { strike(w, k, z, dt, hooks); return true; }
  if (w.time < k.stunnedUntil) return true;

  const prey = z.targetId ? w.soldiers.get(z.targetId) : undefined;
  if (prey?.alive && !prey.inSafe) {
    k.path = []; k.goalAt = 0;
    if (w.time >= k.nextAct) {
      const d = Math.hypot(prey.x - z.x, prey.y - z.y), a = Math.atan2(prey.y - z.y, prey.x - z.x);
      if (w.time >= k.roarAt) begin(w, k, z, 'roar', a);
      else if (d < KING.slam.reach && hooks.reaches(w, z, prey)) begin(w, k, z, 'slam', a);
      else if (d > KING.charge.near && d < KING.charge.far && clearWalk(w.map, z.x, z.y, prey.x, prey.y)) begin(w, k, z, 'charge', a);
      if (k.act) return true;
    }
    return false;
  }
  if (w.time < k.rousedUntil) return false; // on his way to a shot
  roam(w, k, z);
  return false;
}

/** At a run after a shot from out of sight; a stroll otherwise. */
export const kingRoused = (w: World, z: Zombie): boolean => w.king.king?.id === z.id && w.time < w.king.king.rousedUntil;

/** What a hit does to one of the dead: all of it, unless it is a bot's on the King or the Foreman (sim/meltdown.ts). */
export function kingToll(z: Zombie, by: Soldier | null, dmg: number): number {
  return (z.kind !== 'king' && z.kind !== 'foreman') || !by?.bot ? dmg : Math.max(0, Math.min(dmg * KING.botHit, z.hp - z.maxHp * KING.botLeaves));
}

/** Somebody hurt him: out of sight or not, he comes for them. */
export function kingHurt(w: World, z: Zombie, by: { x: number; y: number }): void {
  const k = w.king.king;
  if (k?.id !== z.id) return;
  k.rousedUntil = z.noiseUntil = w.time + KING.rouse;
  z.noiseX = by.x; z.noiseY = by.y;
}

/** One roll of `table` for a boss's killer. Straight into the bag, so nobody can snatch it; what has no room lies at their feet (or the boss's, if fire took it). */
export function bossPrize(w: World, z: Zombie, by: Soldier | null, table: string): string[] {
  const prize = materialise(w, rollTable(w.rand, table).drops, z), got = prize.map(i => i.id), at = by?.alive && !by.risen ? by : z;
  const pile = spill(w, at.x, at.y, prize);
  if (pile && by && at === by) { takeFromPile(w, by, pile); by.invRev = (by.invRev ?? 0) + 1; }
  return got;
}

/** He is down: his killer is paid on the spot, and the rest of what he carried is for whoever is near. */
export function kingFalls(w: World, z: Zombie, by: Soldier | null, gun?: GunState): void {
  if (w.king.king?.id !== z.id) return;
  w.king.king = null;
  const got = bossPrize(w, z, by, KING_PRIZE);
  if (by && !by.bot && w.rand() < KING.stray) givePet(w, by, 'stray');
  tell(w, 'slain', z, by ?? undefined, got);
  // The Hall of Fame reads these rows (sim/ledger.ts).
  if (by) record(w.ledger, { t: w.time, kind: 'kingSlain', actor: by.id, x: z.x, y: z.y, ...(gun ? { weapon: gun.id, serial: gun.serial } : {}) });
}

// ── Where he goes ──────────────────────────────────────────────────────────

const rough = (v: number) => (Math.floor(v / KING.markGrid) + 0.5) * KING.markGrid;

function clearOfPlaces(x: number, y: number): boolean {
  return OUTPOSTS.every(o => Math.hypot(o.x - x, o.y - y) > OUTPOST_RADIUS + KING.outpostGap)
    && TERRITORIES.every(d => Math.hypot(d.x - x, d.y - y) > TERRITORY.radius + KING.pointGap);
}

/** An open stretch of street, hot enough. */
function street(w: World, heat: number, room: number): { x: number; y: number } | null {
  const n = w.map.size;
  for (let tries = 0; tries < 400; tries++) {
    const tx = Math.floor(w.rand() * n), ty = Math.floor(w.rand() * n), x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
    if (tileAt(w.map, tx, ty) === Tile.Road && heatAt(x, y) >= heat && clearOfPlaces(x, y) && circleFree(w.map, x, y, room)) return { x, y };
  }
  return null;
}
const lair = (w: World) => street(w, KING.heat, TILE * 1.2);

function rise(w: World, k: King): void {
  const { x, y } = k.mark;
  const z = raise(w, 'king', x, y);
  k.id = z.id;
  k.roarAt = w.time + KING.roar.every;
  crowd(w, k, x, y, KING.horde);
  makeNoise(w, x, y, KING.roar.noise);
  tell(w, 'rose', z);
}

function raise(w: World, kind: ZombieKind, x: number, y: number): Zombie {
  const heat = heatAt(x, y);
  const hp = zombieHp(kind, kind === 'king' ? 1 : heat, HEAT_HP_STEP); // his health is his own, wherever he stands
  const z: Zombie = { id: w.nextZombieId++, x, y, hp, maxHp: hp, heat, targetId: null, biteAt: 0, wander: w.rand() * Math.PI * 2, noiseX: 0, noiseY: 0, noiseUntil: 0, kind };
  w.zombies.push(z);
  return z;
}

/** Up to `n` more dead climb out round (x, y), never past his most. */
function crowd(w: World, k: King, x: number, y: number, n: number): void {
  for (let i = 0, tries = 0; i < n && k.horde.length < KING.hordeMost && tries < n * 8; tries++) {
    const a = w.rand() * Math.PI * 2, r = (1.5 + w.rand() * 2.5) * TILE, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (!circleFree(w.map, px, py, ZOMBIE_RADIUS) || !clearWalk(w.map, x, y, px, py)) continue;
    k.horde.push(raise(w, w.rand() < 0.3 ? 'runner' : 'walker', px, py).id);
    i++;
  }
}

/** Nobody to eat: to a far street, tile by tile, with a rest at each so the horde keeps up. */
function roam(w: World, k: King, z: Zombie): void {
  const go = (x: number, y: number) => { z.noiseX = x; z.noiseY = y; z.noiseUntil = w.time + 0.5; };
  if (!k.path.length) {
    if (w.time < k.goalAt) { go(z.x, z.y); return; }
    const to = street(w, KING.roam, TILE);
    if (to) k.path = findPath(w.map, tileOf(w.map, z.x, z.y), tileOf(w.map, to.x, to.y)).path;
    k.goalAt = w.time + 90; // stuck on the way: another street
  }
  const next = k.path.length ? centreOf(w.map, k.path[0]) : null;
  if (next && Math.hypot(next.x - z.x, next.y - z.y) < TILE * 0.6) k.path.shift();
  if (!k.path.length || w.time >= k.goalAt) { k.path = []; k.goalAt = w.time + KING.rest; }
  if (next) go(next.x, next.y);
}

// ── His attacks ────────────────────────────────────────────────────────────

function begin(w: World, k: King, z: Zombie, move: KingMove, a: number): void {
  const lands = w.time + KING[move].wind;
  k.act = { move, at: w.time, lands, x: z.x, y: z.y, a, hit: [] };
  if (move === 'roar') k.roarAt = lands + KING.roar.every;
  tell(w, move, z, undefined, undefined, { at: w.time, lands, a });
}

function strike(w: World, k: King, z: Zombie, dt: number, hooks: KingHooks): void {
  const act = k.act!;
  if (w.time < act.lands) return;
  const done = (stun = 0) => {
    k.act = null;
    k.stunnedUntil = w.time + stun;
    k.nextAct = w.time + stun + KING.gap;
  };
  if (act.move === 'roar') {
    crowd(w, k, z.x, z.y, KING.roar.raise);
    makeNoise(w, z.x, z.y, KING.roar.noise);
    done();
  } else if (act.move === 'slam') {
    for (const s of [...w.soldiers.values()]) {
      if (Math.hypot(s.x - z.x, s.y - z.y) < KING.slam.radius && hooks.canBeHurt(w, s) && hooks.reaches(w, z, s)) hit(w, z, s, KING.slam.damage, 'slam', hooks);
    }
    done();
  } else {
    // Down the lane, a body's width at a time, so he never steps through a wall on a slow frame.
    for (let left = KING.charge.speed * dt; left > 0; left -= ZOMBIE_RADIUS) {
      const s = Math.min(left, ZOMBIE_RADIUS), x = z.x + Math.cos(act.a) * s, y = z.y + Math.sin(act.a) * s;
      if (!circleFree(w.map, x, y, ZOMBIE_RADIUS) || hooks.inSafeZone(x, y, w.time)) {
        done(KING.charge.stun);
        tell(w, 'stun', z);
        return;
      }
      z.x = x; z.y = y;
      for (const o of [...w.soldiers.values()]) {
        if (act.hit.includes(o.id) || !hooks.canBeHurt(w, o) || Math.hypot(o.x - x, o.y - y) > KING.radius + ZOMBIE_RADIUS) continue;
        act.hit.push(o.id);
        hit(w, z, o, KING.charge.damage, 'charge', hooks);
      }
      if (Math.hypot(x - act.x, y - act.y) >= KING.charge.length) { done(); return; }
    }
  }
}

function hit(w: World, z: Zombie, s: Soldier, dmg: number, move: KingMove, hooks: KingHooks): void {
  if (s.risen) return; // the dead do not fight the dead
  w.events.push({ type: 'bite', target: s.id });
  record(w.ledger, { t: w.time, kind: 'bite', actor: s.id, target: `z:${z.id}`, name: move, x: s.x, y: s.y, dmg, hpAfter: Math.max(0, s.hp - dmg), zombieType: 'king' });
  hooks.hurt(w, s, dmg, z);
}

function tell(w: World, what: KingNews, at: { x: number; y: number }, s?: Soldier, got?: string[], move?: { at: number; lands: number; a: number }): void {
  w.events.push({ type: 'king', what, x: at.x, y: at.y, ...(s ? { by: s.id, byName: s.name } : {}), ...(got ? { got } : {}), ...move });
  record(w.ledger, { t: w.time, kind: 'king', actor: s?.id ?? 'world', name: what, x: at.x, y: at.y });
}
