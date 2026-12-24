/**
 * zombies.ts — the dead of Ashfall: the three zombie types, the day/night clock, noise, the
 * "restless dead" rule against camping, and infection (die to a zombie, play one for a minute).
 *
 * Design doc (XsantcastX Warfare): "Zombies, bounties and growing during a life" (Walkers slow in
 * packs, Runners fast and weak, Bloaters explode and hurt everyone near), "Day and night" (a 40-minute
 * day, 30 of day and 10 of night, zombies 25% faster at night), "Noise draws zombies" (the louder the
 * gun, the wider the circle), "Restless dead" (standing still 45 s above Heat 1 draws the nearest
 * zombies) and "Infection" (die to a zombie and rise as one for 60 s: no guns, a bite, kills counted).
 *
 * Pure TypeScript with no DOM, like the rest of sim/, so it runs on the game server later. Only types
 * come from world.ts (no import cycle): world.ts calls in here and hands over what it needs.
 */
import { record } from './ledger';
import { circleFree } from './map';
import { skillsOf } from './skills';
import { HAVEN_RADIUS, heatAt, MAP_PX, SOLDIER_RADIUS, SOLDIER_SPEED, TILE, WALKER, wayOut, type WeaponId } from './rules';
import { BATTLE, battleGoal, boostOf, buildingInReach, wayTo } from './battle';
import { safeBase } from './battle-map';
import { clearWalk } from './nav';
import { SIEGE, siegeWay } from './siege';
import type { Soldier, World, Zombie } from './world';
import { MACHINES, type MachineKind } from './machines';

// ── Roster ─────────────────────────────────────────────────────────────────

export type ZombieKind = 'walker' | 'runner' | 'bloater' | 'crawler' | 'brute' | 'howler' | 'lamplighter' | 'king' | 'foreman' | MachineKind;
/** What can bite or kill you: a zombie type, or a soldier playing a zombie. */
export type UndeadKind = ZombieKind | 'risen';

export interface ZombieType {
  hp: number;
  /** Pixels a second when chasing (wandering is a bit under half of it). */
  speed: number;
  bite: number;
  biteEvery: number;
  /** Notices the closest soldier it can see inside this range. */
  sight: number;
  /** Multiplies how far it hears gunfire. */
  hearing: number;
}

/**
 * Walkers keep the numbers they shipped with in M0 (rules.ts WALKER). Runners trade health for
 * speed and hear further; Bloaters are slow sacks that soak bullets and burst when they die.
 */
export const ZOMBIE_TYPES: Readonly<Record<ZombieKind, ZombieType>> = {
  walker: { hp: WALKER.hp, speed: WALKER.speed, bite: WALKER.bite, biteEvery: WALKER.biteEvery, sight: WALKER.sight, hearing: 1 },
  runner: { hp: 35, speed: 118, bite: 8, biteEvery: 0.55, sight: 420, hearing: 1.2 },
  bloater: { hp: 150, speed: 40, bite: 16, biteEvery: 1.2, sight: 280, hearing: 0.8 },
  // Only in Zombies vs Humans (sim/siege.ts has what else they do): low and quick and holds your legs; a wall that walks;
  // and one that hangs back and screams the rest into a run.
  crawler: { hp: 28, speed: 104, bite: 7, biteEvery: 0.8, sight: 360, hearing: 1 },
  brute: { hp: 420, speed: 72, bite: 34, biteEvery: 1.5, sight: 420, hearing: 1 },
  howler: { hp: 80, speed: 92, bite: 9, biteEvery: 0.9, sight: 420, hearing: 1 },
  // Who put the district's lanterns out (sim/secret.ts, which adds health for each human alive): slower than you, and he does not stop.
  lamplighter: { hp: 900, speed: 84, bite: 30, biteEvery: 1.3, sight: 640, hearing: 0 },
  // One a night (sim/king.ts). His health is about four magazines of the start rifle; on foot anyone outruns him, which is what his charge is for.
  king: { hp: 2400, speed: 80, bite: 25, biteEvery: 1, sight: 520, hearing: 0 },
  // The melted Power Plant's own (sim/meltdown.ts). Two magazines and a half of the start rifle, slower than a soldier walks backwards: his vent is what kills.
  foreman: { hp: 1400, speed: 66, bite: 22, biteEvery: 1, sight: 440, hearing: 0 },
  ...machineTypes(),
};

