/**
 * machines.ts — the third side: five AI robots that come in fives, in step, and never look behind them.
 *
 * Design card: docs/warfare/design/machines.md. What works elsewhere (Horizon's machines, Titanfall's Reapers, Generation
 * Zero): each one known by how it moves, every heavy blow drawn on the ground before it lands, and a weak spot that pays
 * for walking round it. So nobody here is a tougher zombie: an Android keeps its range, a Drone marks, a Sentinel plants
 * its feet and aims, a Mender welds, a Colossus empties the ground round it.
 *
 * A machine is an entry in `w.zombies` with one of these kinds and `side: 'robots'`; world.ts moveZombie asks `machineTurn`
 * first. On a front without machines (`w.machines` missing) that costs one look and changes nothing: no roll, no row.
 * They know the world through MachineHooks: who is a foe, how somebody is hurt, what is safe. They take orders, three of
 * them, and walk one shared way per squad and goal, because a search across the battle map costs 10 to 25 ms.
 *
 * Every boot, blow, hit, mark, weld and fall is a ledger row. Pure TypeScript, no DOM; every roll is `w.rand`, all time
 * `w.time`. Only types come from world.ts and zombies.ts (zombies.ts reads MACHINES while it loads).
 */
import type { Side } from './battle-map';
import { gunZombieKill } from './guns';
import { openingBlocksMove } from './houses';
import { itemDef } from './items';
import { record } from './ledger';
import { circleFree, rayToWall, Tile, tileAt, type WarMap } from './map';
import { centreOf, clearWalk, findPath, tileOf, walkable } from './nav';
import { SOLDIER_RADIUS, TILE, ZOMBIE_RADIUS } from './rules';
import type { GunState, Soldier, World, Zombie } from './world';

export type MachineKind = 'android' | 'drone' | 'sentinel' | 'mender' | 'colossus';
/** What a machine can be told. Without an order it guards the place where it was switched on. */
export type MachineOrder = { do: 'follow'; id: string } | { do: 'guard' | 'attack'; x: number; y: number; /** That spot is this zone (sim/battle.ts): the way there is known already. */ zone?: string };

// ── Numbers ────────────────────────────────────────────────────────────────
// Tuned with `npm run studio -- gameplay machines` (200 fights of each, 2026-12-24): five of them (squad(5): two Androids, a
// Drone, a Sentinel, a Mender) beat five Heat 3 bots in 41 fights of 100, and stop a wave of twenty Walkers and Runners at the
// price of two of the five. At the design card's first guesses the bots won every time and the dead cost them one.

export interface MachineType {
  hp: number;
  /** Pixels a second (a soldier runs 170). */
  speed: number;
  /** Sees this far, inside a cone this wide (radians), and turns this fast (radians a second). */
  sight: number; fov: number; turn: number;
  /** Fights from this far at most, and gives ground inside `near`. */
  range: number; near: number;
  /** Shots land on a body this wide; its feet need this much room. */
  radius: number; foot: number;
  /** Height of its eye and gun in soldier heights: over 1 it looks over low cover. */
  eye: number;
  /** Health a second once nobody has hit it for a while. */
  repair: number;
  /** Its place in the column (0 walks in front). */
  row: number;
  /** Points for whoever breaks it (sim/ranks.ts; a soldier is 6). */
  worth: number;
}

const deg = Math.PI / 180;
export const MACHINES: Readonly<Record<MachineKind, MachineType>> = {
  // The line. Two thirds of a magazine that never misses, and slower than you: beat one alone, run from three.
  android: { hp: 360, speed: 120, sight: 12 * TILE, fov: 200 * deg, turn: 5, range: 10 * TILE, near: 3.5 * TILE, radius: 12, foot: SOLDIER_RADIUS, eye: 0.92, repair: 3, row: 0, worth: 5 },
  // The eye. Faster than a runner and thin as paper: five rifle rounds. It sees all round, which is why it goes first.
  drone: { hp: 90, speed: 190, sight: 12 * TILE, fov: 360 * deg, turn: 8, range: 5 * TILE, near: 2 * TILE, radius: 9, foot: 8, eye: 1.5, repair: 2, row: 0, worth: 3 },
  // The gun. Two magazines from the front, one from behind. Walks at a third of your pace and turns so slowly that whoever runs round it gets its back.
  sentinel: { hp: 1000, speed: 62, sight: 13 * TILE, fov: 150 * deg, turn: 1.3, range: 11 * TILE, near: 0, radius: 17, foot: SOLDIER_RADIUS, eye: 0.95, repair: 5, row: 2, worth: 10 },
  // The welder. No gun, so it is worth the walk to reach it: everything else is. A Runner catches it.
  mender: { hp: 240, speed: 110, sight: 9 * TILE, fov: 360 * deg, turn: 5, range: 5 * TILE, near: 5 * TILE, radius: 13, foot: SOLDIER_RADIUS, eye: 0.9, repair: 3, row: 3, worth: 6 },
  // The boss of a push: half as much health again as the Zombie King, and slower than a Walker. A squad's work: alone it loses to five bots. Its feet need a street: it never goes indoors.
  colossus: { hp: 3600, speed: 48, sight: 14 * TILE, fov: 150 * deg, turn: 0.9, range: 11 * TILE, near: 0, radius: 32, foot: 22, eye: 1.6, repair: 10, row: 1, worth: 25 },
};

export const MACHINE = {
  /** Three rounds, then a rest long enough to cross a street in. A round lands on somebody standing still at ten tiles two times in three. */
  burst: { rounds: 3, every: 0.12, rest: 0.9, damage: 11, spread: 0.05 },
  /** The zap is there to be noticed, the mark is what kills: this much more from every machine, this long. */
  zap: { every: 0.9, damage: 6, orbit: 3.2 * TILE, mark: 4, more: 1.25 },
  /** The line: everybody within `half` of it when it goes off. A step to the side is enough, and there is a second to take it, so it hits hard. */
  cannon: { wind: 1.1, rest: 1.1, damage: 60, half: 20 },
  /** A Mender welds one machine at a time, this fast, from this close. A rifle undoes it four times over: shoot either of them, but not the third one. */
  weld: { perS: 40, reach: 5 * TILE, look: 14 * TILE, tell: 0.5 },
  /** The foot comes down: out of the circle in 0.6 s at a run, and there are 1.1. */
  stomp: { wind: 1.1, reach: 2.6 * TILE, radius: 3 * TILE, damage: 55, rest: 1.8 },
  /** The cannons rake a lane not quite three tiles wide. The way out is sideways, a quarter of a second at a run from its middle. */
  sweep: { wind: 1.2, length: 11 * TILE, half: 1.4 * TILE, damage: 55, rest: 1.2 },
  /** A hit on the core, within this angle of straight behind, counts double. Anything that blows up counts half as much again, from any side. */
  back: { half: 60 * deg, times: 2 }, blast: 1.5,
  /** The dead tear at cables and joints: their bites do this many times more than to a soldier, so an Android lasts about as many bites. At one times, a squad beat twenty of them and lost nobody. */
  torn: 4,
  /** The kinds with a core to hit. */
  cored: ['sentinel', 'colossus'] as readonly MachineKind[],
  /** Seconds unhurt before it starts to mend itself. */
  calm: 6,
  /** Stands this long after it is switched on, before it does anything: time to see what came out. */
  boot: 1.2,
  /** Seeing somebody new, this long before the first shot: a fair bot's reaction (sim/bots.ts, Heat 3). */
  react: 0.6,
  /** Looks round this often, and remembers whoever slipped out of sight this long. */
  sense: 0.2, memory: 4,
  /** Closer than this it notices you at its back as well. */
  aware: 1.6 * TILE,
  /** It chases nobody further than this from its post or from whoever it follows. */
  leash: 8 * TILE,
  /** On the march: files this far apart, rows this far behind each other (tiles), and nobody gets further ahead of the slowest than one tile. */
  file: 1.4 * TILE, rowGap: 2,
  /** Looks for a better next step this often; and walks straight to anything this near that it can; along a way it looks this far ahead. */
  way: 0.25, straight: 7 * TILE, ahead: 10 * TILE,
  /** After a search for a way of d tiles, nobody searches again for `rest + each * d` seconds: about a tenth of a step's time at worst. */
  search: { rest: 0.05, each: 0.004 },
  /** How far gunfire and blows carry to the dead. A Hornet is 450. */
  noise: { android: 420, drone: 160, sentinel: 700, mender: 0, colossus: 750 } as Readonly<Record<MachineKind, number>>,
} as const;

