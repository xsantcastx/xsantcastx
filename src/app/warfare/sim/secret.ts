/**
 * secret.ts — what a night of Zombies vs Humans hides (sim/siege.ts): the Lamplighter, and two small things more.
 *
 * The story: the night the wall closed, the man who tended the district's lamps put three of them out so that nobody
 * outside would see what was done in here. Light them again and the Anvil wakes; feed it the dead and he comes to put it
 * out; lay him to rest and his fire is yours. All the living do it together, and each step says the next one out loud:
 * the famous quests of wave shooters were finished by two players in a hundred until their makers did the same. Only
 * the lanterns have to be found.
 *
 * The rest is small and optional: three tin drummers to shoot, who play the march of the company that built the wall,
 * and an old drinks machine that gives something up if you hit it often enough.
 *
 * Everything lies somewhere else each night. Pure TypeScript, no DOM.
 */
import { anvilSpot, forge, payAsh, TOP } from './anvil';
import { record } from './ledger';
import { materialise, spill } from './loot';
import { circleFree } from './map';
import { centreOf, floorKind, tileOf } from './nav';
import { SOLDIER_HP, TILE, ZOMBIE_RADIUS } from './rules';
import { humansOf, SIEGE } from './siege';
import type { Soldier, World, Zombie } from './world';
import { kindOf, ZOMBIE_TYPES } from './zombies';

export const SECRET = {
  lanterns: 3, drummers: 3,
  /** Close enough to light a lantern (px). */
  reach: 1.6 * TILE,
  /** The dead who fall this near the Anvil feed it; so many for each human alive when it wakes, within bounds. */
  feedReach: 8 * TILE, feedEach: 2, feedLeast: 8, feedMost: 20,
  /** The Lamplighter comes this long after the Anvil has had enough. His health on top of ZOMBIE_TYPES, for each human alive. */
  comesS: 4, hpEach: 180,
  /** When he falls every one of the walking dead burns, and none climb out for this long. */
  quietS: 45,
  /** Shots the machine takes before it gives in, and what three drummers pay whoever finds the last. */
  knocks: 6, march: 200,
  /** What you are told about lies within this (px). */
  known: 15 * TILE,
  /** The wave that brings the only hint. */
  hintWave: 2,
} as const;

/** 0 the lanterns, 1 the Anvil is hungry, 2 the Lamplighter walks, 3 he is at rest. */
export type SecretStage = 0 | 1 | 2 | 3;
interface Spot { x: number; y: number }
export interface Secret {
  anvil: Spot;
  lanterns: (Spot & { lit: boolean })[];
  drummers: (Spot & { hit: boolean })[];
  machine: Spot & { knocks: number };
  stage: SecretStage;
  fed: number;
  need: number;
  comesAt: number;
  /** The Lamplighter's zombie id. */
  boss: number | null;
}
export type SecretNews = 'forged' | 'hint' | 'lantern' | 'awake' | 'soul' | 'called' | 'came' | 'laid' | 'drummer' | 'march' | 'knock' | 'gave';
/** News everybody in the district hears; the rest is for whoever is near enough to see it. */
export const LOUD: ReadonlySet<SecretNews> = new Set<SecretNews>(['hint', 'lantern', 'awake', 'called', 'came', 'laid', 'march']);

/** What a player may know: how far it has come, and what lies about them ([kind, x, y, 1 = lit, hit or empty]). */
export type SecretThing = ['lantern' | 'drummer' | 'machine', number, number, 0 | 1];
export interface SecretView { stage: SecretStage; lit: number; fed: number; need: number; boss?: [number, number]; near: SecretThing[] }

const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);
/** The middle of the district. A function: sim/siege.ts imports this file back. */
const middle = () => ({ x: ((SIEGE.x0 + SIEGE.x1) / 2 + 0.5) * TILE, y: ((SIEGE.y0 + SIEGE.y1) / 2 + 0.5) * TILE });

