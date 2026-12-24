/**
 * siege.ts — Zombies vs Humans, the second mode: one night in a walled-off part of Ashfall.
 *
 * Everybody starts human. After half a minute one or two of them turn, and whoever dies joins the dead for the rest of
 * the night; the dead who are shot climb out again a few seconds later. Every minute a bigger wave of Ashfall's own dead
 * comes in as well. One human alive at dawn and the humans win.
 *
 * The rules are the ones the infection modes of shooters settled on (a count before the first one turns, the first ones
 * tougher, the last survivor given away so nobody can hide the round out), with Left 4 Dead's waves on top: without
 * them the first minutes, one zombie against eleven guns, are dull for both sides.
 *
 * When the result has been read the next night begins by itself, with the same people: friends stay together.
 *
 * It runs on the war's own world: `World.siege` is set and world.ts leaves the war's clockwork out. Nothing here is
 * saved or taken home. Pure TypeScript, no DOM; only types come from world.ts, which lends what it needs.
 */
import { ammoFor } from './items';
import { addToBag } from './inventory';
import { record, statsOf } from './ledger';
import { circleFree, Tile, type WarMap } from './map';
import { centreOf, clearWalk, floorKind, tileOf } from './nav';
import { MAP_TILES, SOLDIER_HP, SOLDIER_RADIUS, TILE, WEAPONS, ZOMBIE_RADIUS } from './rules';
import { gunRecord } from './guns';
import { sizer } from './loot';
import { applyOpeningState, openingBlocksMove, openingState } from './houses';
import { hide, type Secret, secretHint, secretTick, type SecretView, secretView } from './secret';
import { skyOfTurn, WEATHER } from './weather';
import type { Soldier, World, Zombie } from './world';
import { DAY_CYCLE_S, kindOf, NIGHT_S, rise, zombieHp, type ZombieKind } from './zombies';

// ── Numbers ────────────────────────────────────────────────────────────────

export const SIEGE = {
  /** The fence, in tiles: three blocks by three in the south, with the mall, the suburbs and the hospital's street, four houses and no safe zone. */
  x0: 35, y0: 59, x1: 75, y1: MAP_TILES - 1,
  /** Soldiers in a round, players and bots. */
  seats: 12,
  /** Seconds to find a door before the first ones turn, and to read the result. */
  readyS: 30, overS: 20,
  /** Up to this many soldiers one of them turns first; two in a bigger round. */
  oneUpTo: 7,
  /** Health of the first ones, until they fall: alone against everybody, they need it. */
  firstHp: 250,
  /** Health of everybody else who turned, and what their bite takes: there is no end of them, so each is worth less than the war's risen. */
  hp: 130, bite: 15,
  /** Shot down, the dead are back after this. */
  againS: 8,
  /** A wave this often. How many: `size` and `grow` more each time, for a full round of humans; fewer for fewer. */
  waveS: 60, size: 7, grow: 5,
  /** Never more of the walking dead than this at once: phones draw them all. */
  crowd: 40,
  /** Seconds between two of a wave climbing out. */
  trickleS: 0.5,
  /** They climb out this far away along the streets (tiles), and out of every human's sight. */
  near: 11, far: 28,
  /** Each wave is this much tougher than the one before: the pace the Anvil sets (sim/anvil.ts); without it bots win 5 nights in 48, with it 28. */
  tougher: 0.45,
  /** Humans heal after this long without a scratch, this fast. */
  restS: 5, healPerS: 12,
  /** Rounds every human is topped up to when a wave starts, in magazines, for each gun. */
  magazines: 4,
  /** The last human is given away this often. */
  pingS: 12,
} as const;

/** What is in each wave, by weight. A new kind every wave or two, so every minute has something to learn. */
const MIX: Readonly<Partial<Record<ZombieKind, { from: number; weight: number }>>> = {
  walker: { from: 1, weight: 10 }, runner: { from: 2, weight: 5 }, crawler: { from: 3, weight: 4 }, bloater: { from: 4, weight: 2 },
};
/** These come by the head: one from this wave, another every so many waves. */
const SPECIAL: readonly { kind: ZombieKind; from: number; every: number }[] = [{ kind: 'howler', from: 3, every: 3 }, { kind: 'brute', from: 5, every: 2 }];

