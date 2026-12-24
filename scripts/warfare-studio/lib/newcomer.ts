/**
 * newcomer.ts — a first-time player with no screen: walks out of Haven, shoots what it sees, searches crates,
 * heals, goes home and trades, over and over, on the real sim with the real bots around.
 *
 * It plays badly on purpose (slow to react, wide aim, never sneaks), so the report says what the first hour is
 * like for someone new: how long they live, what kills them, whether a trip pays for the next one.
 */
import { drainLedger, type LedgerEntry } from '../../../src/app/warfare/sim/ledger';
import { applyBagOp, bestMedicine, reserveAmmo } from '../../../src/app/warfare/sim/bag';
import { nearestCrate } from '../../../src/app/warfare/sim/loot';
import { circleFree, holdsLoot, Tile } from '../../../src/app/warfare/sim/map';
import { BOT_COUNT, HAVEN_KEEPERS, HAVEN_RADIUS, MAP_PX, SOLDIER_RADIUS, TILE, WEAPONS } from '../../../src/app/warfare/sim/rules';
import { beastOn, canTurn, FORMS } from '../../../src/app/warfare/sim/forms';
import type { BuildId } from '../../../src/app/warfare/sim/builds';
import { levelOf, pointsLeft, suggest } from '../../../src/app/warfare/sim/skills';
import { sellPrice, STOCK } from '../../../src/app/warfare/sim/shop';
import { addSoldier, canSee, canSeeSoldier, createWorld, idleInput, setInput, step, type Soldier, type World } from '../../../src/app/warfare/sim/world';
import { FRONT_SEED } from '../../../src/app/warfare/sim/protocol';

const REACT_S = 0.45, AIM_ERROR = 0.12, HZ = 30, TRIP_S = 240, FULL = 5;
const C = MAP_PX / 2;

export interface NewcomerReport {
  minutes: number; deaths: number; killedBy: Record<string, number>; lives: number[]; firstDeathS: number | null;
  kills: number; zombieKills: number; crates: number; trips: number; scrap: number; scrapPerTrip: number[]; infections: number; cured: number; stuckS: number; dryS: number; spent: number;
  /** What happened, when: a beat is anything a player would notice (a fight, a crate, a level, a horde, a trade). */
  beats: { t: number; what: string }[];
  /** Seconds outside Haven, alive, with nothing to shoot in sight. */
  quietS: number; outS: number; homeS: number; deadS: number;
  /** The skill level at each death and at the end, seconds to the second level, and hordes met and beaten. */
  /** Times it turned into its creature, seconds spent as one, times it was beaten out of it, and kills made as one. */
  turns: number; beastS: number; broken: number; beastKills: number;
  levels: number[]; firstLevelS: number | null; hordes: number; beaten: number;
}

/** Steps to walk from every tile to the goal tile, breadth first over tiles a soldier fits in. */
export function flow(w: World, gx: number, gy: number): Int32Array {
  const n = w.map.size, dist = new Int32Array(n * n).fill(-1), q: number[] = [];
  // Doors count as open: whoever walks up to one opens it.
  const open = (i: number) => w.map.tiles[i] === Tile.Door || circleFree(w.map, (i % n + 0.5) * TILE, (Math.floor(i / n) + 0.5) * TILE, SOLDIER_RADIUS);
  const at = Math.floor(gy / TILE) * n + Math.floor(gx / TILE);
  dist[at] = 0; q.push(at);
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % n;
    for (const j of [i - n, i + n, x ? i - 1 : -1, x < n - 1 ? i + 1 : -1]) if (j >= 0 && j < n * n && dist[j] < 0 && open(j)) { dist[j] = dist[i] + 1; q.push(j); }
  }
  return dist;
}