/** Higher than anything you can crouch behind, lower than a wall. */
const OVER_LOW = 1.2;

// ── State ──────────────────────────────────────────────────────────────────

type Spot = { x: number; y: number };
/** Somebody a machine may shoot at. `body` is the soldier or the zombie itself: where they are now. */
export interface MachineFoe { id: string; body: { readonly x: number; readonly y: number; readonly hp: number }; r: number; head: number; dead: boolean; /** Somebody else's building: it waits until nobody warm is near. */ built?: boolean }

export interface MachineAct { what: 'aim' | 'stomp' | 'sweep'; at: number; lands: number; x: number; y: number; x2: number; y2: number; r: number }

/** What one machine knows and plans (`Zombie.mech`); never sent to clients. */
export interface MachineMind {
  ready: number;
  /** Where it was switched on: its post when nobody gives it an order. */
  post: Spot;
  foe: (MachineFoe & { since: number; seenAt: number; seen: boolean; x: number; y: number }) | null;
  senseAt: number;
  act: MachineAct | null;
  nextAct: number;
  rounds: number;
  hurtAt: number;
  alarm: (Spot & { until: number }) | null;
  /** The Mender's patient, and how much it welded so far. */
  patient: number; welded: number; tellAt: number;
  squad: string; rank: number; file: number; left: number;
  plan: Plan | null; step: number; way: Spot | null; wayAt: number; wayKey: string;
  /** Progress check: where it was and since when, and a sidestep while stuck. */
  markX: number; markY: number; markAt: number; nudge: number; nudgeUntil: number;
  /** The way out of a tight spot (wriggle), next place first. */
  out: Spot[];
}
/** One way for everybody of a squad (and a size) that goes to the same place. */
interface Plan { key: string; to: number; path: number[]; at: number }
interface Squad { members: Zombie[]; /** Tiles left for whoever is furthest behind its place in the column. */ tail: number; alarm: (Spot & { until: number }) | null }

export interface MachineState {
  /** The machines standing this step. */
  at: number; list: Zombie[];
  squads: Map<string, Squad>; squadsAt: number;
  plans: Plan[]; searchAt: number;
  /** Lit up by a Drone until then, by id. */
  marks: Map<string, number>;
  /** Which machine each of the dead is after. */
  prey: Map<number, { of: Zombie | null; until: number }>;
}
export const createMachines = (): MachineState => ({ at: -1, list: [], squads: new Map(), squadsAt: 0, plans: [], searchAt: 0, marks: new Map(), prey: new Map() });

/** What the machines need of the world. */
export interface MachineHooks {
  /** Everybody within `r` of (x, y) that `z` may hurt, seen or not: soldiers and the dead of another side, out of the safe zones. */
  foes: (w: World, z: Zombie, x: number, y: number, r: number) => MachineFoe[];
  hurt: (w: World, z: Zombie, foe: MachineFoe, dmg: number, how: string, dist: number) => void;
  /** Nothing solid (nor smoke) between two points at these heights. */
  sees: (w: World, x1: number, y1: number, h1: number, x2: number, y2: number, h2: number) => boolean;
  /** Nobody fights in there and no machine walks in. */
  inSafeZone: (w: World, x: number, y: number) => boolean;
  /** The next step to a zone, and the steps left (sim/battle.ts); null where there are none. */
  way: (w: World, zone: string, at: { x: number; y: number }) => { x: number; y: number; left: number } | null;
  /** The player whose monster this is. */
  owner: (w: World, z: Zombie) => { id: string } | null;
  noise: (w: World, x: number, y: number, radius: number) => void;
  /** Something shut one step ahead of `z` toward `a`: open it, or hit it for `dmg`. False when nothing is. */
  door: (w: World, z: Zombie, a: number, dmg: number) => boolean;
  /** One of the ordinary dead, as it is right now: pace, sight, bite. */
  dead: (w: World, z: Zombie) => { speed: number; sight: number; bite: number; biteEvery: number };
}

export type MachineNews = 'shot' | 'aim' | 'beam' | 'stomp' | 'sweep' | 'mark' | 'mend' | 'boot' | 'down';
/** World px and world seconds. `aim`, `stomp` and `sweep` come `lands - at` before the blow, and the shape is exactly what gets hit: `r` round (x, y), or `r` either side of the line to (x2, y2). */
export interface MachineEvent {
  type: 'machine'; what: MachineNews; id: number; kind: MachineKind; x: number; y: number;
  x2?: number; y2?: number; at?: number; lands?: number; r?: number;
  /** `mark`: who was lit up (until `lands`). `down`: who broke it. */
  who?: string;
}

export const isMachine = (z: Pick<Zombie, 'kind'>): z is Zombie & { kind: MachineKind } => z.kind !== undefined && z.kind in MACHINES;
export const machineRadius = (z: Zombie): number | null => (isMachine(z) ? MACHINES[z.kind].radius : null);

type Machine = Zombie & { kind: MachineKind; mech: MachineMind; aim: number };

const far = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.y - b.y);
const toward = (a: Spot, b: Spot): number => Math.atan2(b.y - a.y, b.x - a.x);
const turned = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

function mindOf(w: World, z: Zombie): Machine {
  z.side ??= 'robots';
  z.aim ??= z.wander;
  z.mech ??= {
    ready: w.time, post: { x: z.x, y: z.y }, foe: null, senseAt: w.time + (z.id % 6) * MACHINE.sense / 6, act: null, nextAct: 0, rounds: 0, hurtAt: -99, alarm: null,
    patient: 0, welded: 0, tellAt: 0, squad: '', rank: 0, file: 0, left: 0, plan: null, step: 0, way: null, wayAt: 0, wayKey: '',
    markX: z.x, markY: z.y, markAt: w.time, nudge: 0, nudgeUntil: 0, out: [],
  };
  return z as Machine;
}

