/**
 * world.ts — the Warfare simulation: soldiers, guns, Walkers, Haven rules and kills.
 *
 * Pure TypeScript with no DOM, so the same file runs in the browser today (one local front with
 * stand-in bots) and on the game server later (design doc: "the server decides everything").
 * Clients only ever send a SoldierInput; everything else is decided here.
 *
 *   const w = createWorld(seed);
 *   const me = addSoldier(w, 'you', 'Guest 1234', false);
 *   setInput(w, me.id, input);   // every frame
 *   step(w, 1 / 60);             // fixed steps
 *   w.events                     // shots, hits and kills since the last drain
 */
import {
  createArmory, dropGun, gunDamage, gunHit, gunPlayerKill, gunRecord, gunShot, gunSummary, gunZombieKill, issueGun,
  nameGun, settleKillLoot, type Armory, type GunSummary,
} from './guns';
import { createLedger, record, type Ledger } from './ledger';
import { coverOf, placeProps } from './props';
import { attachCover, buildAshfall, circleFree, rayToWall, rng, Tile, tileAt, type WarMap } from './map';
import { batter, blockingOpening, shatterAlong, soldierOpenings, toggleDoor, zombieWaypoint, nearestOpening } from './openings';
import { CLIMB_SPEED, PLANKS_CARRIED } from './houses';
import { createParties, partyKill, sameParty, type Parties } from './party';
import { bagTick, freshBag, handStats, handsToBag, loadFromBag, reserveAmmo } from './bag';
import { equipped, type Inventory } from './inventory';
import { itemDef } from './items';
import { challengesTick, type Daily } from './challenges';
import { createLoot, deathDrop, lootTick, nearestCrate, nearestPile, searchCrate, takeFromPile, zombieDrop, type LootState } from './loot';
import {
  BOT_AIM_ERROR, BOT_COUNT, BOT_RETREAT_HP, BOT_SIGHT, COMBAT_TAG_S, HAVEN_RADIUS, HAVEN_REGEN_PER_S,
  HEAT_HP_STEP, heatAt, MAP_PX, RESPAWN_S, SOLDIER_HP, SOLDIER_RADIUS, SOLDIER_SPEED, SPAWN_SHIELD_S,
  SWAP_S, TILE, WALKER, activeOutpost, OUTPOST_RADIUS, OUTPOSTS, AWARENESS, VISION_FOV, VISION_RANGE, WeaponId, WEAPONS, ZOMBIE_RADIUS, ZOMBIE_SPAWN_MIN_DIST, ZOMBIE_TARGET, NIGHT_KIT,
  STANCES, ZOMBIE_HEAD, type Stance,
} from './rules';
import { createSupply, pryCrate, supplyGoal, supplyTick, type SupplyNews, type SupplyState } from './supply';
import {
  bloaterBlast, createUndead, docIvyCures, infect, GUN_NOISE, kindOf, makeNoise, newZombieStats, rise, RISEN, risenStep, undeadTick, ZOMBIE_TYPES, zombieSpeed,
  type Infection, type RisenState, type UndeadKind, type UndeadState, type ZombieKind, clockAt,
} from './zombies';

export interface SoldierInput {
  /** Movement, each axis −1..1 (a stick can give anything in between). */
  mx: number;
  my: number;
  /** Aim angle in radians, world space. */
  aim: number;
  fire: boolean;
  reload: boolean;
  /** Switch to slot 0 (main) or 1 (secondary). */
  swap: 0 | 1 | null;
  /** Ask for a stance (stand, crouch, prone); null or missing keeps the current one. */
  stance?: Stance | null;
  /** Open or shut the nearest door (acts on the press, sim/openings.ts). */
  use?: boolean;
  /** Hold to nail a plank over the nearest door or window. */
  barricade?: boolean;
}

export interface GunState {
  id: WeaponId;
  ammo: number;
  /** The physical gun (sim/guns.ts): its serial, kill record and lineage. */
  serial: string;
}

/** The start kit, by slot: what a fresh soldier is handed. */
const START_KIT: readonly [WeaponId, WeaponId] = ['ridgeback', 'warden'];

export interface Soldier {
  id: string;
  name: string;
  bot: boolean;
  x: number;
  y: number;
  aim: number;
  hp: number;
  /** Armour soaks hits before health (none in the sim yet: the HUD shows the empty orb). */
  armour: number;
  maxArmour: number;
  alive: boolean;
  respawnAt: number;
  guns: [GunState, GunState];
  active: 0 | 1;
  nextShotAt: number;
  reloadUntil: number;
  /** Shot or was shot outside a safe zone until this time: Haven's border blocks them. */
  combatUntil: number;
  shieldUntil: number;
  /** In Haven or the open Outpost: cannot fire or be hurt. */
  inSafe: boolean;
  /** Standing, crouched or prone: sets speed, how far you see, and whether low cover hides you. */
  stance: Stance;
  /** Kills this life: players and zombies. Reset on death. */
  kills: number;
  zombieKills: number;
  killedBy: string | null;
  input: SoldierInput;
  firePressed: boolean;
  /** Bot brain. */
  goalX: number;
  goalY: number;
  thinkAt: number;
  /** Died to the dead: playing a zombie for a minute (sim/zombies.ts). */
  risen?: RisenState | null;
  /** Planks carried for barricading, the `use` key last step, and seconds into the plank being nailed. */
  planks: number;
  usePressed: boolean;
  boarding: number;
  /** Bitten and still alive: cured by Doc Ivy in Haven, or you turn when the clock runs out (sim/zombies.ts). */
  infection?: Infection | null;
  /** The bag and what is worn and held (sim/inventory.ts, sim/bag.ts). */
  inv: Inventory;
  /** Rises on every bag change, so the Bag screen and the server's bag message redraw only then. */
  invRev?: number;
  /** Banked Scrap: yours for good, kept through death (sim/loot.ts bankValuables). */
  scrap?: number;
  /** Gun finishes bought with Scrap (sim/skins.ts): yours for good, like the Scrap. */
  skins?: string[];
  /** Crates searched since the last rare find (sim/loot.ts RARE_PITY). */
  pity?: number;
  /** Medicine being used: item id and when it takes effect (sim/bag.ts). */
  using?: { id: string; until: number } | null;
  /** Seconds into prying a supply crate open (sim/supply.ts). */
  prying?: number;
  /** Today's challenges so far (sim/challenges.ts); players only. */
  daily?: Daily;
}