/** What sets the new kinds apart. */
export const DEAD = {
  /** A crawler's bite holds your legs: this long, at this share of your pace. */
  grabS: 1.2, grab: 0.55,
  /** A brute's blow sends you this far (px), and doors take it this many times over. */
  shove: 1.4 * TILE, batter: 5,
  /** The howler keeps this far off (tiles) and screams this often; whoever hears it runs this much faster for so long. */
  keep: 7, howlS: 9, hears: 10, rage: 1.45, rageS: 4,
} as const;

// ── State ──────────────────────────────────────────────────────────────────

export type SiegePhase = 'ready' | 'night' | 'over';
export type SiegeSide = 'humans' | 'dead';
/** One line of the result: [id, name, seconds lived, zombies killed, humans turned]. */
export type SiegeRow = [string, string, number, number, number];

/** What a player may know of the round: the same offline and over the wire. */
export interface SiegeView {
  phase: SiegePhase;
  /** World time at which this phase ends. */
  until: number;
  wave: number;
  humans: number;
  dead: number;
  /** Asked to be the first zombie. */
  eager?: boolean;
  /** Yours to spend at the Anvil, where it stands (sim/anvil.ts), and what the night hides (sim/secret.ts). */
  ash?: number;
  anvil?: [number, number];
  secret?: SecretView;
  /** For the dead: roughly where the nearest human is. For everyone, when only one is left: who, and where. */
  scent?: [number, number];
  last?: { id: string; name: string; at: [number, number] };
  win?: SiegeSide;
  board?: SiegeRow[];
}

export interface Siege {
  /** Nights since this front opened. */
  round: number;
  phase: SiegePhase;
  until: number;
  dusk: number;
  wave: number;
  waveAt: number;
  /** Still to climb out, and when the next does. */
  queue: ZombieKind[];
  raiseAt: number;
  /** Steps to the nearest human from every tile. */
  field: Float32Array;
  fieldAt: number;
  eager: Set<string>;
  /** When each one turned (missing: never). */
  turned: Map<string, number>;
  last: { id: string; at: [number, number]; pingAt: number } | null;
  win?: SiegeSide;
  board?: SiegeRow[];
  /** Where the bots hold out, and when they move on. */
  camp: { x: number; y: number; until: number } | null;
  /** Kills on the ledger before this round: [zombies, turned]. */
  before: Map<string, readonly [number, number]>;
  /** Doors and windows as the city had them. */
  doors: readonly (readonly [number, number])[];
  /** Ash by soldier (sim/anvil.ts), and what the night hides; laid out in its first step. */
  ash: Map<string, number>;
  secret?: Secret;
  /** Online: what the server said. */
  told?: SiegeView;
}

export type SiegeNews = 'first' | 'turned' | 'wave' | 'last' | 'over';
export const createSiege = (time: number, map: WarMap): Siege => ({
  round: 1, before: new Map(), doors: [...(map.openings?.values() ?? [])].map(o => [o.i, openingState(o)] as const), phase: 'ready', until: time + SIEGE.readyS, dusk: time + SIEGE.readyS, wave: 0, waveAt: 0, queue: [], raiseAt: 0,
  field: new Float32Array(MAP_TILES * MAP_TILES).fill(Infinity), fieldAt: 0, eager: new Set(), turned: new Map(), last: null, camp: null, ash: new Map(),
});

export interface SiegeHooks {
  sees: (w: World, s: Soldier, x: number, y: number) => boolean;
  /** Back to the start kit, alive and human. */
  fresh: (w: World, s: Soldier) => void;
  /** One more bot. */
  bot: (w: World) => void;
}
/** What a player may ask of the round: to be the first zombie (or not after all), and the next night at once. */
export type SiegeOp = { op: 'siege'; do: 'first'; on: boolean } | { op: 'siege'; do: 'again' };