export function playNewcomer(o: { seed?: number; minutes: number; startTime?: number; /** The ready-made build they pick first; without one they press "pick for me". */ build?: BuildId }): NewcomerReport {
  const w = createWorld(o.seed ?? FRONT_SEED, BOT_COUNT, o.startTime ?? 600), n = w.map.size;
  const me = addSoldier(w, 'new', 'Newcomer', false);
  if (o.build) applyBagOp(w, me, { op: 'build', id: o.build });
  const r: NewcomerReport = { minutes: o.minutes, deaths: 0, killedBy: {}, lives: [], firstDeathS: null, kills: 0, zombieKills: 0, crates: 0, trips: 0, scrap: 0, scrapPerTrip: [], infections: 0, cured: 0, stuckS: 0, dryS: 0, spent: 0, levels: [], firstLevelS: null, hordes: 0, beaten: 0, beats: [], turns: 0, beastS: 0, broken: 0, beastKills: 0, quietS: 0, outS: 0, homeS: 0, deadS: 0 };
  const crates: { x: number; y: number; i: number }[] = [];
  w.map.tiles.forEach((_t, i) => { if (holdsLoot(w.map, i)) crates.push({ x: (i % n + 0.5) * TILE, y: (Math.floor(i / n) + 0.5) * TILE, i }); });
  const maps = new Map<string, Int32Array>();
  const to = (x: number, y: number) => { const k = `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`; let f = maps.get(k); if (!f) { if (maps.size > 60) maps.clear(); maps.set(k, f = flow(w, x, y)); } return f; };
  const input = idleInput();
  let left = w.time, born = w.time, home = false, foeSeen = -1, looted = 0, lastX = me.x, lastY = me.y, goal: { x: number; y: number; i: number } | null = null, goalAt = 0, scrapWas = 0;
  const skip = new Map<number, number>();

  const go = (x: number, y: number): boolean => {
    if (Math.hypot(x - me.x, y - me.y) < TILE * 1.1) { input.mx = input.my = 0; return true; }
    const f = to(x, y), cx = Math.floor(me.x / TILE), cy = Math.floor(me.y / TILE);
    let best = Infinity, bx = x, by = y, next = -1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
      const d = f[(cy + dy) * n + cx + dx];
      if (d >= 0 && d < best) { best = d; next = (cy + dy) * n + cx + dx; bx = (cx + dx + 0.5) * TILE; by = (cy + dy + 0.5) * TILE; }
    }
    const a = Math.atan2(by - me.y, bx - me.x);
    input.mx = Math.cos(a); input.my = Math.sin(a);
    const door = w.map.openings?.get(next);
    if (door?.kind === 'door' && !door.open && !door.broken) input.use = Math.floor(w.time * 3) % 2 === 0;
    return false;
  };
  const read = (rows: LedgerEntry[]) => {
    for (const e of rows) {
      if (e.actor !== 'new') continue;
      r.beats.push({ t: e.t - (o.startTime ?? 600), what: e.kind });
      if (e.kind === 'death') {
        r.deaths++; r.lives.push(Math.round(e.t - born)); r.firstDeathS ??= Math.round(e.t - (o.startTime ?? 600));
        const by = e.zombieType ? `the dead (${e.zombieType})` : `soldier (${e.weapon ?? 'gun'})`;
        r.killedBy[by] = (r.killedBy[by] ?? 0) + 1;
      }
      if (e.kind === 'spawn') { born = e.t; left = e.t; home = false; goal = null; looted = 0; }
      if (e.kind === 'rank') r.firstLevelS ??= Math.round(e.t - (o.startTime ?? 600));
      if (e.kind === 'death') r.levels.push(levelOf(me));
      if (e.kind === 'horde') r[e.name === 'coming' ? 'hordes' : 'beaten']++;
      if (e.kind === 'form') r.turns++;
      if (e.kind === 'formEnd' && e.how === 'broke') r.broken++;
      if ((e.kind === 'kill' || e.kind === 'zombieKill') && e.name?.startsWith('form_')) r.beastKills++;
      if (e.kind === 'kill') r.kills++;
      if (e.kind === 'zombieKill') r.zombieKills++;
      if (e.kind === 'search') { r.crates++; looted++; }
      if (e.kind === 'bitten') r.infections++;
      if (e.kind === 'cured') r.cured++;
      if (e.kind === 'buy') r.spent += e.n ?? 0;
    }
  };

  const steps = o.minutes * 60 * HZ;
  for (let t = 0; t < steps; t++) {
    Object.assign(input, { mx: 0, my: 0, fire: false, reload: false, swap: null, use: false, morph: false, toss: 0 });
    if (me.alive && !me.risen) {
      // The nearest thing it can see that would hurt it.
      let foe: { x: number; y: number } | null = null, best = 12 * TILE;
      for (const z of w.zombies) { const d = Math.hypot(z.x - me.x, z.y - me.y); if (d < best && canSee(w, me, z.x, z.y)) { best = d; foe = z; } }
      for (const s of w.soldiers.values()) { const d = Math.hypot(s.x - me.x, s.y - me.y); if (s !== me && s.alive && !s.inSafe && d < best && canSeeSoldier(w, me, s)) { best = d; foe = s; } }
      if (me.inSafe) r.homeS += 1 / HZ; else { r.outS += 1 / HZ; if (!foe) r.quietS += 1 / HZ; }
      if (!foe) foeSeen = -1; else if (foeSeen < 0) foeSeen = w.time;
      const gun = me.guns[me.active], rounds = gun.ammo + reserveAmmo(me, me.active);
      const med = me.hp < 55 && !me.using ? bestMedicine(me) : null;
      if (me.skills?.last && !me.skills.again && !me.skills.build && !me.skills.got.length) applyBagOp(w, me, { op: 'again' });
      if (pointsLeft(me) > 0) applyBagOp(w, me, { op: 'skill', id: suggest(me.skills!.got)! });
      if (med) applyBagOp(w, me, { op: 'use', uid: med.uid });
      if (!me.inSafe && (me.infection || me.hp < 40 && !bestMedicine(me) || looted >= FULL || w.time - left > TRIP_S || rounds < 15)) home = true;

      if (me.inSafe && home) {
        if (go(C + HAVEN_KEEPERS[1].dx * TILE, C + HAVEN_KEEPERS[1].dy * TILE - TILE) || !me.infection) {
          for (const p of [...me.inv.bag]) if (sellPrice(me.inv.items.get(p.uid)!)) applyBagOp(w, me, { op: 'sell', uid: p.uid });
          const earned = (me.scrap ?? 0) - scrapWas;
          if (looted || earned) { r.scrapPerTrip.push(earned); r.trips++; }
          for (const id of ['bandage', 'ammo_rifle', 'helmet_bump', 'vest_soft'] as const) {
            const worn = Object.values(me.inv.equip).some(u => me.inv.items.get(u!)?.id === id);
            if (worn || (id === 'ammo_rifle' && reserveAmmo(me, 0) >= 120) || !STOCK.some(k => k.id === id)) continue;
            if (applyBagOp(w, me, { op: 'buy', id }) && (id === 'helmet_bump' || id === 'vest_soft')) {
              const it = [...me.inv.items.values()].reverse().find(i => i.id === id)!;
              applyBagOp(w, me, { op: 'equip', uid: it.uid, slot: id === 'helmet_bump' ? 'head' : 'vest' });
            }
          }
          scrapWas = me.scrap ?? 0; home = false; left = w.time; looted = 0; goal = null;
        }
      } else if (me.inSafe && me.hp < 90) { input.mx = input.my = 0; left = w.time;
      } else if (home) go(C, C);
      else {
        if (goal && ((w.loot.crates.get(goal.i) ?? 0) > w.time || w.time - goalAt > 40)) { if (w.time - goalAt > 40) skip.set(goal.i, w.time + 300); goal = null; }
        if (!goal) {
          // The nearest on foot, not through walls.
          const walk = flow(w, me.x, me.y);
          const steps = (i: number) => Math.min(...[i, i - 1, i + 1, i - n, i + n].map(k => (walk[k] >= 0 ? walk[k] : Infinity)));
          let bd = Infinity;
          for (const c of crates) {
            const d = steps(c.i);
            if (d < bd && Math.hypot(c.x - C, c.y - C) > HAVEN_RADIUS && (w.loot.crates.get(c.i) ?? 0) <= w.time && (skip.get(c.i) ?? 0) <= w.time) { bd = d; goal = c; goalAt = w.time; }
          }
        }
        if (goal) { go(goal.x, goal.y); if (nearestCrate(w, me.x, me.y) !== null) { input.mx = input.my = 0; input.use = t % 10 < 3; } }
      }
      if (foe && !me.inSafe && w.time - foeSeen > REACT_S) {
        const wobble = Math.sin(w.time * 5) * AIM_ERROR;
        input.aim = Math.atan2(foe.y - me.y, foe.x - me.x) + wobble;
        input.fire = WEAPONS[gun.id].auto ? w.time % 1 < 0.7 : t % 8 < 3;
        // A creature: turn when something is near and the ring is full, walk up and bite, and press the other button now and then.
        const beast = beastOn(me);
        if (canTurn(w, me) && best < 8 * TILE && t % 2) input.morph = true;
        if (beast) {
          const { hit, move } = FORMS[beast.id];
          r.beastS += 1 / HZ;
          input.fire = w.time % 1 < 0.7;
          if (w.time >= beast.moveAt && best < Math.max(move.reach, move.radius) && w.time % 2 < 0.1) input.toss = best;
          if (hit.spread === undefined && best > hit.reach * 0.6) go(foe.x, foe.y);
        } else if (best < 4 * TILE) { input.mx = -Math.cos(input.aim); input.my = -Math.sin(input.aim); }
      } else if (input.mx || input.my) input.aim = Math.atan2(input.my, input.mx);
      if (gun.ammo === 0 || (!foe && gun.ammo < 12)) input.reload = true;
      if (gun.ammo === 0 && reserveAmmo(me, me.active) === 0) { r.dryS += 1 / HZ; if (me.guns[me.active ? 0 : 1].ammo > 0) input.swap = me.active ? 0 : 1; }
      if ((input.mx || input.my) && Math.hypot(me.x - lastX, me.y - lastY) < 0.2) r.stuckS += 1 / HZ;
      lastX = me.x; lastY = me.y;
    }
    if (!me.alive || me.risen) r.deadS += 1 / HZ;
    setInput(w, me.id, { ...input });
    step(w, 1 / HZ);
    w.events.length = 0;
    read(drainLedger(w.ledger));
  }
  r.levels.push(levelOf(me));
  r.scrap = me.scrap ?? 0; r.stuckS = Math.round(r.stuckS); r.dryS = Math.round(r.dryS);
  return r;
}
