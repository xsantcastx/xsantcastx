/**
 * weather.ts — the sky over a front: clear, rain, fog, thunderstorm or ashfall, a new one every 20 minutes, and what
 * each one does to seeing and hearing.
 *
 * The approach is Hunt: Showdown's (researched 2026-12-23): weather is a rule before it is a picture. Rain hides the
 * sound of you, fog shortens every gun, lightning gives everyone away at once, and ash keeps your footprints.
 *
 * The sky is worked out from world time alone, so every player and the server agree on it and nothing about it is
 * sent, except the footprints. Pure TypeScript, no DOM. Only types come from world.ts (no import cycle).
 */
import { record } from './ledger';
import { Tile, tileAt } from './map';
import { TILE } from './rules';
import type { World } from './world';

export type Sky = 'clear' | 'rain' | 'fog' | 'storm' | 'ash';

export const WEATHER = {
  /** A new sky every 20 minutes (design doc): two to a day, one of them holding the night. */
  every: 1200,
  /** Called out this long before it turns: time to change a scope for a shotgun, or start for home. */
  warn: 60,
  /** How long it takes to come on and to clear, inside its own turn. */
  blend: 45,
  /** Fog: nobody sees further than this, whatever the scope (design doc: about 8 tiles). Thermal looks through it. */
  fogSight: 8 * TILE,
  /** Where fog's edge starts from as it rolls in: past the longest look there is, so it closes in smoothly. */
  fogFrom: 22 * TILE,
  /** Rain and storm: how far gunfire still carries. A rifle in the rain is heard about as far as an SMG in the dry. */
  rainNoise: 0.6,
  /** Rain and storm: how near the dead must be to notice someone crouched or prone. Sneaking works. */
  rainSneak: 0.5,
  /** Rain and storm: how far footsteps still carry (client/sound.ts). */
  rainSteps: 0.5,
  /** A storm throws one bolt in most slots of this many seconds, so nobody can count on the dark. */
  boltEvery: 12,
  boltChance: 0.85,
  /** How long a bolt lights everyone up (design doc: half a second). */
  flash: 0.5,
  /** Ashfall: how long a footprint shows (design doc: 30 s), and how far apart they are. */
  trackS: 30,
  stride: 0.85 * TILE,
} as const;

/** Six turns make a deck: a third of them clear, each kind of bad weather once, in an order that changes. */
const DECK = 6;
const FOUL: readonly Sky[] = ['rain', 'fog', 'storm', 'ash'];

