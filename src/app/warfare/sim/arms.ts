/**
 * arms.ts — what you use besides a gun: grenades you throw and blades you swing.
 *
 * Design card: docs/warfare/design/grenades-and-melee.md. One throw key and one hit key, and each item answers
 * something the guns do not: the frag and the fire flush out whoever sits behind cover, the noise lure moves the
 * dead off your road, smoke shuts a line of sight, a flash blinds whoever looks at it, and a blade kills quietly and spends no rounds. An empty hand still hits: the rifle butt.
 *
 * world.ts calls `useArms` for each soldier and `armsTick` once a step, and passes its damage paths in as hooks, so
 * kills, parties, bounties and drops work the same as for a gun. A kill with these never feeds the gun's record.
 * Randomness: none. Time: `w.time`. Every throw, burst and swing is a ledger row.
 * Pure TypeScript, no DOM: the server runs it too.
 */
import { equip, equipped, type ItemInst, release } from './inventory';
import { itemDef, type MeleeDef, type ThrowDef } from './items';
import { record } from './ledger';
import { sizer } from './loot';
import { circleFree, rayToWall } from './map';
import { machineRadius } from './machines';
import { batter } from './openings';
import { sameParty } from './party';
import { COMBAT_TAG_S, SOLDIER_RADIUS, TILE, ZOMBIE_RADIUS } from './rules';
import type { Soldier, World, Zombie } from './world';
import { makeNoise, RISEN } from './zombies';
import { more, skillsOf } from './skills';

/** A blast is whole for the first third of its circle and falls to this share at the edge. */
export const BLAST_EDGE = 0.25;
/** How often a fire burns whoever stands in it. */
export const BURN_EVERY_S = 0.5;
/** A throw flies at this speed, but never less than MIN_FLIGHT_S. */
export const THROW_SPEED = 11 * TILE;
export const MIN_FLIGHT_S = 0.35;
/** A key pressed while the hands are busy counts as soon as they are free, for at least this long. */
export const PRESS_S = 0.4;
/** Hands busy: no shot, throw or swing for this long after a throw. */
export const THROW_S = 0.8;
/** Thrown at head height, so it clears crates and sandbags but not walls. */
export const OVER_COVER = 1.2;
const BLAST_NOISE = 26 * TILE;

/** Smoke: how far you still see through it, how fast it fills its circle and how long it takes to blow away. */
export const SMOKE_SEE = 1.25 * TILE;
const SMOKE_FILL_S = 0.8, SMOKE_THIN_S = 1.5;
/** A flash looked straight at from beside it blinds this long; the edge of its circle and a turned back leave these shares. */
export const BLIND_S = 3.5;
export const BLIND_EDGE = 0.4, BLIND_BACK = 0.3;
/** Looking at it: within this angle of your aim. */
const BLIND_HALF = (60 * Math.PI) / 180;
/** The dead stand dazed this long, wherever they looked. */
export const DAZE_S = 2.5;
const FLASH_NOISE = 20 * TILE;

/** The rifle butt: always there, never good. Three hits for a Walker. */
export const BUTT: MeleeDef = { damage: 25, reach: 1.5 * TILE, every: 0.8, sweep: 1 };
/** Half the arc a swing covers, how far it shoves the dead, and how long they stagger before the next bite. */
export const SWING_HALF = (55 * Math.PI) / 180;
export const SHOVE = 14;
export const STAGGER_S = 0.45;
const SWING_NOISE = 4 * TILE;

/** One thing in the air or on the ground. */
export interface Thrown {
  id: number;
  item: string;
  by: string;
  x0: number; y0: number;
  /** Where it lands. */
  x: number; y: number;
  at: number;
  land: number;
  /** When it goes off (frag) or stops (fire, lure). */
  ends: number;
  /** Next burn or call. */
  next: number;
}
export interface ArmsState { live: Thrown[]; nextId: number }
export const createArms = (): ArmsState => ({ live: [], nextId: 1 });

export interface ArmsHooks {
  safeGround: (w: World, x: number, y: number) => boolean;
  canBeHurt: (w: World, s: Soldier) => boolean;
  /** world.ts's damage paths; `item` names what did it. */
  hurtSoldier: (w: World, victim: Soldier, dmg: number, by: Soldier | null, item: string, dist: number) => void;
  hurtZombie: (w: World, z: Zombie, dmg: number, by: Soldier | null, item: string, dist: number) => void;
  botHurt: (w: World, victim: Soldier, by: Soldier) => void;
}

