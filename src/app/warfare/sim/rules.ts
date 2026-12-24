/**
 * rules.ts — every balance number of XsantcastX Warfare M0 in one place (Design team owns this file).
 *
 * Distances are world pixels (one tile = 32 px, about 2 metres). Times are seconds.
 * The sim (world.ts) reads only from here, so a balance pass is a diff of this file.
 */

export const TILE = 32;
/** Ashfall, M0 cut: 100 × 100 tiles (3.2 km² of ruined city at 2 m a tile is the full map; M0 ships a 200 m square). */
export const MAP_TILES = 100;
export const MAP_PX = MAP_TILES * TILE;

/** Haven, the central safe zone. No weapon fires inside; nobody inside takes damage. */
export const HAVEN_RADIUS = 7.5 * TILE;
/**
 * Outposts: three small safe zones on the outer ring, and only ONE is safe at a time. The safe one
 * rotates on a timer with a countdown on the HUD, so the fighting keeps moving round the map
 * (owner's idea, 2026-12-18). Haven in the centre is always safe.
 */
export interface OutpostDef { id: 'north' | 'east' | 'west'; x: number; y: number }
export const OUTPOST_RADIUS = 4 * TILE;
const ring = MAP_PX * 0.36;
export const OUTPOSTS: readonly OutpostDef[] = [
  { id: 'north', x: MAP_PX / 2, y: MAP_PX / 2 - ring },
  { id: 'east', x: MAP_PX / 2 + ring * Math.cos(Math.PI / 6), y: MAP_PX / 2 + ring * Math.sin(Math.PI / 6) },
  { id: 'west', x: MAP_PX / 2 - ring * Math.cos(Math.PI / 6), y: MAP_PX / 2 + ring * Math.sin(Math.PI / 6) },
];
/** Owner: about an hour per outpost. The HUD warns in the last minute. */
export const OUTPOST_ROTATE_S = 60 * 60;
export const OUTPOST_WARN_S = 60;

/** Index of the outpost that is safe at world time t, and seconds until it rotates. */
export function activeOutpost(t: number): { index: number; closesIn: number } {
  const n = Math.floor(t / OUTPOST_ROTATE_S);
  return { index: n % OUTPOSTS.length, closesIn: (n + 1) * OUTPOST_ROTATE_S - t };
}

/** Ashfall's safe zones: Haven, then the Outposts in OUTPOSTS order, open or not. */
export const warZones = (): { x: number; y: number; r: number }[] =>
  [{ x: MAP_PX / 2, y: MAP_PX / 2, r: HAVEN_RADIUS }, ...OUTPOSTS.map(o => ({ x: o.x, y: o.y, r: OUTPOST_RADIUS }))];

/** Inside a safe zone: the way straight out of it (radians). Null outside. */
export function wayOut(x: number, y: number, t: number): number | null {
  const o = OUTPOSTS[activeOutpost(t).index];
  for (const [zx, zy, r] of [[MAP_PX / 2, MAP_PX / 2, HAVEN_RADIUS], [o.x, o.y, OUTPOST_RADIUS]]) if (Math.hypot(x - zx, y - zy) < r) return Math.atan2(y - zy, x - zx);
  return null;
}

/**
 * Exits (owner's playtest, 2026-12-19: "too many things in the outer circle, I can't get out"). Standard for
 * every safe-zone gate and every door: a gate is a gap in the sandbag ring EXIT_WIDTH wide, set where a street
 * leaves the zone, and nothing solid stands in its lane from three tiles inside the zone to EXIT_RUN past the ring, or
 * within DOOR_CLEAR of a door. sim/props.ts places by these rules; collision.spec.ts walks every exit.
 */
export const EXIT_WIDTH = 3 * TILE;
export const EXIT_RUN = 4 * TILE;
/** Most gates a zone gets (fewer only if fewer streets leave it); they sit at least this far apart. */
export const EXIT_MAX = 4;
export const EXIT_MIN_APART = Math.PI / 4;
export const DOOR_CLEAR = 1.2 * TILE;

/**
 * Haven's keepers, in tiles from its centre: Mags (sells and buys, sim/shop.ts) by the supply stack, Doc Ivy (cures
 * and heals) by the west tent, the Judge (pays for heads, sim/bounty.ts) by his board, the Broker (soldiers' trades,
 * sim/exchange.ts) by the south gate. All stand clear of the exit lanes (collision.spec.ts) and in sight of the fire.
 */