/** Switch one on at (x, y). `home` is the building that made it. */
export function bootMachine(w: World, kind: MachineKind, x: number, y: number, more: { home?: string; nest?: number; order?: MachineOrder; aim?: number } = {}): Zombie {
  const { hp } = MACHINES[kind], aim = more.aim ?? w.rand() * Math.PI * 2;
  const z: Zombie = {
    id: w.nextZombieId++, x, y, hp, maxHp: hp, heat: 1, targetId: null, biteAt: 0, wander: aim, noiseX: 0, noiseY: 0, noiseUntil: 0, kind, side: 'robots', aim,
    ...(more.home ? { home: more.home } : {}), ...(more.nest === undefined ? {} : { nest: more.nest }), ...(more.order ? { order: more.order } : {}),
  };
  w.zombies.push(z);
  w.machines ??= createMachines();
  const m = mindOf(w, z);
  m.mech.ready = w.time + MACHINE.boot;
  tell(w, m, 'boot', { at: w.time, lands: m.mech.ready });
  note(w, m, 'boot');
  return z;
}

/**
 * What to build with `n` places, in the order to build it: mostly Androids, a Mender for every six, eyes and guns in
 * between, and from ten on one Colossus. One place in the mix is rolled, so two squads differ.
 */
export function squad(n: number, rand: () => number): MachineKind[] {
  const out: MachineKind[] = [];
  let left = n;
  if (n >= 10) { out.push('colossus'); left--; }
  const some = (kind: MachineKind, k: number) => { for (; k > 0 && left > 0; k--, left--) out.push(kind); };
  some('mender', n < 4 ? 0 : Math.max(1, Math.round(n / 6)));
  some('sentinel', n < 3 ? 0 : Math.max(1, Math.round(n / 6)));
  some('drone', n < 2 ? 0 : Math.max(1, Math.floor(n / 6)));
  if (left > 2) some(rand() < 0.5 ? 'sentinel' : 'drone', 1);
  some('android', left);
  const order: readonly MachineKind[] = ['android', 'drone', 'sentinel', 'mender', 'colossus'];
  // One of each first, so a squad caught half built is still a squad.
  const nth = new Map<MachineKind, number>();
  return out.map(kind => { const k = nth.get(kind) ?? 0; nth.set(kind, k + 1); return { kind, k: k * 5 + order.indexOf(kind) }; }).sort((a, b) => a.k - b.k).map(q => q.kind);
}

// ── Once a step ────────────────────────────────────────────────────────────

/** Who stands, and which squad they are in: worked out once for all of them. */
function muster(w: World): MachineState {
  const st = w.machines ??= createMachines();
  if (st.at === w.time) return st;
  st.at = w.time;
  st.list = w.zombies.filter(isMachine);
  if (w.time < st.squadsAt) return st;
  st.squadsAt = w.time + 0.25;
  const old = st.squads;
  st.squads = new Map();
  for (const z of st.list) {
    const m = mindOf(w, z).mech, o = z.order;
    m.squad = `${z.home ?? z.nest ?? ''}|${!o ? `post:${z.home ? '' : `${Math.round(m.post.x / TILE / 8)},${Math.round(m.post.y / TILE / 8)}`}` : o.do === 'follow' ? o.id : `${o.do}:${Math.round(o.x)},${Math.round(o.y)}`}`;
    let s = st.squads.get(m.squad);
    if (!s) st.squads.set(m.squad, s = { members: [], tail: 0, alarm: old.get(m.squad)?.alarm ?? null });
    s.members.push(z);
  }
  for (const s of st.squads.values()) {
    s.members.sort((a, b) => MACHINES[a.kind as MachineKind].row - MACHINES[b.kind as MachineKind].row || a.id - b.id);
    const files = new Map<number, number>();
    let front = Infinity;
    s.members.forEach((z, k) => {
      const m = z.mech!, row = MACHINES[z.kind as MachineKind].row, n = files.get(row) ?? 0;
      files.set(row, n + 1);
      m.rank = k; m.file = n % 2 ? -(n + 1) / 2 : n / 2; // 0, -1, 1, -2, 2: from the middle out
      if (m.left > 0) front = Math.min(front, m.left);
    });
    // Somebody half the map behind is not worth waiting for.
    s.tail = 0;
    for (const z of s.members) if (z.mech!.left > 0 && z.mech!.left < front + 14) s.tail = Math.max(s.tail, z.mech!.left - MACHINES[z.kind as MachineKind].row * MACHINE.rowGap);
  }
  st.plans = st.plans.filter(p => w.time - p.at < 2 || st.list.some(z => z.mech!.plan === p));
  for (const [id, until] of st.marks) if (w.time >= until) st.marks.delete(id);
  for (const [id, p] of st.prey) if (w.time > p.until + 5) st.prey.delete(id);
  return st;
}

/** Whose turn it is to move (world.ts moveZombie, before anything else). True when it had it here: a machine, or one of the dead with a machine to bite. */
export function machineTurn(w: World, z: Zombie, dt: number, hooks: MachineHooks): boolean {
  if (isMachine(z)) { machineStep(w, z, dt, hooks); return true; }
  return !!w.machines && deadStep(w, z, dt, hooks);
}

export function machineStep(w: World, zombie: Zombie, dt: number, hooks: MachineHooks): void {
  const st = muster(w), z = mindOf(w, zombie), m = z.mech, t = MACHINES[z.kind];
  if (w.time < m.ready) return;
  // A flash: whatever it was about to do is off, and it stands blind.
  if (w.time < (z.dazedUntil ?? 0)) { m.act = null; m.rounds = 0; m.foe = null; z.targetId = null; m.nextAct = z.dazedUntil! + MACHINE.react; return; }
  if (w.time - m.hurtAt > MACHINE.calm && z.hp < z.maxHp) z.hp = Math.min(z.maxHp, z.hp + t.repair * dt);
  if (m.act) { if (w.time >= m.act.lands) land(w, z, hooks); return; }
  if (w.time >= m.senseAt) { m.senseAt = w.time + MACHINE.sense; sense(w, st, z, hooks); }
  const f = m.foe;
  if (f?.seen) { f.x = f.body.x; f.y = f.body.y; }
  const c: Turn = { w, st, z, m, t, dt, hooks };
  // A safe zone opened round it: out, touching nobody.
  if (hooks.inSafeZone(w, z.x, z.y)) { walk(c, away(c), 1); return; }
  if (z.kind === 'mender') { mend(c); return; }
  if (f && f.body.hp > 0 && fight(c)) return;
  toPost(c);
}

/** What every part of one machine's turn works with. */
interface Turn { w: World; st: MachineState; z: Machine; m: MachineMind; t: MachineType; dt: number; hooks: MachineHooks }

/** The way out of a safe zone: toward its post if that lies outside, else wherever it looks. */
function away({ w, z, m, hooks }: Turn): Spot {
  if (!hooks.inSafeZone(w, m.post.x, m.post.y)) return m.post;
  for (let r = 2; r < 12; r += 2) for (let k = 0; k < 8; k++) {
    const x = z.x + Math.cos(k * Math.PI / 4) * r * TILE, y = z.y + Math.sin(k * Math.PI / 4) * r * TILE;
    if (!hooks.inSafeZone(w, x, y) && tileAt(w.map, Math.floor(x / TILE), Math.floor(y / TILE)) !== Tile.Wall) return { x, y };
  }
  return { x: z.x + Math.cos(z.aim) * TILE, y: z.y + Math.sin(z.aim) * TILE };
}

