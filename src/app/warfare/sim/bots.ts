/**
 * bots.ts — the soldiers you fight while Warfare is bots only: what they notice, how well they shoot, and
 * what they do about cover, wounds, reloads, houses and loot.
 *
 * Built from proven patterns (researched 2026-12-22; docs/warfare/design/bot-soldiers.md has the links):
 * - Skill is a table, like Counter-Strike's bot profiles: reaction time, and an aim that starts wide on a new
 *   target and settles. Here the row is the Heat they stand in, so a fight near Haven is a gentle one.
 * - Where to stand is a score per tile, like Killzone's: a line of fire from behind partial cover is worth
 *   twice one in the open, then how near the tile is, then the gun's best range.
 * - Only so many of them shoot at one player at a time ("attack tokens"); the rest hold behind cover.
 *
 * They play by the players' rules: they see with the same cone, walk with the same input, and use the same
 * doors, medicine and bag. The only gift is endless rounds. Pure TypeScript; every roll is `w.rand`.
 */
import { blinded, dangerNear, inHand, OVER_COVER, smoked } from './arms';
import { applyBagOp, bestMedicine, handStats } from './bag';
import { botErrand, botHunt, botWants } from './bounty';
import { beastPlan, dealBeast, doneBeast, shoots, tooNear, wantsBeast } from './form-bots';
import { type BeastOn, FORMS } from './forms';
import { equipped } from './inventory';
import { itemDef } from './items';
import { LOOT_REACH, nearestCrate, nearestPile, type Pile } from './loot';
import { circleFree, rayToWall, Tile } from './map';
import { machineDanger } from './machines';
import { irradiated } from './meltdown';
import { centreOf, clearWalk, findPath, tileOf, walkable } from './nav';
import { nearestOpening, toggleDoor } from './openings';
import { partyOf, sameParty } from './party';
import {
  activeOutpost, HAVEN_RADIUS, heatAt, inPit, MAP_PX, OUTPOST_RADIUS, OUTPOSTS, SOLDIER_RADIUS, SOLDIER_SPEED, STANCES, TILE, type WeaponId, WEAPONS, ZOMBIE_HEAD,
} from './rules';
import { ownCrowd, battleGoal, buildingInReach, sideIn, wayTo } from './battle';
import { anvilAt, ashOf, atAnvil, nextCost, useAnvil } from './anvil';
import { siegeCamp } from './siege';
import { atExit, inDistrict, RAID } from './raid';
import { supplyGoal } from './supply';
import { TERRITORY, territoryGoal } from './territory';
import type { Soldier, World } from './world';
import { kindOf } from './zombies';

// ── Numbers ────────────────────────────────────────────────────────────────

export interface BotSkill {
  /** Seconds from seeing someone to the first shot. */
  react: number;
  /** Aim error (radians either side) on a new target, once settled, and the seconds it takes to settle. */
  wild: number;
  steady: number;
  settle: number;
  /** Rounds in a burst, and the seconds between bursts. */
  burst: number;
  rest: number;
  /** How fast they turn, radians a second. */
  turn: number;
  /** How far they notice you (px; a player sees 480). */
  sight: number;
  /** Seconds they keep looking for someone who slipped out of sight. */
  hunt: number;
  /** Most of them that shoot at one player at the same time. */
  shooters: number;
  /** Do they fight from behind cover, or stand in the open? */
  cover: boolean;
  /** Seconds you may sit out of sight before they throw their frag or fire at the place (0: they keep it). */
  lob: number;
}

/**
 * One row per Heat (index 0 unused). Heat 1 is a first fight: about a second to react and five or more to
 * lose, so there is time to turn round and answer. Heat 5 reacts in 0.35 s, a good player's time (the
 * Counter-Strike rows run from 0.6 s "easy" to 0.3 s "very hard"). Nobody reacts faster than a person can.
 */
export const BOT_SKILL: readonly BotSkill[] = [1, 1, 2, 3, 4, 5].map(h => ({
  react: [0, 1, 0.8, 0.6, 0.45, 0.35][h],
  wild: [0, 0.42, 0.36, 0.3, 0.26, 0.22][h],
  steady: [0, 0.17, 0.14, 0.11, 0.085, 0.065][h],
  settle: [0, 1.6, 1.3, 1, 0.8, 0.6][h],
  burst: [0, 3, 4, 5, 6, 8][h],
  rest: [0, 1.0, 0.8, 0.6, 0.5, 0.4][h],
  turn: [0, 4, 5, 6, 7.5, 9][h],
  sight: [0, 360, 390, 420, 450, 480][h],
  hunt: [0, 2, 4, 6, 8, 10][h],
  shooters: [0, 1, 1, 2, 2, 3][h],
  cover: h >= 2,
  lob: [0, 0, 0, 3, 2.2, 1.5][h],
}));

/** Which Heat ring each bot calls home, by its number: most of them in the middle, one far out. */
const BEATS = [2, 3, 1, 4, 2, 5, 3];
/** The one of Heat 4 carries a smoke instead of a frag: a way out when it is losing, and a find for whoever wins. */
const SMOKER = 4;
/** No bot opens fire on a soldier this close to a safe zone's edge, unless that soldier hurt them first. */
export const GATE_TRUCE = 5 * TILE;
/** Soldiers a player has to have killed, over their whole career, before bots stop going one Heat easier on them. */
export const NEW_KILLS = 20;
/** Below this much health (armour counts half) they break off, hide and patch up. */
const HURT = 40;
/** How far they look for a better place to stand, in tiles. */
const SPOT_REACH = 5;
/** One player gets one of their grenades in this long, however many bots are on them. */
const LOB_EVERY_S = 20;
/** Range each gun fights best at (px). */
const BEST_RANGE: Readonly<Record<WeaponId, number>> = {
  ridgeback: 260, warden: 180, hornet: 170, mule12: 100, longreach: 420, vigil: 360, stag: 400, gravedigger: 280,
};
/** One crate each this often, and never near a player: the crates are there for people. */
const CRATE_EVERY_S = 120, CRATE_SHY = 20 * TILE; // (a player sees 15 tiles)
/** They leave Haven's bandage shelf with this many. */
const BANDAGES = 2;

// ── Brain ──────────────────────────────────────────────────────────────────

interface Foe {
  id: string;
  /** Where it was last seen, and how high its head was. */
  x: number; y: number; head: number;
  dead: boolean;
  /** First noticed, last seen, and in sight right now. */
  since: number; seenAt: number; seen: boolean;
  /** Share of full speed it is running at: harder to hit. */
  moving: number;
}

