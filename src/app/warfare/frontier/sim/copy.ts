/**
 * copy.ts — a base as it is shared with other players: a few short strings, small enough for one database row and
 * strict enough that the database can check them itself (firestore.rules, `frontier-bases`).
 *
 * A stranger wrote every copy we read. `readCopy` therefore takes nothing on trust: a piece that is unknown, off the
 * plot or on top of another is left out, and an army never holds more than its heart allows.
 */
import {
  BALANCE, BUILDINGS, type BuildingKind, HALF, has, type Job, kindFor, MUTATION_MAX, type Mutations, MUTATIONS, type Side, SIDES, TILE, TITAN, type UnitKind, UNITS,
} from './kit';

export interface BaseCopy {
  side: Side;
  /** 'H' and the heart's level, then for each building its job, tile across, tile down (hex) and level. */
  b: string;
  /** One digit for each mutation, in the order of MUTATIONS. */
  m: string;
  /** How many small, big and giant units guard it, each in base 36. */
  u: string;
}
/** Buildings a copy holds besides the heart; what matters most in a fight goes first. */
export const COPY_BUILDINGS = 60;
export const COPY_B = /^H[1-3]([GRSBM][0-9a-f]{2}[1-3]){0,60}$/, COPY_M = /^[0-3]{12}$/, COPY_U = /^[0-9a-z]{3}$/;

const LETTER: Readonly<Record<Exclude<Job, 'heart'>, string>> = { gun: 'G', helper: 'R', small: 'S', big: 'B', mine: 'M' };
const JOBS = Object.keys(LETTER) as Exclude<Job, 'heart'>[];

export interface Piece { kind: BuildingKind; dx: number; dy: number; level: number }
/** What a copy says, checked: ready to be stood up on a plot. */
export interface Plan { side: Side; heart: number; pieces: Piece[]; mutations: Mutations; units: { kind: UnitKind; n: number }[] }

export const unitsOf = (side: Side): readonly [UnitKind, UnitKind, UnitKind] => [BUILDINGS[kindFor(side, 'small')].makes!, BUILDINGS[kindFor(side, 'big')].makes!, TITAN[side]];

/** Write a base down. Distances are from the middle of its plot. */
export function writeCopy(p: Plan): BaseCopy {
  const tile = (d: number, size: number) => Math.round((d + HALF) / TILE - size / 2).toString(16);
  const job = (x: Piece) => BUILDINGS[x.kind].job as Exclude<Job, 'heart'>;
  const pieces = [...p.pieces].sort((a, b) => JOBS.indexOf(job(a)) - JOBS.indexOf(job(b))).slice(0, COPY_BUILDINGS);
  return {
    side: p.side,
    b: `H${p.heart}` + pieces.map(x => { const s = BUILDINGS[x.kind].size; return LETTER[job(x)] + tile(x.dx, s) + tile(x.dy, s) + x.level; }).join(''),
    m: MUTATIONS.map(m => Math.min(MUTATION_MAX, has(p.mutations, m))).join(''),
    u: unitsOf(p.side).map(k => Math.min(35, p.units.find(u => u.kind === k)?.n ?? 0).toString(36)).join(''),
  };
}

/** Read a stranger's base, or null when it is not one. */
export function readCopy(raw: unknown): Plan | null {
  const c = raw as Partial<Record<keyof BaseCopy, unknown>> | null;
  if (!c || !SIDES.includes(c.side as Side) || typeof c.b !== 'string' || typeof c.m !== 'string' || typeof c.u !== 'string') return null;
  if (!COPY_B.test(c.b) || !COPY_M.test(c.m) || !COPY_U.test(c.u)) return null;
  const side = c.side as Side, heart = +c.b[1], pieces: Piece[] = [];
  const taken = [{ dx: 0, dy: 0, r: (BUILDINGS[kindFor(side, 'heart')].size * TILE) / 2 }];
  for (let i = 2; i < c.b.length; i += 4) {
    const kind = kindFor(side, JOBS.find(j => LETTER[j] === (c.b as string)[i])!), size = BUILDINGS[kind].size, r = (size * TILE) / 2;
    const at = (ch: string) => (parseInt(ch, 16) + size / 2) * TILE - HALF, dx = at(c.b[i + 1]), dy = at(c.b[i + 2]);
    if (Math.max(dx, dy) + r > HALF || taken.some(t => Math.abs(t.dx - dx) < t.r + r - 0.01 && Math.abs(t.dy - dy) < t.r + r - 0.01)) continue;
    taken.push({ dx, dy, r });
    pieces.push({ kind, dx, dy, level: +c.b[i + 3] });
  }
  const mutations: Mutations = {};
  MUTATIONS.forEach((m, i) => { const n = +(c.m as string)[i]; if (n) mutations[m] = n; });
  let room = BALANCE.army + (heart - 1) * BALANCE.armyPerLevel;
  // Giants first: they are what a player would miss.
  const units = unitsOf(side).map((kind, i) => ({ kind, want: parseInt((c.u as string)[i], 36) })).reverse()
    .map(({ kind, want }) => { const n = Math.min(want, Math.floor(room / UNITS[kind].room)); room -= n * UNITS[kind].room; return { kind, n }; }).filter(u => u.n);
  return { side, heart, pieces, mutations, units };
}

const strong = (level: number): number => 1 + (level - 1) * BALANCE.perLevel;
/** How hard a copy is, on the neighbours' scale of 1 (easy) to 6: what defends it, and what its powers add. */
export function levelOf(p: Plan): number {
  const guns = p.pieces.reduce((n, x) => { const j = BUILDINGS[x.kind].job; return n + (j === 'gun' ? 60 : j === 'helper' ? 30 : 0) * strong(x.level); }, 0);
  const bodies = p.units.reduce((n, u) => n + (u.n * UNITS[u.kind].cost) / UNITS[u.kind].batch, 0);
  const powers = Object.values(p.mutations).reduce((n, x) => n + x, 0);
  return Math.max(1, Math.min(6, Math.round((guns + bodies * (1 + 0.12 * powers) + 100 * (strong(p.heart) - 1)) / 190)));
}