/** Look round: whoever is near, in front of it, and marked if it can be. A Drone would rather light up somebody new. */
function sense(w: World, st: MachineState, z: Machine, hooks: MachineHooks): void {
  const m = z.mech, t = MACHINES[z.kind], old = m.foe;
  let best = Infinity, pick: MachineFoe | null = null;
  for (const f of hooks.foes(w, z, z.x, z.y, t.sight)) {
    const d = far(z, f.body);
    if (d > MACHINE.aware && f.id !== old?.id && Math.abs(turned(toward(z, f.body) - z.aim)) > t.fov / 2) continue;
    const lit = st.marks.has(f.id);
    const score = d * (f.id === old?.id ? 0.7 : 1) * (z.kind === 'drone' ? (lit ? 1.6 : 1) : lit ? 0.6 : 1) * (f.dead && d > 4 * TILE ? 1.3 : 1) * (f.built ? 1.8 : 1);
    if (score >= best || !hooks.sees(w, z.x, z.y, t.eye, f.body.x, f.body.y, f.head)) continue;
    best = score; pick = f;
  }
  const s = st.squads.get(m.squad);
  if (pick) {
    const same = old?.id === pick.id;
    if (!same || !old!.seen) m.nextAct = Math.max(m.nextAct, w.time + MACHINE.react * (same ? 0.5 : 1));
    m.foe = { ...pick, x: pick.body.x, y: pick.body.y, since: same ? old!.since : w.time, seenAt: w.time, seen: true };
    m.alarm = null;
    if (s) s.alarm = { x: pick.body.x, y: pick.body.y, until: w.time + 2 }; // what one sees, all of them know
  } else if (old) {
    old.seen = false;
    if (old.body.hp <= 0 || w.time - old.seenAt > MACHINE.memory || hooks.inSafeZone(w, old.body.x, old.body.y)) m.foe = null;
  }
  if (m.alarm && w.time > m.alarm.until) m.alarm = null;
  if (s?.alarm && w.time > s.alarm.until) s.alarm = null;
  // `targetId` is a soldier's id everywhere else in the sim: it says who it is after, to the client too.
  z.targetId = m.foe && !m.foe.dead && !m.foe.built ? m.foe.id : null;
}

// ── Fighting ───────────────────────────────────────────────────────────────

/** Where it has to stay near: whoever it follows, or its spot once it is there. Null on the march. */
function anchor({ w, z, m }: Turn): Spot | null {
  const o = z.order;
  if (o?.do === 'follow') { const s = w.soldiers.get(o.id); return s?.alive && !s.risen ? s : m.post; }
  const at = o ?? m.post;
  return far(z, at) < MACHINE.leash * 1.5 ? at : null;
}

/** Its turn against somebody it sees or just saw. False: nothing to do about them from here, so on with the order. */
function fight(c: Turn): boolean {
  const { w, z, m, t } = c, f = m.foe!, d = far(z, f), a = toward(z, f), base = anchor(c);
  const chase = !!base && far(base, f) < MACHINE.leash;
  if (!f.seen || d > t.range) {
    if (!chase) return false;
    m.rounds = 0;
    walk(c, route(c, f, `foe:${f.id}`), 1, d < t.sight ? a : undefined);
    return true;
  }
  if (z.kind === 'drone') { dart(c, d, a); return true; }
  face(z, a, t.turn * c.dt);
  const on = Math.abs(turned(a - z.aim)) < 0.12;
  if (z.kind === 'android') {
    if (m.rounds) {
      if (w.time >= m.nextAct && on) {
        round(c, f, MACHINE.burst.damage);
        m.nextAct = w.time + (--m.rounds ? MACHINE.burst.every : MACHINE.burst.rest * (0.85 + w.rand() * 0.3));
      }
      return true;
    }
    if (w.time >= m.nextAct && on) { m.rounds = MACHINE.burst.rounds; return true; }
    // Between bursts it walks: back when they come close, else from side to side.
    const side = Math.sin(w.time * 0.9 + z.id * 2.4) > 0 ? 1 : -1, go = d < t.near ? a + Math.PI : a + side * Math.PI / 2;
    walk(c, { x: z.x + Math.cos(go) * TILE, y: z.y + Math.sin(go) * TILE }, d < t.near ? 0.55 : 0.45, a);
    return true;
  }
  if (w.time < m.nextAct || !on) return true;
  if (z.kind === 'sentinel') begin(c, 'aim', f, t.range, MACHINE.cannon.half, MACHINE.cannon.wind);
  else if (d < MACHINE.stomp.reach) begin(c, 'stomp', f, 0, MACHINE.stomp.radius, MACHINE.stomp.wind);
  else begin(c, 'sweep', f, MACHINE.sweep.length, MACHINE.sweep.half, MACHINE.sweep.wind);
  return true;
}

/** An Android's round: down its barrel, a little off. */
function round({ w, z, t, hooks }: Turn, f: MachineFoe, dmg: number): void {
  const a = z.aim + (w.rand() * 2 - 1) * MACHINE.burst.spread, d = far(z, f.body), off = Math.abs(Math.sin(a - toward(z, f.body))) * d;
  const hit = off < f.r, reach = hit ? d : rayToWall(w.map, z.x, z.y, Math.cos(a), Math.sin(a), t.range * 1.2, OVER_LOW);
  tell(w, z, 'shot', { x2: z.x + Math.cos(a) * reach, y2: z.y + Math.sin(a) * reach });
  hooks.noise(w, z.x, z.y, MACHINE.noise[z.kind]);
  if (hit) strike(w, z, hooks, f, dmg, 'burst', d);
}

/** The Drone: round and round them, a zap when it can, and a mark on whoever has none. */
function dart(c: Turn, d: number, a: number): void {
  const { w, st, z, m, t, hooks } = c, f = m.foe!, way = z.id % 2 ? 1 : -1;
  const b = a + Math.PI + way * 0.7;
  walk(c, { x: f.x + Math.cos(b) * MACHINE.zap.orbit, y: f.y + Math.sin(b) * MACHINE.zap.orbit }, 0.85, a);
  if (w.time < m.nextAct || d > t.range) return;
  m.nextAct = w.time + MACHINE.zap.every;
  tell(w, z, 'shot', { x2: f.x, y2: f.y });
  hooks.noise(w, z.x, z.y, MACHINE.noise.drone);
  if (!st.marks.has(f.id)) {
    st.marks.set(f.id, w.time + MACHINE.zap.mark);
    tell(w, z, 'mark', { x: f.x, y: f.y, at: w.time, lands: w.time + MACHINE.zap.mark, who: f.id });
    note(w, z, 'mark', f.id);
  }
  strike(w, z, hooks, f, MACHINE.zap.damage, 'zap', d);
}

/** Plant the feet and show where it will land: from here on nothing about the blow changes. */
function begin({ w, z, m }: Turn, what: MachineAct['what'], f: Spot, length: number, r: number, wind: number): void {
  const a = toward(z, f), len = length && rayToWall(w.map, z.x, z.y, Math.cos(a), Math.sin(a), length, OVER_LOW);
  z.aim = a;
  m.act = { what, at: w.time, lands: w.time + wind, x: z.x, y: z.y, x2: z.x + Math.cos(a) * len, y2: z.y + Math.sin(a) * len, r };
  const { x2, y2, at, lands } = m.act;
  tell(w, z, what, { ...(length ? { x2, y2 } : {}), at, lands, r });
  note(w, z, what);
}