export interface Zombie {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  heat: number;
  targetId: string | null;
  biteAt: number;
  wander: number;
  /** Heard a shot: walk toward this point until it is reached or a soldier is seen. */
  noiseX: number;
  noiseY: number;
  noiseUntil: number;
  /** Walker, Runner or Bloater (sim/zombies.ts); missing means Walker. */
  kind?: ZombieKind;
}

export type WarEvent =
  | { type: 'shot'; by: string; weapon: WeaponId; x1: number; y1: number; x2: number; y2: number }
  // For a soldier hit: who was hit, and where the shot came from (fromX/fromY are left out for a silenced gun
  // once the server filters it, so the victim only gets a rough direction).
  | { type: 'hit'; x: number; y: number; zombie: boolean; victim?: string; fromX?: number; fromY?: number; silenced?: boolean }
  | { type: 'kill'; killer: string; killerName: string; victim: string; victimName: string; weapon: WeaponId; asZombie?: boolean }
  | { type: 'zombieKill'; killer: string; x: number; y: number }
  | { type: 'death'; victim: string; by: string }
  | { type: 'bite'; target: string }
  | { type: 'infected'; victim: string; by: UndeadKind }
  | { type: 'bitten'; victim: string; until: number }
  | { type: 'cured'; victim: string }
  | { type: 'blast'; x: number; y: number }
  // A supply drop (sim/supply.ts): who opened it or carries the mark, and the item ids that came out.
  | { type: 'supply'; what: SupplyNews; x: number; y: number; by?: string; byName?: string; got?: string[] }
  // A daily challenge done and paid (sim/challenges.ts).
  | { type: 'challenge'; who: string; id: string; pay: number }
  // A door or window changed (sim/openings.ts): tile index and packed state (houses.ts openingState).
  | { type: 'opening'; i: number; s: number; why: 'open' | 'close' | 'plank' | 'unplank' | 'break' | 'damage' };

export interface World {
  time: number;
  map: WarMap;
  soldiers: Map<string, Soldier>;
  zombies: Zombie[];
  events: WarEvent[];
  /** Every shot, hit, kill, death, reload, swap and zone crossing, plus running totals (sim/ledger.ts). */
  ledger: Ledger;
  /** Every gun ever made on this front, with its record and lineage (sim/guns.ts). */
  armory: Armory;
  rand: () => number;
  nextZombieId: number;
  spawnCheckAt: number;
  /** Camping watch and the day/night log (sim/zombies.ts). */
  undead: UndeadState;
  /** Parties of up to four (sim/party.ts): no friendly fire inside one. */
  parties: Parties;
  /** Loot on the ground, crates searched, item ids (sim/loot.ts). */
  loot: LootState;
  /** The supply drop out there now, and who carries the last one home (sim/supply.ts). */
  supply: SupplyState;
  /** Last ledger row counted toward the daily challenges (sim/challenges.ts). */
  dailySeq: number;
}

const CX = MAP_PX / 2;
const CY = MAP_PX / 2;
const BOT_NAMES = ['Vex', 'Kilo-4', 'Rook', 'Sable', 'Mako', 'Juno', 'Brask', 'Tally', 'Onyx', 'Quill'];

export const idleInput = (): SoldierInput => ({ mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null });

/**
 * `startTime` is the world clock in seconds. Clients pass wall-clock time so the Outpost rotation
 * is the same for everyone (and matches the server once fronts are live).
 */
export function createWorld(seed: number, bots = BOT_COUNT, startTime = 0): World {
  const w: World = {
    time: startTime,
    map: withCover(buildAshfall(seed)),
    soldiers: new Map(),
    zombies: [],
    events: [],
    ledger: createLedger(),
    armory: createArmory(),
    rand: rng(seed ^ 0x9e3779b9),
    nextZombieId: 1,
    spawnCheckAt: 0,
    undead: createUndead(),
    parties: createParties(),
    loot: createLoot(),
    supply: createSupply(startTime),
    dailySeq: 0,
  };
  for (let i = 0; i < bots; i++) addSoldier(w, `bot-${i}`, BOT_NAMES[i % BOT_NAMES.length], true);
  for (let i = 0; i < ZOMBIE_TARGET; i++) spawnZombie(w, true);
  return w;
}

/** Ashfall with its solid props (sandbags, cars, hedgehogs, lamps, tents) turned into collision and low cover. */
function withCover(map: WarMap): WarMap {
  attachCover(map, coverOf(placeProps(map)));
  return map;
}

export function inHaven(x: number, y: number): boolean {
  return Math.hypot(x - CX, y - CY) < HAVEN_RADIUS;
}

/** Inside Haven or inside the Outpost that is safe right now. */
export function inSafeZone(x: number, y: number, t: number): boolean {
  if (inHaven(x, y)) return true;
  const o = OUTPOSTS[activeOutpost(t).index];
  return Math.hypot(x - o.x, y - o.y) < OUTPOST_RADIUS;
}

export function addSoldier(w: World, id: string, name: string, bot: boolean): Soldier {
  const s: Soldier = {
    id, name, bot, x: CX, y: CY, aim: 0, hp: SOLDIER_HP, armour: 0, maxArmour: 100, alive: true, respawnAt: 0,
    guns: [{ id: START_KIT[0], ammo: 0, serial: '' }, { id: START_KIT[1], ammo: 0, serial: '' }],
    active: 0, nextShotAt: 0, reloadUntil: 0, combatUntil: 0, shieldUntil: 0, inSafe: true, stance: 'stand',
    kills: 0, zombieKills: 0, killedBy: null, input: idleInput(), firePressed: false,
    goalX: CX, goalY: CY, thinkAt: 0, planks: PLANKS_CARRIED, usePressed: false, boarding: 0,
    inv: null as unknown as Inventory,
  };
  placeInHaven(w, s);
  w.soldiers.set(id, s);
  record(w.ledger, { t: w.time, kind: 'spawn', actor: id, x: s.x, y: s.y });
  rearm(w, s);
  freshBag(w, s);
  return s;
}