export const HAVEN_KEEPERS = [
  { id: 'mags', dx: 3.86, dy: 2.11 },
  { id: 'ivy', dx: -2.9, dy: 1.75 },
  { id: 'judge', dx: 2.35, dy: -2.65 },
  { id: 'broker', dx: -2.6, dy: 4.2 },
  { id: 'lucky', dx: 0.5, dy: 1.6 },
] as const;
export type KeeperId = (typeof HAVEN_KEEPERS)[number]['id'];
/** The Wanted board, in tiles from Haven's centre: across the camp from the gates' lanes, its face to the camera. */
export const HAVEN_BOARD = { dx: 3.3, dy: -4.1, rot: Math.PI / 4 } as const;
/** Across the camp from it: the wall with today's best (sim/fame.ts), and the Hall of Fame's statue beside it. Both face the camera, clear of the gates' lanes. */
export const HAVEN_LEADERS = { dx: -5.2, dy: -3.6, rot: Math.PI / 4 } as const;
/** The statue: far enough from the wall that each has its own prompt. */
export const HAVEN_HALL = { dx: -3.3, dy: -5.6, rot: Math.PI / 4 } as const;
/** Your stash (sim/stash.ts): a chest in the middle of the camp, a few steps from where you come in and clear of the gates' lanes. */
export const HAVEN_STASH = { dx: 0, dy: -2.2, rot: Math.PI / 4 } as const;
/** The war screen (sim/warscreen.ts), south of Mags: clear of every gate's lane, and in front of nobody you talk to. */
export const HAVEN_SCREEN = { dx: 4.25, dy: 4.5, rot: Math.PI / 4 } as const;

/**
 * The Arena's pit (sim/arena.ts): one walled block across the street from Haven, in tiles, its wall included. No door leads
 * in: Lucky puts you there and takes you out, so nobody in it can meet the war outside, or the war them.
 */
export const PIT = { x: 63, y: 39, size: 9 } as const;
export const inPit = (x: number, y: number): boolean =>
  x >= PIT.x * TILE && y >= PIT.y * TILE && x < (PIT.x + PIT.size) * TILE && y < (PIT.y + PIT.size) * TILE;

/**
 * A fight between soldiers (a hit given or taken, or a risen player's bite) tags both: the Haven border blocks you
 * while tagged, so nobody shoots and ducks inside. The ordinary dead never tag: with them behind you, Haven is where
 * you run (a simulated newcomer spent 4 to 5 minutes of every 30 shut out at the gate over Walkers).
 */
export const COMBAT_TAG_S = 10;
/** Protection after walking out of Haven, cancelled when you fire. */
export const SPAWN_SHIELD_S = 3;
export const RESPAWN_S = 5;

export const SOLDIER_RADIUS = 11;
export const SOLDIER_SPEED = 170;
export const SOLDIER_HP = 100;
/** Health comes back slowly inside Haven only. */
export const HAVEN_REGEN_PER_S = 25;

export type WeaponId = 'ridgeback' | 'warden' | 'hornet' | 'mule12' | 'longreach' | 'gravedigger' | 'vigil' | 'stag';
/** What a gun loads (sim/items.ts ammo_<calibre>): reloads draw rounds from the bag. */
export type Calibre = 'pistol' | 'rifle' | 'shell' | 'heavy';

export interface WeaponDef {
  id: WeaponId;
  /** Slot: 0 = main, 1 = secondary. */
  slot: 0 | 1;
  /** Hold to keep firing (true) or one shot per press (false). */
  auto: boolean;
  /** Seconds between shots. */
  interval: number;
  damage: number;
  range: number;
  /** Radians of random spread either side of the aim line. */
  spread: number;
  magazine: number;
  reloadS: number;
  /** A silenced gun: whoever it hits only learns roughly where the shot came from. */
  silenced?: boolean;
  /** Rounds it loads from the bag on a reload. */
  calibre: Calibre;
  /** Pellets per shot (shotguns); each pellet is its own ray and does `damage`. */
  pellets?: number;
}

/**
 * The two starter guns. Original XsantcastX designs (names, look and numbers): a sidegrade pair,
 * the rifle wins at range and sustained fire, the pistol swaps fast and hits harder per shot.
 */