/** A Bloater bursts when it dies: full damage at its feet, down to 40% at the edge, players and all. */
export const BLOAT_BLAST = { radius: 3 * TILE, damage: 45, edge: 0.4, noise: 600 };

/** Zombie health and speed grow with Heat (health step is rules.ts HEAT_HP_STEP). */
export const HEAT_SPEED_STEP = 0.04;

/**
 * The mix by Heat: Heat 1 is Walkers only, Runners appear from Heat 2 and Bloaters from Heat 3, so
 * the far corners are where the fast and the explosive gather. Weights are [walker, runner, bloater].
 */
export const ZOMBIE_MIX: Readonly<Record<number, readonly [number, number, number]>> = {
  1: [1, 0, 0],
  2: [0.8, 0.2, 0],
  3: [0.6, 0.28, 0.12],
  4: [0.5, 0.32, 0.18],
  5: [0.42, 0.35, 0.23],
};

export function pickKind(heat: number, roll: number): ZombieKind {
  const [w, r] = ZOMBIE_MIX[Math.max(1, Math.min(5, Math.round(heat)))];
  return roll < w ? 'walker' : roll < w + r ? 'runner' : 'bloater';
}

/** The machines share the list of the dead and nothing else: they never bite and no noise moves them (sim/machines.ts). */
function machineTypes(): Record<MachineKind, ZombieType> {
  return Object.fromEntries(Object.entries(MACHINES).map(([k, { hp, speed, sight }]) => [k, { hp, speed, sight, bite: 0, biteEvery: 1, hearing: 0 }])) as Record<MachineKind, ZombieType>;
}

export const kindOf = (z: Zombie): ZombieKind => z.kind ?? 'walker';

export function zombieHp(kind: ZombieKind, heat: number, hpStep: number): number {
  return Math.round(ZOMBIE_TYPES[kind].hp * (1 + hpStep * (heat - 1)));
}

/** Chase speed of this zombie at world time t: its type, its Heat, and 25% faster at night. */
export function zombieSpeed(z: Zombie, t: number): number {
  const base = ZOMBIE_TYPES[kindOf(z)].speed * (1 + HEAT_SPEED_STEP * (z.heat - 1));
  return clockAt(t).night ? base * NIGHT_SPEED : base;
}

// ── Day and night ──────────────────────────────────────────────────────────

/** One day is 40 minutes of wall clock: 30 of day, then 10 of night. Same for everyone on a front. */
export const DAY_CYCLE_S = 40 * 60;
export const NIGHT_S = 10 * 60;
/** Dusk and dawn: the light fades over this long at each end of the day. */
export const TWILIGHT_S = 90;
export const NIGHT_SPEED = 1.25;

export interface Clock {
  night: boolean;
  /** Seconds into the 40-minute day. */
  phase: number;
  /** Seconds until night falls (by day) or dawn breaks (by night). */
  untilChange: number;
  /** 1 in full day, 0 at night, in between at dusk and dawn. The renderer lights the scene with it. */
  daylight: number;
}

export function clockAt(t: number): Clock {
  const p = ((t % DAY_CYCLE_S) + DAY_CYCLE_S) % DAY_CYCLE_S;
  const dusk = DAY_CYCLE_S - NIGHT_S;
  const night = p >= dusk;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return {
    night,
    phase: p,
    untilChange: night ? DAY_CYCLE_S - p : dusk - p,
    daylight: night ? 0 : Math.min(clamp(p / TWILIGHT_S), clamp((dusk - p) / TWILIGHT_S)),
  };
}