/** The same 0..1 for the same number everywhere (server and every client). */
function hash(n: number): number {
  let h = Math.imul((n | 0) ^ 0x5bd1e995, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The sky of one 20-minute turn. The first deck (world time under two hours) is clear: only staged fronts start there. */
export function skyOfTurn(turn: number): Sky {
  const deck = Math.floor(turn / DECK), at = turn - deck * DECK;
  if (deck <= 0 || at % 3 === 0) return 'clear';
  const order = [...FOUL];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(hash(deck * 31 + i) * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order[at < 3 ? at - 1 : at - 2];
}

export interface Weather {
  sky: Sky;
  /** What comes after it, and in how many seconds. */
  next: Sky;
  untilChange: number;
  /** 0 as it starts and ends, 1 once it has set in. */
  k: number;
}

export function weatherAt(t: number): Weather {
  const turn = Math.floor(t / WEATHER.every), into = t - turn * WEATHER.every, left = WEATHER.every - into;
  return { sky: skyOfTurn(turn), next: skyOfTurn(turn + 1), untilChange: left, k: Math.min(1, into / WEATHER.blend, left / WEATHER.blend) };
}

/** The sky over this front now (a staged test can hold one with `w.sky`). */
export function weatherNow(w: World): Weather {
  const now = weatherAt(w.time);
  return w.sky ? { ...now, sky: w.sky, k: 1 } : now;
}

const wet = (sky: Sky) => sky === 'rain' || sky === 'storm';
/** 0..1: how hard it is raining. */
export const rainOf = (n: Weather): number => (wet(n.sky) ? n.k : 0);

/** No eye reaches further than this through the weather. */
export function skySight(w: World): number {
  const n = weatherNow(w);
  return n.sky === 'fog' ? WEATHER.fogFrom + (WEATHER.fogSight - WEATHER.fogFrom) * n.k : Infinity;
}

/** What rain leaves of a sound's reach: 1 in the dry. */
export function skyNoise(w: World, inRain: number = WEATHER.rainNoise): number {
  return 1 - (1 - inRain) * rainOf(weatherNow(w));
}

// ── Lightning ──────────────────────────────────────────────────────────────

export interface Bolt {
  /** World time it struck, and a 0..1 of its own for where it stands and how late the thunder comes. */
  at: number;
  roll: number;
}

/** The last bolt thrown at or before now, null outside a storm that has set in. */
export function lastBolt(w: World): Bolt | null {
  const n = weatherNow(w);
  if (n.sky !== 'storm' || n.k < 0.6) return null;
  const now = Math.floor(w.time / WEATHER.boltEvery);
  for (const slot of [now, now - 1]) {
    if (hash(slot * 7 + 1) > WEATHER.boltChance) continue;
    const at = (slot + 0.05 + 0.85 * hash(slot * 7 + 2)) * WEATHER.boltEvery;
    if (at <= w.time) return { at, roll: hash(slot * 7 + 3) };
  }
  return null;
}

/** Lightning is lighting the streets right now: everyone on screen shows, whichever way you look. */
export function litByBolt(w: World): boolean {
  const b = lastBolt(w);
  return !!b && w.time - b.at < WEATHER.flash;
}

// ── Footprints in the ash, and the log ─────────────────────────────────────

/** One footprint: where, which way, when, and which foot. Never whose. */
export interface Track { id: number; x: number; y: number; a: number; at: number; left: boolean }

export interface WeatherState {
  /** The turn last logged. */
  turn: number;
  /** Oldest first. */
  tracks: Track[];
  nextTrack: number;
  /** Where each soldier last put a foot down. */
  feet: Map<string, { x: number; y: number; left: boolean }>;
}
export const createWeather = (t: number): WeatherState => ({ turn: Math.floor(t / WEATHER.every), tracks: [], nextTrack: 1, feet: new Map() });

/** Each step: log a new sky, let old footprints go and press new ones. */
export function weatherTick(w: World): void {
  const st = w.weather, n = weatherNow(w), turn = Math.floor(w.time / WEATHER.every);
  if (turn !== st.turn) {
    st.turn = turn;
    record(w.ledger, { t: w.time, kind: 'weather', actor: 'world', name: n.sky, x: 0, y: 0 });
  }
  while (st.tracks.length && w.time - st.tracks[0].at > WEATHER.trackS) st.tracks.shift();
  if (n.sky !== 'ash' || n.k < 0.5) { if (st.feet.size) st.feet.clear(); return; }
  for (const s of w.soldiers.values()) {
    // Ash settles in the streets: not on a house's floor, and a safe zone is swept.
    if (!s.alive || s.inSafe || tileAt(w.map, Math.floor(s.x / TILE), Math.floor(s.y / TILE)) === Tile.Floor || indoors(w, s.x, s.y)) { st.feet.delete(s.id); continue; }
    const f = st.feet.get(s.id);
    if (!f) { st.feet.set(s.id, { x: s.x, y: s.y, left: false }); continue; }
    const dx = s.x - f.x, dy = s.y - f.y;
    if (Math.hypot(dx, dy) < WEATHER.stride) continue;
    f.x = s.x; f.y = s.y; f.left = !f.left;
    st.tracks.push({ id: st.nextTrack++, x: s.x, y: s.y, a: Math.atan2(dy, dx), at: w.time, left: f.left });
  }
}

/** Under a roof: no rain on you, no ash at your feet. */
export function indoors(w: World, x: number, y: number): boolean {
  const n = w.map.size, tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  return tx >= 0 && ty >= 0 && tx < n && ty < n && !!w.map.houseOf?.[ty * n + tx];
}