export interface BotBrain {
  beat: number;
  foe: Foe | null;
  senseAt: number;
  /** May fire from here on (reaction, then the rests between bursts). */
  readyAt: number;
  burstEnds: number;
  /** Shot lately: holds one of the target's shooter places until then. */
  shootingUntil: number;
  /** A shot heard or felt: look there, and maybe go. */
  alarm: { x: number; y: number; until: number; go: boolean } | null;
  /** Who has had their warning burst from this bot already. */
  warned: string | null;
  hurtBy: string | null;
  hurtAt: number;
  /** Last throw at the foe. */
  lobbedAt: number;
  /** Where to stand in this fight; `low` is cover to crouch behind. */
  spot: { x: number; y: number; low: boolean; hide: boolean; until: number } | null;
  /** Where they are walking when nothing is wrong, and how long they stay. */
  goal: { x: number; y: number; hold: number; pile?: number; crate?: number } | null;
  waitUntil: number;
  lootAt: number;
  crateAt: number;
  skipPile: number;
  path: number[];
  pathTo: number;
  pathAt: number;
  /** Progress check: where they were, since when, and a sidestep while stuck. */
  markX: number; markY: number; markAt: number;
  nudgeUntil: number; nudge: number;
  look: number; lookAt: number;
}

/** What world.ts lends (its sight rules), so this file needs only types from it. */
export interface BotHooks {
  canSee(w: World, s: Soldier, x: number, y: number): boolean;
  canSeeSoldier(w: World, s: Soldier, o: Soldier): boolean;
}

export const skillAt = (x: number, y: number): BotSkill => BOT_SKILL[heatAt(x, y)];

/** The row a bot fights this target with: its Heat, or, up to Heat 3, one gentler against a player still new to killing soldiers. */
function skillAgainst(w: World, s: Soldier, id: string | undefined): BotSkill {
  const you = id ? w.soldiers.get(id) : undefined;
  const fresh = !!you && !you.bot && (w.ledger.stats.get(you.id)?.kills ?? 0) < NEW_KILLS;
  const heat = w.raid ? (you?.raid?.own ? RAID.heat.own : RAID.heat.kit) : w.battle ? 3 : heatAt(s.x, s.y);
  return BOT_SKILL[fresh && heat > 1 && heat < 4 ? heat - 1 : heat];
}

function brainOf(w: World, s: Soldier): BotBrain {
  return s.brain ??= {
    beat: BEATS[(Number(/\d+$/.exec(s.id)?.[0]) || 0) % BEATS.length],
    foe: null, senseAt: 0, readyAt: 0, burstEnds: 0, shootingUntil: 0, alarm: null, warned: null, hurtBy: null, hurtAt: -99, lobbedAt: -99, spot: null, goal: null,
    waitUntil: w.time + 1 + w.rand() * 5, lootAt: 0, crateAt: w.time + w.rand() * CRATE_EVERY_S, skipPile: 0,
    path: [], pathTo: -1, pathAt: 0, markX: s.x, markY: s.y, markAt: w.time, nudgeUntil: 0, nudge: 0, look: s.aim, lookAt: 0,
  };
}

const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const line = (w: World, x1: number, y1: number, h1: number, x2: number, y2: number, h2: number) => {
  const d = Math.hypot(x2 - x1, y2 - y1);
  return d < 1 || rayToWall(w.map, x1, y1, (x2 - x1) / d, (y2 - y1) / d, d, h1, h2) >= d;
};

/** Distance to the edge of the nearest safe zone open now (negative inside). */
function toSafeEdge(w: World, x: number, y: number): number {
  if (w.battle || w.raid) return Infinity; // nowhere is safe in there
  const o = OUTPOSTS[activeOutpost(w.time).index];
  return Math.min(Math.hypot(x - MAP_PX / 2, y - MAP_PX / 2) - HAVEN_RADIUS, Math.hypot(x - o.x, y - o.y) - OUTPOST_RADIUS);
}

/**
 * Where a bot starts a life. When a front opens they are all out on their rings, not in a crowd at Haven's gates.
 * Later the near ones walk out of Haven like anyone; those of the outer rings turn up out there, far from any
 * player, or the walk through everyone else's fights would leave Heat 3 to 5 empty.
 */
export function deployBot(w: World, s: Soldier, opening = false): void {
  const b = brainOf(w, s), held = inHand(s);
  dealBeast(w, s, b.beat);
  if (b.beat === SMOKER && held?.id === 'frag') held.id = 'smoke';
  if (!opening && b.beat < 3) return;
  for (let tries = 0; tries < 8; tries++) {
    const g = patrolGoal(w, b);
    if ([...w.soldiers.values()].some(o => !o.bot && dist(o, g) < CRATE_SHY)) continue;
    s.x = g.x; s.y = g.y; s.inSafe = false;
    return;
  }
}

// ── Told by world.ts ───────────────────────────────────────────────────────

/** How far off (radians) a bot's shot goes: wide on a new target, settling; wider when the target runs. */
export function botAimOffset(w: World, s: Soldier): number {
  const foe = s.brain?.foe, roll = w.rand() * 2 - 1;
  if (!foe) return roll * BOT_SKILL[1].wild;
  const k = skillAgainst(w, s, foe.id);
  if (foe.dead) return roll * k.steady * 0.7; // the dead are slow and walk straight at you
  const you = w.soldiers.get(foe.id);
  // The first burst at a player goes past their ears: it says where it comes from before it hurts.
  if (you && !you.bot && s.brain!.warned !== foe.id) return Math.sign(roll || 1) * (SOLDIER_RADIUS * 2.5 / Math.max(TILE, dist(s, foe)) + Math.abs(roll) * 0.08);
  const t = Math.max(0, w.time - foe.since - k.react);
  // Someone nearly dead is harder to finish: most fights that end in a run home are better than a body.
  const luck = you && !you.bot && you.hp < HURT && heatAt(s.x, s.y) <= 3 ? 1.8 : 1;
  return roll * (k.steady + (k.wild - k.steady) * Math.exp(-t / k.settle)) * (1 + 0.5 * foe.moving) * luck;
}

