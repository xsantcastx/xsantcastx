/**
 * skills.ts — growing stronger: kills raise your level, every level gives one point, and a point takes the next skill on the
 * web (sim/skill-tree.ts). Levels and skills are yours for good; in Haven they can be taken back and spent again, for nothing,
 * so trying things out costs no one anything.
 *
 * A new level also closes your wounds a little and fills the gun in your hands, so it lands in the middle of the fight that
 * earned it. Players only: a bot's strength is its Heat (sim/bots.ts). Not in the Arena's pit: the odds there are for two
 * equal fighters. Pure TypeScript, no DOM; only types come from world.ts.
 */
import { type BuildId, BUILDS, isBuild } from './builds';
import { record } from './ledger';
import { SOLDIER_HP } from './rules';
import { HUB, SKILLS, type Stat, STATS } from './skill-tree';
import type { Soldier, World } from './world';
import type { UndeadKind } from './zombies';

/** Death leaves your level and skills alone. False: every life starts from nothing. */
export const KEEP_ON_DEATH: boolean = true;

/** Points a kill is worth: a soldier is six of the dead; the King and the Foreman are an evening's work. */
export const POINTS: Readonly<Record<UndeadKind, number>> & { soldier: number } = { walker: 1, runner: 1, bloater: 2, risen: 2, king: 25, foreman: 25, soldier: 6 };
/** The last level, and so 39 points for the 120 skills: about two roads of the six, so no two soldiers are alike. */
export const MAX_LEVEL = 40;
/**
 * Points to reach each level, from Level 1: 4, 11, 20, 33, 49… A newcomer makes about eight a minute (studio `gameplay
 * newcomer`): the first skill in half a minute, the first big one in about four, Level 10 in twenty, the last after some
 * seven hours of steady killing, and two or three times that as people really play.
 */
export const LEVELS: readonly number[] = Array.from({ length: MAX_LEVEL }, (_, k) => Math.round(3 * k + k ** 2.2));
/** A new level gives this much health back. */
export const LEVEL_HEAL = 40;
/** A burst (skill `burst`): this much to the dead within reach (tiles), and those burst no further. */
export const BURST = { damage: 40, reach: 2.2 } as const;

/** What was earned and what was made of it, oldest skill first. The list is never changed in place: a new one takes over. */
export interface SkillBook { xp: number; got: readonly string[]; /** The ready-made build that spends your points for you (sim/builds.ts), until you choose one yourself. */ build?: BuildId }

export const levelAt = (xp: number): number => { let n = 0; while (n < MAX_LEVEL && xp >= LEVELS[n]) n++; return n; };
export const levelOf = (s: Soldier): number => levelAt(s.skills?.xp ?? 0);
/** How far to the next level, 0 to 1; 1 at the top. */
export function toNext(s: Soldier): number {
  const n = levelOf(s), from = LEVELS[n - 1], to = LEVELS[n];
  return to === undefined ? 1 : ((s.skills?.xp ?? 0) - from) / (to - from);
}
/** Points not spent yet. */
export const pointsLeft = (s: Soldier): number => levelOf(s) - 1 - (s.skills?.got.length ?? 0);

// ── What it all adds up to ─────────────────────────────────────────────────

export type Sums = Readonly<Record<Stat, number>>;
const NONE: Sums = Object.freeze(Object.fromEntries(STATS.map(k => [k, 0])) as Record<Stat, number>);
const summed = new WeakMap<readonly string[], Sums>();
export function sumOf(got: readonly string[]): Sums {
  let sums = summed.get(got);
  if (!sums) {
    const add: Record<Stat, number> = { ...NONE };
    for (const id of got) { const fx = SKILLS.get(id)?.fx; for (const k in fx) add[k as Stat] += fx[k as Stat]!; }
    summed.set(got, sums = add);
  }
  return sums;
}
/** Everything a soldier's skills give right now. */
export const skillsOf = (s: Soldier): Sums => (s.pit || !s.skills?.got.length ? NONE : sumOf(s.skills.got));
/** Times this for so many per cent more, or less. */
export const more = (pct: number): number => 1 + pct / 100;
export const less = (pct: number): number => 1 - pct / 100;