/** Inside the shape on the ground? The middle of the body counts, as everywhere a circle is drawn. */
export function inShape(a: Pick<MachineAct, 'what' | 'x' | 'y' | 'x2' | 'y2' | 'r'>, p: Spot): boolean {
  if (a.what === 'stomp') return far(a, p) <= a.r;
  const len = far(a, { x: a.x2, y: a.y2 }) || 1, dx = (a.x2 - a.x) / len, dy = (a.y2 - a.y) / len, along = (p.x - a.x) * dx + (p.y - a.y) * dy;
  return along >= 0 && along <= len && Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) <= a.r;
}

/** The blow lands: whoever still stands in the shape, with no wall between. Low cover is no help, so the drawing never lies to anybody inside it. */
function land(w: World, z: Machine, hooks: MachineHooks): void {
  const m = z.mech, act = m.act!, n = act.what === 'aim' ? MACHINE.cannon : MACHINE[act.what];
  m.act = null;
  m.nextAct = w.time + n.rest;
  if (act.what === 'aim') tell(w, z, 'shot', { x2: act.x2, y2: act.y2 });
  hooks.noise(w, z.x, z.y, MACHINE.noise[z.kind]);
  for (const f of hooks.foes(w, z, act.x, act.y, Math.max(act.r, far(act, { x: act.x2, y: act.y2 }) + act.r))) {
    if (inShape(act, f.body) && hooks.sees(w, act.x, act.y, OVER_LOW, f.body.x, f.body.y, OVER_LOW)) strike(w, z, hooks, f, n.damage, act.what === 'aim' ? 'cannon' : act.what, far(act, f.body));
  }
}

/** Everything a machine does to somebody goes through here: a mark makes it hurt more, and the dead turn on whoever hit them. */
function strike(w: World, z: Machine, hooks: MachineHooks, f: MachineFoe, dmg: number, how: string, dist: number): void {
  if (f.dead && z.kind !== 'drone') w.machines!.prey.set(Number(f.id.slice(2)), { of: z, until: w.time + 3 });
  hooks.hurt(w, z, f, dmg * (w.machines!.marks.has(f.id) ? MACHINE.zap.more : 1), how, dist);
}

/** The Mender: to the worst hurt of the others, a beam until it is whole, and never in front. */
function mend(c: Turn): void {
  const { w, st, z, m, dt, hooks } = c;
  let p = m.patient ? st.list.find(q => q.id === m.patient && q.hp > 0) : undefined;
  if (!p || p.hp >= p.maxHp || w.time >= m.tellAt) {
    // The worst off for its size, near ones and ones nobody else is on first.
    let best = Infinity;
    let to: Zombie | undefined;
    for (const q of st.list) {
      const d = far(q, z), share = q.hp / q.maxHp;
      if (q === z || q.hp <= 0 || d > MACHINE.weld.look || share > (q === p ? 0.999 : 0.97)) continue;
      const score = share + d / MACHINE.weld.look + (q === p ? -0.4 : 0) + (st.list.some(o => o !== z && o.mech!.patient === q.id && o.mech!.welded > 0) ? 0.6 : 0);
      if (score < best) { best = score; to = q; }
    }
    if (to?.id !== p?.id) { done(w, z, p); m.patient = to?.id ?? 0; }
    p = to;
  }
  const f = m.foe?.seen ? m.foe : null, close = !!f && far(f, z) < MACHINES.mender.near * 0.7;
  if (p) {
    const d = far(p, z), reach = d <= MACHINE.weld.reach && hooks.sees(w, z.x, z.y, 1, p.x, p.y, 1);
    if (reach) {
      const add = Math.min(MACHINE.weld.perS * dt, p.maxHp - p.hp);
      p.hp += add;
      if (!m.welded) tell(w, z, 'mend', { x2: p.x, y2: p.y });
      m.welded += add;
      if (w.time >= m.tellAt) { m.tellAt = w.time + MACHINE.weld.tell; tell(w, z, 'beam', { x2: p.x, y2: p.y, at: w.time, lands: m.tellAt }); }
      face(z, toward(z, p), MACHINES.mender.turn * dt);
      if (p.hp >= p.maxHp) { done(w, z, p); m.patient = 0; }
    }
    // Behind them, seen from the trouble, if there is any.
    const back = f ? toward(f, p) : toward(p, z), want = 2.6 * TILE, at = { x: p.x + Math.cos(back) * want, y: p.y + Math.sin(back) * want };
    if (!reach || d > MACHINE.weld.reach * 0.8) walk(c, route(c, p, `m:${p.id}`), 1);
    else if (close || (f && far(at, z) > 1.5 * TILE)) walk(c, at, 0.8, toward(z, p));
    return;
  }
  if (close) { const a = toward(f!, z); walk(c, { x: z.x + Math.cos(a) * TILE, y: z.y + Math.sin(a) * TILE }, 1); return; }
  toPost(c);
}

function done(w: World, z: Machine, p: Zombie | undefined): void {
  const m = z.mech;
  if (m.welded >= 1) record(w.ledger, { t: w.time, kind: 'machine', actor: 'world', name: 'mend', target: `z:${p?.id ?? m.patient}`, n: Math.round(m.welded), x: z.x, y: z.y });
  m.welded = 0;
}

// ── Orders and walking ─────────────────────────────────────────────────────

/** Nobody to fight: to its place by its spot or its soldier, in step with the others, and then on watch. */
function toPost(c: Turn): void {
  const { w, st, z, m, t, hooks } = c, o = z.order, s = st.squads.get(m.squad); // none yet for one just switched on: squads form four times a second
  const lead = o?.do === 'follow' ? w.soldiers.get(o.id) : undefined;
  // Whoever it follows is gone: it waits where it last had them.
  if (lead?.alive && !lead.risen) m.post = { x: lead.x, y: lead.y };
  const at = o && o.do !== 'follow' ? o : m.post;
  const alarm = m.alarm ?? (s?.alarm && far(s.alarm, z) < t.sight * 1.5 ? s.alarm : null);
  // A place of its own round the spot: the big ones in the middle, the quick ones outside.
  const ring = z.kind === 'colossus' ? 0 : (z.kind === 'mender' ? 1.4 : z.kind === 'sentinel' ? 2.2 : z.kind === 'android' ? 3.2 : 4) * TILE + (m.rank > 7 ? 1.5 * TILE : 0), out = m.rank * 2.4 + 0.5;
  let to = { x: at.x + Math.cos(out) * ring, y: at.y + Math.sin(out) * ring };
  if (!free(w, z, to.x, to.y, hooks) || !clear(w, z, at, to)) to = at;
  const d = far(z, to);
  if (d < (lead ? 1.2 : 0.6) * TILE || (to === at && d < (1.2 + (s?.members.length ?? 1) * 0.25) * TILE)) {
    m.left = 0; m.way = null;
    // On watch: outward, a slow look from side to side; or toward the trouble.
    face(z, alarm ? toward(z, alarm) : out + Math.sin(w.time * 0.45 + z.id) * 0.9, t.turn * 0.6 * c.dt);
    walk(c, null, 0, z.aim);
    return;
  }
  const known = o?.do === 'attack' && o.zone && !wide(z) && d >= MACHINE.straight ? hooks.way(w, o.zone, z) : null;
  if (known) m.left = known.left;
  const way = known ?? route(c, d < MACHINE.straight ? to : at, o?.do === 'follow' ? `f:${o.id}` : `to:${tileOf(w.map, at.x, at.y)}`);
  let pace = 1;
  if (o?.do !== 'follow' && s && m.left > 0) {
    // In step: nobody runs ahead of the slowest one's place in the column.
    const ahead = s.tail - (m.left - t.row * MACHINE.rowGap);
    if (ahead > 1) pace = Math.max(0.15, 1 - (ahead - 1) * 0.4);
  }
  walk(c, file(c, way), pace, alarm && far(alarm, z) < t.sight ? toward(z, alarm) : undefined);
}