/** World time of a round that starts about now: half a minute before a night with a sky you can see through. */
export function siegeStart(now: number): number {
  let day = Math.floor(now / DAY_CYCLE_S);
  while (['fog', 'storm'].includes(skyOfTurn(Math.floor((day * DAY_CYCLE_S + DAY_CYCLE_S - NIGHT_S) / WEATHER.every)))) day--;
  return day * DAY_CYCLE_S + DAY_CYCLE_S - NIGHT_S - SIEGE.readyS;
}

/** Wall the district off. Before the street furniture is placed, so none of it stands in the wall. */
export function fence(map: WarMap): WarMap {
  const n = map.size, wall = (x: number, y: number) => {
    const i = y * n + x;
    map.tiles[i] = Tile.Wall;
    if (map.undug) map.undug[i] = Tile.Wall;
  };
  for (let x = SIEGE.x0; x <= SIEGE.x1; x++) { wall(x, SIEGE.y0); wall(x, SIEGE.y1); }
  for (let y = SIEGE.y0; y <= SIEGE.y1; y++) { wall(SIEGE.x0, y); wall(SIEGE.x1, y); }
  return map;
}
const within = (tx: number, ty: number) => tx > SIEGE.x0 && tx < SIEGE.x1 && ty > SIEGE.y0 && ty < SIEGE.y1;

const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
export const isHuman = (s: Soldier): boolean => s.alive && !s.risen;
export const humansOf = (w: World): Soldier[] => [...w.soldiers.values()].filter(isHuman);

// ── The way to the humans ──────────────────────────────────────────────────

/** Steps to the nearest human, for every tile at once: one search serves all of the dead (a "flow field"). Doors cost what it takes to break them. */
function spread(w: World, g: Siege): void {
  const map = w.map, n = map.size, f = g.field;
  f.fill(Infinity);
  const line: number[] = [];
  for (const s of humansOf(w)) { const i = tileOf(map, s.x, s.y); f[i] = 0; line.push(i); }
  for (let k = 0; k < line.length; k++) {
    const i = line[k], x = i % n, y = Math.floor(i / n), d = f[i];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || !within(x + dx, y + dy)) continue;
      const j = i + dy * n + dx, c = d + stepCost(w, i, j, dx, dy);
      if (c < f[j] - 0.01) { f[j] = c; line.push(j); }
    }
  }
}

/** From tile i to its neighbour j, or Infinity. No cutting corners; doors and windows straight through. */
function stepCost(w: World, i: number, j: number, dx: number, dy: number): number {
  const map = w.map, kind = floorKind(map, j);
  if (!kind) return Infinity;
  if (dx && dy && (kind === 2 || floorKind(map, i) !== 1 || floorKind(map, i + dx) !== 1 || floorKind(map, i + dy * map.size) !== 1)) return Infinity;
  const o = kind === 2 ? map.openings?.get(j) : undefined;
  return (dx && dy ? 1.4142 : 1) + (o ? (openingBlocksMove(o) ? 5 + 4 * o.planks : o.kind === 'window' ? 3 : 0) : 0);
}

/** The next place to walk to on the way to the nearest human, or null when there is none. */
function downhill(w: World, x: number, y: number): { x: number; y: number } | null {
  const map = w.map, n = map.size, i = tileOf(map, x, y), f = w.siege!.field;
  let best = -1, bd = f[i];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const j = i + dy * n + dx;
    if ((dx || dy) && f[j] < bd && stepCost(w, i, j, dx, dy) < Infinity) { bd = f[j]; best = j; }
  }
  return best < 0 ? null : centreOf(map, best);
}

/** Where one of the dead walks: straight at a human it can walk straight to, along the field otherwise. */
export function siegeWay(w: World, at: { x: number; y: number }, prey: Soldier | null): { x: number; y: number } | null {
  if (prey && far(prey, at) < 6 * TILE && clearWalk(w.map, at.x, at.y, prey.x, prey.y)) return prey;
  return downhill(w, at.x, at.y) ?? prey;
}

