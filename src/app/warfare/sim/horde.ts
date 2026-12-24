/**
 * horde.ts — the dead come for you: every couple of minutes out in the streets a pack rises out of sight on one side,
 * runs you down, and the last of them to fall leaves something worth the fight.
 *
 * Left 4 Dead's director (Booth, "The AI Systems of Left 4 Dead", 2009): build up, a peak, then a rest. Its mobs come
 * every 90 to 180 seconds and it leaves hurt players alone; here the clock stands still while you are in a safe zone,
 * badly hurt, bitten or in a fight with soldiers, so a horde always finds somebody who can stand up to it.
 * Without it the 55 dead of Ashfall are met one at a time, and a trip has no high point.
 *
 * Pure TypeScript, no DOM; only types come from world.ts, which lends what it needs.
 */
import { record } from './ledger';
import { materialise, rollTable, spill } from './loot';
import { circleFree } from './map';
import { centreOf, clearWalk, findPath, tileOf } from './nav';
import { levelOf } from './skills';
import { HEAT_HP_STEP, heatAt, MAP_PX, TILE, ZOMBIE_RADIUS } from './rules';
import type { Soldier, World } from './world';
import { pickKind, zombieHp } from './zombies';

export const HORDE = {
  /** Seconds out in the open before the first of a life, and between one and the next (Left 4 Dead: 90 to 180 of all time; this clock often stands still). */
  first: 45, every: [60, 100],
  /** How many: this and one more for every second rank, two more for each friend beside you; never past `most`. */
  size: 4, mate: 2, most: 18,
  /** They run, in world px a second whatever they are: two thirds of a soldier's pace, so you can always give ground. */
  speed: 112,
  /** Starved: this share of the health such dead have here. With this and `size` a simulated newcomer beats just over half of them (studio `gameplay newcomer`); at 0.6 and one more for every rank it was a third. */
  health: 0.45,
  /** They rise this far away (tiles), out of your sight, at the end of a way no longer than `way` times that. */
  near: 11, far: 17, way: 1.7,
  /** Not on somebody under this health. */
  fit: 50,
  /** From this Heat on: the streets round Haven stay for finding your feet. */
  heat: 2,
  /** Friends this close (tiles) share one horde. */
  share: 14,
  /** Lost you for this long: they give up, and the clock starts again. */
  lasts: 60,
  /** No horde while this many of the dead are about: phones draw every one near you. */
  crowd: 120,
} as const;

/** What the last of a horde leaves: one roll of each (sim/loot.ts). */
export const HORDE_LOOT = ['hordeScrap', 'hordeFind'] as const;

export type HordeNews = 'coming' | 'beaten';
interface Pack { of: string; ids: number[]; since: number; n: number; path: number[]; pathAt: number }
export interface HordeState { /** Per player: seconds in the open since the last, and how many it takes. */ clocks: Map<string, { open: number; need: number }>; packs: Pack[] }
export const createHordes = (): HordeState => ({ clocks: new Map(), packs: [] });

export interface HordeHooks { inSafeZone: (x: number, y: number, t: number) => boolean; sees: (w: World, s: Soldier, x: number, y: number) => boolean }

/** How fast one of the dead goes (sim/world.ts moveZombie): at a run with a horde, its own pace otherwise. */
export const hordeSpeed = (w: World, id: number, own: number): number => (w.hordes.packs.some(p => p.ids.includes(id)) ? HORDE.speed : own);

const between = (w: World): number => HORDE.every[0] + w.rand() * (HORDE.every[1] - HORDE.every[0]);
const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Once per step: run the clocks, raise a horde whose time has come, and keep the ones out there on the trail. */
export function hordeTick(w: World, dt: number, hooks: HordeHooks): void {
  const st = w.hordes;
  for (const id of st.clocks.keys()) if (!w.soldiers.has(id)) st.clocks.delete(id);
  for (const s of w.soldiers.values()) {
    if (s.bot || s.pit) continue;
    if (!s.alive || s.risen) { st.clocks.delete(s.id); continue; }
    let c = st.clocks.get(s.id);
    if (!c) st.clocks.set(s.id, c = { open: 0, need: HORDE.first });
    if (s.inSafe || s.hp < HORDE.fit || s.infection || w.time < s.combatUntil || heatAt(s.x, s.y) < HORDE.heat || st.packs.some(p => p.of === s.id)) continue;
    c.open += dt;
    if (c.open < c.need || w.zombies.length > HORDE.crowd) continue;
    // Nowhere for them to come from: look again in a moment.
    if (!raise(w, s, hooks)) { c.open -= 3; continue; }
    for (const o of w.soldiers.values()) {
      const k = !o.bot && far(o, s) < HORDE.share * TILE && st.clocks.get(o.id);
      if (k) { k.open = 0; k.need = between(w); }
    }
  }
  st.packs = st.packs.filter(p => lead(w, p));
}