export function setInput(w: World, id: string, input: SoldierInput): void {
  const s = w.soldiers.get(id);
  if (s) s.input = input;
}

function placeInHaven(w: World, s: Soldier): void {
  for (let i = 0; i < 40; i++) {
    const a = w.rand() * Math.PI * 2;
    const r = w.rand() * (HAVEN_RADIUS - 2 * TILE);
    const x = CX + Math.cos(a) * r, y = CY + Math.sin(a) * r;
    if (circleFree(w.map, x, y, SOLDIER_RADIUS)) { s.x = x; s.y = y; return; }
  }
  s.x = CX; s.y = CY;
}

/** Advance the world by dt seconds. */
export function step(w: World, dt: number): void {
  w.time += dt;
  for (const s of w.soldiers.values()) {
    if (!s.alive) {
      if (w.time >= s.respawnAt) respawn(w, s);
      continue;
    }
    if (s.risen) { risenStep(w, s, dt, undeadHooks); continue; }
    if (s.bot) think(w, s);
    moveSoldier(w, s, dt);
    if (!pryCrate(w, s, dt)) {
      soldierLoot(w, s);
      soldierOpenings(w, s, dt);
    }
    useGun(w, s);
    bagTick(w, s);
    if (s.infection && !docIvyCures(w, s) && w.time >= s.infection.until) turn(w, s);
  }
  for (const z of w.zombies) moveZombie(w, z, dt);
  if (w.time >= w.spawnCheckAt) {
    w.spawnCheckAt = w.time + 1;
    if (w.zombies.length < ZOMBIE_TARGET) spawnZombie(w, false);
  }
  undeadTick(w);
  lootTick(w);
  supplyTick(w);
  challengesTick(w);
}

/**
 * The use key on loot: a crate or a pile within reach and nearer than any door takes the press
 * (search the crate, or take what fits from the pile); otherwise it goes to the door as before.
 */
function soldierLoot(w: World, s: Soldier): void {
  const press = !!s.input.use && !s.usePressed;
  if (!press) return;
  const pile = nearestPile(w, s.x, s.y);
  const crate = pile ? null : nearestCrate(w, s.x, s.y);
  if (!pile && crate === null) return;
  const door = nearestOpening(w, s.x, s.y, d => d.kind === 'door' && !d.broken && d.planks === 0);
  if (door) {
    const n = w.map.size;
    const dd = Math.hypot((door.i % n + 0.5) * TILE - s.x, (Math.floor(door.i / n) + 0.5) * TILE - s.y);
    const ld = pile ? Math.hypot(pile.x - s.x, pile.y - s.y) : Math.hypot((crate! % n + 0.5) * TILE - s.x, (Math.floor(crate! / n) + 0.5) * TILE - s.y);
    if (dd < ld) return;
  }
  s.usePressed = true; // the door code sees no new press this step
  if (pile) takeFromPile(w, s, pile); else searchCrate(w, s, crate!);
  s.invRev = (s.invRev ?? 0) + 1;
}

const undeadHooks = {
  inSafeZone,
  bite: (w: World, victim: Soldier, dmg: number, by: Soldier) => {
    victim.combatUntil = w.time + COMBAT_TAG_S;
    // Grabbed: a bitten soldier flinches and can't fire for a moment, so up close the dead win and at
    // range the gun does (the Left 4 Dead rule: an infected that reaches you pins you).
    victim.nextShotAt = Math.max(victim.nextShotAt, w.time + RISEN.flinch);
    w.events.push({ type: 'bite', target: victim.id });
    record(w.ledger, { t: w.time, kind: 'bite', actor: victim.id, target: by.id, zombieType: 'risen', asZombie: true, x: victim.x, y: victim.y, dmg, hpAfter: Math.max(0, victim.hp - dmg) });
    damageSoldier(w, victim, dmg, by, null);
    infect(w, victim, by.id, 'risen');
  },
  respawn: (w: World, s: Soldier) => respawn(w, s),
  smash: (w: World, s: Soldier, aim: number, dmg: number) => {
    const o = blockingOpening(w, s, aim);
    if (!o) return false;
    batter(w, s.id, o, dmg);
    return true;
  },
};

function respawn(w: World, s: Soldier): void {
  s.alive = true;
  s.hp = SOLDIER_HP;
  s.guns[0].ammo = WEAPONS[s.guns[0].id].magazine;
  s.guns[1].ammo = WEAPONS[s.guns[1].id].magazine;
  rearm(w, s);
  s.active = 0;
  s.reloadUntil = 0;
  s.combatUntil = 0;
  s.kills = 0;
  s.zombieKills = 0;
  s.killedBy = null;
  s.inSafe = true;
  s.risen = null;
  s.planks = PLANKS_CARRIED;
  s.boarding = 0;
  s.infection = null;
  s.using = null;
  s.prying = 0;
  placeInHaven(w, s);
  freshBag(w, s);
  record(w.ledger, { t: w.time, kind: 'spawn', actor: s.id, x: s.x, y: s.y });
}

/** A fresh start-kit gun in every slot whose gun this soldier no longer holds (lost on death, or new). */
function rearm(w: World, s: Soldier): void {
  for (const slot of [0, 1] as const) {
    if (gunRecord(w.armory, s.guns[slot].serial)?.holder === s.id) continue;
    const id = START_KIT[slot];
    s.guns[slot] = { id, ammo: WEAPONS[id].magazine, serial: issueGun(w.armory, w.ledger, w.time, id, s).serial };
  }
}

/** The HUD's and gun card's view of the gun in this soldier's hands. */
export function activeGunSummary(w: World, id: string): GunSummary | null {
  const s = w.soldiers.get(id);
  return s ? gunSummary(w.armory, s.guns[s.active].serial, s.id) : null;
}