// ── The dead ───────────────────────────────────────────────────────────────

/** Pace of one of the dead this moment (sim/world.ts moveZombie). */
export const siegeSpeed = (w: World, z: Zombie, own: number): number =>
  w.siege ? own * (1 + Math.min(10, w.siege.wave) * 0.03) * (w.time < (z.rageUntil ?? 0) ? DEAD.rage : 1) : own;

/** The howler hangs back and screams the others on. True when that was its step. */
export function howl(w: World, z: Zombie, target: Soldier | null): boolean {
  if (kindOf(z) !== 'howler' || !target || far(z, target) > DEAD.keep * TILE) return false;
  if (w.time < z.biteAt) return far(z, target) > 2.5 * TILE; // cornered, it bites like the rest
  z.biteAt = w.time + DEAD.howlS;
  for (const o of w.zombies) if (o !== z && far(o, z) < DEAD.hears * TILE) o.rageUntil = w.time + DEAD.rageS;
  w.events.push({ type: 'howl', x: z.x, y: z.y });
  record(w.ledger, { t: w.time, kind: 'howl', actor: `z:${z.id}`, x: z.x, y: z.y });
  return true;
}

/** What else a bite of the new kinds does. */
export function maul(w: World, z: Zombie, s: Soldier): void {
  if (!s.alive || s.risen) return;
  if (kindOf(z) === 'crawler') s.slowUntil = w.time + DEAD.grabS;
  if (kindOf(z) !== 'brute') return;
  const a = Math.atan2(s.y - z.y, s.x - z.x);
  for (let k = 0; k < DEAD.shove; k += 6) {
    const x = s.x + Math.cos(a) * 6, y = s.y + Math.sin(a) * 6;
    if (!circleFree(w.map, x, y, SOLDIER_RADIUS)) break;
    s.x = x; s.y = y;
  }
}

/** Somewhere for the dead to climb out: out of sight, near enough to matter. The nearest thing to it when the humans see everything. */
function grave(w: World, g: Siege, hooks: SiegeHooks): { x: number; y: number } | null {
  const humans = humansOf(w);
  let spare: { x: number; y: number } | null = null;
  for (let tries = 0; tries < 60; tries++) {
    const i = tileOf(w.map, (SIEGE.x0 + 1 + w.rand() * (SIEGE.x1 - SIEGE.x0 - 1)) * TILE, (SIEGE.y0 + 1 + w.rand() * (SIEGE.y1 - SIEGE.y0 - 1)) * TILE);
    if (floorKind(w.map, i) !== 1 || w.map.houseOf?.[i]) continue;
    const c = centreOf(w.map, i), way = g.field[i];
    if (humans.length && !(way >= SIEGE.near && way < Infinity)) continue;
    if (humans.some(s => hooks.sees(w, s, c.x, c.y))) { if (way < Infinity && way > SIEGE.far) spare ??= c; continue; }
    if (way <= SIEGE.far || !humans.length) return c;
    spare ??= c;
  }
  return spare;
}

function raise(w: World, g: Siege, hooks: SiegeHooks): void {
  const at = grave(w, g, hooks);
  if (!at) return;
  const kind = g.queue.shift()!, hp = Math.round(zombieHp(kind, 1, 0) * (1 + SIEGE.tougher * (g.wave - 1)));
  if (!circleFree(w.map, at.x, at.y, ZOMBIE_RADIUS)) return;
  w.zombies.push({
    id: w.nextZombieId++, ...at, hp, maxHp: hp, heat: 1, targetId: null, biteAt: 0, wander: w.rand() * Math.PI * 2, noiseX: 0, noiseY: 0, noiseUntil: 0, kind,
  });
}