/** Its own file of the column, where the street is wide enough for one. */
function file({ w, z, m, hooks }: Turn, way: Spot | null): Spot | null {
  if (!way || !m.file || m.left < 3 || far(way, z) < TILE) return way;
  const a = toward(z, way) + Math.PI / 2, k = Math.max(-2, Math.min(2, m.file)) * MACHINE.file, to = { x: way.x + Math.cos(a) * k, y: way.y + Math.sin(a) * k };
  return free(w, z, to.x, to.y, hooks) ? to : way;
}

const wide = (z: Zombie): boolean => MACHINES[z.kind as MachineKind].foot > SOLDIER_RADIUS;

/** Tiles a wide one can stand in the middle of and walk on from to the next (hence the little more), asked once each: 0 = not asked, 1 = yes, 2 = no. */
const roomy = new WeakMap<WarMap, Uint8Array>();
/** Something solid went up or came down (sim/buildings.ts). */
export const newGround = (map: WarMap): void => { roomy.delete(map); };
function hasRoom(map: WarMap, i: number): boolean {
  let r = roomy.get(map);
  if (!r) roomy.set(map, r = new Uint8Array(map.size * map.size));
  if (!r[i]) { const c = centreOf(map, i); r[i] = map.tiles[i] !== Tile.Door && map.tiles[i] !== Tile.Window && circleFree(map, c.x, c.y, MACHINES.colossus.foot + 8) ? 1 : 2; }
  return r[i] === 1;
}

/** Room for a flyer: walls, tall furniture and whatever is shut stop it; props and crates do not. */
function overhead(map: WarMap, x: number, y: number, r: number): boolean {
  for (let ty = Math.floor((y - r) / TILE); ty <= Math.floor((y + r) / TILE); ty++) for (let tx = Math.floor((x - r) / TILE); tx <= Math.floor((x + r) / TILE); tx++) {
    const t = tileAt(map, tx, ty), i = ty * map.size + tx, o = t === Tile.Door || t === Tile.Window ? map.openings?.get(i) : null;
    if (t !== Tile.Wall && o !== undefined && !(o && openingBlocksMove(o)) && !(t === Tile.Furniture && (map.furniture?.get(i) ?? 0) >= 1)) continue;
    if (Math.hypot(x - Math.max(tx * TILE, Math.min(x, tx * TILE + TILE)), y - Math.max(ty * TILE, Math.min(y, ty * TILE + TILE))) < r) return false;
  }
  return true;
}

function free(w: World, z: Zombie, x: number, y: number, hooks: MachineHooks): boolean {
  const { foot } = MACHINES[z.kind as MachineKind];
  return (z.kind === 'drone' ? overhead(w.map, x, y, foot) : circleFree(w.map, x, y, foot)) && (!hooks.inSafeZone(w, x, y) || hooks.inSafeZone(w, z.x, z.y));
}

/** Can this machine walk (or fly) the straight line? */
function clear(w: World, z: Zombie, a: Spot, b: Spot): boolean {
  if (z.kind !== 'drone' && !wide(z)) return clearWalk(w.map, a.x, a.y, b.x, b.y);
  const { foot } = MACHINES[z.kind as MachineKind], n = Math.ceil(far(a, b) / (z.kind === 'drone' ? 12 : 8));
  for (let k = 1; k <= n; k++) {
    const x = a.x + (b.x - a.x) * k / n, y = a.y + (b.y - a.y) * k / n;
    if (z.kind === 'drone' ? !overhead(w.map, x, y, foot) : !circleFree(w.map, x, y, foot)) return false;
  }
  return true;
}

/** The nearest tile to (x, y) that this size can stand on, so a goal in a wall never costs a search of the whole map. */
function footing(w: World, big: boolean, at: Spot, hooks: MachineHooks): number {
  const map = w.map, n = map.size, from = tileOf(map, at.x, at.y), fx = from % n, fy = Math.floor(from / n);
  for (let r = 0; r <= 14; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : 2 * r || 1) {
    const x = fx + dx, y = fy + dy, i = y * n + x;
    if (x < 0 || y < 0 || x >= n || y >= n || !walkable(map, i) || (big && !hasRoom(map, i))) continue;
    if (!hooks.inSafeZone(w, (x + 0.5) * TILE, (y + 0.5) * TILE)) return i;
  }
  return from;
}

/**
 * The next place to walk to on the way to `to`, or null when it is as near as it can get. Straight there when that is
 * open; else along the squad's shared way for this goal, which is searched once by whoever needs it first. A goal that
 * moves (somebody followed) makes the way longer at its end, a short search, until it is too much of a detour.
 */
function route(c: Turn, to: Spot, goal: string): Spot | null {
  const { w, st, z, m, hooks } = c, d = far(z, to);
  const key = wide(z) ? `${goal}:w` : goal;
  if (m.wayKey === key && w.time < m.wayAt && m.way && far(m.way, z) > 6) return m.way;
  while (m.out.length && far(m.out[0], z) < 5) m.out.shift();
  if (m.out.length) { m.left = d / TILE; m.wayAt = 0; return m.way = m.out[0]; }
  m.wayKey = key;
  m.wayAt = w.time + MACHINE.way;
  if (d < MACHINE.straight * (z.kind === 'drone' ? 1.6 : 1) && clear(w, z, z, to)) { m.left = d / TILE; return m.way = to; }
  const map = w.map, end = footing(w, wide(z), to, hooks);
  const search = (from: number, dest: number): number[] => {
    const n = map.size, tiles = Math.hypot(from % n - dest % n, Math.floor(from / n) - Math.floor(dest / n));
    st.searchAt = w.time + MACHINE.search.rest + MACHINE.search.each * tiles;
    return findPath(map, from, dest, i => ((wide(z) && !hasRoom(map, i)) || hooks.inSafeZone(w, (i % n + 0.5) * TILE, (Math.floor(i / n) + 0.5) * TILE) ? Infinity : 0)).path;
  };
  if (m.plan?.key !== key || !st.plans.includes(m.plan)) {
    m.plan = null;
    for (const p of st.plans) if (p.key === key && join(c, p)) { m.plan = p; break; }
    if (!m.plan && w.time >= st.searchAt) {
      st.plans.push(m.plan = { key, to: end, path: search(wide(z) ? footing(w, true, z, hooks) : tileOf(map, z.x, z.y), end), at: w.time });
      m.step = 0;
    }
  }
  const p = m.plan;
  // Somebody else is searching this moment: set out in the right direction meanwhile.
  if (!p) { m.left = d / TILE; return m.way = to; }
  const n = map.size;
  if (p.to !== end && Math.hypot(p.to % n - end % n, Math.floor(p.to / n) - Math.floor(end / n)) > 2.5 && w.time >= st.searchAt) {
    if (p.path.length - m.step > 12 + 2 * d / TILE) { st.plans.splice(st.plans.indexOf(p), 1); m.plan = null; m.wayAt = 0; return m.way = m.way ?? to; }
    p.path.push(...search(p.to, end));
    p.to = end;
  }
  // The furthest step it can walk straight to.
  let at: Spot | null = null;
  for (let i = Math.min(p.path.length - 1, m.step + 9); i >= m.step; i -= i > m.step + 4 ? 2 : 1) {
    const q = centreOf(map, p.path[i]);
    if (far(q, z) < MACHINE.ahead && clear(w, z, z, q)) { at = q; m.step = i; break; }
  }
  // Standing on this one and no line to the next (a lamp between the two): on to it anyway, sliding round what is there.
  if (at && far(at, z) < TILE * 0.4 && m.step < p.path.length - 1) at = centreOf(map, p.path[++m.step]);
  if (!at && m.step < p.path.length) {
    at = centreOf(map, p.path[m.step]);
    if (far(at, z) > 3 * TILE && !join(c, p)) { m.plan = null; m.wayAt = w.time + 0.1; }
  }
  m.left = p.path.length - m.step + (at ? far(at, z) / TILE : 0);
  // The end of the way, and no line to the goal itself: this is as near as it gets.
  if (!at || (m.step >= p.path.length - 1 && far(at, z) < TILE * 0.4)) { m.left = 0; return m.way = null; }
  return m.way = at;
}