/** Name the gun in your hands: only its first Veteran owner, once. */
export function nameActiveGun(w: World, id: string, name: string): boolean {
  const s = w.soldiers.get(id);
  return !!s && nameGun(w.armory, w.ledger, w.time, s.guns[s.active].serial, s, name);
}

export function moveSoldier(w: World, s: Soldier, dt: number): void {
  const inp = s.input;
  s.aim = inp.aim;
  let mx = inp.mx, my = inp.my;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  const want = s.risen ? 'stand' : inp.stance ?? s.stance;
  if (want !== s.stance && STANCES[want]) {
    s.stance = want;
    record(w.ledger, { t: w.time, kind: 'stance', actor: s.id, x: s.x, y: s.y, name: want });
  }
  const speed = SOLDIER_SPEED * dt * (s.risen ? 1 : STANCES[s.stance].speed) * climbing(w, s.x, s.y);
  const tagged = w.time < s.combatUntil;
  const tryMove = (nx: number, ny: number) => {
    if (!circleFree(w.map, nx, ny, SOLDIER_RADIUS)) return false;
    // Combat tag: a tagged soldier outside Haven cannot step in.
    if (tagged && !s.inSafe && inSafeZone(nx, ny, w.time)) return false;
    s.x = nx; s.y = ny;
    return true;
  };
  const x0 = s.x, y0 = s.y;
  if (mx) tryMove(s.x + mx * speed, s.y);
  if (my) tryMove(s.x, s.y + my * speed);
  // Stopped dead on something round (a sandbag end, barrel, lamp post)? Ease round it the way action games
  // do: try the same step turned 30°, then 60°, either side. A flat wall head-on still stops you.
  if ((mx || my) && Math.hypot(s.x - x0, s.y - y0) < speed * 0.25) {
    const a = Math.atan2(my, mx), step = Math.hypot(mx, my) * speed;
    for (const turn of [0.52, -0.52, 1.05, -1.05]) if (tryMove(s.x + Math.cos(a + turn) * step, s.y + Math.sin(a + turn) * step)) break;
  }

  const wasIn = s.inSafe;
  s.inSafe = inSafeZone(s.x, s.y, w.time);
  if (wasIn && !s.inSafe) s.shieldUntil = w.time + SPAWN_SHIELD_S;
  if (wasIn !== s.inSafe) record(w.ledger, { t: w.time, kind: s.inSafe ? 'enterSafe' : 'leaveSafe', actor: s.id, x: s.x, y: s.y });
  if (s.inSafe) {
    s.combatUntil = 0;
    s.hp = Math.min(SOLDIER_HP, s.hp + HAVEN_REGEN_PER_S * dt);
    s.armour = Math.min(s.maxArmour, s.armour + HAVEN_REGEN_PER_S * dt);
  }
}

/** Climbing through an empty window frame is slow (sim/houses.ts CLIMB_SPEED). */
function climbing(w: World, x: number, y: number): number {
  return tileAt(w.map, Math.floor(x / TILE), Math.floor(y / TILE)) === Tile.Window ? CLIMB_SPEED : 1;
}

function useGun(w: World, s: Soldier): void {
  const inp = s.input;
  if (inp.swap !== null && inp.swap !== s.active) {
    s.active = inp.swap;
    s.reloadUntil = 0;
    record(w.ledger, { t: w.time, kind: 'swap', actor: s.id, weapon: s.guns[s.active].id, x: s.x, y: s.y });
    s.nextShotAt = Math.max(s.nextShotAt, w.time + SWAP_S * handStats(w, s).swapMul);
  }
  const gun = s.guns[s.active];
  const def = WEAPONS[gun.id];
  // The gun as it is: attachments change spread, reach, magazine, reload and noise (sim/items.ts).
  const st = handStats(w, s);
  if (s.reloadUntil && w.time >= s.reloadUntil) {
    loadFromBag(w, s, st.magazine);
    s.reloadUntil = 0;
    record(w.ledger, { t: w.time, kind: 'reload', actor: s.id, weapon: gun.id, x: s.x, y: s.y });
  }
  // Reloading needs rounds of the gun's calibre in the bag (bots carry endless rounds).
  const canReload = gun.ammo < st.magazine && reserveAmmo(s) > 0;
  if (inp.reload && !s.reloadUntil && canReload) s.reloadUntil = w.time + st.reloadS;

  const pressedNow = inp.fire && !s.firePressed;
  s.firePressed = inp.fire;
  if (!inp.fire || s.inSafe || s.reloadUntil || w.time < s.nextShotAt) return;
  if (!def.auto && !pressedNow) return;
  if (gun.ammo <= 0) { if (canReload) s.reloadUntil = w.time + st.reloadS; return; }

  gun.ammo--;
  s.nextShotAt = w.time + def.interval;
  s.shieldUntil = 0;
  s.combatUntil = w.time + COMBAT_TAG_S;
  if (gun.ammo === 0 && reserveAmmo(s) > 0) s.reloadUntil = w.time + st.reloadS;
  gunShot(w.armory, gun.serial);
  const dmg = gunDamage(w.armory, gun.serial, gun.id);
  // Gunfire draws the dead: the louder the gun, the wider the circle (a can cuts it).
  makeNoise(w, s.x, s.y, GUN_NOISE[gun.id] * st.noiseMul);
  // A shotgun fires several pellets, each its own ray.
  for (let p = 0; p < (def.pellets ?? 1); p++) fireRay(w, s, gun, st.spread, st.range, st.silenced, dmg);
}