/** Who comes in wave `n` against this many humans. */
export function waveOf(n: number, humans: number, rand: () => number): ZombieKind[] {
  const size = Math.round((SIEGE.size + SIEGE.grow * (n - 1)) * (0.4 + 0.6 * Math.min(1, humans / SIEGE.seats)));
  const kinds = (Object.keys(MIX) as ZombieKind[]).filter(k => MIX[k]!.from <= n), all = kinds.reduce((s, k) => s + MIX[k]!.weight, 0);
  const out: ZombieKind[] = [];
  while (out.length < size) {
    let x = rand() * all;
    out.push(kinds.find(k => (x -= MIX[k]!.weight) < 0) ?? 'walker');
  }
  for (const s of SPECIAL) if (n >= s.from) for (let k = 0; k <= (n - s.from) / s.every; k++) out.splice(Math.floor(rand() * out.length), 0, s.kind);
  return out;
}

// ── Soldiers ───────────────────────────────────────────────────────────────

/** The crossings inside the fence: the round starts at one of them, all together. */
const CROSSINGS = [[49.5, 73.5], [61.5, 73.5], [49.5, 85.5], [61.5, 85.5]] as const;

/** A soldier comes into the round: beside the others, with a torch on the rifle. */
export function siegeKit(w: World, s: Soldier): void {
  const at = w.siege!.camp ??= (([x, y]) => ({ x: x * TILE, y: y * TILE, until: 0 }))(CROSSINGS[Math.floor(w.rand() * CROSSINGS.length)]);
  for (let k = 0; k < 60; k++) {
    const a = w.rand() * Math.PI * 2, r = (1 + w.rand() * 4) * TILE, x = at.x + Math.cos(a) * r, y = at.y + Math.sin(a) * r;
    if (circleFree(w.map, x, y, SOLDIER_RADIUS) && clearWalk(w.map, at.x, at.y, x, y)) { s.x = x; s.y = y; break; }
  }
  s.inSafe = false;
  s.shieldUntil = 0;
  gunRecord(w.armory, s.guns[0].serial)?.attachments.push({ id: 'torch', dmgPct: 0 });
  topUp(w, s);
}

/** Rounds for both guns up to SIEGE.magazines each. */
function topUp(w: World, s: Soldier): void {
  if (s.bot) return;
  for (const g of s.guns) {
    const id = ammoFor(g.id);
    let have = 0;
    for (const p of s.inv.bag) { const it = s.inv.items.get(p.uid)!; if (it.id === id) have += it.qty; }
    const short = WEAPONS[g.id].magazine * SIEGE.magazines - have;
    if (short > 0) addToBag(s.inv, sizer(w), id, short);
  }
  s.invRev = (s.invRev ?? 0) + 1;
}

/** A player takes a bot's place, on the side it is on: a human's while there is one. Null when every place is taken. */
export function takeSeat(w: World, enter: () => Soldier): Soldier | null {
  const bots = [...w.soldiers.values()].filter(s => s.bot), bot = bots.find(isHuman) ?? bots.find(b => b.risen) ?? bots[0];
  if (!bot && w.soldiers.size >= SIEGE.seats) return null;
  const s = enter();
  if (!bot) return s;
  s.x = bot.x; s.y = bot.y; s.aim = bot.aim;
  w.soldiers.delete(bot.id);
  if (!isHuman(bot)) { w.siege!.turned.set(s.id, w.siege!.turned.get(bot.id) ?? w.time); rise(w, s, 'siege', 'risen', true); }
  return s;
}

/** The first one to turn, or a human who died: they climb straight up again, for good. */
export function siegeTurn(w: World, s: Soldier): void {
  const g = w.siege!;
  g.turned.set(s.id, w.time);
  tell(w, 'turned', s, humansOf(w).length);
}

/** One of the dead was shot: out of another hole after a moment. */
export function siegeAgain(w: World, s: Soldier, hooks: SiegeHooks): void {
  const at = grave(w, w.siege!, hooks);
  if (!at) { s.respawnAt = w.time + 0.5; return; }
  s.x = at.x; s.y = at.y;
  rise(w, s, 'siege', 'risen', true);
}