export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  ridgeback: { id: 'ridgeback', slot: 0, auto: true, interval: 0.1, damage: 18, range: 720, spread: 0.045, magazine: 30, reloadS: 1.9, calibre: 'rifle' },
  warden: { id: 'warden', slot: 1, auto: false, interval: 0.2, damage: 30, range: 520, spread: 0.02, magazine: 12, reloadS: 1.1, calibre: 'pistol' },
  // Found guns (crates, supply drops, the dead). Sidegrades of the Ridgeback, each best at one range:
  // the Hornet wins inside a house (fastest fire, weakest round, shortest reach), the Mule 12 wins a
  // doorway (8 pellets x 12 = 96 point blank, falls apart past 10 m), the Longreach wins a street
  // (85 a shot: two body shots kill, slow bolt, 5 rounds), the Gravedigger holds a crossroads
  // (100-round belt, wide spread, 4.5 s reload: a whole squad hears you reload).
  hornet: { id: 'hornet', slot: 0, auto: true, interval: 0.07, damage: 13, range: 460, spread: 0.06, magazine: 32, reloadS: 1.6, calibre: 'pistol' },
  mule12: { id: 'mule12', slot: 0, auto: false, interval: 0.75, damage: 12, range: 300, spread: 0.11, magazine: 6, reloadS: 2.8, calibre: 'shell', pellets: 8 },
  longreach: { id: 'longreach', slot: 0, auto: false, interval: 1.3, damage: 85, range: 1100, spread: 0.004, magazine: 5, reloadS: 2.6, calibre: 'heavy' },
  // The Vigil (DMR) sits between rifle and sniper: 42 a shot, semi-auto, 10 rounds. The Stag is a farm
  // hunting rifle found in houses: hits hardest of all (95) but 4 rounds and a slow 3 s reload.
  vigil: { id: 'vigil', slot: 0, auto: false, interval: 0.35, damage: 42, range: 950, spread: 0.012, magazine: 10, reloadS: 2.2, calibre: 'heavy' },
  stag: { id: 'stag', slot: 0, auto: false, interval: 1.5, damage: 95, range: 1050, spread: 0.006, magazine: 4, reloadS: 3.0, calibre: 'heavy' },
  gravedigger: { id: 'gravedigger', slot: 0, auto: true, interval: 0.09, damage: 20, range: 780, spread: 0.07, magazine: 100, reloadS: 4.5, calibre: 'heavy' },
};
/** Switching guns takes this long before the new one can fire. */
export const SWAP_S = 0.25;

export const ZOMBIE_RADIUS = 11;
export const WALKER = {
  hp: 60,
  speed: 58,
  /** Damage per bite, and seconds between bites. */
  bite: 12,
  biteEvery: 0.9,
  /** Walkers notice the closest soldier within this range (and anyone who shot near them). */
  sight: 330,
  hearing: 520,
};
/** Walker health grows with Heat: hp × (1 + HEAT_HP_STEP × (heat − 1)). */
export const HEAT_HP_STEP = 0.25;
/** How many Walkers roam the map at once, and how far from any soldier a new one may rise. */
export const ZOMBIE_TARGET = 55;
export const ZOMBIE_SPAWN_MIN_DIST = 640;

/**
 * Vision (owner, 2026-12-18, Project Zomboid style): you see only inside a cone where you face, out
 * to VISION_RANGE, and walls block it; everything else is dim, and nobody in it is shown. A small circle round you
 * (AWARENESS) is always seen, so a Walker at your back still shows when it is on top of you.
 * The game server uses the same test to decide what each player is sent (no wallhacks).
 */
export const VISION_RANGE = 15 * TILE;
export const VISION_FOV = (100 * Math.PI) / 180;
export const AWARENESS = 1.6 * TILE;

/**
 * Night sight (docs/warfare/design/night-kit.md). Bare eyes reach two thirds as far in full night, so a Walker
 * shows about ten tiles out: still two seconds of warning at a run. A gun torch gives the whole cone back and
 * shows you to everyone (the dead notice you 1.3 times as far off, players see you at full range). Night vision
 * gives it back with nothing shown. Thermal reaches a little further than daylight and body heat glows.
 */
export const NIGHT_KIT = { bareEyes: 0.65, thermal: 1.15, torchSeenByDead: 1.3 } as const;

/** Bot soldiers on a front with no server; how they see, shoot and move is in sim/bots.ts. */
export const BOT_COUNT = 7;

/** Heat 1 next to Haven up to 5 in the far corners. */
export function heatAt(x: number, y: number): number {
  const c = MAP_PX / 2;
  const d = Math.hypot(x - c, y - c) / (c * Math.SQRT2);
  return Math.min(5, 1 + Math.floor(d * 5));
}

// ── Stances and cover (owner, 2026-12-18) ─────────────────────────────────
// Heights are in soldier heights (a standing soldier is 1.0). Crates and sandbags are low cover: a standing
// soldier sees and shoots over them; crouched or prone behind one, you are hidden from anyone not close and
// above you. Lower stances move slower and see less far, so camping low is a trade, and flanking still works
// because cover only covers one side.
export type Stance = 'stand' | 'crouch' | 'prone';
export const STANCES: Record<Stance, { eye: number; head: number; speed: number; vision: number }> = {
  stand: { eye: 0.92, head: 0.95, speed: 1, vision: 1 },
  crouch: { eye: 0.47, head: 0.5, speed: 0.55, vision: 0.85 },
  prone: { eye: 0.18, head: 0.2, speed: 0.3, vision: 0.65 },
};
/** Top of a crate, in soldier heights (the 3D crate is drawn to match). */
export const CRATE_HEIGHT = 0.6;
/** Head height of the dead (they are always on their feet). */
export const ZOMBIE_HEAD = 0.9;
