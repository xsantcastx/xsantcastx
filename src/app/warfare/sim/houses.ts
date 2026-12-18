/**
 * houses.ts — enterable houses (owner, 2026-12-18: "an inside house where they could go in and camp
 * and hide away from the zombies, and the zombies destroy the doors and windows", in the spirit of
 * Project Zomboid with our own art).
 *
 * A house is an ASCII prefab stamped into a city block after the block generator has run (sim/map.ts),
 * with its own random stream so the rest of Ashfall does not move. Doors and windows are "openings":
 * they have health, open and close, take up to three nailed planks, and break. The dead batter at
 * whatever stands between them and the living (sim/world.ts moveZombie), so a house buys time; it is
 * never a safe room, and the restless-dead rule (sim/zombies.ts) still finds anyone who sits still.
 *
 * Rules, by opening:
 *   door    closed: blocks walking, sight and bullets.   open or broken: lets everything through.
 *   window  intact: blocks walking, not sight; a bullet through it breaks the glass.
 *           broken: an empty frame you climb through slowly (CLIMB_SPEED).
 *   planks  any plank blocks walking; three planks also block sight and bullets. The dead tear planks
 *           off one by one before they reach the door or glass behind.
 *
 * The art for every state lives in the Forge's shared asset library (scripts/warfare-forge, house.py
 * builds each prefab's layout from the rows below; library/prefabs/<id>.json).
 */
import { HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOSTS, TILE } from './rules';

// Plans. '#' outer wall, '+' inner wall, 'D' door, 'W' window, '.' floor, 'S' stairs (walkable).
// Furniture: b bed, t table, c counter, o stove, s sofa, h bookcase, w wardrobe, f fridge.
// Row 0 is north; one character is one tile (2 m). Both fit a block's 7 x 7 core.
export const PREFABS: Readonly<Record<string, readonly string[]>> = {
  cottage: [
    '#W##W##',
    '#b+cco#',
    '#.D...D',
    '#++..tW',
    'W.s...#',
    '#....h#',
    '##D####',
  ],
  townhouse: [
    '##W#W##',
    '#ofc+bW',
    'D...D.#',
    '#t..+w#',
    'W...++#',
    '#S....#',
    '###D###',
  ],
};
export type PrefabId = 'cottage' | 'townhouse';
export const PREFAB_IDS = Object.keys(PREFABS) as PrefabId[];

/** Furniture tops, in soldier heights: low pieces are cover like a crate, tall ones block sight. */
export const FURNITURE: Readonly<Record<string, { kind: string; h: number }>> = {
  b: { kind: 'bed', h: 0.35 },
  t: { kind: 'table', h: 0.5 },
  c: { kind: 'counter', h: 0.6 },
  o: { kind: 'stove', h: 0.6 },
  s: { kind: 'sofa', h: 0.5 },
  h: { kind: 'bookcase', h: 1.3 },
  w: { kind: 'wardrobe', h: 1.3 },
  f: { kind: 'fridge', h: 1.2 },
};

// ── Balance (Design owns these, like rules.ts) ───────────────────────────────
/** A share of city blocks that hold a house instead of ruins. */
export const HOUSE_SHARE = 0.3;
export const DOOR_HP = 240;
/** Glass goes in two bites. */
export const WINDOW_HP = 20;
export const PLANK_HP = 90;
export const MAX_PLANKS = 3;
/** Seconds of hammering per plank (hold the barricade key). */
export const BARRICADE_S = 1.6;
/** Planks a soldier carries; refilled on respawn and in a safe zone. */
export const PLANKS_CARRIED = 4;
/** You can open, close or board an opening whose centre is this close. */
export const REACH = 1.4 * TILE;
/** Climbing through an empty window frame is slow. */
export const CLIMB_SPEED = 0.35;
/** Breaking glass and smashing a door are loud. */
export const GLASS_NOISE = 380;
export const DOOR_BREAK_NOISE = 520;
/** Each bang on a door carries a little: the dead nearby come to help. */
export const BASH_NOISE = 220;

export type OpeningKind = 'door' | 'window';

export interface Opening {
  /** Tile index (ty * size + tx). */
  i: number;
  kind: OpeningKind;
  /** House id. */
  house: number;
  /** Doors between rooms (inside the house) start open and never take planks from outside. */
  inner: boolean;
  hp: number;
  open: boolean;
  broken: boolean;
  planks: number;
  /** Health of the outermost plank. */
  plankHp: number;
  /** Unit step from the opening to the tile outside (0, 0 for an inner door). */
  ox: number;
  oy: number;
}

export interface House {
  id: number;
  prefab: PrefabId;
  /** Quarter turns clockwise (seen on the map, y down). */
  rot: number;
  /** Top-left tile and size after turning. */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** Tile indexes of the house's outer openings, for the dead to aim at. */
  ways: number[];
}

/** What houses add to the map (sim/map.ts WarMap). */
export interface HouseData {
  houses: House[];
  /** Per tile: house id + 1 over the whole footprint (walls included), 0 elsewhere. */
  houseOf: Int16Array;
  openings: Map<number, Opening>;
  /** Furniture tiles: top height in soldier heights. */
  furniture: Map<number, number>;
}

