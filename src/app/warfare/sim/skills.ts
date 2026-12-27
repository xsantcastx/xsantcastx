/**
 * skills.ts — growing stronger: kills raise your level, every level gives one point, and a point takes the next skill on the
 * web (sim/skill-tree.ts). Death takes all of it, like a hardcore game (owner, 2026-12-24), but what you had made is
 * remembered: one press, and every new level puts its next skill back until it is whole again. In Haven skills can be taken
 * back and spent again, for nothing, so trying things out costs no one anything.
 *
 * A new level also closes your wounds a little and fills the gun in your hands, so it lands in the middle of the fight that
 * earned it. Players only: a bot's strength is its Heat (sim/bots.ts). Not in the Arena's pit: the odds there are for two
 * equal fighters. Pure TypeScript, no DOM; only types come from world.ts.
 */
import { type BuildId, BUILDS, isBuild } from './builds';
import { record } from './ledger';
import { MACHINES } from './machines';
import { SOLDIER_HP } from './rules';
import { FORM_IDS, HUB, SKILLS, type Stat, STATS } from './skill-tree';
import type { Soldier, World } from './world';
import type { UndeadKind } from './zombies';

/** Points a kill is worth: a soldier is six of the dead; the King and the Foreman are an evening's work. */
export const POINTS: Readonly<Record<UndeadKind, number>> & { soldier: number } = { walker: 1, runner: 1, bloater: 2, crawler: 1, brute: 6, howler: 3, risen: 2, king: 25, foreman: 25, lamplighter: 12, soldier: 6,
  android: MACHINES.android.worth, drone: MACHINES.drone.worth, sentinel: MACHINES.sentinel.worth, mender: MACHINES.mender.worth, colossus: MACHINES.colossus.worth };
/** The last level, and so 39 points for the 120 skills: about two roads of the six, so no two soldiers are alike. */
export const MAX_LEVEL = 40;
/**
 * Points to reach each level, from Level 1: 2, 4, 6, 9, 12… One life has to feel strong. A newcomer makes ten to
 * fifteen a minute (studio `gameplay newcomer`): the first skill in a quarter of a minute, the first big one within a minute
 * or so, two or three of them and Level 14 or so by the time they die. The last level is a life of some twenty-five minutes.
 */
export const LEVELS: readonly number[] = Array.from({ length: MAX_LEVEL }, (_, k) => { let n = 0; for (let i = 0; i < k; i++) n += 2 + Math.floor(i / 3); return n; });
/** A new level gives this much health back: half of what it was when levels came half as often. */
export const LEVEL_HEAL = 20;
/** Skills that make a life's work worth remembering over the one before it: a first big one and a step. Dying again at once forgets nothing. */
export const WORTH = 5;
/** A burst (skill `burst`): this much to the dead within reach (tiles), and those burst no further. */
export const BURST = { damage: 40, reach: 2.2 } as const;

/** What was earned and what was made of it, oldest skill first. The list is never changed in place: a new one takes over. */
export interface SkillBook {
  xp: number;
  got: readonly string[];
  /** The ready-made build that spends your points for you (sim/builds.ts), until you choose one yourself. */
  build?: BuildId;
  /** What you had made when you died: its skills in the order you took them, and its build if it was a ready-made one. */
  last?: { got: readonly string[]; build?: BuildId };
  /** You are building that again: your points go where they went, and when it is whole, on from there. */
  again?: true;
}
const memory = (b: SkillBook | undefined): Pick<SkillBook, 'last'> => (b?.last ? { last: b.last } : {});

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
  if (s.bot || !s.alive || s.risen || s.pit || w.battle) return false; // a zone battle has a price list of its own (sim/battle.ts)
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

