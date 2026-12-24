/**
 * machines.ts — what a squad of machines is worth, as numbers: five of them against five bots, against a wave of the
 * dead, and what one of them costs the server each step.
 *
 * Every fight starts in the open streets of Heat 3 with both sides in sight of each other, bots in one party (or they
 * would shoot each other), and ends when one side is gone.
 */
import { circleFree } from '../../../src/app/warfare/sim/map';
import { bootMachine, isMachine, type MachineKind, type MachineOrder, squad } from '../../../src/app/warfare/sim/machines';
import { HEAT_HP_STEP, heatAt, MAP_PX, SOLDIER_RADIUS, TILE, ZOMBIE_RADIUS } from '../../../src/app/warfare/sim/rules';
import { addSoldier, createWorld, inSafeZone, lineOfSight, step, type World } from '../../../src/app/warfare/sim/world';
import { zombieHp } from '../../../src/app/warfare/sim/zombies';

const DT = 1 / 30, GIVE_UP_S = 120;

/** An empty front by day, under a clear sky. */
export function quiet(seed: number): World {
  const w = createWorld(seed, 0, 600);
  w.zombies.length = 0; w.spawnCheckAt = Infinity; w.sky = 'clear';
  w.foreman.at = Infinity; w.king.night = 0; w.territory.raidAt = Infinity;
  return w;
}

/** Two places `apart` from each other with a clear line between them. */
export function ground(w: World, apart: number, heat = 3): { a: { x: number; y: number }; b: { x: number; y: number } } {
  for (let tries = 0; tries < 50000; tries++) {
    const x = w.rand() * MAP_PX, y = w.rand() * MAP_PX, t = w.rand() * Math.PI * 2, x2 = x + Math.cos(t) * apart, y2 = y + Math.sin(t) * apart;
    if (heatAt(x, y) !== heat || heatAt(x2, y2) !== heat || inSafeZone(x, y, w.time) || inSafeZone(x2, y2, w.time)) continue;
    if (circleFree(w.map, x, y, 40) && circleFree(w.map, x2, y2, 40) && lineOfSight(w, x, y, x2, y2)) return { a: { x, y }, b: { x: x2, y: y2 } };
  }
  throw new Error('no open ground');
}

/** `n` free places round a point. */
export function spread(w: World, at: { x: number; y: number }, n: number, room = SOLDIER_RADIUS, reach = 3): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let tries = 0; out.length < n && tries < 4000; tries++) {
    const a = w.rand() * Math.PI * 2, r = w.rand() * (reach + tries / 800) * TILE, p = { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r };
    if (circleFree(w.map, p.x, p.y, room) && !inSafeZone(p.x, p.y, w.time) && out.every(q => Math.hypot(q.x - p.x, q.y - p.y) > room * 2.2)) out.push(p);
  }
  return out;
}

export function deploy(w: World, kinds: readonly MachineKind[], at: { x: number; y: number }, order?: MachineOrder, aim = 0): void {
  spread(w, at, kinds.length, 22).forEach((p, k) => { bootMachine(w, kinds[k], p.x, p.y, { home: 'lab', order, aim }).mech!.ready = 0; }); // awake: the fight has begun
}

export interface Fight { won: boolean; seconds: number; /** Still standing of the machines and of the others. */ left: number; others: number }

function play(w: World, others: () => number): Fight {
  const t0 = w.time;
  for (;;) {
    step(w, DT);
    w.events.length = 0; w.ledger.pending.length = 0;
    const left = w.zombies.filter(isMachine).length, them = others();
    if (!left || !them || w.time - t0 > GIVE_UP_S) return { won: !them, seconds: w.time - t0, left, others: them };
  }
}

export function againstBots(seed: number, kinds: readonly MachineKind[], bots: number): Fight {
  const w = quiet(seed), { a, b } = ground(w, 11 * TILE), look = Math.atan2(a.y - b.y, a.x - b.x);
  const places = spread(w, b, bots);
  const ids = places.map((p, k) => { const s = addSoldier(w, `bot-${k}`, `Bot ${k}`, true); Object.assign(s, { ...p, aim: look, inSafe: false }); s.input.aim = look; return s.id; });
  w.parties.byId.set('lab', { id: 'lab', leader: ids[0], members: ids, kills: 0, zombieKills: 0 });
  for (const id of ids) w.parties.of.set(id, 'lab');
  deploy(w, kinds, a, { do: 'attack', ...b }, look + Math.PI);
  return play(w, () => {
    for (const id of ids) { const s = w.soldiers.get(id); if (s && (!s.alive || s.inSafe)) w.soldiers.delete(id); }
    return w.soldiers.size;
  });
}

export function againstDead(seed: number, kinds: readonly MachineKind[], n: number): Fight {
  const w = quiet(seed), { a, b } = ground(w, 11 * TILE);
  spread(w, b, n, ZOMBIE_RADIUS, 5).forEach((p, k) => {
    const kind = k % 10 < 7 ? 'walker' as const : 'runner' as const, hp = zombieHp(kind, 3, HEAT_HP_STEP);
    w.zombies.push({ id: w.nextZombieId++, ...p, hp, maxHp: hp, heat: 3, targetId: null, biteAt: 0, wander: 0, noiseX: a.x, noiseY: a.y, noiseUntil: w.time + 60, kind });
  });
  deploy(w, kinds, a, { do: 'guard', ...a }, Math.atan2(b.y - a.y, b.x - a.x));
  const t0 = w.time;
  // Kept on the trail like a horde (sim/horde.ts), or the last few stand about out of sight.
  return play(w, () => {
    let left = 0;
    for (const z of w.zombies) if (!isMachine(z)) {
      z.noiseX = a.x; z.noiseY = a.y; z.noiseUntil = w.time + 1;
      if (w.time < t0 + 60 || Math.hypot(z.x - a.x, z.y - a.y) < 7 * TILE) left++; // after a minute, one stuck behind a corner is out of it
    }
    return left;
  });
}

export interface Score { wins: number; draws: number; seconds: number; left: number; others: number }
export function score(n: number, fight: (seed: number) => Fight): Score {
  const all = Array.from({ length: n }, (_, k) => fight(k + 1)), mean = (f: (x: Fight) => number) => all.reduce((s, x) => s + f(x), 0) / n;
  return { wins: mean(x => (x.won ? 1 : 0)), draws: mean(x => (!x.won && x.left ? 1 : 0)), seconds: mean(x => x.seconds), left: mean(x => x.left), others: mean(x => x.others) };
}

/** Milliseconds a machine costs a step: squads crossing the city, with and without somebody to fight. */
export function stepCost(seed: number, squads: number, seconds: number): { machines: number; ms: number; worst: number } {
  const w = quiet(seed);
  for (let k = 0; k < squads; k++) {
    const { a } = ground(w, 6 * TILE, 2 + k % 3), { b } = ground(w, 6 * TILE, 2 + (k + 1) % 3);
    deploy(w, squad(8, w.rand), a, { do: 'attack', ...b });
    for (const z of w.zombies.slice(-8)) z.home = `lab${k}`;
  }
  const run = (): { ms: number; worst: number } => {
    let ms = 0, worst = 0;
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) {
      const t = performance.now();
      step(w, DT);
      const d = performance.now() - t;
      ms += d; worst = Math.max(worst, d);
      w.events.length = 0; w.ledger.pending.length = 0;
    }
    return { ms: ms / n, worst };
  };
  const machines = w.zombies.length, full = run();
  w.zombies.length = 0;
  const empty = run();
  return { machines, ms: (full.ms - empty.ms) / machines, worst: full.worst };
}
