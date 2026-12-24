/**
 * raider.ts — raid after raid (sim/raid.ts) by somebody new with the free kit, on the real sim with its real bots: searches
 * the crates nearby, shoots what it sees, and walks to the nearer way out when the bag has something in it or time gets short.
 *
 * It plays as badly as newcomer.ts, so what it earns is the least a raid pays and how often it gets out is the worst case.
 */
import { applyBagOp, bestMedicine, reserveAmmo } from '../../../src/app/warfare/sim/bag';
import { drainLedger } from '../../../src/app/warfare/sim/ledger';
import { nearestCrate, nearestPile } from '../../../src/app/warfare/sim/loot';
import { holdsLoot } from '../../../src/app/warfare/sim/map';
import { FRONT_SEED } from '../../../src/app/warfare/sim/protocol';
import { inDistrict, RAID } from '../../../src/app/warfare/sim/raid';
import { TILE, WEAPONS } from '../../../src/app/warfare/sim/rules';
import { sellPrice } from '../../../src/app/warfare/sim/shop';
import { pointsLeft, suggest } from '../../../src/app/warfare/sim/skills';
import { addSoldier, canSee, canSeeSoldier, createWorld, idleInput, setInput, step } from '../../../src/app/warfare/sim/world';
import { flow } from './newcomer';

const HZ = 30, REACT_S = 0.45, AIM_ERROR = 0.12, FULL = 8, LEAVE_S = 100;

export interface RaidRun { out: boolean; secs: number; finds: number; worth: number; scrap: number; soldiers: number; dead: number; by: string; crates: number }