// ── Noise ──────────────────────────────────────────────────────────────────

/** How far each gun's shot carries to the dead. The rifle is the loud one. */
export const GUN_NOISE: Readonly<Record<WeaponId, number>> = {
  ridgeback: WALKER.hearing, warden: 400, hornet: 450, mule12: WALKER.hearing * 1.1, longreach: WALKER.hearing * 1.5, gravedigger: WALKER.hearing * 1.3,
  vigil: WALKER.hearing * 1.3, stag: WALKER.hearing * 1.5,
};
/** A fitted suppressor cuts how far a shot carries to the dead to this share. */
export const SUPPRESSED_NOISE = 0.35;
/** Zombies walk to a noise for this long unless they see someone first. */
export const NOISE_MEMORY_S = 6;

/** Every zombie without a target inside `radius` (scaled by its hearing) heads for (x, y). */
export function makeNoise(w: World, x: number, y: number, radius: number, seconds = NOISE_MEMORY_S): number {
  let n = 0;
  for (const z of w.zombies) {
    if (z.targetId) continue;
    if (Math.hypot(z.x - x, z.y - y) < radius * ZOMBIE_TYPES[kindOf(z)].hearing) {
      z.noiseX = x; z.noiseY = y; z.noiseUntil = w.time + seconds; n++;
    }
  }
  return n;
}

// ── Restless dead (no camping) ─────────────────────────────────────────────

/** Standing still this long anywhere above Heat 1 pulls the nearest zombies to you. */
export const CAMP_S = 45;
/** Moving less than this from where you stopped still counts as standing still. */
export const CAMP_MOVE = TILE;
export const CAMP_PULL = 4;
/** While you keep still, another pull this often. */
export const CAMP_REPEAT_S = 15;

export interface UndeadState {
  /** Per soldier: where they stopped, since when, and when the dead are next pulled to them. */
  camp: Map<string, { x: number; y: number; since: number; pullAt: number }>;
  /** Last clock state, so nightfall and dawn are logged once each. */
  night: boolean | null;
}

export const createUndead = (): UndeadState => ({ camp: new Map(), night: null });