/** One bullet or pellet along the aim line: walls, low cover, then the nearest body it meets. */
function fireRay(w: World, s: Soldier, gun: GunState, spread: number, range: number, silenced: boolean, dmg: number): void {
  const a = s.aim + (w.rand() * 2 - 1) * spread + (s.bot ? (w.rand() * 2 - 1) * BOT_AIM_ERROR : 0);
  const dx = Math.cos(a), dy = Math.sin(a);
  const ox = s.x + dx * (SOLDIER_RADIUS + 4), oy = s.y + dy * (SOLDIER_RADIUS + 4);
  // Walls stop every shot; a crate stops it only where the shot passes below its top (fired low, or aimed
  // down at someone low behind it). Standing, you shoot over crates.
  const eye = STANCES[s.stance].eye;
  let dist = rayToWall(w.map, ox, oy, dx, dy, range, eye);

  // Bodies on the line, nearest first: a zombie or another soldier who can be hurt.
  let hitZ: Zombie | null = null;
  let hitS: Soldier | null = null;
  const bodies: { t: number; z?: Zombie; o?: Soldier; head: number }[] = [];
  for (const z of w.zombies) {
    const t = rayCircle(ox, oy, dx, dy, z.x, z.y, ZOMBIE_RADIUS);
    if (t !== null && t < dist) bodies.push({ t, z, head: ZOMBIE_HEAD });
  }
  for (const o of w.soldiers.values()) {
    if (o === s || !o.alive || sameParty(w, s.id, o.id)) continue; // shots pass through your party
    const t = rayCircle(ox, oy, dx, dy, o.x, o.y, SOLDIER_RADIUS);
    if (t !== null && t < dist) bodies.push({ t, o, head: o.risen ? ZOMBIE_HEAD : STANCES[o.stance].head });
  }
  bodies.sort((p, q) => p.t - q.t);
  for (const b of bodies) {
    // Low behind a crate: the shot meets the crate first.
    const cover = rayToWall(w.map, ox, oy, dx, dy, b.t, eye, b.head);
    if (cover < b.t) { dist = cover; break; }
    dist = b.t;
    if (b.z) hitZ = b.z; else hitS = b.o!;
    break;
  }
  const x2 = ox + dx * dist, y2 = oy + dy * dist;
  shatterAlong(w, ox, oy, dx, dy, dist, s.id);
  w.events.push({ type: 'shot', by: s.id, weapon: gun.id, x1: ox, y1: oy, x2, y2 });
  record(w.ledger, { t: w.time, kind: 'shot', actor: s.id, weapon: gun.id, serial: gun.serial, x: s.x, y: s.y, dist });

  if (hitZ) {
    hitZ.hp -= dmg;
    gunHit(w.armory, gun.serial, dmg);
    hitZ.targetId = s.id;
    w.events.push({ type: 'hit', x: x2, y: y2, zombie: true });
    const zid = `z:${hitZ.id}`;
    const zombieType = kindOf(hitZ);
    record(w.ledger, { t: w.time, kind: 'hit', actor: s.id, target: zid, weapon: gun.id, serial: gun.serial, x: x2, y: y2, dmg, hpAfter: Math.max(0, hitZ.hp), dist, zombieType });
    if (hitZ.hp <= 0 && w.zombies.includes(hitZ)) {
      w.zombies.splice(w.zombies.indexOf(hitZ), 1);
      s.zombieKills++;
      partyKill(w, s.id, true);
      w.events.push({ type: 'zombieKill', killer: s.id, x: hitZ.x, y: hitZ.y });
      const kp = gunZombieKill(w.armory, w.ledger, w.time, gun.serial, zombieType, dist, hitZ);
      record(w.ledger, { t: w.time, kind: 'zombieKill', actor: s.id, target: zid, weapon: gun.id, serial: gun.serial, kp, x: hitZ.x, y: hitZ.y, dist, zombieType });
      zombieDrop(w, zombieType, hitZ.x, hitZ.y);
      const dead = hitZ;
      if (zombieType === 'bloater') bloaterBlast(w, dead, (v, d) => damageSoldier(w, v, d, null, null, 0, dead), v => canBeHurt(w, v));
    }
  } else if (hitS) {
    if (canBeHurt(w, hitS)) {
      hitS.combatUntil = w.time + COMBAT_TAG_S;
      w.events.push({ type: 'hit', x: x2, y: y2, zombie: false, victim: hitS.id, fromX: s.x, fromY: s.y, silenced });
      record(w.ledger, { t: w.time, kind: 'hit', actor: s.id, target: hitS.id, weapon: gun.id, serial: gun.serial, x: x2, y: y2, dmg, hpAfter: Math.max(0, hitS.hp - dmg), dist });
      gunHit(w.armory, gun.serial, dmg);
      damageSoldier(w, hitS, dmg, s, gun.id, dist);
    }
  }
}

function canBeHurt(w: World, s: Soldier): boolean {
  return s.alive && !s.inSafe && w.time >= s.shieldUntil;
}

/**
 * `by` is the soldier who did it (a risen soldier's bite included), or null for a zombie, which is
 * passed as `zombie`. Dying to the dead, a zombie or a risen soldier, makes you rise (sim/zombies.ts);
 * a risen soldier shot down counts as a zombie kill for the shooter and goes back to the normal timer.
 */