export function playRaids(o: { seed: number; raids: number; startTime?: number }): RaidRun[] {
  const w = createWorld(FRONT_SEED, RAID.raiders - 1, o.startTime ?? 600, 'raid'), n = w.map.size;
  let roll = o.seed * 9973 + 1;
  w.rand = () => (roll = (roll * 16807) % 2147483647) / 2147483647;
  const me = addSoldier(w, 'new', 'Newcomer', false), input = idleInput(), runs: RaidRun[] = [];
  const crates: { x: number; y: number; i: number }[] = [];
  w.map.tiles.forEach((_t, i) => { if (holdsLoot(w.map, i) && !w.map.stash?.has(i) && inDistrict(i % n, Math.floor(i / n))) crates.push({ x: (i % n + 0.5) * TILE, y: (Math.floor(i / n) + 0.5) * TILE, i }); });
  const maps = new Map<string, Int32Array>();
  const go = (x: number, y: number): void => {
    const k = `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`, f = maps.get(k) ?? flow(w, x, y);
    maps.set(k, f);
    const cx = Math.floor(me.x / TILE), cy = Math.floor(me.y / TILE);
    let best = Infinity, next = -1;
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) { const i = (cy + dy) * n + cx + dx; if (f[i] >= 0 && f[i] < best) { best = f[i]; next = i; } }
    if (next < 0) return;
    const a = Math.atan2((Math.floor(next / n) + 0.5) * TILE - me.y, (next % n + 0.5) * TILE - me.x);
    input.mx = Math.cos(a); input.my = Math.sin(a);
    const door = w.map.openings?.get(next);
    if (door?.kind === 'door' && !door.open && !door.broken) input.use = Math.floor(w.time * 3) % 2 === 0;
  };
  let foeSeen = -1, goal: { x: number; y: number; i: number } | null = null, goalAt = 0, searched = 0;
  const skip = new Set<number>(), left = new Set<number>();
  let lookUntil = 0;
  for (let t = 0; runs.length < o.raids && t < o.raids * (RAID.lastS + 5) * HZ; t++) {
    const r = me.raid!;
    Object.assign(input, { mx: 0, my: 0, fire: false, reload: false, swap: null, use: false });
    if (r.phase !== 'in') {
      if (r.result) runs.push({ out: r.phase === 'home', secs: r.result.secs, finds: r.result.finds.reduce((k, f) => k + (itemWorth(f.id) ? 1 : 0), 0), worth: r.result.scrap + r.result.finds.filter(f => f.to !== 'sold').reduce((k, f) => k + itemWorth(f.id) * f.qty, 0), scrap: r.result.scrap, soldiers: r.result.soldiers, dead: r.result.dead, by: r.phase === 'home' ? '' : r.result.late ? 'air' : me.killedBy ?? '?', crates: searched });
      me.stash = undefined; // sold and used between raids, or a full stash would sell what it cannot hold
      goal = null; searched = 0; skip.clear();
      applyBagOp(w, me, { op: 'raid', do: 'go', own: false });
    } else {
      let foe: { x: number; y: number } | null = null, best = 12 * TILE;
      for (const z of w.zombies) { const d = Math.hypot(z.x - me.x, z.y - me.y); if (d < best && canSee(w, me, z.x, z.y)) { best = d; foe = z; } }
      for (const s of w.soldiers.values()) { const d = Math.hypot(s.x - me.x, s.y - me.y); if (s !== me && s.alive && d < best && canSeeSoldier(w, me, s)) { best = d; foe = s; } }
      if (!foe) foeSeen = -1; else if (foeSeen < 0) foeSeen = w.time;
      if (pointsLeft(me) > 0) applyBagOp(w, me, { op: 'skill', id: suggest(me.skills!.got)! });
      const med = me.hp < 55 && !me.using ? bestMedicine(me) : null;
      if (med) applyBagOp(w, me, { op: 'use', uid: med.uid });
      // A look at what lies there, then all of it into the bag.
      const pile = foe ? null : nearestPile(w, me.x, me.y);
      if (pile && !left.has(pile.id)) { left.add(pile.id); lookUntil = w.time + 6; applyBagOp(w, me, { op: 'take', pile: pile.id }); }
      const exit = [...r.exits].sort((a, b) => Math.hypot(a[0] - me.x, a[1] - me.y) - Math.hypot(b[0] - me.x, b[1] - me.y))[0];
      if (w.time < lookUntil && !foe) { /* reading the list */ }
      else if (searched >= FULL || r.until - w.time < LEAVE_S) { if (Math.hypot(exit[0] - me.x, exit[1] - me.y) > TILE) go(exit[0], exit[1]); }
      else {
        if (goal && ((w.loot.crates.get(goal.i) ?? 0) > w.time || w.time - goalAt > 30)) { skip.add(goal.i); goal = null; }
        if (!goal) {
          const walk = flow(w, me.x, me.y);
          let bd = Infinity;
          for (const c of crates) {
            const d = Math.min(...[c.i, c.i - 1, c.i + 1, c.i - n, c.i + n].map(k => (walk[k] >= 0 ? walk[k] : Infinity)));
            if (d < bd && !skip.has(c.i) && (w.loot.crates.get(c.i) ?? 0) <= w.time) { bd = d; goal = c; goalAt = w.time; }
          }
        }
        if (goal) { go(goal.x, goal.y); if (nearestCrate(w, me.x, me.y) !== null) { input.mx = input.my = 0; input.use = t % 10 < 3; } }
      }
      const gun = me.guns[me.active];
      if (foe && w.time - foeSeen > REACT_S) {
        input.aim = Math.atan2(foe.y - me.y, foe.x - me.x) + Math.sin(w.time * 5) * AIM_ERROR;
        input.fire = WEAPONS[gun.id].auto ? w.time % 1 < 0.7 : t % 8 < 3;
        if (best < 4 * TILE && !r.outAt) { input.mx = -Math.cos(input.aim); input.my = -Math.sin(input.aim); }
      } else if (input.mx || input.my) input.aim = Math.atan2(input.my, input.mx);
      if (gun.ammo === 0 || (!foe && gun.ammo < 12)) input.reload = true;
      if (gun.ammo === 0 && !reserveAmmo(me, me.active) && me.guns[me.active ? 0 : 1].ammo > 0) input.swap = me.active ? 0 : 1;
    }
    setInput(w, me.id, { ...input });
    step(w, 1 / HZ);
    w.events.length = 0;
    for (const e of drainLedger(w.ledger)) if (e.actor === 'new') {
      if (e.kind === 'search') searched++;
      if (e.kind === 'death' && me.raid!.result && !me.raid!.result.late) me.killedBy = e.zombieType ? 'the dead' : 'a soldier';
    }
  }
  return runs;
}
const itemWorth = (id: string): number => sellPrice({ uid: 0, id, qty: 1 });