/** A bullet hit this bot: it knows roughly where from (a silenced one only which side). */
export function botHurt(w: World, s: Soldier, by: Pick<Soldier, 'id' | 'x' | 'y'>, silenced: boolean): void {
  if (!s.bot) return;
  const b = brainOf(w, s);
  b.hurtBy = by.id; b.hurtAt = w.time;
  const off = silenced ? 6 * TILE : TILE;
  b.alarm = { x: by.x + (w.rand() - 0.5) * off, y: by.y + (w.rand() - 0.5) * off, until: w.time + 4, go: true };
  if (b.spot && w.time > b.spot.until - 2) b.spot = null; // this place is no good
}

/** A gun went off: bots near turn their heads, and from Heat 2 out some come to look. */
export function botsHear(w: World, by: Soldier, radius: number): void {
  for (const s of w.soldiers.values()) {
    if (!s.bot || s === by || !s.alive || s.risen || s.inSafe) continue;
    const b = s.brain;
    if (!b || b.foe || b.alarm || sameParty(w, s.id, by.id)) continue;
    const d = dist(s, by);
    if (d > radius * 0.8) continue;
    const off = d * 0.3;
    b.alarm = {
      x: by.x + (w.rand() - 0.5) * off, y: by.y + (w.rand() - 0.5) * off, until: w.time + 6,
      go: heatAt(by.x, by.y) >= 2 && heatAt(s.x, s.y) >= 2 && w.rand() < 0.35,
    };
  }
}

// ── Each step ──────────────────────────────────────────────────────────────

export function botStep(w: World, s: Soldier, dt: number, hooks: BotHooks): void {
  const b = brainOf(w, s), k = skillAgainst(w, s, b.foe?.id), inp = s.input;
  const wasFiring = inp.fire;
  inp.reload = false; inp.swap = null; inp.use = false; inp.fire = false; inp.mx = 0; inp.my = 0; inp.toss = 0; inp.morph = false; inp.stance = 'stand';
  if (w.time >= b.senseAt) { b.senseAt = w.time + 0.1; sense(w, s, b, k, hooks); }
  if (b.alarm && w.time > b.alarm.until) b.alarm = null;
  if (blinded(w, s)) {
    // Blind: down, stumbling, and a full reaction late once the eyes come back.
    inp.stance = 'crouch';
    const a = s.aim + Math.sin(w.time * 2.3) * 2;
    inp.mx = Math.cos(a) * 0.5; inp.my = Math.sin(a) * 0.5;
    b.readyAt = Math.max(b.readyAt, s.blindUntil! + k.react); b.burstEnds = 0;
    return;
  }

  if (s.beast?.on && doneBeast(w, s, b.foe)) inp.morph = true;
  if (b.foe && !s.inSafe) fight(w, s, b, k, dt, wasFiring);
  else calm(w, s, b, dt);
  // A live frag or a fire at their feet comes before everything else; so does a machine's drawn blow, once they look up from their sights.
  const hot = s.inSafe ? null : dangerNear(w, s.x, s.y) ?? (w.time < b.burstEnds || (w.battle && sideIn(w, s.id) === 'robots') ? null : machineDanger(w, s.x, s.y, k.react * 1.5));
  if (hot) { inp.stance = 'stand'; backOff(w, s, hot); }
  unstick(w, s, b);
}

function sense(w: World, s: Soldier, b: BotBrain, k: BotSkill, hooks: BotHooks): void {
  const old = b.foe;
  let best = Infinity, id = '', x = 0, y = 0, head = 0, dead = false;
  const consider = (tid: string, tx: number, ty: number, h: number, isDead: boolean, weight: number, sees: () => boolean) => {
    const d = Math.hypot(tx - s.x, ty - s.y);
    const score = d * weight * (old?.id === tid ? 0.7 : 1);
    if (d > k.sight || score >= best || !sees()) return;
    best = score; id = tid; x = tx; y = ty; head = h; dead = isDead;
  };
  if (!s.inSafe) {
    // The dead matter when they are close; soldiers matter further off, most of all one who shot you.
    for (const z of w.zombies) if (!ownCrowd(w, s, z)) consider(`z:${z.id}`, z.x, z.y, ZOMBIE_HEAD, true, dist(z, s) < 150 ? 0.6 : 1.5, () => hooks.canSee(w, s, z.x, z.y));
    for (const o of w.soldiers.values()) {
      if (o === s || !o.alive || o.inSafe || w.time < o.shieldUntil || sameParty(w, s.id, o.id)) continue;
      // Whoever carries the supply drop is fair game to all, at the gates too.
      const mad = (b.hurtBy === o.id && w.time - b.hurtAt < 10) || w.supply.mark?.id === o.id;
      if (!o.risen && !mad && toSafeEdge(w, o.x, o.y) < GATE_TRUCE) continue;
      // Bots leave each other be in Heat 1: they are on their way out, and it keeps Haven's streets for beginners.
      // On a raid everybody would rather get out than fight, or half of them were down within the first minute.
      if (o.bot && !o.risen && !mad && !w.battle && (w.raid ? dist(s, o) > RAID.shy : heatAt(o.x, o.y) < 2)) continue;
      consider(o.id, o.x, o.y, o.risen || o.beast?.on ? ZOMBIE_HEAD : STANCES[o.stance].head, !!o.risen, mad ? 0.5 : botWants(w, o.id) ? 0.75 : 1, () => hooks.canSeeSoldier(w, s, o));
    }
  }
  if (!id) {
    if (!old) return;
    old.seen = false;
    const gone = old.dead || w.time - old.seenAt > k.hunt || !w.soldiers.get(old.id)?.alive;
    if (gone || s.inSafe) { b.foe = null; b.spot = null; b.goal = null; }
    return;
  }
  const same = old?.id === id;
  if (!same) k = skillAgainst(w, s, id);
  // Someone new takes a full reaction; someone who ducked out for a moment, half of one.
  if (!same || !old!.seen) {
    const wait = k.react * (0.8 + w.rand() * 0.4) * (dead ? 0.4 : same ? 0.5 : 1);
    b.readyAt = Math.max(b.readyAt, w.time + wait);
    b.burstEnds = 0;
    if (!same) b.spot = null;
  }
  const moved = same && old!.seen ? Math.hypot(x - old!.x, y - old!.y) / (SOLDIER_SPEED * Math.max(0.05, w.time - old!.seenAt)) : 0;
  b.foe = { id, x, y, head, dead, since: same ? old!.since : w.time, seenAt: w.time, seen: true, moving: Math.min(1, moved) };
  b.alarm = null;
}

// ── Fighting ───────────────────────────────────────────────────────────────