/** Step onto a way somebody else found: the nearest stretch of it within eight tiles that it can walk straight to. */
function join({ w, z, m }: Turn, p: Plan): boolean {
  const near: { i: number; d: number }[] = [];
  for (let i = 0; i < p.path.length; i++) { const d = far(centreOf(w.map, p.path[i]), z); if (d < 8 * TILE) near.push({ i, d }); }
  near.sort((a, b) => a.d - b.d);
  for (const { i } of near.slice(0, 6)) if (clear(w, z, z, centreOf(w.map, p.path[i]))) { m.step = i; return true; }
  return false;
}

/**
 * Out of a gap narrower than the tile grid can tell (a wide one shoved between a wall and a parked car): the way, a quarter
 * tile at a time, to the nearest tile it has room on. Only asked when one is stuck, and never further than eight tiles (an alley's length).
 */
function wriggle(w: World, z: Zombie, hooks: MachineHooks): Spot[] {
  const cell = TILE / 4, half = 32, n = half * 2 + 1, prev = new Int32Array(n * n).fill(-1), at = (i: number): Spot => ({ x: z.x + (i % n - half) * cell, y: z.y + (Math.floor(i / n) - half) * cell });
  const start = half * n + half, queue = [start];
  prev[start] = start;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], p = at(i), tile = tileOf(w.map, p.x, p.y);
    if (i !== start && hasRoom(w.map, tile) && clear(w, z, p, centreOf(w.map, tile))) {
      const out = [centreOf(w.map, tile)];
      for (let k = i; k !== start; k = prev[k]) out.push(at(k));
      return out.reverse();
    }
    for (const j of [i - 1, i + 1, i - n, i + n]) {
      if (j < 0 || j >= n * n || Math.abs(j % n - i % n) > 1 || prev[j] >= 0) continue;
      const s = at(j);
      if (free(w, z, s.x, s.y, hooks)) { prev[j] = i; queue.push(j); }
    }
  }
  return [];
}

function face(z: Machine, a: number, most: number): void {
  const off = turned(a - z.aim);
  z.aim = turned(z.aim + Math.max(-most, Math.min(most, off)));
}

/** One step toward `to` (null: only make room), eyes on `look` or on the way. They keep off each other's toes; everybody makes room for a Colossus. */
function walk(c: Turn, to: Spot | null, pace: number, look?: number): void {
  const { w, st, z, m, t, dt, hooks } = c;
  let dx = 0, dy = 0;
  const d = to ? far(z, to) : 0;
  if (to && d > 3) { dx = (to.x - z.x) / d * pace; dy = (to.y - z.y) / d * pace; }
  if (w.time < m.nudgeUntil) { dx = Math.cos(m.nudge) * 0.8; dy = Math.sin(m.nudge) * 0.8; }
  for (const o of st.list) {
    if (o === z || (o.kind === 'drone') !== (z.kind === 'drone') || (z.kind === 'colossus' && o.kind !== 'colossus')) continue;
    const ox = z.x - o.x, oy = z.y - o.y, room = t.radius + MACHINES[o.kind as MachineKind].radius + 10;
    if (Math.abs(ox) >= room || Math.abs(oy) >= room) continue;
    const gap = Math.hypot(ox, oy) || 1;
    if (gap >= room) continue;
    const push = 1.2 * (1 - gap / room), a = gap > 1 ? Math.atan2(oy, ox) : z.id;
    dx += Math.cos(a) * push; dy += Math.sin(a) * push;
  }
  const len = Math.hypot(dx, dy);
  if (len < 0.08) { if (look === undefined && to) face(z, toward(z, to), t.turn * dt); m.markAt = w.time; m.markX = z.x; m.markY = z.y; return; }
  const go = Math.atan2(dy, dx), step = t.speed * dt * Math.min(1, len);
  face(z, look ?? go, t.turn * dt);
  // Something with one stiff body cannot walk faster than it can face where it goes.
  const pull = look === undefined && t.turn < 2 ? Math.max(0.15, Math.cos(turned(go - z.aim))) : 1;
  let moved = false;
  for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
    const x = z.x + Math.cos(go + off) * step * pull, y = z.y + Math.sin(go + off) * step * pull;
    if (!free(w, z, x, y, hooks)) continue;
    z.x = x; z.y = y; moved = true;
    break;
  }
  if (to && z.kind !== 'drone' && w.time >= z.biteAt && hooks.door(w, z, go, 25)) {
    z.biteAt = w.time + 0.6;
    if (!wide(z)) m.markAt = w.time; // too wide for a doorway, open or not: that one is still stuck
  }
  if (!to) { m.markAt = w.time; m.markX = z.x; m.markY = z.y; return; }
  // Waiting for the column or turning round: the clock for being stuck stands still, but is not wound back.
  if (pace < 0.3 || pull < 0.6) { m.markAt += dt; return; }
  if (w.time - m.markAt < 1.5) return;
  // A second and a half and hardly a step: sideways for a moment, and another way.
  if (Math.hypot(z.x - m.markX, z.y - m.markY) < t.speed * pace * 0.25 || !moved) {
    m.nudge = go + (w.rand() < 0.5 ? 1 : -1) * (1 + w.rand());
    m.nudgeUntil = w.time + 0.6;
    m.out = wide(z) ? wriggle(w, z, hooks) : [];
    if (m.out.length) m.nudgeUntil = 0;
    if (m.plan) { const k = st.plans.indexOf(m.plan); if (k >= 0 && w.time - m.plan.at > 3) st.plans.splice(k, 1); m.plan = null; }
    m.way = null;
  }
  m.markAt = w.time; m.markX = z.x; m.markY = z.y;
}

// ── Being hurt ─────────────────────────────────────────────────────────────

/** Is (x, y) behind it, where the core is? Only two kinds have one. */
export const behind = (z: Zombie, x: number, y: number): boolean =>
  isMachine(z) && MACHINE.cored.includes(z.kind) && Math.abs(turned(Math.atan2(y - z.y, x - z.x) - (z.aim ?? z.wander))) > Math.PI - MACHINE.back.half;

/**
 * What a hit does to it, wherever bullets, blades and blasts land (world.ts): double on the core from behind, half as much
 * again from an explosion. It turns to whoever did it, and its squad hears where they are. Anything that is no machine
 * takes `dmg`, untouched.
 */