function damageSoldier(w: World, s: Soldier, dmg: number, by: Soldier | null, weapon: WeaponId | null, dist = 0, zombie?: Zombie, turned?: Infection): void {
  if (by && sameParty(w, by.id, s.id)) return; // no friendly fire inside a party (sim/party.ts)
  // Dead flesh: a risen soldier takes half damage, so the minute is a fight and not a one-second
  // execution by the nearest rifle (owner playtest, 2026-12-19).
  if (s.risen) dmg *= RISEN.hurt;
  // Worn armour (helmet, plate carrier: sim/items.ts) soaks hits before health; it refills in safe zones.
  const soak = turned ? 0 : Math.min(s.armour, dmg);
  s.armour -= soak;
  dmg -= soak;
  s.hp -= dmg;
  if (s.hp > 0) return;
  s.hp = 0;
  s.alive = false;
  s.respawnAt = w.time + RESPAWN_S;
  s.killedBy = by ? by.name : null;
  s.firePressed = false;
  const wasRisen = !!s.risen;
  s.risen = null;
  s.infection = null;
  const undead: UndeadKind | undefined = zombie ? kindOf(zombie) : by?.risen ? 'risen' : turned?.byKind;
  const lost = s.guns[s.active];
  if (by && wasRisen) {
    by.zombieKills++;
    partyKill(w, by.id, true);
    w.events.push({ type: 'zombieKill', killer: by.id, x: s.x, y: s.y });
    const used = by.guns[by.active].serial;
    const kp = by.risen ? 0 : gunZombieKill(w.armory, w.ledger, w.time, used, 'walker', dist, s);
    record(w.ledger, { t: w.time, kind: 'zombieKill', actor: by.id, target: s.id, weapon: weapon ?? undefined, serial: used, kp, x: s.x, y: s.y, dist, zombieType: 'risen' });
  } else if (by && by.risen) {
    // A soldier playing a zombie bit this one to death: no gun changes hands.
    by.risen.kills++;
    w.events.push({ type: 'kill', killer: by.id, killerName: by.name, victim: s.id, victimName: s.name, weapon: weapon ?? 'ridgeback', asZombie: true });
    record(w.ledger, { t: w.time, kind: 'kill', actor: by.id, target: s.id, x: s.x, y: s.y, dist, asZombie: true, zombieType: 'risen' });
    dropGun(w.armory, w.ledger, w.time, lost.serial, s);
  } else if (by) {
    by.kills++;
    partyKill(w, by.id, false);
    w.events.push({ type: 'kill', killer: by.id, killerName: by.name, victim: s.id, victimName: s.name, weapon: weapon ?? 'ridgeback' });
    const used = by.guns[by.active].serial;
    const kp = gunPlayerKill(w.armory, w.ledger, w.time, used, s, gunRecord(w.armory, lost.serial)?.tier ?? 0, dist);
    record(w.ledger, { t: w.time, kind: 'kill', actor: by.id, target: s.id, weapon: weapon ?? undefined, serial: used, kp, x: s.x, y: s.y, dist });
    // The killer takes the gun from the victim's hands, record and attachments and all (sim/guns.ts).
    const slot = WEAPONS[lost.id].slot;
    const kept = settleKillLoot(w.armory, w.ledger, w.time, by.guns[slot].serial, lost.serial, by);
    if (kept === lost.serial) by.guns[slot] = { id: lost.id, ammo: lost.ammo, serial: lost.serial };
    handsToBag(w, by); // the gun the killer let go lands at their feet
  } else {
    dropGun(w.armory, w.ledger, w.time, lost.serial, s);
  }
  // Bank it or lose it: the bag and worn gear fall in a drop bag here, with a gun that left their hands.
  deathDrop(w, s);
  const killer = by ? by.id : turned ? turned.by : `z:${zombie?.id ?? 0}`;
  record(w.ledger, { t: w.time, kind: 'death', actor: s.id, target: killer, weapon: weapon ?? undefined, x: s.x, y: s.y, ...(undead ? { zombieType: undead } : {}) });
  w.events.push({ type: 'death', victim: s.id, by: by && !by.risen ? by.id : 'zombie' });
  // Killed by the dead: you rise and play a zombie for a minute (not when you were already one).
  if (undead && !wasRisen) rise(w, s, killer, undead);
}

/** The infection ran out: you die where you stand and rise as the dead (shields and safe zones don't help). */
function turn(w: World, s: Soldier): void {
  const inf = s.infection!;
  record(w.ledger, { t: w.time, kind: 'turned', actor: s.id, target: inf.by, zombieType: inf.byKind, x: s.x, y: s.y });
  damageSoldier(w, s, s.hp, null, null, 0, undefined, inf);
}

/** Distance along a unit ray to a circle, or null when it misses. */
function rayCircle(ox: number, oy: number, dx: number, dy: number, cx: number, cy: number, r: number): number | null {
  const fx = cx - ox, fy = cy - oy;
  const t = fx * dx + fy * dy;
  if (t < 0) return null;
  const d2 = fx * fx + fy * fy - t * t;
  if (d2 > r * r) return null;
  return t - Math.sqrt(r * r - d2);
}

/** A clear line from (x1, y1) at height h1 to (x2, y2) at height h2 (soldier heights; crates are low cover). */
export function lineOfSight(w: World, x1: number, y1: number, x2: number, y2: number, h1?: number, h2?: number): boolean {
  const d = Math.hypot(x2 - x1, y2 - y1);
  if (d < 1) return true;
  return rayToWall(w.map, x1, y1, (x2 - x1) / d, (y2 - y1) / d, d, h1, h2) >= d;
}

/** How high a soldier's head is right now (the dead stand tall). */
export function headOf(s: Soldier): number {
  return s.risen ? ZOMBIE_HEAD : STANCES[s.stance].head;
}

// ── Vision ─────────────────────────────────────────────────────────────────

export type Goggles = 'night' | 'thermal' | null;

/** The goggles over their eyes right now: down at night outside the safe zones, up otherwise. */
export function gogglesOn(w: World, s: Soldier): Goggles {
  if (s.risen || s.inSafe || clockAt(w.time).daylight > 0.5) return null;
  const worn = equipped(s.inv, 'eyes');
  const gear = worn && itemDef(worn.id)?.gear;
  return gear?.thermal ? 'thermal' : gear?.nightVision ? 'night' : null;
}

/** Is this soldier's gun torch lit? On its own at night, off by day and in the safe zones. */
export function torchLit(w: World, s: Soldier): boolean {
  return s.alive && !s.risen && !s.inSafe && clockAt(w.time).daylight <= 0.5 && handStats(w, s).light;
}

/** How far soldier `s` sees in their cone: stance, the scope on the gun in hand, the hour and the night kit. */
export function sightRange(w: World, s: Soldier): number {
  if (s.risen) return VISION_RANGE; // the dead need no light
  const gun = handStats(w, s);
  const base = VISION_RANGE * STANCES[s.stance].vision * gun.viewMul;
  const goggles = gogglesOn(w, s);
  if (goggles === 'thermal') return base * NIGHT_KIT.thermal;
  if (goggles === 'night' || gun.light) return base;
  return base * (NIGHT_KIT.bareEyes + (1 - NIGHT_KIT.bareEyes) * clockAt(w.time).daylight);
}