function fight(w: World, s: Soldier, b: BotBrain, k: BotSkill, dt: number, wasFiring: boolean): void {
  const foe = b.foe!, inp = s.input, gun = s.guns[s.active], def = WEAPONS[gun.id];
  const d = dist(s, foe);
  const hurt = s.hp + s.armour / 2 < HURT;
  turnTo(s, Math.atan2(foe.y - s.y, foe.x - s.x), k.turn, dt);

  if (s.beast?.on) { maul(w, s, b, k, dt, s.beast.on, d); return; }
  if (wantsBeast(w, s, foe, b.readyAt) && toSafeEdge(w, foe.x, foe.y) > GATE_TRUCE) inp.morph = true;

  // Dry with someone close: draw the other gun instead of standing there reloading.
  if (s.active === 0 && s.reloadUntil && d < 220 && s.guns[1].ammo > 0) inp.swap = 1;
  if (s.active === 1 && s.reloadUntil && s.guns[0].ammo > 0) inp.swap = 0;

  if (foe.dead) {
    // The dead only win up close: back off while shooting (a Bloater needs more room, the King most of all), and never stop to hide.
    const z = w.zombies.find(q => `z:${q.id}` === foe.id);
    const kind = z && kindOf(z), room = kind === 'king' || kind === 'foreman' || kind === 'colossus' ? 8 * TILE : kind === 'bloater' ? 5 * TILE : 3.5 * TILE;
    if (d < room || (hurt && d < 6 * TILE)) backOff(w, s, foe);
    trigger(w, s, b, k, def.auto, def.interval, wasFiring, d);
    return;
  }

  const crowded = shootersAt(w, s, foe.id) >= k.shooters && !w.soldiers.get(foe.id)?.bot;
  const reloading = s.reloadUntil > w.time && inp.swap === null;
  const hide = hurt || reloading || crowded;
  if (hurt && (!foe.seen || w.time - foe.seenAt > 0.5)) patchUp(s, w);

  if (hurt && foe.seen) smokeScreen(w, s, d);
  // A creature that bites: no cover helps against that, only room and lead.
  if (foe.seen && tooNear(w.soldiers.get(foe.id), d)) {
    backOff(w, s, foe);
    if (!crowded) trigger(w, s, b, k, def.auto, def.interval, wasFiring, d);
    return;
  }
  if (!foe.seen && lob(w, s, b, k, d)) return;
  if (!foe.seen && !hide) {
    // Slipped out of sight: go to where they were last, gun up; `sense` gives up after a while.
    if (go(w, s, b, foe.x, foe.y, dt, 0.8)) lookRound(w, s, b, dt);
    if (gun.ammo < def.magazine / 3) inp.reload = true;
    return;
  }
  if (k.cover || hurt) {
    if (!b.spot || b.spot.hide !== hide || w.time > b.spot.until) b.spot = pickSpot(w, s, foe, hide, BEST_RANGE[gun.id]);
    const there = b.spot && (dist(s, b.spot) < 8 || go(w, s, b, b.spot.x, b.spot.y, dt, 1));
    if (there) {
      // Down behind cover between bursts and while hiding, up to shoot.
      const down = hide || (w.time < b.readyAt - 0.15 && b.burstEnds > 0);
      if (b.spot!.low && down) inp.stance = 'crouch';
      else if (!b.spot!.low && !hide) sway(w, s, foe, 0.5);
    }
  } else {
    sway(w, s, foe, 0.45);
    const want = BEST_RANGE[gun.id];
    const to = Math.atan2(foe.y - s.y, foe.x - s.x), push = d > want * 1.2 ? 0.6 : d < want * 0.5 ? -0.6 : 0;
    inp.mx += Math.cos(to) * push; inp.my += Math.sin(to) * push;
  }
  if (!crowded && inp.stance !== 'crouch' && foe.seen) trigger(w, s, b, k, def.auto, def.interval, wasFiring, d);
}

/** As a creature: straight at them, or at arm's length for one that spits. It bites in bouts with the same rests as a gun's, and waits its turn. */
function maul(w: World, s: Soldier, b: BotBrain, k: BotSkill, dt: number, on: BeastOn, d: number): void {
  const foe = b.foe!, inp = s.input, { hit } = FORMS[on.id], plan = beastPlan(on, d);
  const crowded = !foe.dead && shootersAt(w, s, foe.id) >= k.shooters && !w.soldiers.get(foe.id)?.bot;
  if (foe.seen && crowded) { sway(w, s, foe, 0.5); return; }
  if (!foe.seen || d > (plan.stay || hit.reach * 0.7)) go(w, s, b, foe.x, foe.y, dt, 1);
  else if (plan.stay && d < plan.stay * 0.6) backOff(w, s, foe);
  else sway(w, s, foe, 0.5);
  if (!foe.seen || w.time < b.readyAt || Math.abs(angle(Math.atan2(foe.y - s.y, foe.x - s.x) - inp.aim)) > 0.15) return;
  if (plan.big && w.time >= on.moveAt) { inp.toss = d; b.shootingUntil = w.time + 1.5; b.readyAt = w.time + k.rest; return; }
  if (d > hit.reach) return;
  // As long as a burst of a rifle (0.1 s a round): two or three claws, then a breath to run or answer in.
  b.burstEnds ||= w.time + Math.max(hit.every, k.burst * 0.1);
  b.shootingUntil = w.time + 1.5;
  if (w.time < b.burstEnds) { inp.fire = true; return; }
  b.burstEnds = 0;
  if (shoots(on.id)) b.warned = foe.id;
  b.readyAt = w.time + k.rest * (0.7 + w.rand() * 0.6);
}

/** Pull the trigger when ready and on target, in bursts. */
function trigger(w: World, s: Soldier, b: BotBrain, k: BotSkill, auto: boolean, interval: number, wasFiring: boolean, d: number): void {
  const foe = b.foe!;
  if (!foe.seen || w.time < b.readyAt || s.reloadUntil > w.time || d > handStats(w, s).range) return;
  if (Math.abs(angle(Math.atan2(foe.y - s.y, foe.x - s.x) - s.input.aim)) > 0.15) return;
  if (!b.burstEnds) b.burstEnds = w.time + (auto ? k.burst * interval : 0.01);
  if (w.time < b.burstEnds) {
    s.input.fire = auto || !wasFiring;
    b.shootingUntil = w.time + 1.5;
    return;
  }
  b.burstEnds = 0;
  b.warned = foe.id;
  // One-shot guns wait for the bolt or a steady finger; the dead get no long rests.
  b.readyAt = w.time + (auto ? k.rest * (0.7 + w.rand() * 0.6) : Math.max(interval, k.rest * 0.45)) * (foe.dead ? 0.4 : 1);
}

