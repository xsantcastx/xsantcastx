/**
 * districts.ts: what makes each part of Ashfall look like itself: its ground, its walls and roofs, the colour of its
 * lamps, its mist and the cast of its shadows. One per point on the War tab (sim/territory.ts), and Haven in the middle;
 * on a zone battle's map (sim/battle-map.ts) one per zone and base.
 *
 * All of it is looks. Tiles, cover and sight stay with the sim.
 */
import type { WarMap } from '../../sim/map';
import { MAP_TILES, TILE } from '../../sim/rules';
import { TERRITORIES } from '../../sim/territory';
import type { Surface } from './surfaces';

export type WallFamily = 'brick' | 'plaster' | 'concrete';
type Rgb = readonly [number, number, number];

export interface District {
  id: string;
  /** What streets, pavements and yards, shell holes and rooms are made of. */
  road: Surface; walk: Surface; hole: Surface; room: Surface;
  /** What has crept over it all, and how far (0 to 1). */
  over: Surface; creep: number;
  /** Multiplied into the ground. */
  tint: Rgb;
  /** Standing water, 0 to 1. */
  wet: number;
  wall: WallFamily; roof: Surface;
  /** Lamps along the street, taken in turn. */
  lamps: readonly number[];
  /** The mist that lies there, and how thick (0 to 1). */
  mist: number; mistK: number;
  /** The colour grade: what dark and bright lean to, and how much colour is kept. */
  dark: Rgb; bright: Rgb; sat: number;
}

const HAVEN: District = {
  id: 'haven', road: 'cobble', walk: 'flags', hole: 'rubble', room: 'planks', over: 'mud', creep: 0.42, tint: [0.98, 1, 0.92], wet: 0.3,
  wall: 'brick', roof: 'clay', lamps: [0xffa24a], mist: 0x8a7a66, mistK: 0.3, dark: [0.9, 0.95, 1.12], bright: [1.04, 1.01, 0.9], sat: 1.02,
};

const BY_ID: Readonly<Record<string, District>> = {
  // Salt water on black asphalt, sodium lamps, teal fog off the harbour.
  docks: { id: 'docks', road: 'asphalt', walk: 'concrete', hole: 'rubble', room: 'concrete', over: 'gravel', creep: 0.36, tint: [0.86, 1, 1.04], wet: 0.95,
    wall: 'concrete', roof: 'tin', lamps: [0xff8a2c, 0xff8a2c, 0x3fd0c4], mist: 0x3f8f92, mistK: 0.75, dark: [0.72, 1.02, 1.16], bright: [1.1, 1, 0.86], sat: 1.05 },
  // Burnt to the ground and glowing.
  plant: { id: 'plant', road: 'asphalt', walk: 'burnt', hole: 'rubble', room: 'concrete', over: 'burnt', creep: 0.6, tint: [0.98, 1.02, 0.86], wet: 0.45,
    wall: 'concrete', roof: 'tin', lamps: [0x9dff3c, 0xffb84a, 0x9dff3c], mist: 0x7da32c, mistK: 0.6, dark: [0.82, 1.08, 0.78], bright: [1.06, 1.05, 0.82], sat: 1.0 },
  // Ballast, soot and red signal lamps.
  rail: { id: 'rail', road: 'gravel', walk: 'cobble', hole: 'rubble', room: 'planks', over: 'burnt', creep: 0.46, tint: [1.05, 0.94, 0.86], wet: 0.3,
    wall: 'brick', roof: 'tin', lamps: [0xff3a22, 0xffb45a, 0xffb45a], mist: 0x8c6a52, mistK: 0.4, dark: [1.04, 0.92, 0.96], bright: [1.1, 0.98, 0.84], sat: 0.98 },
  // The forest took it back; blue light, wet leaves.
  woods: { id: 'woods', road: 'moss_cobble', walk: 'grass', hole: 'mud', room: 'planks', over: 'leaves', creep: 0.62, tint: [0.92, 1.02, 0.94], wet: 0.4,
    wall: 'brick', roof: 'slate', lamps: [0x7fb4ff, 0xffa850], mist: 0x5c7fa8, mistK: 0.85, dark: [0.74, 0.96, 1.2], bright: [1, 1.02, 0.94], sat: 1.0 },
  // Floodlit concrete, army green, weeds through the joints.
  base: { id: 'base', road: 'concrete', walk: 'gravel', hole: 'rubble', room: 'concrete', over: 'grass', creep: 0.5, tint: [0.98, 1.02, 0.84], wet: 0.35,
    wall: 'concrete', roof: 'tin', lamps: [0xe6f0ff, 0xffa24a, 0xff4a2a], mist: 0x8d9080, mistK: 0.3, dark: [0.84, 1.04, 0.98], bright: [1.08, 1.03, 0.86], sat: 1.04 },
  // Front gardens gone wild under a warm street lamp.
  suburbs: { id: 'suburbs', road: 'asphalt', walk: 'grass', hole: 'mud', room: 'planks', over: 'leaves', creep: 0.44, tint: [1.04, 1, 0.9], wet: 0.35,
    wall: 'plaster', roof: 'clay', lamps: [0xffb765], mist: 0x7f7a86, mistK: 0.45, dark: [0.92, 0.92, 1.14], bright: [1.1, 1, 0.84], sat: 1.08 },
  // Neon that never got the news.
  mall: { id: 'mall', road: 'asphalt', walk: 'pavers', hole: 'rubble', room: 'tiles', over: 'mud', creep: 0.34, tint: [1, 0.96, 1], wet: 0.75,
    wall: 'brick', roof: 'slate', lamps: [0xff3f8e, 0x35c8ff, 0xffa24a], mist: 0x7a4f86, mistK: 0.5, dark: [0.96, 0.84, 1.2], bright: [1.08, 0.98, 0.96], sat: 1.15 },
  // Cold tubes, pale tile.
  hospital: { id: 'hospital', road: 'cobble', walk: 'pavers', hole: 'rubble', room: 'tiles', over: 'grass', creep: 0.4, tint: [0.94, 1, 1], wet: 0.4,
    wall: 'plaster', roof: 'slate', lamps: [0x8ff0ea, 0x8ff0ea, 0xff3b30], mist: 0x7fa6a4, mistK: 0.55, dark: [0.8, 1.02, 1.1], bright: [1, 1.04, 1], sat: 0.9 },
  // The machines swept it, sealed it and lit it for themselves.
  core: { id: 'core', road: 'concrete', walk: 'pavers', hole: 'rubble', room: 'concrete', over: 'burnt', creep: 0.2, tint: [0.5, 0.68, 0.92], wet: 0.12,
    wall: 'concrete', roof: 'tin', lamps: [0x6aa8ff, 0xdfeaff], mist: 0x4f7fb0, mistK: 0.6, dark: [0.76, 0.96, 1.22], bright: [0.96, 1.02, 1.08], sat: 0.95 },
  // Something lives here now, and the street has gone soft with it.
  hive: { id: 'hive', road: 'mud', walk: 'mud', hole: 'mud', room: 'mud', over: 'burnt', creep: 0.5, tint: [1.12, 0.62, 0.7], wet: 0.8,
    wall: 'brick', roof: 'slate', lamps: [0xc04bff, 0xff3f8e], mist: 0x7a2c6a, mistK: 0.8, dark: [1.02, 0.8, 1.14], bright: [1.12, 0.94, 0.94], sat: 1.12 },
};