/** Can soldier `s` see the point (x, y)? `lit`: it carries a light, so the dark does not hide it. Inside the awareness circle, or inside the cone with a clear line. */
export function canSee(w: World, s: Soldier, x: number, y: number, targetHead = ZOMBIE_HEAD, lit = false): boolean {
  const dx = x - s.x, dy = y - s.y;
  const d = Math.hypot(dx, dy);
  if (d <= AWARENESS) return true;
  // Inside a safe zone there is no cone: you see the whole zone (owner, 2026-12-18).
  if (s.inSafe && inSafeZone(x, y, w.time) && sameSafeZone(s.x, s.y, x, y)) return true;
  const st = s.risen ? STANCES.stand : STANCES[s.stance];
  const off = Math.atan2(Math.sin(Math.atan2(dy, dx) - s.aim), Math.cos(Math.atan2(dy, dx) - s.aim));
  if (Math.abs(off) > VISION_FOV / 2) return false;
  const range = sightRange(w, s);
  if (d > (lit ? Math.max(range, VISION_RANGE * st.vision) : range)) return false;
  return lineOfSight(w, s.x, s.y, x, y, st.eye, targetHead);
}

/** Can soldier `s` see soldier `o` (their stance decides whether a crate hides them)? */
export function canSeeSoldier(w: World, s: Soldier, o: Soldier): boolean {
  return canSee(w, s, o.x, o.y, headOf(o), torchLit(w, o));
}

/** Both points inside the same safe zone (Haven, or the open Outpost). */
function sameSafeZone(x1: number, y1: number, x2: number, y2: number): boolean {
  if (inHaven(x1, y1)) return inHaven(x2, y2);
  return !inHaven(x2, y2);
}

/**
 * The lit area as a fan of ray ends (world px): `rays` rays across the cone, each stopped by the first
 * wall. The client paints everything outside it black.
 */
export function visionFan(w: World, s: Soldier, rays = 96): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const range = sightRange(w, s);
  for (let i = 0; i <= rays; i++) {
    const a = s.aim - VISION_FOV / 2 + (VISION_FOV * i) / rays;
    const dx = Math.cos(a), dy = Math.sin(a);
    const d = rayToWall(w.map, s.x, s.y, dx, dy, range, s.risen ? STANCES.stand.eye : STANCES[s.stance].eye);
    out.push({ x: s.x + dx * d, y: s.y + dy * d });
  }
  return out;
}

/** Where the line down a soldier's barrel ends: the first body or wall on it, or the gun's reach (the laser's dot). */
export function aimEnd(w: World, s: Soldier): { x: number; y: number } {
  const dx = Math.cos(s.aim), dy = Math.sin(s.aim);
  let d = rayToWall(w.map, s.x, s.y, dx, dy, Math.min(handStats(w, s).range, sightRange(w, s)), STANCES[s.stance].eye);
  const bodies = [...w.zombies.map(z => ({ x: z.x, y: z.y, r: ZOMBIE_RADIUS })), ...[...w.soldiers.values()].filter(o => o !== s && o.alive).map(o => ({ x: o.x, y: o.y, r: SOLDIER_RADIUS }))];
  for (const b of bodies) {
    const t = rayCircle(s.x, s.y, dx, dy, b.x, b.y, b.r);
    if (t !== null && t < d) d = t;
  }
  return { x: s.x + dx * d, y: s.y + dy * d };
}

// ── Walkers ────────────────────────────────────────────────────────────────

function spawnZombie(w: World, anywhere: boolean): void {
  for (let tries = 0; tries < 30; tries++) {
    const x = TILE * 2 + w.rand() * (MAP_PX - TILE * 4);
    const y = TILE * 2 + w.rand() * (MAP_PX - TILE * 4);
    const heat = heatAt(x, y);
    // More zombies where it is hotter: accept a spot with chance heat / 5.
    if (heat < 2 || w.rand() * 5 > heat || inSafeZone(x, y, w.time)) continue;
    if (!circleFree(w.map, x, y, ZOMBIE_RADIUS)) continue;
    if (!anywhere) {
      let near = false;
      for (const s of w.soldiers.values()) if (!s.bot && Math.hypot(s.x - x, s.y - y) < ZOMBIE_SPAWN_MIN_DIST) near = true;
      if (near) continue;
    }
    const { kind, hp } = newZombieStats(x, y, w.rand(), HEAT_HP_STEP);
    w.zombies.push({ id: w.nextZombieId++, x, y, hp, maxHp: hp, heat, targetId: null, biteAt: 0, wander: w.rand() * Math.PI * 2, noiseX: 0, noiseY: 0, noiseUntil: 0, kind });
    return;
  }
}

function moveZombie(w: World, z: Zombie, dt: number): void {
  // Closest soldier it can see, outside Haven (the dead never cross the Haven line).
  const type = ZOMBIE_TYPES[kindOf(z)];
  let target: Soldier | null = null;
  let best = type.sight;
  for (const s of w.soldiers.values()) {
    if (!s.alive || s.inSafe || s.risen) continue;
    const d = Math.hypot(s.x - z.x, s.y - z.y) / (torchLit(w, s) ? NIGHT_KIT.torchSeenByDead : 1);
    if (d < best && (s.id === z.targetId || lineOfSight(w, z.x, z.y, s.x, s.y, ZOMBIE_HEAD, headOf(s)))) { best = d; target = s; }
  }
  z.targetId = target ? target.id : null;

  let gx: number, gy: number;
  if (target) { gx = target.x; gy = target.y; }
  else if (w.time < z.noiseUntil) { gx = z.noiseX; gy = z.noiseY; }
  else {
    if (w.rand() < dt * 0.4) z.wander += (w.rand() - 0.5) * 2;
    gx = z.x + Math.cos(z.wander) * 50; gy = z.y + Math.sin(z.wander) * 50;
  }
  const speed = zombieSpeed(z, w.time) * (target ? 1 : 0.45) * dt * climbing(w, z.x, z.y);
  const d = Math.hypot(gx - z.x, gy - z.y);
  // A goal inside a house: walk to its nearest way in first (sim/openings.ts).
  const hunting = !!target || w.time < z.noiseUntil;
  if (hunting && !(target && d < SOLDIER_RADIUS + ZOMBIE_RADIUS + 4)) ({ x: gx, y: gy } = zombieWaypoint(w, z, gx, gy));
  if (target && d < SOLDIER_RADIUS + ZOMBIE_RADIUS + 4) {
    if (w.time >= z.biteAt) {
      z.biteAt = w.time + type.biteEvery;
      if (canBeHurt(w, target)) {
        target.combatUntil = w.time + COMBAT_TAG_S;
        w.events.push({ type: 'bite', target: target.id });
        record(w.ledger, { t: w.time, kind: 'bite', actor: target.id, target: `z:${z.id}`, x: target.x, y: target.y, dmg: type.bite, hpAfter: Math.max(0, target.hp - type.bite), zombieType: kindOf(z) });
        damageSoldier(w, target, type.bite, null, null, 0, z);
        infect(w, target, `z:${z.id}`, kindOf(z));
      }
    }
    return;
  }
  if (Math.hypot(gx - z.x, gy - z.y) < 2) return;
  const base = Math.atan2(gy - z.y, gx - z.x);
  // Something shut in the way of a hunting zombie: batter it.
  if (hunting) {
    const o = blockingOpening(w, z, base);
    if (o) {
      if (w.time >= z.biteAt) { z.biteAt = w.time + type.biteEvery; batter(w, `z:${z.id}`, o, type.bite); }
      return;
    }
  }
  // Slide round walls: try straight, then ever wider turns either side.
  for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
    const a = base + off;
    const nx = z.x + Math.cos(a) * speed, ny = z.y + Math.sin(a) * speed;
    if (circleFree(w.map, nx, ny, ZOMBIE_RADIUS) && !inSafeZone(nx, ny, w.time)) {
      z.x = nx; z.y = ny;
      if (!target && off !== 0) z.wander = a;
      return;
    }
  }
  z.wander += Math.PI / 2;
}