/** Someone sat down behind cover: a frag or a fire where they were last seen moves them. True while waiting to see if they come out, and on the throw. */
function lob(w: World, s: Soldier, b: BotBrain, k: BotSkill, d: number): boolean {
  const foe = b.foe!, def = itemDef(inHand(s)?.id ?? '')?.throwable;
  if (!k.lob || !def || (def.does !== 'blast' && def.does !== 'fire')) return false;
  // Far enough to be safe from it, near enough to reach, over cover but not through a wall.
  if (d > def.range || d < def.radius + TILE || !line(w, s.x, s.y, OVER_COVER, foe.x, foe.y, OVER_COVER)) return false;
  if (toSafeEdge(w, foe.x, foe.y) < GATE_TRUCE ) return false;
  for (const o of w.soldiers.values()) {
    if (o.brain?.foe?.id === foe.id && w.time - o.brain.lobbedAt < LOB_EVERY_S) return false;
    if (o !== s && sameParty(w, s.id, o.id) && dist(o, foe) < def.radius + TILE) return false;
  }
  if (w.time - foe.seenAt < k.lob || w.time < s.nextShotAt || Math.abs(angle(Math.atan2(foe.y - s.y, foe.x - s.x) - s.input.aim)) > 0.05) return true;
  b.lobbedAt = w.time;
  s.input.toss = d;
  return true;
}

/** Badly hurt in the open: a smoke between them and whoever is winning, then `fight` finds a place to hide. */
function smokeScreen(w: World, s: Soldier, d: number): void {
  const held = inHand(s);
  if (!held || itemDef(held.id)?.throwable?.does !== 'smoke' || d < 4 * TILE || w.time < s.nextShotAt || smoked(w, s.x, s.y, s.brain!.foe!.x, s.brain!.foe!.y)) return;
  s.input.toss = 2.5 * TILE;
}

/** How many other bots are shooting at this soldier right now. */
function shootersAt(w: World, s: Soldier, id: string): number {
  let n = 0;
  for (const o of w.soldiers.values()) if (o !== s && o.bot && o.alive && o.brain?.foe?.id === id && o.brain.shootingUntil > w.time) n++;
  return n;
}

/** Killzone's scoring: line of fire from partial cover 40, in the open 20; nearness 20; the gun's range 10. */
function pickSpot(w: World, s: Soldier, foe: Pick<Foe, 'x' | 'y' | 'head'>, hide: boolean, range: number): BotBrain['spot'] {
  const n = w.map.size, tx = Math.floor(s.x / TILE), ty = Math.floor(s.y / TILE);
  let best = { x: s.x, y: s.y, low: false, hide, until: w.time + 2 }, top = -Infinity;
  for (let dy = -SPOT_REACH; dy <= SPOT_REACH; dy++) for (let dx = -SPOT_REACH; dx <= SPOT_REACH; dx++) {
    const x = tx + dx, y = ty + dy, away = Math.hypot(dx, dy);
    if (x < 1 || y < 1 || x >= n - 1 || y >= n - 1 || away > SPOT_REACH) continue;
    const i = y * n + x, t = w.map.tiles[i];
    if (t === Tile.Door || t === Tile.Window || !walkable(w.map, i)) continue;
    const c = centreOf(w.map, i), d = dist(c, foe);
    if (toSafeEdge(w, c.x, c.y) < TILE) continue;
    const open = line(w, c.x, c.y, STANCES.stand.eye, foe.x, foe.y, foe.head);
    const low = open && !line(w, foe.x, foe.y, STANCES.stand.eye, c.x, c.y, STANCES.crouch.head);
    let score = hide ? (open ? (low ? 30 : 0) : 40) : (open ? (low ? 40 : 20) : 0);
    score += 20 * (1 - away / SPOT_REACH) + 10 * (1 - Math.min(1, Math.abs(d - range) / range));
    if (d < 3 * TILE) score -= 25;
    for (const z of w.zombies) if (Math.abs(z.x - c.x) < 3 * TILE && Math.abs(z.y - c.y) < 3 * TILE) score -= 10;
    if (score > top) { top = score; best = { x: c.x, y: c.y, low, hide, until: w.time + 3 + w.rand() * 2 }; }
  }
  return best;
}

/** Side to side, turning back at walls. */
function sway(w: World, s: Soldier, foe: Foe, pace: number): void {
  const side = Math.sin(w.time * 1.7 + s.id.length * 3 + Number(/\d+$/.exec(s.id)?.[0] ?? 0)) > 0 ? 1 : -1;
  const a = Math.atan2(foe.y - s.y, foe.x - s.x) + side * Math.PI / 2;
  s.input.mx = Math.cos(a) * pace; s.input.my = Math.sin(a) * pace;
}

/** Away from it, along whichever open direction leads furthest. */
function backOff(w: World, s: Soldier, foe: { x: number; y: number }): void {
  const away = Math.atan2(s.y - foe.y, s.x - foe.x);
  const shut = w.time < s.combatUntil; // tagged: the safe zone's border is a wall too
  for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3]) {
    const a = away + off;
    const x = s.x + Math.cos(a) * 14, y = s.y + Math.sin(a) * 14;
    if (!circleFree(w.map, x, y, SOLDIER_RADIUS) || (shut && toSafeEdge(w, x, y) < 0)) continue;
    s.input.mx = Math.cos(a); s.input.my = Math.sin(a);
    return;
  }
}

function patchUp(s: Soldier, w: World): boolean {
  if (s.using) return true;
  const med = bestMedicine(s);
  return !!med && applyBagOp(w, s, { op: 'use', uid: med.uid });
}

// ── Nothing to shoot at ────────────────────────────────────────────────────