export const inHand = (s: Soldier): ItemInst | undefined => equipped(s.inv, 'throwable');
export const blade = (s: Soldier): ItemInst | undefined => equipped(s.inv, 'melee');

/** Walls and shut doors stop it; crates and sandbags do not (it goes over, or round). */
const reaches = (w: World, x1: number, y1: number, x2: number, y2: number): boolean => {
  const d = Math.hypot(x2 - x1, y2 - y1);
  return d < 1 || rayToWall(w.map, x1, y1, (x2 - x1) / d, (y2 - y1) / d, d, OVER_COVER) >= d;
};

/**
 * Fill the throwing hand from the bag: more of what you hold, or whatever you carry when it is empty. Runs after a
 * throw and whenever something throwable lands in the bag, so nobody has to open the bag to rearm.
 */
export function readyThrowable(w: World, s: Soldier): void {
  const held = inHand(s);
  const bag = s.inv.bag.map(p => s.inv.items.get(p.uid)!).filter(i => itemDef(i.id)?.throwable);
  if (!held) {
    if (bag[0]) equip(s.inv, sizer(w), bag[0].uid, 'throwable');
    return;
  }
  const cap = itemDef(held.id)!.stack;
  for (const i of bag) {
    if (i.id !== held.id || held.qty >= cap) continue;
    const n = Math.min(i.qty, cap - held.qty);
    held.qty += n; i.qty -= n;
    if (!i.qty) release(s.inv, i.uid);
  }
}

/** The hit and throw keys, on the press. */
export function useArms(w: World, s: Soldier, hooks: ArmsHooks): void {
  const inp = s.input, toss = inp.toss ?? 0;
  const strike = !!inp.strike && !s.strikePressed, lob = toss > 0 && !s.tossPressed;
  s.strikePressed = !!inp.strike; s.tossPressed = toss > 0;
  // In the middle of a burst or a bolt the press waits its turn, aimed where it was aimed.
  if ((lob && inHand(s)) || strike) s.armsNext = { toss: lob && inHand(s) ? toss : 0, aim: s.aim, until: Math.max(w.time + PRESS_S, s.nextShotAt + 0.05) };
  const next = s.armsNext;
  if (!next) return;
  if (s.inSafe || w.time > next.until) { s.armsNext = null; return; }
  if (w.time < s.nextShotAt) return;
  s.armsNext = null;
  s.aim = next.aim;
  if (next.toss && inHand(s)) throwIt(w, s, next.toss);
  else if (!next.toss) swing(w, s, hooks);
}

/** Both hands on something else: no shot until it is done, and a reload picks up where it stopped. */
function busy(w: World, s: Soldier, seconds: number): void {
  s.nextShotAt = w.time + seconds;
  if (s.reloadUntil) s.reloadUntil += seconds;
  s.shieldUntil = 0;
}

function throwIt(w: World, s: Soldier, toss: number): void {
  const held = inHand(s)!, def = itemDef(held.id)!.throwable!;
  const dx = Math.cos(s.aim), dy = Math.sin(s.aim);
  const want = Math.max(TILE, Math.min(def.range, toss));
  const wall = rayToWall(w.map, s.x, s.y, dx, dy, want, OVER_COVER);
  const d = wall < want ? Math.max(0, wall - 8) : want;
  const flight = Math.max(MIN_FLIGHT_S, d / THROW_SPEED);
  const t: Thrown = {
    id: w.arms.nextId++, item: held.id, by: s.id, x0: s.x, y0: s.y, x: s.x + dx * d, y: s.y + dy * d,
    at: w.time, land: w.time + flight, ends: w.time + flight + def.lasts, next: w.time + flight,
  };
  w.arms.live.push(t);
  busy(w, s, THROW_S);
  if (--held.qty <= 0) release(s.inv, held.uid);
  readyThrowable(w, s);
  s.invRev = (s.invRev ?? 0) + 1;
  record(w.ledger, { t: w.time, kind: 'throw', actor: s.id, name: t.item, x: s.x, y: s.y, dist: d });
  w.events.push({ type: 'throw', by: s.id, item: t.item, x0: t.x0, y0: t.y0, x: t.x, y: t.y, at: t.at, land: t.land, ends: t.ends });
}