// ── Stand-in bots ──────────────────────────────────────────────────────────

function think(w: World, s: Soldier): void {
  const inp = s.input;
  inp.reload = false;
  inp.swap = null;
  inp.use = false;
  // Pick the closest thing worth shooting that it can see.
  let tx = 0, ty = 0, best = BOT_SIGHT, found = false;
  if (!s.inSafe || w.time >= s.thinkAt) {
    for (const z of w.zombies) {
      const d = Math.hypot(z.x - s.x, z.y - s.y);
      if (d < best && canSee(w, s, z.x, z.y)) { best = d; tx = z.x; ty = z.y; found = true; }
    }
    for (const o of w.soldiers.values()) {
      if (o === s || !o.alive || o.inSafe || w.time < o.shieldUntil || sameParty(w, s.id, o.id)) continue;
      const d = Math.hypot(o.x - s.x, o.y - s.y) * 1.6; // much keener on the dead than on people
      if (d < best && canSeeSoldier(w, s, o)) { best = d; tx = o.x; ty = o.y; found = true; }
    }
  }
  const retreat = s.hp < BOT_RETREAT_HP;
  if (retreat || s.infection) { s.goalX = CX; s.goalY = CY; }
  else if (Math.hypot(s.goalX - s.x, s.goalY - s.y) < TILE || w.time >= s.thinkAt) {
    // Head out to a random street, mostly the inner and middle rings.
    s.thinkAt = w.time + 8 + w.rand() * 10;
    const a = w.rand() * Math.PI * 2;
    const r = HAVEN_RADIUS + TILE * 3 + w.rand() * MAP_PX * 0.32;
    s.goalX = Math.max(TILE * 3, Math.min(MAP_PX - TILE * 3, CX + Math.cos(a) * r));
    s.goalY = Math.max(TILE * 3, Math.min(MAP_PX - TILE * 3, CY + Math.sin(a) * r));
  }

  // A supply drop or whoever carries it (sim/supply.ts) comes before a stroll.
  const prize = retreat || s.infection ? null : supplyGoal(w, s);
  if (prize) { s.goalX = prize.x; s.goalY = prize.y; }

  const toGoal = Math.atan2(s.goalY - s.y, s.goalX - s.x);
  if (found && !s.inSafe) {
    inp.aim = Math.atan2(ty - s.y, tx - s.x);
    inp.fire = !s.input.fire || WEAPONS[s.guns[s.active].id].auto; // semi-auto: release between shots
    // Back off from what it shoots at, strafe a little.
    const keep = best < 160 ? -1 : best > 300 ? 1 : 0;
    const strafe = Math.sin(w.time * 1.7 + s.id.length) * 0.6;
    inp.mx = Math.cos(inp.aim) * keep + Math.cos(inp.aim + Math.PI / 2) * strafe;
    inp.my = Math.sin(inp.aim) * keep + Math.sin(inp.aim + Math.PI / 2) * strafe;
    if (retreat) { inp.mx = Math.cos(toGoal); inp.my = Math.sin(toGoal); }
  } else {
    inp.fire = false;
    inp.aim = toGoal;
    inp.mx = Math.cos(toGoal);
    inp.my = Math.sin(toGoal);
    if (s.guns[s.active].ammo < WEAPONS[s.guns[s.active].id].magazine / 2) inp.reload = true;
  }
  if (prize?.pry && !inp.fire && !found) { inp.use = true; inp.mx = inp.my = 0; return; }
  // Stuck on a wall: open a shut door in the way, else turn and pick a new goal soon.
  const ahead = circleFree(w.map, s.x + inp.mx * 6, s.y + inp.my * 6, SOLDIER_RADIUS);
  const door = ahead ? null : nearestOpening(w, s.x + inp.mx * 12, s.y + inp.my * 12, o => o.kind === 'door' && !o.open && !o.broken && o.planks === 0);
  if (door) toggleDoor(w, door, s.id);
  else if (!ahead) {
    const side = Math.cos(w.time * 0.5 + s.id.length) > 0 ? 1 : -1;
    const a = Math.atan2(inp.my, inp.mx) + side * Math.PI / 2;
    inp.mx = Math.cos(a); inp.my = Math.sin(a);
    if (w.rand() < 0.02) s.thinkAt = w.time;
  }
}

/** Empty and return the events since the last call. */
export function drainEvents(w: World): WarEvent[] {
  const e = w.events;
  w.events = [];
  return e;
}