function calm(w: World, s: Soldier, b: BotBrain, dt: number): void {
  const inp = s.input, gun = s.guns[s.active];
  if (s.active === 1) inp.swap = 0;
  else if (gun.ammo < handStats(w, s).magazine * 0.7) inp.reload = true;

  if (s.inSafe) {
    // Rest up, take bandages, then out again.
    const meds = [...s.inv.items.values()].filter(i => i.id === 'bandage').reduce((n, i) => n + i.qty, 0);
    if (meds < BANDAGES && w.time > b.lootAt) { b.lootAt = w.time + 1; applyBagOp(w, s, { op: 'buy', id: 'bandage' }); }
    if (s.hp < 100) b.waitUntil = Math.max(b.waitUntil, w.time + 1);
  }
  if (w.siege) { holdOut(w, s, b, dt); return; }
  if (w.raid) { raider(w, s, b, dt); return; }
  if (w.battle) { takeZone(w, s, b, dt); return; }
  const lead = leaderOf(w, s);
  if (lead && inPit(lead.x, lead.y)) { lookRound(w, s, b, dt); return; } // no way in there: wait
  if (lead) {
    // In your party: stay a few steps behind you, wherever you go.
    if (dist(s, lead) > 3.5 * TILE) go(w, s, b, lead.x, lead.y, dt, 1); else lookRound(w, s, b, dt);
    if (s.hp < 70 && !s.inSafe) patchUp(s, w);
    return;
  }
  const k = skillAt(s.x, s.y);
  if (b.alarm && !s.inSafe && w.time - b.hurtAt < 3) {
    // Shot by someone unseen: turn to them, and get out of their line first when it is bad.
    turnTo(s, Math.atan2(b.alarm.y - s.y, b.alarm.x - s.x), k.turn, dt);
    if (s.hp < 70) {
      if (!b.spot?.hide || w.time > b.spot.until) b.spot = pickSpot(w, s, { ...b.alarm, head: STANCES.stand.head }, true, BEST_RANGE[gun.id]);
      if ((dist(s, b.spot!) < 8 || go(w, s, b, b.spot!.x, b.spot!.y, dt, 1)) && b.spot!.low) inp.stance = 'crouch';
    }
    return;
  }
  const ill = !!s.infection, weak = s.hp < 70;
  if (!s.inSafe && (ill || weak)) {
    if (s.using) { inp.stance = 'crouch'; lookRound(w, s, b, dt); return; }
    if (patchUp(s, w)) return;
    // Bitten with no antidote, or badly hurt with no bandage: home.
    if (ill || s.hp < HURT) { b.goal = null; b.waitUntil = w.time + 3; if (go(w, s, b, MAP_PX / 2, MAP_PX / 2, dt, 1)) lookRound(w, s, b, dt); return; }
  }
  // A supply drop, or whoever carries it, comes before a noise or a stroll.
  const prize = supplyGoal(w, s);
  if (prize) {
    b.goal = null; b.waitUntil = 0;
    if (prize.pry) { inp.use = true; lookRound(w, s, b, dt); }
    else if (go(w, s, b, prize.x, prize.y, dt, 1)) lookRound(w, s, b, dt);
    return;
  }
  if (b.alarm && !s.inSafe) {
    turnTo(s, Math.atan2(b.alarm.y - s.y, b.alarm.x - s.x), k.turn, dt);
    if (b.alarm.go && toSafeEdge(w, b.alarm.x, b.alarm.y) > GATE_TRUCE) { go(w, s, b, b.alarm.x, b.alarm.y, dt, 0.8); return; }
  }
  // A head to take, or to carry to the Judge.
  const errand = botErrand(w, s);
  if (errand && !(errand.take && s.inSafe)) {
    b.goal = null;
    if (errand.take) inp.use = true;
    else if (go(w, s, b, errand.x, errand.y, dt, 1)) lookRound(w, s, b, dt);
    return;
  }
  // A point to take: into the circle, and stay until the banner is up.
  const point = territoryGoal(w, s);
  if (point) {
    b.goal = null; b.waitUntil = 0;
    if (dist(s, point) < TERRITORY.radius * 0.6 || go(w, s, b, point.x, point.y, dt, 1)) lookRound(w, s, b, dt);
    return;
  }
  if (w.time < b.waitUntil) { if (b.goal && !s.inSafe) inp.stance = 'crouch'; lookRound(w, s, b, dt); return; }
  if (!s.inSafe && w.time >= b.lootAt) { b.lootAt = w.time + 1.5; spotLoot(w, s, b); }
  b.goal ??= patrolGoal(w, b);
  const g = b.goal;
  const reach = g.pile !== undefined || g.crate !== undefined ? LOOT_REACH * 0.8 : TILE * 0.6;
  if (dist(s, g) > reach && !go(w, s, b, g.x, g.y, dt, heatAt(s.x, s.y) < b.beat ? 1 : 0.7)) return;
  if (g.pile !== undefined || g.crate !== undefined) {
    // Only with something in reach: the same key shuts doors.
    if (!s.usePressed && (nearestPile(w, s.x, s.y) || nearestCrate(w, s.x, s.y) !== null)) inp.use = true;
    if (g.pile !== undefined) b.skipPile = g.pile;
    wearFinds(w, s);
    b.waitUntil = w.time + 1; b.goal = null;
    return;
  }
  b.waitUntil = w.time + g.hold;
  // Now and then, where somebody with a price on them was last seen.
  const prey = botHunt(w, s);
  b.goal = prey && toSafeEdge(w, prey.x, prey.y) > GATE_TRUCE ? { x: prey.x, y: prey.y, hold: 4 } : patrolGoal(w, b);
}

/** Zombies vs Humans: patch up, search what lies near, and stay close to the others (sim/siege.ts). */
function holdOut(w: World, s: Soldier, b: BotBrain, dt: number): void {
  const camp = siegeCamp(w, s);
  if (s.hp < 60 && patchUp(s, w)) { s.input.stance = 'crouch'; lookRound(w, s, b, dt); return; }
  // Enough Ash for the gun in hand: to the Anvil with it, between two fights (sim/anvil.ts).
  const anvil = anvilAt(w), cost = nextCost(w, s);
  if (anvil && cost !== null && ashOf(w, s.id) >= cost && w.siege!.phase === 'night') {
    if (atAnvil(w, s)) useAnvil(w, s); else { go(w, s, b, anvil.x, anvil.y, dt, 1); return; }
  }
  if (b.goal && dist(b.goal, camp) > 6 * TILE) { b.goal = null; b.waitUntil = 0; }
  if (w.time < b.waitUntil) { lookRound(w, s, b, dt); return; }
  if (!b.goal) {
    for (let tries = 0; tries < 20 && !b.goal; tries++) {
      const a = w.rand() * Math.PI * 2, r = (1.5 + w.rand() * 3.5) * TILE, i = tileOf(w.map, camp.x + Math.cos(a) * r, camp.y + Math.sin(a) * r);
      if (walkable(w.map, i) && !w.map.openings?.has(i)) b.goal = { ...centreOf(w.map, i), hold: 3 + w.rand() * 5 };
    }
  }
  if (!b.goal || go(w, s, b, b.goal.x, b.goal.y, dt, dist(s, camp) > 6 * TILE ? 1 : 0.6)) { b.waitUntil = w.time + (b.goal?.hold ?? 1); b.goal = null; }
}