export function machineHurt(w: World, z: Zombie, dmg: number, by: Spot | null, item?: string): number {
  if (!isMachine(z)) return dmg;
  const m = mindOf(w, z).mech, blast = !!item && itemDef(item)?.throwable?.does === 'blast';
  m.hurtAt = w.time;
  if (by && !m.foe?.seen) {
    m.alarm = { x: by.x, y: by.y, until: w.time + 5 };
    const s = w.machines?.squads.get(m.squad);
    if (s) s.alarm = m.alarm;
  }
  return dmg * (blast ? MACHINE.blast : by && !item?.startsWith('fire') && behind(z, by.x, by.y) ? MACHINE.back.times : 1);
}

/** It is down, by a soldier (`by`, with a gun or a `tool`) or by the dead. No drop, no burst, no undead kill: a row and an event of its own. */
export function machineFalls(w: World, z: Zombie, by: { id: string } | null, dist = 0, gun?: GunState, tool?: string): void {
  if (!w.zombies.includes(z) || !isMachine(z)) return;
  w.zombies.splice(w.zombies.indexOf(z), 1);
  z.hp = 0;
  if (z.kind === 'mender') done(w, mindOf(w, z), undefined);
  const kp = gun ? gunZombieKill(w.armory, w.ledger, w.time, gun.serial, 'machine', dist, z) : undefined;
  tell(w, z, 'down', by ? { who: by.id } : {});
  record(w.ledger, { t: w.time, kind: 'machineKill', actor: by?.id ?? 'world', target: `z:${z.id}`, ...(gun ? { weapon: gun.id, serial: gun.serial, kp } : { name: tool }), x: z.x, y: z.y, dist, zombieType: z.kind });
}

/** Out of the way of a blow that has been drawn for `react` seconds at (x, y): the point to get away from, or null (bots use it, sim/bots.ts). */
export function machineDanger(w: World, x: number, y: number, react: number): Spot | null {
  if (!w.machines) return null;
  for (const z of w.machines.list) {
    const a = z.hp > 0 && z.mech?.act;
    if (!a || w.time - a.at < react || !inShape({ ...a, r: a.r + SOLDIER_RADIUS }, { x, y })) continue;
    if (a.what === 'stomp') return a;
    // Straight off the line, to the side they already stand on.
    const go = Math.atan2(a.y2 - a.y, a.x2 - a.x), along = (x - a.x) * Math.cos(go) + (y - a.y) * Math.sin(go), side = (x - a.x) * Math.sin(go) - (y - a.y) * Math.cos(go) > 0 ? 1 : -1;
    return { x: a.x + Math.cos(go) * along - Math.sin(go) * side * TILE, y: a.y + Math.sin(go) * along + Math.cos(go) * side * TILE };
  }
  return null;
}

// ── The dead and the living ────────────────────────────────────────────────

/** Whoever a machine may hurt near (x, y): the living, the risen, and the dead. The bosses (sim/king.ts, sim/meltdown.ts) fight soldiers only, and are left alone. */
export function foesNear(w: World, z: Zombie, x: number, y: number, r: number, headOf: (s: Soldier) => number, sideOf?: (s: Soldier) => Side): MachineFoe[] {
  const out: MachineFoe[] = [], side = z.side ?? 'robots';
  for (const s of w.soldiers.values()) {
    if (!s.alive || s.inSafe || s.pit || sideOf?.(s) === side || Math.hypot(s.x - x, s.y - y) > r) continue;
    out.push({ id: s.id, body: s, r: SOLDIER_RADIUS, head: headOf(s), dead: false });
  }
  for (const q of w.zombies) {
    if (isMachine(q) || q.side === side || q.kind === 'king' || q.kind === 'foreman' || Math.abs(q.x - x) > r || Math.hypot(q.x - x, q.y - y) > r) continue;
    out.push({ id: `z:${q.id}`, body: q, r: ZOMBIE_RADIUS, head: 0.9, dead: true });
  }
  return out;
}

/** One of the ordinary dead with a machine nearer than anybody warm: after it, and bite. True when that was its step. Nothing of theirs reaches a Drone. */
function deadStep(w: World, z: Zombie, dt: number, hooks: MachineHooks): boolean {
  const st = muster(w);
  if (!st.list.length || z.kind === 'king' || z.kind === 'foreman' || w.time < (z.dazedUntil ?? 0) || hooks.inSafeZone(w, z.x, z.y)) return false;
  let p = st.prey.get(z.id);
  if (!p || w.time >= p.until || (p.of && p.of.hp <= 0)) {
    const { sight } = hooks.dead(w, z);
    let of: Zombie | null = null, best = sight;
    for (const q of st.list) {
      const d = q.kind === 'drone' ? Infinity : far(q, z);
      if (d < best && hooks.sees(w, z.x, z.y, 0.9, q.x, q.y, 0.9)) { best = d; of = q; }
    }
    if (of) for (const s of w.soldiers.values()) {
      if (s.alive && !s.risen && !s.inSafe && far(s, z) < best && (s.id === z.targetId || hooks.sees(w, z.x, z.y, 0.9, s.x, s.y, 0.9))) { of = null; break; }
    }
    st.prey.set(z.id, p = { of, until: w.time + 0.3 + (z.id % 5) * 0.03 });
  }
  const q = p.of;
  if (!q || !isMachine(q)) return false;
  const { speed, bite, biteEvery } = hooks.dead(w, z), d = far(q, z), a = toward(z, q);
  z.targetId = null;
  if (d < MACHINES[q.kind].radius + ZOMBIE_RADIUS + 4) {
    if (w.time < z.biteAt) return true;
    z.biteAt = w.time + biteEvery;
    const dmg = machineHurt(w, q, bite * MACHINE.torn, z);
    q.hp -= dmg;
    record(w.ledger, { t: w.time, kind: 'machineHit', actor: 'world', target: `z:${q.id}`, name: 'bite', x: q.x, y: q.y, dmg, hpAfter: Math.max(0, q.hp), zombieType: q.kind });
    if (q.hp <= 0) machineFalls(w, q, hooks.owner(w, z), 0, undefined, 'bite');
    return true;
  }
  for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
    const x = z.x + Math.cos(a + off) * speed * dt, y = z.y + Math.sin(a + off) * speed * dt;
    if (!circleFree(w.map, x, y, ZOMBIE_RADIUS) || hooks.inSafeZone(w, x, y)) continue;
    z.x = x; z.y = y;
    return true;
  }
  // Something shut in the way: the ordinary step batters it on the way to a noise.
  z.noiseX = q.x; z.noiseY = q.y; z.noiseUntil = w.time + 1;
  return false;
}

// ── Telling ────────────────────────────────────────────────────────────────

function tell(w: World, z: Zombie & { kind: MachineKind }, what: MachineNews, more: Partial<MachineEvent> = {}): void {
  w.events.push({ type: 'machine', what, id: z.id, kind: z.kind, x: z.x, y: z.y, ...more });
}
/** `who`: the soldier it happened to. */
function note(w: World, z: Zombie & { kind: MachineKind }, name: string, who = 'world'): void {
  record(w.ledger, { t: w.time, kind: 'machine', actor: who.startsWith('z:') ? 'world' : who, target: `z:${z.id}`, name, x: z.x, y: z.y, zombieType: z.kind });
}