/** Everything thrown: frags and flashes count down, fires burn, lures call, smoke stands. */
export function armsTick(w: World, hooks: ArmsHooks): void {
  if (!w.arms.live.length) return;
  for (const t of w.arms.live) {
    const def = itemDef(t.item)!.throwable!;
    if (def.does === 'blast') { if (w.time >= t.ends) blast(w, t, def, hooks); continue; }
    if (def.does === 'flash') { if (w.time >= t.ends) flash(w, t, def, hooks); continue; }
    if (w.time < t.next || w.time >= t.ends) continue;
    if (t.next === t.land) {
      record(w.ledger, { t: w.time, kind: 'burst', actor: t.by, name: t.item, x: t.x, y: t.y });
      w.events.push({ type: 'burst', item: t.item, x: t.x, y: t.y });
    }
    if (def.does === 'smoke') { t.next = Infinity; continue; }
    if (def.does === 'noise') { t.next += 1; makeNoise(w, t.x, t.y, def.radius); continue; }
    t.next += BURN_EVERY_S;
    caught(w, t, def, hooks, () => def.damage);
  }
  w.arms.live = w.arms.live.filter(t => w.time < t.ends);
}

function blast(w: World, t: Thrown, def: ThrowDef, hooks: ArmsHooks): void {
  record(w.ledger, { t: w.time, kind: 'burst', actor: t.by, name: t.item, x: t.x, y: t.y });
  w.events.push({ type: 'burst', item: t.item, x: t.x, y: t.y });
  const share = (d: number) => 1 - (1 - BLAST_EDGE) * Math.min(1, Math.max(0, d / def.radius - 1 / 3) * 1.5);
  caught(w, t, def, hooks, d => Math.round(def.damage * share(d)));
  // Doors and glass in the circle take it too: a frag is a way in.
  for (const o of w.map.openings?.values() ?? []) {
    if (o.broken) continue;
    const d = Math.hypot((o.i % w.map.size + 0.5) * TILE - t.x, (Math.floor(o.i / w.map.size) + 0.5) * TILE - t.y);
    if (d <= def.radius) batter(w, t.by, o, def.damage * share(d));
  }
  makeNoise(w, t.x, t.y, BLAST_NOISE);
}

/**
 * A flash blinds every soldier in its circle with a clear view of it, the thrower too but not their party, and dazes the
 * dead. Near and face on is the worst; turning your back in time leaves a third.
 */
function flash(w: World, t: Thrown, def: ThrowDef, hooks: ArmsHooks): void {
  record(w.ledger, { t: w.time, kind: 'burst', actor: t.by, name: t.item, x: t.x, y: t.y });
  w.events.push({ type: 'burst', item: t.item, x: t.x, y: t.y });
  const by = w.soldiers.get(t.by);
  const lit = (x: number, y: number): number | null => {
    const d = Math.hypot(x - t.x, y - t.y);
    return d <= def.radius && reaches(w, t.x, t.y, x, y) && !smoked(w, t.x, t.y, x, y) ? d : null;
  };
  for (const z of w.zombies) if (lit(z.x, z.y) !== null) z.dazedUntil = w.time + DAZE_S;
  for (const s of w.soldiers.values()) {
    if (!hooks.canBeHurt(w, s) || (by && by !== s && (by.inSafe || sameParty(w, by.id, s.id)))) continue;
    const d = lit(s.x, s.y);
    if (d === null) continue;
    const off = Math.atan2(t.y - s.y, t.x - s.x) - s.aim, facing = d < TILE || Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= BLIND_HALF;
    const seconds = BLIND_S * (1 - (1 - BLIND_EDGE) * (d / def.radius)) * (facing ? 1 : BLIND_BACK);
    s.blindUntil = Math.max(s.blindUntil ?? 0, w.time + seconds);
    record(w.ledger, { t: w.time, kind: 'blinded', actor: s.id, target: t.by, name: t.item, x: s.x, y: s.y, n: Math.round(seconds * 10) / 10 });
    w.events.push({ type: 'blinded', victim: s.id, until: s.blindUntil });
    if (!by || by === s) continue;
    s.combatUntil = by.combatUntil = w.time + COMBAT_TAG_S;
    hooks.botHurt(w, s, by);
  }
  makeNoise(w, t.x, t.y, FLASH_NOISE);
}