/** On a raid (sim/raid.ts): search what lies on the way, patch up, and be out in good time. */
function raider(w: World, s: Soldier, b: BotBrain, dt: number): void {
  const inp = s.input, r = s.raid!;
  if (s.using) { inp.stance = 'crouch'; lookRound(w, s, b, dt); return; }
  if (s.hp < 65 && w.time - b.hurtAt > 2 && patchUp(s, w)) return;
  if (b.alarm && w.time - b.hurtAt < 3) turnTo(s, Math.atan2(b.alarm.y - s.y, b.alarm.x - s.x), 5, dt);
  if (w.time > r.leaveAt || s.hp < HURT) {
    // Time to go, or too weak to stay: the nearer way out.
    const [x, y] = [...r.exits].sort((p, q) => Math.hypot(p[0] - s.x, p[1] - s.y) - Math.hypot(q[0] - s.x, q[1] - s.y))[0];
    b.goal = null;
    if (atExit(s) && Math.hypot(x - s.x, y - s.y) < TILE || go(w, s, b, x, y, dt, 1)) { inp.stance = 'crouch'; lookRound(w, s, b, dt); }
    return;
  }
  if (w.time < b.waitUntil) { lookRound(w, s, b, dt); return; }
  if (w.time >= b.lootAt) { b.lootAt = w.time + 1.5; spotLoot(w, s, b); }
  if (!b.goal) {
    const n = w.map.size;
    for (let tries = 0; tries < 200 && !b.goal; tries++) {
      const i = Math.floor(w.rand() * n * n), c = centreOf(w.map, i);
      if (inDistrict(i % n, Math.floor(i / n)) && !inPit(c.x, c.y) && !irradiated(w.time, c.x, c.y) && walkable(w.map, i) && !w.map.openings?.has(i)) b.goal = { ...c, hold: 1 + w.rand() * 3 };
    }
    if (!b.goal) return;
  }
  const g = b.goal, loot = g.pile !== undefined || g.crate !== undefined;
  if (dist(s, g) > (loot ? LOOT_REACH * 0.8 : TILE * 0.6) && !go(w, s, b, g.x, g.y, dt, 0.8)) return;
  if (loot) {
    if (!s.usePressed && (nearestPile(w, s.x, s.y) || nearestCrate(w, s.x, s.y) !== null)) inp.use = true;
    if (g.pile !== undefined) b.skipPile = g.pile;
    wearFinds(w, s);
  }
  b.waitUntil = w.time + (loot ? 1 : g.hold);
  b.goal = null;
}

/** A zone battle: patch up, then into the zone that needs it and about its circle until it is ours (sim/battle.ts). */
function takeZone(w: World, s: Soldier, b: BotBrain, dt: number): void {
  if (s.hp < 50 && !s.inSafe && patchUp(s, w)) { s.input.stance = 'crouch'; lookRound(w, s, b, dt); return; }
  const nest = buildingInReach(w, sideIn(w, s.id), s.x, s.y, 8 * TILE);
  if (nest && line(w, s.x, s.y, STANCES.stand.eye, nest.x + Math.sign(s.x - nest.x) * TILE, nest.y + Math.sign(s.y - nest.y) * TILE, STANCES.stand.eye)) {
    const a = Math.atan2(nest.y - s.y, nest.x - s.x);
    turnTo(s, a, 6, dt);
    s.input.fire = Math.abs(angle(a - s.input.aim)) < 0.1 && Math.floor(w.time * 2) % 3 !== 0;
    return;
  }
  const z = battleGoal(w, s), k = s.name.length;
  if (dist(s, z) > z.radius * 0.8) {
    b.goal = null;
    const to = wayTo(w, z.id, s);
    if (to) { const a = Math.atan2(to.y - s.y, to.x - s.x); s.input.mx = Math.cos(a); s.input.my = Math.sin(a); turnTo(s, a, 6, dt); openAhead(w, s, a); }
    return;
  }
  if (!b.goal || w.time > b.waitUntil) { const a = k * 2 + w.time; b.goal = { x: z.x + Math.cos(a) * z.radius * 0.6, y: z.y + Math.sin(a) * z.radius * 0.6, hold: 0 }; b.waitUntil = w.time + 3 + w.rand() * 3; }
  if (go(w, s, b, b.goal.x, b.goal.y, dt, 0.7)) lookRound(w, s, b, dt);
}

/** The player this bot follows, when a player leads its party. */
function leaderOf(w: World, s: Soldier): Soldier | null {
  const p = partyOf(w, s.id);
  for (const id of p?.members ?? []) {
    const m = w.soldiers.get(id);
    if (m && !m.bot && m.alive && !m.risen) return m;
  }
  return null;
}

/** Somewhere on their own ring, well away from the gates; one time in three inside a house, for longer. */
function patrolGoal(w: World, b: BotBrain): NonNullable<BotBrain['goal']> {
  const n = w.map.size, house = w.rand() < 0.35;
  for (let tries = 0; tries < 400; tries++) {
    const i = Math.floor(w.rand() * n * n), c = centreOf(w.map, i), t = w.map.tiles[i];
    if (heatAt(c.x, c.y) !== b.beat || inPit(c.x, c.y) || irradiated(w.time, c.x, c.y) || t === Tile.Door || t === Tile.Window || !walkable(w.map, i)) continue;
    if (toSafeEdge(w, c.x, c.y) < GATE_TRUCE + TILE) continue;
    if (house && tries < 300 && !w.map.houseOf?.[i]) continue;
    // Never as long as the dead allow (sim/zombies.ts CAMP_S, 45 s).
    return { ...c, hold: house ? 8 + w.rand() * 14 : 1 + w.rand() * 4 };
  }
  return { x: MAP_PX / 2, y: MAP_PX / 2, hold: 5 };
}