/** Where everything is tonight. Nothing stands in a doorway, and the small things stand against a wall, out of the way. */
export function hide(w: World): Secret {
  const mid = middle(), anvil = anvilSpot(w, mid, 4, 13) ?? mid, taken: Spot[] = [anvil];
  const nook = (apart: number, ok: (s: Spot) => boolean = () => true): Spot => {
    let spare: Spot = { ...anvil };
    for (let k = 0; k < 600; k++) {
      const i = tileOf(w.map, (SIEGE.x0 + 1 + w.rand() * (SIEGE.x1 - SIEGE.x0 - 1)) * TILE, (SIEGE.y0 + 1 + w.rand() * (SIEGE.y1 - SIEGE.y0 - 1)) * TILE), n = w.map.size;
      // Reached on foot from the street (sim/siege.ts field), beside something solid, and not where people have to pass.
      if (floorKind(w.map, i) !== 1 || w.map.houseOf?.[i] || w.siege!.field[i] === Infinity) continue;
      const solid = [1, -1, n, -n].filter(d => floorKind(w.map, i + d) === 0).length;
      if (solid !== 1 || [1, -1, n, -n].some(d => floorKind(w.map, i + d) === 2)) continue;
      // The camera looks from +x +y: behind a wall on that side nobody would ever see it.
      if ([1, n, n + 1].some(d => floorKind(w.map, i + d) === 0)) continue;
      const c = centreOf(w.map, i);
      if (!ok(c)) continue;
      spare = c;
      if (taken.some(t => far(t, c) < apart * TILE)) continue;
      break;
    }
    taken.push(spare);
    return spare;
  };
  // A lantern in each of three quarters of the district, so finding them takes a walk.
  const quarters = [0, 1, 2, 3].sort(() => w.rand() - 0.5).slice(0, SECRET.lanterns);
  const inQuarter = (q: number) => (s: Spot) => (s.x > mid.x) === !!(q & 1) && (s.y > mid.y) === !!(q & 2);
  return {
    anvil, stage: 0, fed: 0, need: 0, comesAt: 0, boss: null,
    lanterns: quarters.map(q => ({ ...nook(10, inQuarter(q)), lit: false })),
    drummers: Array.from({ length: SECRET.drummers }, () => ({ ...nook(8), hit: false })),
    machine: { ...nook(6), knocks: 0 },
  };
}

function tell(w: World, what: SecretNews, at: Spot, n = 0, s?: Soldier): void {
  w.events.push({ type: 'secret', what, n, x: at.x, y: at.y, ...(s ? { who: s.id, name: s.name } : {}) });
  if (LOUD.has(what) || what === 'gave') record(w.ledger, { t: w.time, kind: 'secret', actor: s?.id ?? 'world', name: what, n, x: at.x, y: at.y });
}

const playing = (w: World): Secret | null => (w.siege?.phase !== 'over' && w.siege?.secret) || null;

/** The dark lantern in reach, as this world knows them. */
export function lanternHere(w: World, s: Soldier): Spot | null {
  if (!w.siege || w.siege.phase === 'over' || !s.alive || s.risen) return null;
  const dark: Spot[] = w.siege.told
    ? (w.siege.told.secret?.near ?? []).filter(t => t[0] === 'lantern' && !t[3]).map(t => ({ x: t[1], y: t[2] }))
    : w.siege.secret?.lanterns.filter(l => !l.lit) ?? [];
  return dark.find(l => far(l, s) < SECRET.reach) ?? null;
}

/** Use, beside a dark lantern. */
export function lightLantern(w: World, s: Soldier): boolean {
  const g = playing(w), at = lanternHere(w, s), l = at && g?.lanterns.find(q => q.x === at.x && q.y === at.y);
  if (!g || !l) return false;
  l.lit = true;
  const lit = g.lanterns.filter(q => q.lit).length;
  tell(w, 'lantern', l, lit, s);
  if (lit < SECRET.lanterns) return true;
  g.stage = 1;
  g.need = Math.max(SECRET.feedLeast, Math.min(SECRET.feedMost, humansOf(w).length * SECRET.feedEach));
  tell(w, 'awake', g.anvil, g.need, s);
  return true;
}

/** One of the dead fell: to the Anvil with it, if it is hungry; and if it was him, the whole district knows. */
export function secretFall(w: World, z: Zombie, by: Soldier | null): void {
  const g = playing(w);
  if (!g) return;
  if (g.stage === 1 && g.fed < g.need && by && !by.risen && far(z, g.anvil) < SECRET.feedReach) {
    g.fed++;
    tell(w, 'soul', z, g.fed);
    if (g.fed >= g.need) { g.comesAt = w.time + SECRET.comesS; tell(w, 'called', g.anvil); }
  }
  if (g.stage === 2 && z.id === g.boss) laid(w, g, z, by);
}