/** Blinded by a flash: they see no further than their own arms. */
export const blinded = (w: World, s: Soldier): boolean => w.time < (s.blindUntil ?? 0);

/** How wide a smoke stands right now (0 = not yet, or gone). */
export function smokeRadius(t: Pick<Thrown, 'land' | 'ends'>, radius: number, now: number): number {
  return now < t.land || now >= t.ends ? 0 : radius * Math.min(1, 0.3 + (now - t.land) / SMOKE_FILL_S, (t.ends - now) / SMOKE_THIN_S);
}

/** How far a look from (x, y) along the unit direction gets before smoke swallows it: SMOKE_SEE of smoke in all, over every cloud it crosses.
 * `whole`: on to the far side of the smoke that stopped it, which is what there is to look at. */
export function smokeReach(w: World, x: number, y: number, dx: number, dy: number, max: number, whole = false): number {
  const through: [number, number][] = [];
  for (const t of w.arms.live) {
    const def = itemDef(t.item)!.throwable!;
    if (def.does !== 'smoke') continue;
    const r = smokeRadius(t, def.radius, w.time), fx = t.x - x, fy = t.y - y, mid = fx * dx + fy * dy, off2 = fx * fx + fy * fy - mid * mid;
    if (off2 >= r * r) continue;
    const half = Math.sqrt(r * r - off2);
    if (mid + half > 0 && mid - half < max) through.push([Math.max(0, mid - half), mid + half]);
  }
  through.sort((a, b) => a[0] - b[0]);
  let left = SMOKE_SEE, done = 0, lost = false;
  for (const [a, b] of through) {
    const from = Math.max(a, done);
    if (lost && a > done) break;
    if (b <= from) continue;
    if (b - from > left) {
      if (!whole) return Math.min(max, from + left);
      lost = true;
    }
    left -= b - from; done = b;
  }
  return lost ? Math.min(max, done) : max;
}

/** Is there too much smoke between two points to see one from the other? */
export function smoked(w: World, x1: number, y1: number, x2: number, y2: number): boolean {
  if (!w.arms.live.length) return false;
  const d = Math.hypot(x2 - x1, y2 - y1);
  return d >= 1 && smokeReach(w, x1, y1, (x2 - x1) / d, (y2 - y1) / d, d) < d;
}

/** What a hit event says to the one who made it: the damage, and whether armour took it or gave way. */
export function dealt(by: string | undefined, dmg: number, o?: Soldier): { by?: string; dmg: number; armour?: 'soak' | 'broke' } {
  const n = o?.risen ? dmg * RISEN.hurt : dmg;
  return { by, dmg: n, ...(o && o.armour > 0 && !o.beast?.on ? { armour: o.armour > n ? 'soak' as const : 'broke' as const } : {}) };
}

/**
 * Hurt everyone in the circle with no wall between, yourself included; your party is spared, as with bullets, and so is
 * every soldier once the thrower has stepped into a safe zone: nobody fights from inside.
 */
function caught(w: World, t: Thrown, def: ThrowDef, hooks: ArmsHooks, dmg: (d: number) => number): void {
  const by = w.soldiers.get(t.by) ?? null;
  for (const z of [...w.zombies]) {
    const d = Math.hypot(z.x - t.x, z.y - t.y);
    if (d > def.radius || !reaches(w, t.x, t.y, z.x, z.y)) continue;
    const hurt = Math.round(dmg(d) * (by ? more(skillsOf(by).blast) : 1));
    w.events.push({ type: 'hit', x: z.x, y: z.y, zombie: true, ...dealt(by?.id, hurt) });
    hooks.hurtZombie(w, z, hurt, by, t.item, d);
  }
  for (const s of [...w.soldiers.values()]) {
    const d = Math.hypot(s.x - t.x, s.y - t.y);
    if (d > def.radius || !hooks.canBeHurt(w, s) || (by && by !== s && (by.inSafe || sameParty(w, by.id, s.id))) || !reaches(w, t.x, t.y, s.x, s.y)) continue;
    const own = by === s;
    if (!own) { s.combatUntil = w.time + COMBAT_TAG_S; if (by) by.combatUntil = s.combatUntil; }
    w.events.push({ type: 'hit', x: s.x, y: s.y, zombie: !!s.risen, victim: s.id, fromX: t.x, fromY: t.y, ...dealt(own ? undefined : by?.id, dmg(d), s) });
    if (by && !own) hooks.botHurt(w, s, by);
    hooks.hurtSoldier(w, s, dmg(d), own ? null : by, t.item, d);
  }
}