/** Once per step, after soldiers and zombies have moved. */
export function undeadTick(w: World): void {
  const night = clockAt(w.time).night;
  if (w.undead.night !== null && night !== w.undead.night) {
    record(w.ledger, { t: w.time, kind: night ? 'nightfall' : 'dawn', actor: 'world', x: MAP_PX / 2, y: MAP_PX / 2 });
  }
  w.undead.night = night;

  for (const s of w.soldiers.values()) {
    const c = w.undead.camp.get(s.id);
    if (!s.alive || s.risen || s.inSafe || s.pit || heatAt(s.x, s.y) <= 1) { if (c) w.undead.camp.delete(s.id); continue; }
    if (!c || Math.hypot(s.x - c.x, s.y - c.y) > CAMP_MOVE) {
      w.undead.camp.set(s.id, { x: s.x, y: s.y, since: w.time, pullAt: w.time + CAMP_S });
      continue;
    }
    if (w.time < c.pullAt) continue;
    c.pullAt = w.time + CAMP_REPEAT_S;
    const near = w.zombies
      .filter(z => !z.targetId)
      .map(z => ({ z, d: Math.hypot(z.x - s.x, z.y - s.y) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, CAMP_PULL);
    for (const { z } of near) { z.noiseX = s.x; z.noiseY = s.y; z.noiseUntil = w.time + CAMP_REPEAT_S; }
    record(w.ledger, { t: w.time, kind: 'restless', actor: s.id, x: s.x, y: s.y, n: near.length, dist: Math.round(w.time - c.since) });
  }
}

// ── Infection: you rise as a zombie ────────────────────────────────────────

export const RISEN = {
  seconds: 60,
  hp: 200,
  /** A shamble next to a soldier, still faster than a Walker so the minute is fun. */
  speed: SOLDIER_SPEED * 0.75,
  bite: 30,
  /** A risen bot's bite on a player, times this: at full strength they were a newcomer's first cause of death. */
  botBite: 0.5,
  /** One swipe per press, never faster than this (seconds). */
  biteEvery: 0.7,
  reach: SOLDIER_RADIUS * 2 + 12,
  /**
   * The lunge (owner playtest, 2026-12-19: "as a zombie I can only walk"): a swipe leaps up to this far
   * at living prey inside the cone in front of you, the way a Hunter pounces in Left 4 Dead or a killer
   * lunges in Dead by Daylight. It is what lets a shambling zombie catch a soldier who runs.
   */
  lunge: TILE * 2.5,
  /** A bitten soldier can't fire for this long (seconds). */
  flinch: 0.55,
  /** The same for a risen bot's bite on a player: a jolt you can shoot through. At 0.55 of every 0.7 s one dead bot held a newcomer until they died. */
  botFlinch: 0.15,
  /** What a hit does to a risen soldier, times the damage (dead flesh shrugs off half of it). */
  hurt: 0.5,
  /** Half-width of the lunge cone round your aim (radians). */
  cone: Math.PI / 3,
  /** Risen bots chase living soldiers inside this range. */
  hunt: 600,
  /** Hold the use key this long to end the minute early. */
  quitS: 1,
};

export interface RisenState {
  until: number;
  kind: 'walker';
  /** What killed you: `z:<id>` or the soldier id of the risen who bit you. */
  by: string;
  byKind: UndeadKind;
  bites: number;
  kills: number;
  damage: number;
  biteAt: number;
  /** Swipes made this minute (the client plays the claw on each new one). */
  swings?: number;
  /** Seconds the use key has been held to give the minute up. */
  quit?: number;
}

/**
 * Bitten but still alive (owner, 2026-12-18): the screen turns green and a three-minute clock starts.
 * Reach Doc Ivy in Haven to be cured (an antidote item comes with the inventory). If the clock runs
 * out you die where you stand and rise as a zombie for a minute, like any other death to the dead.
 */
export const INFECTION = {
  seconds: 180,
  /**
   * The dead infect you only once their bites have you under this much health. A bite at full health is a bite: when
   * every one infected, a newcomer was sent home to Doc Ivy once a minute (studio `gameplay newcomer`).
   */
  below: 50,
} as const;

export interface Infection {
  since: number;
  until: number;
  /** Who bit you: `z:<id>` or the risen soldier's id. */
  by: string;
  byKind: UndeadKind;
}

/** A bite you lived through. Already infected, risen or dead: nothing changes. */
export function infect(w: World, s: Soldier, by: string, byKind: UndeadKind): void {
  if (!s.alive || s.risen || s.infection || w.siege || w.battle || w.raid || s.beast?.on || skillsOf(s).clean) return;
  s.infection = { since: w.time, until: w.time + INFECTION.seconds, by, byKind };
  w.events.push({ type: 'bitten', victim: s.id, until: s.infection.until });
  record(w.ledger, { t: w.time, kind: 'bitten', actor: s.id, target: by, zombieType: byKind, x: s.x, y: s.y });
}

/** Doc Ivy stands in Haven (not at the Outposts): stepping inside cures you. */
export function docIvyCures(w: World, s: Soldier): boolean {
  if (!s.infection || Math.hypot(s.x - MAP_PX / 2, s.y - MAP_PX / 2) > HAVEN_RADIUS) return false;
  record(w.ledger, { t: w.time, kind: 'cured', actor: s.id, target: s.infection.by, x: s.x, y: s.y, n: Math.round(w.time - s.infection.since) });
  w.events.push({ type: 'cured', victim: s.id });
  s.infection = null;
  return true;
}

/** What world.ts lends to the risen-soldier step. */
export interface UndeadHooks {
  safeGround(w: World, x: number, y: number): boolean;
  /** Hurt a living soldier with a risen soldier's bite (kills and infection handled by world.ts). */
  bite(w: World, victim: Soldier, dmg: number, by: Soldier): void;
  /** The minute is over: back to Haven. */
  respawn(w: World, s: Soldier): void;
  /** Claw at a door, window or its planks in front of you; true when something was there to hit. */
  smash(w: World, s: Soldier, aim: number, dmg: number): boolean;
  /** Something shut in front of them. */
  shut(w: World, s: Soldier, aim: number): boolean;
}

/** Called by world.ts when a soldier dies to a zombie, a Bloater's blast, or a risen soldier's bite. In Zombies vs Humans it is for good, and `quiet` after the first time. */
export function rise(w: World, s: Soldier, by: string, byKind: UndeadKind, quiet = false): void {
  s.alive = true;
  s.hp = w.siege ? SIEGE.hp : RISEN.hp;
  s.inSafe = false;
  s.shieldUntil = 0;
  s.combatUntil = 0;
  s.reloadUntil = 0;
  s.firePressed = false;
  s.risen = { until: w.siege ? w.siege.until + 60 : w.battle ? w.battle.until + BATTLE.lengthS : w.time + RISEN.seconds, kind: 'walker', by, byKind, bites: 0, kills: 0, damage: 0, biteAt: 0 };
  w.undead.camp.delete(s.id);
  if (quiet) return;
  w.events.push({ type: 'infected', victim: s.id, by: byKind });
  record(w.ledger, { t: w.time, kind: 'infected', actor: s.id, target: by, zombieType: byKind, x: s.x, y: s.y });
}

/** The walking half of `risenStep`, on its own so the browser can predict it online. Returns the step it tries, for the lunge. */
export function risenWalk(w: World, s: Soldier, dt: number, safeGround: UndeadHooks['safeGround']): (nx: number, ny: number) => void {
  const inp = s.input;
  s.aim = inp.aim;
  let mx = inp.mx, my = inp.my;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  const speed = RISEN.speed * (clockAt(w.time).night ? NIGHT_SPEED : 1) * dt;
  // Risen inside an Outpost, or it opened round you: you may walk out, not in.
  const inside = safeGround(w, s.x, s.y);
  const tryMove = (nx: number, ny: number) => {
    if (!circleFree(w.map, nx, ny, SOLDIER_RADIUS) || (!inside && safeGround(w, nx, ny) && !(w.battle && safeBase(w.map, nx, ny)?.side === 'hive'))) return;
    s.x = nx; s.y = ny;
  };
  if (mx) tryMove(s.x + mx * speed, s.y);
  if (my) tryMove(s.x, s.y + my * speed);
  s.inSafe = false;
  return tryMove;
}

/** One step for a soldier playing a zombie: move (no safe zones), bite, and time out. */
export function risenStep(w: World, s: Soldier, dt: number, hooks: UndeadHooks): void {
  const r = s.risen!;
  // Nobody has to play the minute out: hold use to go back to Haven now.
  r.quit = !s.bot && !w.siege && !w.battle && (s.input.use || s.input.barricade) ? (r.quit ?? 0) + dt : 0;
  if ((w.time >= r.until && !w.siege && !w.battle) || r.quit >= RISEN.quitS) {
    record(w.ledger, { t: w.time, kind: 'riseEnd', actor: s.id, x: s.x, y: s.y, n: r.kills, dmg: r.damage });
    s.risen = null;
    hooks.respawn(w, s);
    return;
  }
  if (s.bot) driveRisenBot(w, s, hooks);
  const inp = s.input;
  const inside = hooks.safeGround(w, s.x, s.y);
  const tryMove = risenWalk(w, s, dt, hooks.safeGround);

  // Fire is a swipe (one per press of the cooldown): it always plays, so the button never does nothing.
  // Living prey in reach, or in the cone up to a lunge away, gets leapt at and bitten; with nobody
  // there it claws at the door, window or planks in front of you, like the dead outside.
  if (inside || !inp.fire || w.time < r.biteAt) return;
  r.biteAt = w.time + RISEN.biteEvery;
  r.swings = (r.swings ?? 0) + 1;
  const prey = risenPrey(w, s);
  if (!prey) { hooks.smash(w, s, s.aim, RISEN.bite); return; }
  const a = Math.atan2(prey.y - s.y, prey.x - s.x);
  s.aim = a;
  // The lunge: up to RISEN.lunge toward the prey, stopping at walls, safe zones and the prey itself.
  let left = Math.min(RISEN.lunge, Math.hypot(prey.x - s.x, prey.y - s.y) - (SOLDIER_RADIUS * 2 + 2));
  while (left > 0) {
    const stepLen = Math.min(4, left);
    const ox = s.x, oy = s.y;
    tryMove(s.x + Math.cos(a) * stepLen, s.y + Math.sin(a) * stepLen);
    if (s.x === ox && s.y === oy) break;
    left -= stepLen;
  }
  if (Math.hypot(prey.x - s.x, prey.y - s.y) > RISEN.reach) return;
  r.bites++;
  const dmg = w.siege ? SIEGE.bite : w.battle ? BATTLE.bite * boostOf(w, s.id) : RISEN.bite * (s.bot && !prey.bot ? RISEN.botBite : 1);
  r.damage += Math.min(prey.hp, dmg);
  hooks.bite(w, prey, dmg, s);
}

/** Who a risen soldier's swipe goes for: the closest living soldier in reach, or in the lunge cone. */
export function risenPrey(w: World, s: Soldier): Soldier | null {
  let prey: Soldier | null = null, best = Infinity;
  for (const o of w.soldiers.values()) {
    if (o === s || !o.alive || o.risen || o.inSafe || w.time < o.shieldUntil) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d >= best || d > RISEN.reach + RISEN.lunge) continue;
    let off = Math.abs(Math.atan2(o.y - s.y, o.x - s.x) - s.aim) % (Math.PI * 2);
    if (off > Math.PI) off = Math.PI * 2 - off;
    if (d <= RISEN.reach || off <= RISEN.cone) { best = d; prey = o; }
  }
  return prey;
}

/** A bot that rose: chase the closest living soldier outside the safe zones, bite when close. */
function driveRisenBot(w: World, s: Soldier, hooks: UndeadHooks): void {
  const inp = s.input;
  inp.reload = false; inp.swap = null;
  const out = w.battle ? null : wayOut(s.x, s.y, w.time);
  let prey: { x: number; y: number } | null = null, best = RISEN.hunt;
  for (const o of w.soldiers.values()) {
    if (o === s || !o.alive || o.risen || o.inSafe) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d < best) { best = d; prey = o; }
  }
  for (const z of w.battle ? w.zombies : []) {
    const d = Math.hypot(z.x - s.x, z.y - s.y);
    if (z.side === 'robots' && z.kind !== 'drone' && d < best) { best = d; prey = z; }
  }
  if (w.siege) {
    // Along the streets to whoever is nearest, through the door if need be (sim/siege.ts).
    const to = siegeWay(w, s, prey as Soldier | null); // no machines there
    if (to) inp.aim = Math.atan2(to.y - s.y, to.x - s.x);
    inp.fire = (to === prey && best < RISEN.reach + RISEN.lunge * 0.6) || !!hooks.shut(w, s, inp.aim);
    inp.mx = to ? Math.cos(inp.aim) : 0; inp.my = to ? Math.sin(inp.aim) : 0;
    return;
  }
  if (w.battle) {
    const b = buildingInReach(w, 'hive', s.x, s.y, 5 * TILE), near = prey && best < 7 * TILE && clearWalk(w.map, s.x, s.y, prey.x, prey.y) ? prey : null, goal = battleGoal(w, s);
    // Somebody to eat, then something of theirs to break, then the zone: into its circle, and walk about in it.
    const inIt = Math.hypot(goal.x - s.x, goal.y - s.y) < goal.radius * 0.75;
    const to = near ?? b ?? (inIt ? { x: goal.x + Math.cos(w.time * 0.7 + s.name.length) * goal.radius * 0.6, y: goal.y + Math.sin(w.time * 0.7 + s.name.length) * goal.radius * 0.6 } : wayTo(w, goal.id, s));
    if (to) inp.aim = Math.atan2(to.y - s.y, to.x - s.x);
    inp.fire = !!near && best < RISEN.reach + RISEN.lunge * 0.6 || !!b && Math.hypot(b.x - s.x, b.y - s.y) < 2 * TILE || !!hooks.shut(w, s, inp.aim);
    inp.mx = to ? Math.cos(inp.aim) : 0; inp.my = to ? Math.sin(inp.aim) : 0;
    return;
  }
  if (out !== null) { inp.aim = out; inp.fire = false; }
  else if (prey) {
    inp.aim = Math.atan2(prey.y - s.y, prey.x - s.x);
    inp.fire = best < RISEN.reach + RISEN.lunge * 0.6;
  } else {
    // Nobody near: drift outward, away from Haven, where the living go.
    const away = Math.atan2(s.y - MAP_PX / 2, s.x - MAP_PX / 2);
    const nearHaven = Math.hypot(s.x - MAP_PX / 2, s.y - MAP_PX / 2) < HAVEN_RADIUS + 4 * TILE;
    inp.aim = nearHaven ? away : inp.aim + (w.rand() < 0.02 ? (w.rand() - 0.5) * 2 : 0);
    inp.fire = false;
  }
  inp.mx = Math.cos(inp.aim);
  inp.my = Math.sin(inp.aim);
  if (!circleFree(w.map, s.x + inp.mx * 8, s.y + inp.my * 8, SOLDIER_RADIUS)) {
    inp.aim += Math.PI / 2 * (w.rand() < 0.5 ? 1 : -1);
    inp.mx = Math.cos(inp.aim); inp.my = Math.sin(inp.aim);
  }
}