/** Up they climb, together, on one side of `s`. */
function raise(w: World, s: Soldier, hooks: HordeHooks): boolean {
  const mates = [...w.soldiers.values()].filter(o => o !== s && !o.bot && o.alive && !o.risen && far(o, s) < HORDE.share * TILE).length;
  const want = Math.min(HORDE.most, HORDE.size + Math.min(5, Math.floor(levelOf(s) / 4)) + mates * HORDE.mate);
  for (let tries = 0; tries < 24; tries++) {
    const a = w.rand() * Math.PI * 2, d = (HORDE.near + w.rand() * (HORDE.far - HORDE.near)) * TILE, x = s.x + Math.cos(a) * d, y = s.y + Math.sin(a) * d;
    if (x < 2 * TILE || y < 2 * TILE || x > MAP_PX - 2 * TILE || y > MAP_PX - 2 * TILE) continue;
    if (!circleFree(w.map, x, y, ZOMBIE_RADIUS) || hooks.inSafeZone(x, y, w.time) || hooks.sees(w, s, x, y)) continue;
    const { path, whole } = findPath(w.map, tileOf(w.map, x, y), tileOf(w.map, s.x, s.y));
    if (!whole || path.length > HORDE.far * HORDE.way) continue;
    const ids: number[] = [];
    for (let k = 0; k < want * 8 && ids.length < want; k++) {
      const b = w.rand() * Math.PI * 2, r = w.rand() * 3.5 * TILE, px = x + Math.cos(b) * r, py = y + Math.sin(b) * r;
      if (!circleFree(w.map, px, py, ZOMBIE_RADIUS) || hooks.inSafeZone(px, py, w.time) || hooks.sees(w, s, px, py) || !clearWalk(w.map, x, y, px, py)) continue;
      // Bloaters cannot run: a horde is Walkers and Runners.
      const heat = heatAt(px, py), roll = pickKind(heat, w.rand()), kind = roll === 'bloater' ? 'walker' : roll;
      const hp = Math.round(zombieHp(kind, heat, HEAT_HP_STEP) * HORDE.health);
      const id = w.nextZombieId++;
      w.zombies.push({ id, x: px, y: py, hp, maxHp: hp, heat, targetId: null, biteAt: 0, wander: a + Math.PI, noiseX: s.x, noiseY: s.y, noiseUntil: w.time + 1, kind });
      ids.push(id);
    }
    if (!ids.length) continue;
    w.hordes.packs.push({ of: s.id, ids, since: w.time, n: ids.length, path, pathAt: w.time + 1.5 });
    tell(w, 'coming', x, y, s, ids.length);
    return true;
  }
  return false;
}

/** Keep a pack on the trail. False when it is over: beaten, or they lost you. */
function lead(w: World, p: Pack): boolean {
  const s = w.soldiers.get(p.of), left = w.zombies.filter(z => p.ids.includes(z.id));
  p.ids = left.map(z => z.id);
  if (!left.length || !s?.alive || s.risen || s.inSafe || s.pit || w.time - p.since > HORDE.lasts) return false;
  // One way for all of them, from whoever is last: the rest are somewhere along it.
  if (w.time >= p.pathAt) {
    p.pathAt = w.time + 1.5;
    const last = left.reduce((a, b) => (far(b, s) > far(a, s) ? b : a));
    p.path = findPath(w.map, tileOf(w.map, last.x, last.y), tileOf(w.map, s.x, s.y)).path;
  }
  for (const z of left) {
    if (z.targetId || w.time < z.noiseUntil - 0.6) continue;
    let to: { x: number; y: number } = s;
    if (!clearWalk(w.map, z.x, z.y, s.x, s.y)) {
      // The furthest step of the way it can walk straight to.
      for (let i = p.path.length - 1; i >= 0; i--) {
        const c = centreOf(w.map, p.path[i]);
        if (far(c, z) < 6 * TILE && clearWalk(w.map, z.x, z.y, c.x, c.y)) { to = c; break; }
      }
    }
    z.noiseX = to.x; z.noiseY = to.y; z.noiseUntil = w.time + 1;
  }
  return true;
}

/** One of the dead fell (world.ts, before it is counted out): the last of a horde leaves its loot where it lies. */
export function hordeFalls(w: World, id: number, x: number, y: number, by: Soldier | null): void {
  const p = w.hordes.packs.find(q => q.ids.includes(id));
  if (!p) return;
  p.ids.splice(p.ids.indexOf(id), 1);
  if (p.ids.length) return;
  w.hordes.packs.splice(w.hordes.packs.indexOf(p), 1);
  if (!by || by.bot) return;
  spill(w, x, y, materialise(w, HORDE_LOOT.flatMap(t => rollTable(w.rand, t).drops), { x, y }));
  tell(w, 'beaten', x, y, by, p.n);
}

function tell(w: World, what: HordeNews, x: number, y: number, s: Soldier, n: number): void {
  w.events.push({ type: 'horde', what, who: s.id, x, y, n });
  record(w.ledger, { t: w.time, kind: 'horde', actor: s.id, name: what, n, x, y });
}