function laid(w: World, g: Secret, z: Zombie, by: Soldier | null): void {
  g.stage = 3;
  g.boss = null;
  const s = w.siege!;
  s.queue = [];
  s.waveAt = Math.max(s.waveAt, w.time + SECRET.quietS);
  w.zombies.length = 0;
  for (const h of humansOf(w)) { h.hp = SOLDIER_HP; forge(w, h, TOP); }
  tell(w, 'laid', z, humansOf(w).length, by ?? undefined);
}

/** A bullet's way: does it meet a drummer or the machine? */
export function secretShot(w: World, s: Soldier, x: number, y: number, dx: number, dy: number, dist: number): void {
  const g = playing(w);
  if (!g || s.bot || s.risen) return;
  const meets = (o: Spot, r: number) => { const k = (o.x - x) * dx + (o.y - y) * dy; return k > 0 && k < dist + r && Math.abs((o.x - x) * dy - (o.y - y) * dx) < r; };
  const d = g.drummers.find(q => !q.hit && meets(q, 0.35 * TILE));
  if (d) {
    d.hit = true;
    const n = g.drummers.filter(q => q.hit).length;
    tell(w, 'drummer', d, n, s);
    if (n === SECRET.drummers) { payAsh(w, s, SECRET.march); tell(w, 'march', d, SECRET.march, s); }
  }
  if (g.machine.knocks < SECRET.knocks && meets(g.machine, 0.5 * TILE)) {
    tell(w, 'knock', g.machine, ++g.machine.knocks, s);
    if (g.machine.knocks < SECRET.knocks) return;
    const out = w.rand() < 0.5 ? { id: 'medkit', qty: 1 } : { id: 'frag', qty: 3 };
    spill(w, g.machine.x, g.machine.y, materialise(w, [out], g.machine));
    tell(w, 'gave', g.machine, 0, s);
  }
}

/** Once per step of the night. */
export function secretTick(w: World, spot: () => Spot | null): void {
  const g = playing(w);
  if (!g || g.stage !== 1 || !g.comesAt || w.time < g.comesAt) return;
  // Up out of the street beside the Anvil he means to put out; anywhere at all if that is full.
  const at = anvilSpot(w, g.anvil, 3, 6) ?? spot();
  if (!at || !circleFree(w.map, at.x, at.y, ZOMBIE_RADIUS)) return;
  const hp = ZOMBIE_TYPES.lamplighter.hp + SECRET.hpEach * humansOf(w).length;
  g.boss = w.nextZombieId++;
  g.stage = 2;
  w.zombies.push({ id: g.boss, x: at.x, y: at.y, hp, maxHp: hp, heat: 1, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'lamplighter' });
  tell(w, 'came', at);
}

/** Wave `n` begins: the one hint there is. */
export function secretHint(w: World, n: number): void {
  const g = playing(w);
  if (g && n === SECRET.hintWave && !g.stage) tell(w, 'hint', g.anvil, g.lanterns.filter(l => l.lit).length);
}

export function secretView(w: World, me: Spot | undefined): SecretView | undefined {
  const g = w.siege?.secret;
  if (!g) return undefined;
  const boss = g.boss !== null && w.zombies.find(z => z.id === g.boss);
  const near = ([
    ...g.lanterns.map(l => ['lantern', l.x, l.y, l.lit ? 1 : 0]), ...g.drummers.map(d => ['drummer', d.x, d.y, d.hit ? 1 : 0]),
    ['machine', g.machine.x, g.machine.y, g.machine.knocks >= SECRET.knocks ? 1 : 0],
  ] as SecretThing[]).filter(t => me && far(me, { x: t[1], y: t[2] }) < SECRET.known);
  return { stage: g.stage, lit: g.lanterns.filter(l => l.lit).length, fed: g.fed, need: g.need, near, ...(boss ? { boss: [Math.round(boss.x / TILE) * TILE, Math.round(boss.y / TILE) * TILE] as [number, number] } : {}) };
}

export const isBoss = (z: Zombie): boolean => kindOf(z) === 'lamplighter';