// ── Bloater blast ──────────────────────────────────────────────────────────

/**
 * A Bloater died at (z.x, z.y): everyone near takes damage, the shooter too, and the bang draws
 * the dead. `hurt` is world.ts's damage path for a zombie hit (it counts deaths and infects).
 */
export function bloaterBlast(w: World, z: Zombie, hurt: (s: Soldier, dmg: number) => void, canBeHurt: (s: Soldier) => boolean): void {
  w.events.push({ type: 'blast', x: z.x, y: z.y });
  for (const s of [...w.soldiers.values()]) {
    if (s.risen || !canBeHurt(s)) continue;
    const d = Math.hypot(s.x - z.x, s.y - z.y);
    if (d > BLOAT_BLAST.radius) continue;
    const dmg = Math.round(BLOAT_BLAST.damage * (1 - (1 - BLOAT_BLAST.edge) * (d / BLOAT_BLAST.radius)));
    record(w.ledger, { t: w.time, kind: 'blast', actor: s.id, target: `z:${z.id}`, zombieType: 'bloater', x: s.x, y: s.y, dmg, hpAfter: Math.max(0, s.hp - dmg), dist: d });
    hurt(s, dmg);
  }
  makeNoise(w, z.x, z.y, BLOAT_BLAST.noise);
}

/** Spawn-time numbers for a new zombie at (x, y). */
export function newZombieStats(x: number, y: number, roll: number, hpStep: number): { kind: ZombieKind; heat: number; hp: number } {
  const heat = heatAt(x, y);
  const kind = pickKind(heat, roll);
  return { kind, heat, hp: zombieHp(kind, heat, hpStep) };
}