/** The nearest bodies in front of you, up to the weapon's sweep, take the hit; the dead are shoved back. */
function swing(w: World, s: Soldier, hooks: ArmsHooks): void {
  const held = blade(s), item = held?.id ?? 'butt', def = held ? itemDef(held.id)!.melee! : BUTT;
  busy(w, s, def.every);
  record(w.ledger, { t: w.time, kind: 'swing', actor: s.id, name: item, x: s.x, y: s.y });
  w.events.push({ type: 'swing', by: s.id, item, x: s.x, y: s.y });
  makeNoise(w, s.x, s.y, SWING_NOISE);
  const ahead = (x: number, y: number, r: number): number | null => {
    const d = Math.hypot(x - s.x, y - s.y);
    if (d > def.reach + r) return null;
    const off = Math.atan2(y - s.y, x - s.x) - s.aim;
    // Someone standing on your toes is in front of you whatever the angle says.
    if (d > r + 6 && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > SWING_HALF) return null;
    return reaches(w, s.x, s.y, x, y) ? d : null;
  };
  const hit: { d: number; z?: Zombie; o?: Soldier }[] = [];
  for (const z of w.zombies) { const d = ahead(z.x, z.y, machineRadius(z) ?? ZOMBIE_RADIUS); if (d !== null) hit.push({ d, z }); }
  for (const o of w.soldiers.values()) {
    if (o === s || !hooks.canBeHurt(w, o) || sameParty(w, s.id, o.id)) continue;
    const d = ahead(o.x, o.y, SOLDIER_RADIUS);
    if (d !== null) hit.push({ d, o });
  }
  hit.sort((a, b) => a.d - b.d);
  for (const { d, z, o } of hit.slice(0, def.sweep)) {
    if (z) {
      const nx = z.x + Math.cos(s.aim) * SHOVE, ny = z.y + Math.sin(s.aim) * SHOVE;
      if (machineRadius(z) === null && circleFree(w.map, nx, ny, ZOMBIE_RADIUS) && !hooks.safeGround(w, nx, ny)) { z.x = nx; z.y = ny; }
      z.biteAt = Math.max(z.biteAt, w.time + STAGGER_S);
      z.targetId = s.id;
      const hurt = Math.round(def.damage * more(skillsOf(s).blade));
      w.events.push({ type: 'hit', x: z.x, y: z.y, zombie: true, ...dealt(s.id, hurt) });
      hooks.hurtZombie(w, z, hurt, s, item, d);
    } else if (o) {
      s.combatUntil = o.combatUntil = w.time + COMBAT_TAG_S;
      w.events.push({ type: 'hit', x: o.x, y: o.y, zombie: !!o.risen, victim: o.id, fromX: s.x, fromY: s.y, ...dealt(s.id, def.damage, o) });
      hooks.botHurt(w, o, s);
      hooks.hurtSoldier(w, o, def.damage, s, item, d);
    }
  }
  // Nobody there: a shut door or a window in reach takes it.
  if (hit.length) return;
  const dx = Math.cos(s.aim), dy = Math.sin(s.aim), wall = rayToWall(w.map, s.x, s.y, dx, dy, def.reach, OVER_COVER);
  if (wall >= def.reach) return;
  const o = w.map.openings?.get(Math.floor((s.y + dy * (wall + 2)) / TILE) * w.map.size + Math.floor((s.x + dx * (wall + 2)) / TILE));
  if (o && !o.broken) batter(w, s.id, o, def.damage);
}

/** Where a frag or a fire near (x, y) is, so a bot can get out of it. */
export function dangerNear(w: World, x: number, y: number): { x: number; y: number } | null {
  for (const t of w.arms.live) {
    const def = itemDef(t.item)!.throwable!;
    if ((def.does === 'blast' || def.does === 'fire') && w.time >= t.land && Math.hypot(t.x - x, t.y - y) < def.radius + TILE) return t;
  }
  return null;
}