/** A pile or a crate worth a detour. Never a player's own bag, nothing lying in Haven, and nothing a player could be heading for. */
function spotLoot(w: World, s: Soldier, b: BotBrain): void {
  if (b.goal && (b.goal.pile !== undefined || b.goal.crate !== undefined)) return;
  const players = [...w.soldiers.values()].filter(o => !o.bot);
  const good = (p: Pile) => p.id !== b.skipPile && dist(p, s) < 7 * TILE && !(p.of && w.soldiers.get(p.of)?.bot === false)
    && toSafeEdge(w, p.x, p.y) > 0 && !players.some(o => dist(o, p) < CRATE_SHY)
    && line(w, s.x, s.y, STANCES.stand.eye, p.x, p.y, 0.7);
  const pile = w.loot.piles.find(good);
  if (pile) { b.goal = { x: pile.x, y: pile.y, hold: 0, pile: pile.id }; return; }
  if (w.time < b.crateAt || heatAt(s.x, s.y) < 2 || irradiated(w.time, s.x, s.y)) return;
  if (players.some(o => dist(o, s) < CRATE_SHY)) return;
  const crate = nearestCrate(w, s.x, s.y);
  if (crate === null || w.map.stash?.has(crate)) return; // cupboards and wrecks are left for people
  b.crateAt = w.time + CRATE_EVERY_S;
  b.goal = { ...centreOf(w.map, crate), hold: 0, crate };
}

/** Put on better armour from the bag, and swap the start rifle for a found gun. */
function wearFinds(w: World, s: Soldier): void {
  for (const it of [...s.inv.items.values()]) {
    const def = itemDef(it.id);
    if (!def || Object.values(s.inv.equip).includes(it.uid)) continue;
    if (def.kind === 'gear' && def.slot && def.slot !== 'gun' && def.slot !== 'sidearm') {
      const on = equipped(s.inv, def.slot);
      if (!on || (def.gear?.armour ?? 0) > (itemDef(on.id)?.gear?.armour ?? 0)) applyBagOp(w, s, { op: 'equip', uid: it.uid, slot: def.slot });
    } else if (def.gun && def.slot === 'gun' && s.guns[0].id === 'ridgeback' && it.id !== 'ridgeback') {
      applyBagOp(w, s, { op: 'equip', uid: it.uid, slot: 'gun1' });
    }
  }
}

// ── Body ───────────────────────────────────────────────────────────────────

function turnTo(s: Soldier, want: number, rate: number, dt: number): void {
  const off = angle(want - s.input.aim), most = rate * dt;
  s.input.aim = angle(s.input.aim + Math.max(-most, Math.min(most, off)));
}

/** Standing about: glance somewhere new every second or two. */
function lookRound(w: World, s: Soldier, b: BotBrain, dt: number): void {
  if (w.time >= b.lookAt) { b.lookAt = w.time + 1 + w.rand() * 1.5; b.look = s.input.aim + (w.rand() - 0.5) * 4; }
  turnTo(s, b.look, 3, dt);
}

/** Walk to (x, y) round walls and through doors. True on arrival, or when this is as near as it gets. */
function go(w: World, s: Soldier, b: BotBrain, x: number, y: number, dt: number, pace: number): boolean {
  const map = w.map, n = map.size, to = tileOf(map, x, y), here = tileOf(map, s.x, s.y);
  if (Math.hypot(x - s.x, y - s.y) < 8) return true;
  if ((to !== b.pathTo && w.time >= b.pathAt) || (!b.path.length && w.time >= b.pathAt && here !== to)) {
    // Round the safe zones, not through them, unless that is where you are going; shut to you while tagged.
    const tagged = w.time < s.combatUntil && !s.inSafe;
    const o = OUTPOSTS[activeOutpost(w.time).index];
    const zones = w.battle ? [] : [[MAP_PX / 2, HAVEN_RADIUS, MAP_PX / 2], [o.x, OUTPOST_RADIUS, o.y]];
    const cost = (i: number) => {
      const cx = (i % n + 0.5) * TILE, cy = (Math.floor(i / n) + 0.5) * TILE;
      for (const [zx, r, zy] of zones) if ((cx - zx) ** 2 + (cy - zy) ** 2 < (r + TILE) ** 2) return tagged ? Infinity : 3;
      return 0;
    };
    const found = findPath(map, here, to, cost);
    b.path = found.path; b.pathTo = to;
    b.pathAt = w.time + (found.whole ? 0.6 : 2);
    if (!found.path.length && here !== to) return true;
  }
  // Skip corners that can be cut.
  while (b.path.length) {
    const c = centreOf(map, b.path[0]);
    if (Math.hypot(c.x - s.x, c.y - s.y) < 7) { b.path.shift(); continue; }
    if (b.path.length > 1) { const c2 = centreOf(map, b.path[1]); if (clearWalk(map, s.x, s.y, c2.x, c2.y)) { b.path.shift(); continue; } }
    break;
  }
  const next = b.path.length ? centreOf(map, b.path[0]) : { x, y };
  if (!b.path.length && (here !== to || !clearWalk(map, s.x, s.y, x, y))) return true;
  const a = Math.atan2(next.y - s.y, next.x - s.x), left = Math.hypot(next.x - s.x, next.y - s.y);
  // Ease into the last step so nobody jitters over a point.
  const v = Math.min(pace, left / (SOLDIER_SPEED * dt));
  s.input.mx = Math.cos(a) * v; s.input.my = Math.sin(a) * v;
  if (!b.foe && !b.alarm) turnTo(s, a, 6, dt);
  openAhead(w, s, a);
  return false;
}

/** A shut door in the way. */
function openAhead(w: World, s: Soldier, a: number): void {
  if (circleFree(w.map, s.x + Math.cos(a) * 8, s.y + Math.sin(a) * 8, SOLDIER_RADIUS)) return;
  const door = nearestOpening(w, s.x + Math.cos(a) * 14, s.y + Math.sin(a) * 14, q => q.kind === 'door' && !q.open && !q.broken && q.planks === 0);
  if (door) toggleDoor(w, door, s.id);
}

/** Walking but getting nowhere for a second: step aside and find another way. */
function unstick(w: World, s: Soldier, b: BotBrain): void {
  const inp = s.input;
  if (w.time < b.nudgeUntil) { inp.mx = Math.cos(b.nudge); inp.my = Math.sin(b.nudge); return; }
  const walking = Math.hypot(inp.mx, inp.my) > 0.3;
  if (!walking || Math.hypot(s.x - b.markX, s.y - b.markY) > 16) { b.markX = s.x; b.markY = s.y; b.markAt = w.time; return; }
  if (w.time - b.markAt < 1) return;
  b.markAt = w.time;
  b.nudge = w.rand() * Math.PI * 2; b.nudgeUntil = w.time + 0.35;
  b.path = []; b.pathTo = -1; b.pathAt = w.time + 0.35; b.spot = null;
}