/** Experience made elsewhere, with a lent kit (sim/raid.ts), onto their own book: no wounds closed, no drum, but a build spends it at once. */
export function credit(w: World, s: Soldier, points: number): void {
  s.skills = { ...s.skills, xp: (s.skills?.xp ?? 0) + points, got: s.skills?.got ?? [] };
  spend(w, s);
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
  s.skills = { xp: s.skills.xp, got: s.skills.got, ...memory(s.skills) }; // chosen by hand: the build is yours now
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
/** Of the old build, the first skill you lack that hangs on what you have; null when it is whole again. */
const nextOld = (b: SkillBook, got: readonly string[]): string | null =>
  b.last?.got.find(g => !got.includes(g) && SKILLS.get(g)!.links.some(l => l === HUB || got.includes(l))) ?? null;
/** Where the next point goes by itself: along the old build, then on with its ready-made one. Null: that is for you to say. */
const nextFor = (b: SkillBook, got: readonly string[]): string | null => (b.again ? nextOld(b, got) : null) ?? (b.build ? nextOf(b.build, got) : null);
/** Everything the points will have taken by themselves at the last level. */
export function planFor(b: SkillBook): string[] {
  const all = [...b.got];
  while (all.length < MAX_LEVEL - 1) { const id = nextFor(b, all); if (!id) break; all.push(id); }
  return all;
}
export const planOf = (build: BuildId, got: readonly string[]): string[] => planFor({ xp: 0, got, build });
/** With a build, ready-made or your old one, points never wait. */
function spend(w: World, s: Soldier): void {
  const b = s.skills, way: string[] = [];
  if (!b?.build && !b?.again) return;
  for (let left = pointsLeft(s); left > 0; left--) { const id = nextFor(b, [...b.got, ...way]); if (!id) break; way.push(id); }
  if (way.length) add(w, s, way);
  if (b.again && !nextOld(b, s.skills!.got)) { const { again: _, ...on } = s.skills!; s.skills = on; }
}
/** Play this build from now on. In a safe zone the points already spent move over too; outside only the ones to come. */
export function follow(w: World, s: Soldier, build: BuildId): boolean {
  if (s.bot || !s.alive || s.risen || s.pit || (s.skills?.build === build && !s.skills.again && !s.inSafe)) return false;
  s.skills = { xp: s.skills?.xp ?? 0, got: s.inSafe ? [] : s.skills?.got ?? [], build, ...memory(s.skills) };
  record(w.ledger, { t: w.time, kind: 'build', actor: s.id, name: build, x: s.x, y: s.y });
  spend(w, s);
  return true;
}

/** Build what you had when you died again, from here on; where the points already spent go is as with any build. */
export function rebuild(w: World, s: Soldier): boolean {
  const last = s.skills?.last;
  if (!last || s.skills!.again || s.bot || !s.alive || s.risen || s.pit) return false;
  s.skills = { xp: s.skills!.xp, got: s.inSafe ? [] : s.skills!.got, ...(last.build ? { build: last.build } : {}), last, again: true };
  record(w.ledger, { t: w.time, kind: 'build', actor: s.id, name: 'again', x: s.x, y: s.y });
  spend(w, s);
  return true;
}

/** What death leaves: nothing, and the memory of what you had made. Whoever dies halfway through building it again keeps the whole of it. */
export function wiped(b: SkillBook | undefined): SkillBook | undefined {
  if (!b) return undefined;
  const got = [...b.got];
  for (let id = b.again ? nextOld(b, got) : null; id; id = nextOld(b, got)) got.push(id);
  const made = got.length >= WORTH || !b.last ? { got, ...(b.build ? { build: b.build } : {}) } : b.last;
  return made.got.length || made.build ? { xp: 0, got: [], last: made } : undefined;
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
  s.skills = { xp: s.skills.xp, got: id === null ? [] : s.skills.got.filter(g => g !== id), ...memory(s.skills) };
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
  const list = (v: unknown, most: number): string[] => (Array.isArray(v) ? rooted([...new Set(v.slice(0, SKILLS.size).filter(g => typeof g === 'string'))], most) : []);
  const xp = num(b?.xp) || num(was?.points), build = isBuild(b?.build) ? { build: b.build } : {}, made = b?.last as { got?: unknown; build?: unknown } | null | undefined;
  const last = { got: list(made?.got, MAX_LEVEL - 1), ...(isBuild(made?.build) ? { build: made.build } : {}) }, had = last.got.length > 0 || !!last.build;
  if (!xp && !build.build && !had) return undefined;
  return { xp, got: Array.isArray(b?.got) ? list(b.got, levelAt(xp) - 1) : num(b?.xp) ? [] : inherit(was?.perks, levelAt(xp) - 1), ...build, ...(had ? { last } : {}), ...(had && b?.again === true ? { again: true as const } : {}) };
}

/** The nearest big skill on each road, the three nearest roads first: what a quick choice in the middle of a fight is between. None that gives `not`: in Zombies vs Humans no bite infects anybody. */
export function offers(got: readonly string[], most = 3, not?: Stat): string[] {
  const near = new Map<string, { id: string; far: number }>();
  for (const n of SKILLS.values()) {
    if (n.kind !== 'big' || got.includes(n.id) || (not && n.fx[not])) continue;
    const far = wayTo(got, n.id).length, was = near.get(n.road!);
    if (!was || far < was.far) near.set(n.road!, { id: n.id, far });
  }
  const out = [...near.values()].sort((a, b) => a.far - b.far).slice(0, most).map(o => o.id);
  // Whoever is no creature yet is always offered one, another at every level; not in Zombies vs Humans, which has none.
  if (!not && !got.some(id => SKILLS.get(id)?.kind === 'form')) out.splice(most - 1, 1, `${FORM_IDS[got.length % FORM_IDS.length]}.form`);
  return out;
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