/** Turn a plan a quarter clockwise k times. */
export function turnRows(rows: readonly string[], k: number): string[] {
  let r = [...rows];
  for (let n = 0; n < ((k % 4) + 4) % 4; n++) {
    const h = r.length, w = r[0].length;
    const out: string[] = [];
    for (let y = 0; y < w; y++) {
      let line = '';
      for (let x = 0; x < h; x++) line += r[h - 1 - x][y];
      out.push(line);
    }
    r = out;
  }
  return r;
}

/** Packed opening state for the wire and for the client's art: kind, open, broken, planks, damaged. */
export function openingState(o: Opening): number {
  const max = o.kind === 'door' ? DOOR_HP : WINDOW_HP;
  return (o.open ? 1 : 0) | (o.broken ? 2 : 0) | (o.planks << 2) | (!o.broken && o.hp < max * 0.5 ? 16 : 0);
}

/** Client side: fold a packed state back into an opening (health is not sent, only "damaged"). */
export function applyOpeningState(o: Opening, s: number): void {
  const max = o.kind === 'door' ? DOOR_HP : WINDOW_HP;
  o.open = (s & 1) !== 0;
  o.broken = (s & 2) !== 0;
  o.planks = (s >> 2) & 3;
  o.hp = o.broken ? 0 : s & 16 ? max * 0.4 : max;
}

/** Does this opening stop someone walking through? */
export function openingBlocksMove(o: Opening): boolean {
  if (o.planks > 0) return true;
  return o.kind === 'door' ? !o.open && !o.broken : !o.broken;
}

/** Does it stop sight and bullets? */
export function openingBlocksSight(o: Opening): boolean {
  if (o.planks >= MAX_PLANKS) return true;
  return o.kind === 'door' && !o.open && !o.broken;
}

/** Small mulberry32, own copy so houses.ts has no import cycle with map.ts. */
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tile ids, as in sim/map.ts (repeated to keep this file free of an import cycle). */
const T = { Ground: 0, Wall: 2, Floor: 6, Door: 7, Window: 8, Furniture: 9 } as const;

/**
 * Stamp houses into blocks. `cores` are the top-left tiles of each block's 7 x 7 core. Blocks that touch
 * a safe zone are skipped (the plaza would cut the house open).
 */
export function stampHouses(size: number, tiles: Uint8Array, cores: { x: number; y: number }[], seed: number): HouseData {
  const rand = stream(seed ^ 0x4f75e5);
  const data: HouseData = { houses: [], houseOf: new Int16Array(size * size), openings: new Map(), furniture: new Map() };
  const safe = [{ x: MAP_PX / 2, y: MAP_PX / 2, r: HAVEN_RADIUS }, ...OUTPOSTS.map(o => ({ x: o.x, y: o.y, r: OUTPOST_RADIUS }))];
  for (const c of cores) {
    const roll = rand(), pick = rand(), turn = rand();
    if (roll >= HOUSE_SHARE) continue;
    const prefab = PREFAB_IDS[Math.floor(pick * PREFAB_IDS.length)];
    const rot = Math.floor(turn * 4);
    const rows = turnRows(PREFABS[prefab], rot);
    const h = rows.length, w = rows[0].length;
    if (c.x + w > size - 1 || c.y + h > size - 1) continue;
    const cx = (c.x + w / 2) * TILE, cy = (c.y + h / 2) * TILE;
    if (safe.some(z => Math.hypot(cx - z.x, cy - z.y) < z.r + (Math.max(w, h) / 2 + 3) * TILE)) continue;
    const id = data.houses.length;
    const house: House = { id, prefab, rot, x0: c.x, y0: c.y, w, h, ways: [] };
    data.houses.push(house);
    const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? rows[y][x] : '');
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = at(x, y), k = (c.y + y) * size + c.x + x;
        data.houseOf[k] = id + 1;
        if (ch === '#' || ch === '+') tiles[k] = T.Wall;
        else if (ch === 'D' || ch === 'W') {
          tiles[k] = ch === 'D' ? T.Door : T.Window;
          // Outside is the side whose neighbour is off the plan; an inner door has none.
          let ox = 0, oy = 0;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (at(x + dx, y + dy) === '') { ox = dx; oy = dy; }
          const inner = ox === 0 && oy === 0;
          const kind: OpeningKind = ch === 'D' ? 'door' : 'window';
          const r = rand();
          // Inner doors stand open; outer doors are mostly shut; some glass is already gone.
          const o: Opening = {
            i: k, kind, house: id, inner, hp: kind === 'door' ? DOOR_HP : WINDOW_HP,
            open: kind === 'door' && (inner || r < 0.2), broken: !inner && (kind === 'door' ? r > 0.85 : r < 0.3),
            planks: 0, plankHp: 0, ox, oy,
          };
          if (o.broken) { o.hp = 0; o.open = false; }
          data.openings.set(k, o);
          if (!inner) house.ways.push(k);
        } else if (FURNITURE[ch]) {
          tiles[k] = T.Furniture;
          data.furniture.set(k, FURNITURE[ch].h);
        } else tiles[k] = T.Floor;
      }
    }
  }
  return data;
}