// ── Earning, spending, taking back ─────────────────────────────────────────

/** `s` killed something worth `points`. True when it was a new level. */
export function grow(w: World, s: Soldier, points: number): boolean {
  if (s.bot || !s.alive || s.risen || s.pit) return false;
  const was = levelOf(s);
  s.skills = { ...s.skills, xp: (s.skills?.xp ?? 0) + points, got: s.skills?.got ?? [] };
  const level = levelOf(s);
  if (level === was) return false;
  s.hp = Math.min(SOLDIER_HP, s.hp + LEVEL_HEAL);
  w.events.push({ type: 'rank', who: s.id, n: level, x: s.x, y: s.y });
  record(w.ledger, { t: w.time, kind: 'rank', actor: s.id, n: level, x: s.x, y: s.y });
  spend(w, s);
  return true;
}

/** The shortest way from what you have to skill `id`, that one last; empty when you have it or there is no such skill. */
export function wayTo(got: readonly string[], id: string): string[] {
  const from = new Map<string, string>(), have = new Set([HUB, ...got]), q = [...have];
  if (have.has(id) || !SKILLS.has(id)) return [];
  for (const at of q) {
    for (const next of SKILLS.get(at)?.links ?? []) {
      if (have.has(next) || from.has(next)) continue;
      from.set(next, at);
      if (next !== id) { q.push(next); continue; }
      const way = [id];
      for (let p = at; !have.has(p); p = from.get(p)!) way.unshift(p);
      return way;
    }
  }
  return [];
}

/** Take a skill and every step on the shortest way to it, if there are points for all of them. */
export function learn(w: World, s: Soldier, id: string): boolean {
  if (!s.skills || !s.alive || s.risen || s.pit) return false;
  const way = wayTo(s.skills.got, id);
  if (!way.length || way.length > pointsLeft(s)) return false;
  add(w, s, way);
  s.skills = { xp: s.skills.xp, got: s.skills.got }; // chosen by hand: the build is yours now
  return true;
}
function add(w: World, s: Soldier, way: readonly string[]): void {
  s.skills = { ...s.skills!, got: [...s.skills!.got, ...way] };
  for (const name of way) record(w.ledger, { t: w.time, kind: 'perk', actor: s.id, name, n: s.skills.got.length, x: s.x, y: s.y });
}

/** What a build takes next: a step towards the first of its skills you lack. */
export function nextOf(build: BuildId, got: readonly string[]): string | null {
  const goal = BUILDS[build].goals.find(g => !got.includes(g));
  return goal ? wayTo(got, goal)[0] : suggest(got);
}
/** Everything a build will have taken at the last level, on top of `got`. */
export function planOf(build: BuildId, got: readonly string[]): string[] {
  const all = [...got];
  while (all.length < MAX_LEVEL - 1) { const id = nextOf(build, all); if (!id) break; all.push(id); }
  return all;
}
/** With a build, points never wait. */
function spend(w: World, s: Soldier): void {
  const build = s.skills?.build, way: string[] = [];
  if (!build) return;
  for (let left = pointsLeft(s); left > 0; left--) { const id = nextOf(build, [...s.skills!.got, ...way]); if (!id) break; way.push(id); }
  if (way.length) add(w, s, way);
}
/** Play this build from now on. In a safe zone the points already spent move over too; outside only the ones to come. */
export function follow(w: World, s: Soldier, build: BuildId): boolean {
  if (s.bot || !s.alive || s.risen || s.pit || (s.skills?.build === build && !s.inSafe)) return false;
  s.skills = { xp: s.skills?.xp ?? 0, got: s.inSafe ? [] : s.skills?.got ?? [], build };
  record(w.ledger, { t: w.time, kind: 'build', actor: s.id, name: build, x: s.x, y: s.y });
  spend(w, s);
  return true;
}