export function siegeOp(w: World, s: Soldier, op: SiegeOp): boolean {
  const g = w.siege;
  if (!g) return false;
  if (op.do === 'again') {
    // Alone among bots nobody else is still reading.
    if (g.phase !== 'over' || [...w.soldiers.values()].some(o => !o.bot && o !== s)) return false;
    g.until = w.time;
    return true;
  }
  if (g.phase !== 'ready') return false;
  if (op.on) g.eager.add(s.id); else g.eager.delete(s.id);
  return true;
}

function tell(w: World, what: SiegeNews, s: Soldier | null, n: number, win?: SiegeSide): void {
  w.events.push({ type: 'siege', what, n, ...(s ? { who: s.id, name: s.name } : {}), ...(win ? { win } : {}) });
  record(w.ledger, { t: w.time, kind: 'siege', actor: s?.id ?? 'world', name: win ? `${what}:${win}` : what, n, x: s?.x ?? 0, y: s?.y ?? 0 });
}

/** The first ones: whoever asked for it, then bots (a player who did not ask starts human), then anyone. */
function firstOnes(w: World): Soldier[] {
  const all = [...w.soldiers.values()].map(s => ({ s, k: (w.siege!.eager.has(s.id) ? 0 : s.bot ? 1 : 2) + w.rand() * 0.9 })).sort((a, b) => a.k - b.k);
  return all.slice(0, all.length > SIEGE.oneUpTo ? 2 : 1).map(q => q.s);
}

// ── The round ──────────────────────────────────────────────────────────────

/** Once per step, after everybody moved. */
export function siegeTick(w: World, dt: number, hooks: SiegeHooks): void {
  const g = w.siege!;
  if (g.phase === 'over') { if (w.time >= g.until) anew(w, g, hooks); return; }
  if (w.time >= g.fieldAt) { g.fieldAt = w.time + 0.4; spread(w, g); }
  g.secret ??= hide(w);
  secretTick(w, () => grave(w, g, hooks));
  for (const s of w.soldiers.values()) if (isHuman(s) && s.hp < SOLDIER_HP && w.time - (s.hurtAt ?? 0) > SIEGE.restS) s.hp = Math.min(SOLDIER_HP, s.hp + SIEGE.healPerS * dt);
  if (g.phase === 'ready') {
    if (w.time < g.until || w.soldiers.size < 2) return;
    g.phase = 'night';
    g.dusk = w.time;
    g.until = w.time + NIGHT_S;
    g.waveAt = w.time + SIEGE.waveS / 2; // the first ones have the streets to themselves
    for (const s of firstOnes(w)) {
      g.turned.set(s.id, w.time);
      rise(w, s, 'siege', 'risen');
      s.hp = SIEGE.firstHp;
      // Not in the middle of the crowd they stood in.
      const at = grave(w, g, hooks);
      if (at) { s.x = at.x; s.y = at.y; }
      tell(w, 'first', s, humansOf(w).length);
    }
    return;
  }
  const humans = humansOf(w);
  if (!humans.length || w.time >= g.until) { finish(w, g, humans.length ? 'humans' : 'dead'); return; }
  if (w.time >= g.waveAt && g.until - w.time > 15) {
    g.waveAt = w.time + SIEGE.waveS;
    g.wave++;
    g.queue.push(...waveOf(g.wave, humans.length, w.rand));
    for (const s of humans) topUp(w, s);
    tell(w, 'wave', null, g.wave);
    secretHint(w, g.wave);
  }
  if (g.queue.length && w.time >= g.raiseAt && w.zombies.length < SIEGE.crowd) { g.raiseAt = w.time + SIEGE.trickleS; raise(w, g, hooks); }
  if (humans.length > 1) { g.last = null; return; }
  const [s] = humans;
  if (g.last?.id !== s.id) { g.last = { id: s.id, at: [s.x, s.y], pingAt: w.time + SIEGE.pingS }; tell(w, 'last', s, 1); }
  else if (w.time >= g.last.pingAt) { g.last.at = [s.x, s.y]; g.last.pingAt = w.time + SIEGE.pingS; }
}