type Place = District & { x: number; y: number };
const ASHFALL: readonly Place[] = [
  { ...HAVEN, x: MAP_TILES / 2, y: MAP_TILES / 2 },
  ...TERRITORIES.map(t => ({ ...BY_ID[t.id], x: t.x / TILE, y: t.y / TILE })),
];

/** What each zone and base of a zone battle looks like: every zone its own landmark, so you can say where you are. */
const BATTLE: Readonly<Record<string, string>> = {
  middle: 'mall', gate_humans: 'base', gate_hive: 'woods', gate_robots: 'plant', west: 'rail', east: 'docks', south: 'hospital', humans: 'haven', hive: 'hive', robots: 'core',
};

/** The places of the map on screen, the middle one first. There is one map at a time, and the scene says which (`useDistricts`). */
export let DISTRICTS = ASHFALL;
export function useDistricts(map: WarMap): void {
  const { zones, bases } = map.battle ?? { zones: [], bases: [] };
  DISTRICTS = !map.battle ? ASHFALL : [...zones.map(z => [z.id, z] as const), ...bases.map(b => [b.side, b] as const)].map(([id, at]) => {
    const look = BATTLE[id] === 'haven' ? HAVEN : BY_ID[BATTLE[id]];
    return { ...look, x: at.x / TILE, y: at.y / TILE };
  });
}
/** Where a district's own landmark, paint and flag go, by look; Haven has none. */
export const homesOf = (): readonly Place[] => DISTRICTS.filter(d => d.id !== 'haven');

/** Index of the district a place (tiles) is in: the middle and the streets round it, else the nearest point. Its border wanders, not a ruled line. */
export function districtIndex(x: number, y: number): number {
  const wx = x + Math.sin(y * 0.55) * 1.6, wy = y + Math.sin(x * 0.5 + 1) * 1.6;
  if (Math.hypot(wx - DISTRICTS[0].x, wy - DISTRICTS[0].y) < 15) return 0;
  let best = 1, near = Infinity;
  for (let i = 1; i < DISTRICTS.length; i++) {
    const d = Math.hypot(wx - DISTRICTS[i].x, wy - DISTRICTS[i].y);
    if (d < near) { near = d; best = i; }
  }
  return best;
}
export const districtAt = (x: number, y: number): District => DISTRICTS[districtIndex(x, y)];

/** How much each district counts at a place (sums to 1): colours cross over about six tiles, so walking on never snaps. */
export function districtMix(x: number, y: number, out: Float32Array): Float32Array {
  let sum = 0;
  const haven = Math.hypot(x - DISTRICTS[0].x, y - DISTRICTS[0].y) - 15;
  let near = Infinity;
  for (let i = 1; i < DISTRICTS.length; i++) near = Math.min(near, Math.hypot(x - DISTRICTS[i].x, y - DISTRICTS[i].y));
  const inHaven = 1 / (1 + Math.exp(haven / 1.6));
  for (let i = 1; i < DISTRICTS.length; i++) sum += out[i] = Math.exp((near - Math.hypot(x - DISTRICTS[i].x, y - DISTRICTS[i].y)) / 2);
  for (let i = 1; i < DISTRICTS.length; i++) out[i] *= (1 - inHaven) / sum;
  out[0] = inHaven;
  return out;
}