/** Those of `got` that hang together with Haven, as many as there are points for. */
function rooted(got: readonly string[], most: number): string[] {
  const left = new Set(got.filter(id => id !== HUB && SKILLS.has(id))), out: string[] = [];
  for (let found = true; found && out.length < most;) {
    found = false;
    for (const id of left) {
      if (out.length >= most) break;
      if (!SKILLS.get(id)!.links.some(l => l === HUB || out.includes(l))) continue;
      out.push(id); left.delete(id); found = true;
    }
  }
  return out;
}
/** Can this one be taken back without cutting others off? */
export const isLoose = (got: readonly string[], id: string): boolean => got.includes(id) && rooted(got.filter(g => g !== id), Infinity).length === got.length - 1;

/** In a safe zone: take back one skill nothing else hangs on, or all of them (`id` null). The points are free again. */
export function unlearn(w: World, s: Soldier, id: string | null): boolean {
  if (!s.skills?.got.length || !s.alive || s.risen || s.pit || !s.inSafe) return false;
  if (id !== null && !isLoose(s.skills.got, id)) return false;
  s.skills = { xp: s.skills.xp, got: id === null ? [] : s.skills.got.filter(g => g !== id) };
  record(w.ledger, { t: w.time, kind: 'unlearn', actor: s.id, name: id ?? 'all', n: s.skills.got.length, x: s.x, y: s.y });
  return true;
}

/** The powers somebody had under the one-life ranks (before 2026-12-24), with the way to each, first chosen first, as far as the points go. */
function inherit(perks: unknown, most: number): string[] {
  const got: string[] = [];
  for (const p of Array.isArray(perks) ? perks.slice(0, 12) : []) {
    const id = [...SKILLS.values()].find(n => n.kind === 'big' && n.name === p)?.id, way = id ? wayTo(got, id) : [];
    if (got.length + way.length <= most) got.push(...way);
  }
  return got;
}

/** From a save or the wire (untrusted), or undefined when there is none. The old one-life ranks count: their points and their powers. */
export function readSkills(raw: unknown, old?: unknown): SkillBook | undefined {
  const b = raw as Partial<SkillBook> | null | undefined, was = old as { points?: unknown; perks?: unknown } | null | undefined;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(1e9, Math.floor(v)) : 0);
  const xp = num(b?.xp) || num(was?.points), build = isBuild(b?.build) ? { build: b.build } : {};
  if (!xp && !build.build) return undefined;
  return { ...build, xp, got: Array.isArray(b?.got) ? rooted([...new Set(b.got.filter(g => typeof g === 'string'))], levelAt(xp) - 1) : num(b?.xp) ? [] : inherit(was?.perks, levelAt(xp) - 1) };
}

/** The nearest big skill on each road, the three nearest roads first: what a quick choice in the middle of a fight is between. */
export function offers(got: readonly string[], most = 3): string[] {
  const near = new Map<string, { id: string; far: number }>();
  for (const n of SKILLS.values()) {
    if (n.kind !== 'big' || got.includes(n.id)) continue;
    const far = wayTo(got, n.id).length, was = near.get(n.road!);
    if (!was || far < was.far) near.set(n.road!, { id: n.id, far });
  }
  return [...near.values()].sort((a, b) => a.far - b.far).slice(0, most).map(o => o.id);
}

/** Where the next point does a beginner most good: one step towards the nearest big skill, on the road they are already on. */
export function suggest(got: readonly string[]): string | null {
  const taste = ['reaper', 'blood', 'iron', 'gun', 'eye', 'ghost'];
  let best: string | null = null, least = Infinity;
  for (const n of SKILLS.values()) {
    if (n.kind !== 'big' || got.includes(n.id)) continue;
    const way = wayTo(got, n.id), on = got.filter(g => g.startsWith(n.road!)).length;
    const score = way.length * 1000 - on * 10 + taste.indexOf(n.road!);
    if (score < least) { least = score; best = way[0]; }
  }
  return best ?? [...SKILLS.values()].find(n => n.kind === 'small' && wayTo(got, n.id).length === 1)?.id ?? null;
}