function finish(w: World, g: Siege, win: SiegeSide): void {
  g.phase = 'over';
  g.until = w.time + SIEGE.overS;
  g.win = win;
  g.board = [...w.soldiers.values()].map((s): SiegeRow => {
    const st = statsOf(w.ledger, s.id);
    const [z, r] = g.before.get(s.id) ?? [0, 0];
    return [s.id, s.name, Math.max(0, Math.round((g.turned.get(s.id) ?? w.time) - g.dusk)), st.zombieKills - z, st.risenKills - r];
  }).sort((a, b) => b[2] - a[2] || b[3] + b[4] * 5 - a[3] - a[4] * 5);
  tell(w, 'over', null, humansOf(w).length, win);
}

/** The next night: everybody human again with the start kit, the places of those who left filled by bots, the city as it was. */
function anew(w: World, old: Siege, hooks: SiegeHooks): void {
  let start = siegeStart(w.time);
  for (let d = 1; start <= w.time; d++) start = siegeStart(w.time + d * DAY_CYCLE_S);
  w.time = start; // nothing that was running outlives the jump
  w.zombies.length = 0;
  w.arms.live = [];
  w.loot.piles = [];
  w.loot.crates.clear();
  w.loot.rev++;
  for (const [i, state] of old.doors) {
    const o = w.map.openings?.get(i);
    if (!o || openingState(o) === state) continue;
    applyOpeningState(o, state);
    w.events.push({ type: 'opening', i, s: state, why: 'damage' });
  }
  const g = w.siege = { ...createSiege(w.time, w.map), round: old.round + 1, doors: old.doors };
  w.armory.guns.clear(); // what was found last night is gone
  for (const s of w.soldiers.values()) {
    const st = statsOf(w.ledger, s.id);
    g.before.set(s.id, [st.zombieKills, st.risenKills]);
    hooks.fresh(w, s);
  }
  while (w.soldiers.size < SIEGE.seats) hooks.bot(w);
}

/** The round as `id` may know it. */
export function siegeView(w: World, id: string): SiegeView | null {
  const g = w.siege;
  if (!g) return null;
  if (g.told) return g.told;
  const humans = humansOf(w), me = w.soldiers.get(id), lone = g.last && w.soldiers.get(g.last.id);
  const near = me && g.phase === 'night' && !isHuman(me) ? humans.reduce<Soldier | null>((b, s) => (!b || far(s, me) < far(b, me) ? s : b), null) : null;
  const rough = (v: number) => (Math.floor(v / (3 * TILE)) + 0.5) * 3 * TILE;
  return {
    phase: g.phase, until: g.until, wave: g.wave, humans: humans.length, dead: w.soldiers.size - humans.length,
    ...(g.eager.has(id) ? { eager: true } : {}),
    ...(me && isHuman(me) ? { ash: Math.floor(g.ash.get(id) ?? 0) } : {}),
    ...(g.secret ? { anvil: [g.secret.anvil.x, g.secret.anvil.y] as [number, number], secret: secretView(w, me) } : {}),
    ...(near ? { scent: [rough(near.x), rough(near.y)] as [number, number] } : {}),
    ...(lone && g.phase === 'night' ? { last: { id: lone.id, name: lone.name, at: [Math.round(g.last!.at[0]), Math.round(g.last!.at[1])] as [number, number] } } : {}),
    ...(g.win ? { win: g.win, board: g.board } : {}),
  };
}

/** Where the bots hold out together: a player's side while there is one, else a corner of their own, moving on now and then. */
export function siegeCamp(w: World, s: Soldier): { x: number; y: number } {
  const g = w.siege!;
  const you = humansOf(w).filter(o => !o.bot).sort((a, b) => far(a, s) - far(b, s))[0];
  if (you) return you;
  if (!g.camp || w.time > g.camp.until) {
    if (g.phase === 'ready' && g.camp) return g.camp;
    const [x, y] = CROSSINGS[Math.floor(w.rand() * CROSSINGS.length)];
    g.camp = { x: x * TILE, y: y * TILE, until: w.time + 70 + w.rand() * 40 };
  }
  return g.camp;
}
