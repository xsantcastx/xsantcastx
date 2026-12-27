/**
 * Street furniture and camp props of Ashfall, placed from the map and a seed so every client and the server
 * get the same ones (moved out of client/dressing.ts, 2026-12-18). The renderer draws them; the sim turns
 * the solid ones into low cover (`coverOf`), so nothing that looks solid can be walked or shot through
 * (owner's playtest: zombies walked through the cover he hid behind).
 */
import { BLOCK, isSolid, ROAD, rng, Tile, tileAt, type WarMap } from './map';
import { HAVEN_GATES } from './places';
import { DOOR_CLEAR, EXIT_MAX, EXIT_MIN_APART, EXIT_RUN, EXIT_WIDTH, HAVEN_BOARD, HAVEN_HALL, HAVEN_KEEPERS, HAVEN_LEADERS, HAVEN_SCREEN, HAVEN_STASH, MAP_PX, PIT, TILE, warZones } from './rules';

/** A prop in tile units: centre (x, z), turn about the vertical, scale. */
export interface Placed { x: number; z: number; rot: number; s: number }

/** Haven's fire pit sits this far (in tiles) from the centre, up the screen from where you spawn. */
export const HAVEN_FIRE: readonly [number, number] = [-2.3, -2.3];

export interface Props {
  debris: Placed[]; bones: Placed[]; cars: Placed[]; bags: Placed[]; hogs: Placed[]; lamps: Placed[];
  blood: Placed[]; puddles: Placed[]; scorch: Placed[]; ash: Placed[]; kerbs: Placed[]; camps: Placed[];
  tents: Placed[]; pit: Placed;
  /** Each side's main building in a zone battle: `s` its radius in tiles. */
  hearts: Placed[];
  /** Haven's people and boards stand in the middle. */
  haven: boolean;
  /** The way out of each safe zone: lanes kept clear of every solid prop (see `exitLanes`). */
  exits: Lane[];
  /** The generator, left where placement finished, for anything the renderer still rolls (lamp flicker). */
  r: () => number;
}

export function placeProps(dug: WarMap, seed = 7): Props {
  const map: WarMap = dug.undug ? { ...dug, tiles: dug.undug } : dug;
  const r = rng(seed);
  const n = map.size;
  const at = (x: number, y: number) => tileAt(map, Math.floor(x), Math.floor(y));
  const nearWall = (tx: number, ty: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(map, tx + dx, ty + dy) === Tile.Wall);

  const debris: Placed[] = [], bones: Placed[] = [], cars: Placed[] = [], bags: Placed[] = [], hogs: Placed[] = [], lamps: Placed[] = [];
  const blood: Placed[] = [], puddles: Placed[] = [], scorch: Placed[] = [], ash: Placed[] = [];
  const jit = (k = 0.3) => (r() - 0.5) * k;

  for (let ty = 1; ty < n - 1; ty++) for (let tx = 1; tx < n - 1; tx++) {
    const t = tileAt(map, tx, ty);
    const cx = tx + 0.5, cz = ty + 0.5;
    if (t === Tile.Rubble && r() < 0.8) debris.push({ x: cx + jit(0.5), z: cz + jit(0.5), rot: r() * 6.3, s: 0.8 + r() * 0.6 });
    if ((t === Tile.Ground || t === Tile.Floor) && nearWall(tx, ty) && r() < 0.14) debris.push({ x: cx + jit(0.4), z: cz + jit(0.4), rot: r() * 6.3, s: 0.6 + r() * 0.4 });
    if ((t === Tile.Ground || t === Tile.Road || t === Tile.Floor) && r() < 0.012) bones.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 0.9 + r() * 0.3 });
    if ((t === Tile.Road || t === Tile.Ground) && r() < 0.025) blood.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 0.8 + r() * 1.2 });
    if (t === Tile.Road && r() < 0.03) puddles.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 1.1 + r() * 1.4 });
    if ((t === Tile.Road || t === Tile.Ground || t === Tile.Rubble) && r() < 0.012) scorch.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 1.4 + r() * 1.4 });
    if (t !== Tile.Wall && t !== Tile.Crate && r() < 0.035) ash.push({ x: cx + jit(), z: cz + jit(), rot: r() * 6.3, s: 1.2 + r() * 1.8 });
  }

  // Street furniture by road segment: a burnt car against one kerb, sometimes a barricade on the other.
  for (let by = 0; by < n; by += BLOCK) for (let bx = 0; bx < n; bx += BLOCK) {
    for (const horizontal of [true, false]) {
      const along = (horizontal ? bx : by) + ROAD + 2 + r() * (BLOCK - ROAD - 4);
      const kerb = r() < 0.5 ? 0.55 : ROAD - 0.55;
      const across = (horizontal ? by : bx) + kerb;
      const x = horizontal ? along : across, z = horizontal ? across : along;
      const rot = (horizontal ? 0 : Math.PI / 2) + (r() < 0.5 ? 0 : Math.PI) + jit(0.4);
      const dx = horizontal ? 1.1 : 0, dz = horizontal ? 0 : 1.1;
      if (r() < 0.55 && [-1, 0, 1].every(k => at(x + dx * k, z + dz * k) === Tile.Road)) cars.push({ x, z, rot, s: 1 });
      if (r() < 0.35) {
        const a2 = (horizontal ? bx : by) + ROAD + 2 + r() * (BLOCK - ROAD - 4);
        const k2 = ROAD - kerb;
        const x2 = horizontal ? a2 : (horizontal ? by : bx) + k2, z2 = horizontal ? (horizontal ? by : bx) + k2 : a2;
        if (at(x2, z2) === Tile.Road) (r() < 0.6 ? bags : hogs).push({ x: x2, z: z2, rot: rot + jit(0.6), s: 1 });
      }
    }
    // A lamp post on the pavement at one corner of each block, its arm out over the road.
    const corner = Math.floor(r() * 4);
    const lx = corner % 2 ? bx + BLOCK - 0.3 : bx + ROAD + 0.3, lz = corner < 2 ? by + ROAD + 0.3 : by + BLOCK - 0.3;
    const road = { x: corner % 2 ? lx + 1 : lx - 1, z: corner < 2 ? lz - 1 : lz + 1 };
    if (at(lx, lz) === Tile.Ground) lamps.push({ x: lx, z: lz, rot: Math.atan2(-(road.z - lz), road.x - lx), s: 1 });
  }

  // Kerbs where a road meets pavement, dirt or rubble.
  const kerbs: Placed[] = [];
  for (let ty = 1; ty < n - 1; ty++) for (let tx = 1; tx < n - 1; tx++) {
    if (tileAt(map, tx, ty) !== Tile.Road) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const o = tileAt(map, tx + dx, ty + dy);
      if (o === Tile.Road || o === Tile.Plaza || o === Tile.Wall) continue;
      kerbs.push({ x: tx + 0.5 + dx * 0.5, z: ty + 0.5 + dy * 0.5, rot: dx ? Math.PI / 2 : 0, s: 1 });
    }
  }
  // Haven and the Outposts: a sandbag ring round the edge, open only at the gates, where a street leaves the
  // zone (owner's playtest, 2026-12-19: the old ring of small gaps was hard to get through). Supplies are
  // stacked by the braziers.
  const camps: Placed[] = [];
  const exits = exitLanes(dug);
  const ring = (zone: number, cx: number, cz: number, rad: number) => {
    const gates = exits.filter(e => e.zone === zone);
    const count = Math.round((Math.PI * 2 * rad) / 1.7);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      // Skip a bag if any part of it (1.43 tiles long) reaches into a gate's width.
      if (gates.some(g => Math.abs(angleBetween(a, g.angle)) * rad < EXIT_WIDTH / 2 / TILE + SANDBAG_HALF)) continue;
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      if (at(x, z) !== Tile.Plaza) continue;
      bags.push({ x, z, rot: Math.atan2(-Math.cos(a), -Math.sin(a)), s: 1 });
    }
  };
  // The camp with the tents and the fire: Haven, or the humans' base in a zone battle (the only one of the three with sandbags).
  const battle = map.battle, home = battle?.bases.findIndex(b => b.side === 'humans') ?? 0, zones = safeZones(map);
  zones.forEach((z, i) => { if (!battle || i === home) ring(i, z.x / TILE, z.y / TILE, z.r / TILE + 0.55); });
  const hx = zones[home].x / TILE, hz = zones[home].y / TILE, hr = zones[home].r / TILE;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const rad = hr - 1.4;
    // Where a gate to another place stands there are no stacks.
    if (!battle && HAVEN_GATES.some(g => Math.hypot(g.dx - Math.cos(a) * rad, g.dy - Math.sin(a) * rad) < 1.6)) continue;
    camps.push({ x: hx + Math.cos(a) * rad, z: hz + Math.sin(a) * rad, rot: -a + Math.PI / 2, s: 1 });
  }

  const tents: Placed[] = [0.95, 2.55, 4.3].map(a => {
    const rad = hr - 2.6;
    return { x: hx + Math.cos(a) * rad, z: hz + Math.sin(a) * rad, rot: -a, s: 1 };
  });
  const pit: Placed = { x: hx + HAVEN_FIRE[0], z: hz + HAVEN_FIRE[1], rot: 0.4, s: 1 };
  // Keep every exit clear: no solid prop in a gate's lane or in front of a door.
  const doors: { x: number; y: number }[] = [];
  for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) if (tileAt(map, tx, ty) === Tile.Door) doors.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
  // In a zone battle nothing stands where a side may build or raise its flag, and a plot is bare.
  const free = battle ? [...battle.zones.flatMap(z => [z, ...z.sockets]), ...battle.bases.flatMap(b => b.sockets)] : [];
  const blocksExit = (c: Cover) => free.some(f => Math.hypot(f.x - c.x, f.y - c.y) < SOCKET_CLEAR + c.r)
    || !!battle?.plots.some(p => c.x + c.r > p.x * TILE && c.y + c.r > p.y * TILE && c.x - c.r < (p.x + p.w) * TILE && c.y - c.r < (p.y + p.h) * TILE)
    || exits.some(e => laneDistance(e, c.x, c.y) < EXIT_WIDTH / 2 + c.r) || doors.some(d => Math.hypot(d.x - c.x, d.y - c.y) < DOOR_CLEAR + c.r);
  const keep = (kind: PropKind) => (q: Placed) => !circlesOf(kind, q).some(blocksExit);
  // Nothing lies in the Arena's pit or leans on its wall.
  const clear = (list: Placed[]) => (dug.undug ? list.filter(q => q.x < PIT.x - 0.3 || q.z < PIT.y - 0.3 || q.x > PIT.x + PIT.size + 0.3 || q.z > PIT.y + PIT.size + 0.3) : list);
  return {
    debris: clear(debris), bones: clear(bones), cars: cars.filter(keep('car')), bags: bags.filter(keep('bags')), hogs: hogs.filter(keep('hog')), lamps: clear(lamps.filter(keep('lamp'))),
    blood: clear(blood), puddles, scorch: clear(scorch), ash: clear(ash), kerbs, camps: camps.filter(keep('camp')), tents: tents.filter(keep('tent')), pit, exits, r,
    hearts: battle?.bases.flatMap(b => (HEART[b.side] ? [{ x: b.heart.x / TILE, z: b.heart.y / TILE, rot: 0, s: HEART[b.side] }] : [])) ?? [], haven: !battle,
  };
}

/** A gate's lane: a straight run from three tiles inside a safe zone's edge out through its gate to EXIT_RUN past the ring (map px). */
export interface Lane { zone: number; angle: number; x0: number; y0: number; x1: number; y1: number }

/** Room kept round a spot somebody may build on. */
const SOCKET_CLEAR = 1.1 * TILE;
/** How wide each side's main building stands (radius, tiles). */
export const HEART = { humans: 1.5, hive: 2.1, robots: 2 } as const;

/** Half the length of a sandbag wall in tiles (the kit's 1.9 m piece drawn at 1.5 × half a tile per metre). */
const SANDBAG_HALF = 0.72;

/** Safe zones in map px: Haven (zone 0), then the Outposts in OUTPOSTS order; the sides' bases in a zone battle. */
export const safeZones = (map: WarMap): { x: number; y: number; r: number }[] => map.battle?.bases.map(b => ({ x: b.x, y: b.y, r: b.radius })) ?? warZones();

/**
 * The gates of every safe zone: directions where a lane EXIT_WIDTH wide runs from the zone's middle to EXIT_RUN
 * past its edge without meeting a wall, crate, furniture, door or window tile (the streets that leave it). Up to
 * EXIT_MAX per zone, the widest openings first, at least EXIT_MIN_APART apart. Tiles only, never door state or
 * props, so every client and the server agree whenever they build it.
 */
export function exitLanes(map: WarMap): Lane[] {
  const lanes: Lane[] = [];
  const A = 144;
  safeZones(map).forEach((z, zone) => {
    const reach = z.r + TILE + EXIT_RUN;
    const open: boolean[] = [];
    for (let i = 0; i < A; i++) {
      const a = (i / A) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
      let ok = true;
      for (let d = 0; d <= reach && ok; d += TILE / 4) ok = tilesClear(map, z.x + dx * d, z.y + dy * d, EXIT_WIDTH / 2);
      open.push(ok);
    }
    // Runs of open directions round the circle (a run may wrap past angle 0).
    const runs: { mid: number; len: number }[] = [];
    const start = open.indexOf(false);
    if (start < 0) return; // open all round: no ring needed, nothing to keep clear
    for (let k = 1, len = 0; k <= A; k++) {
      const i = (start + k) % A;
      if (open[i]) len++;
      if ((!open[i] || k === A) && len) { runs.push({ mid: start + k - (open[i] ? 0 : 1) - (len - 1) / 2, len }); len = 0; }
    }
    runs.sort((a, b) => b.len - a.len);
    const picked: number[] = [];
    for (const run of runs) {
      const angle = ((run.mid % A) / A) * Math.PI * 2;
      if (picked.length >= EXIT_MAX || picked.some(p => Math.abs(angleBetween(p, angle)) < EXIT_MIN_APART)) continue;
      picked.push(angle);
      const from = Math.max(0, z.r - 3 * TILE);
      lanes.push({ zone, angle, x0: z.x + Math.cos(angle) * from, y0: z.y + Math.sin(angle) * from, x1: z.x + Math.cos(angle) * reach, y1: z.y + Math.sin(angle) * reach });
    }
  });
  return lanes;
}

/** Signed smallest turn from angle a to angle b, in (−π, π]. */
function angleBetween(a: number, b: number): number {
  const d = (b - a) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d <= -Math.PI ? d + Math.PI * 2 : d;
}

/** Distance from a point to a lane's centre line (px). */
export function laneDistance(l: Lane, x: number, y: number): number {
  const vx = l.x1 - l.x0, vy = l.y1 - l.y0;
  const t = Math.max(0, Math.min(1, ((x - l.x0) * vx + (y - l.y0) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (l.x0 + vx * t), y - (l.y0 + vy * t));
}

/** Is a circle clear of every tile that is ever solid (walls, crates, furniture, and doors and windows whatever their state)? */
function tilesClear(map: WarMap, x: number, y: number, r: number): boolean {
  for (let ty = Math.floor((y - r) / TILE); ty <= Math.floor((y + r) / TILE); ty++) {
    for (let tx = Math.floor((x - r) / TILE); tx <= Math.floor((x + r) / TILE); tx++) {
      const t = tileAt(map, tx, ty);
      if (!isSolid(t) && t !== Tile.Door && t !== Tile.Window) continue;
      const nx = Math.max(tx * TILE, Math.min(x, tx * TILE + TILE)), ny = Math.max(ty * TILE, Math.min(y, ty * TILE + TILE));
      if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return false;
    }
  }
  return true;
}

/** A solid prop as the sim sees it: a circle (map px) and the height of its top in soldier heights. */
export interface Cover { x: number; y: number; r: number; h: number }

/** Furniture this tall or more has doors, drawers or shelves: counters, stoves, fridges, wardrobes, bookcases (sim/houses.ts FURNITURE). */
const CUPBOARD_H = 0.6;
/** What can be searched besides crates: every cupboard in the houses and every wreck in the streets. */
export function stashesOf(map: WarMap, p: Props): NonNullable<WarMap['stash']> {
  const out: NonNullable<WarMap['stash']> = new Map();
  for (const [i, h] of map.furniture ?? []) if (h >= CUPBOARD_H) out.set(i, 'home');
  for (const c of p.cars) out.set(Math.floor(c.z) * map.size + Math.floor(c.x), 'car');
  return out;
}

/**
 * The solid props as circles: a car is three along its length, a sandbag wall four, a steel hedgehog,
 * lamp post, tent, supply stack and the fire pit one each. Kerbs, debris, bones and decals stay walk-over.
 */
export function coverOf(p: Props): Cover[] {
  const out: Cover[] = [];
  const add = (kind: PropKind, list: Placed[]) => { for (const q of list) out.push(...circlesOf(kind, q)); };
  add('car', p.cars); add('bags', p.bags); add('hog', p.hogs); add('lamp', p.lamps); add('tent', p.tents); add('camp', p.camps); add('pit', [p.pit]); add('heart', p.hearts);
  if (!p.haven) return out;
  add('keeper', HAVEN_KEEPERS.map(k => ({ x: MAP_PX / 2 / TILE + k.dx, z: MAP_PX / 2 / TILE + k.dy, rot: 0, s: 1 })));
  add('board', [HAVEN_BOARD, HAVEN_LEADERS, HAVEN_SCREEN].map(b => ({ x: MAP_PX / 2 / TILE + b.dx, z: MAP_PX / 2 / TILE + b.dy, rot: b.rot, s: 1 })));
  add('statue', [{ x: MAP_PX / 2 / TILE + HAVEN_HALL.dx, z: MAP_PX / 2 / TILE + HAVEN_HALL.dy, rot: HAVEN_HALL.rot, s: 1 }]);
  add('gate', HAVEN_GATES.map(g => ({ x: MAP_PX / 2 / TILE + g.dx, z: MAP_PX / 2 / TILE + g.dy, rot: g.rot, s: 1 })));
  add('stash', [{ x: MAP_PX / 2 / TILE + HAVEN_STASH.dx, z: MAP_PX / 2 / TILE + HAVEN_STASH.dy, rot: HAVEN_STASH.rot, s: 1 }]);
  return out;
}

type PropKind = 'car' | 'bags' | 'hog' | 'lamp' | 'tent' | 'camp' | 'pit' | 'keeper' | 'board' | 'statue' | 'heart' | 'stash' | 'gate';

/** One solid prop's circles, sized to what is drawn: a body bumps what it can see, never air beside it. */
function circlesOf(kind: PropKind, q: Placed): Cover[] {
  // The renderer turns a prop by `rot` about the vertical: its length axis is (cos rot, -sin rot) in (x, z).
  const ax = Math.cos(q.rot), az = -Math.sin(q.rot);
  const along = (offsets: number[], r: number, h: number) =>
    offsets.map(o => ({ x: (q.x + ax * o * q.s) * TILE, y: (q.z + az * o * q.s) * TILE, r: r * q.s * TILE, h }));
  switch (kind) {
    case 'car': return along([-0.62, 0, 0.62], 0.42, 0.8);
    // The kit's sandbag wall is 1.43 tiles long and only a quarter tile deep: four slim circles, not two
    // fat ones (owner's playtest, 2026-12-19: you got stuck on bags you could not see).
    case 'bags': return along([-0.56, -0.19, 0.19, 0.56], 0.16, 0.5);
    case 'hog': return along([0], 0.34, 0.6);
    case 'lamp': return along([0], 0.13, 2.4);
    case 'tent': return along([-0.4, 0.4], 0.42, 0.65);
    case 'camp': return along([0], 0.3, 0.3);
    case 'heart': return along([0], 1, 3);
    case 'pit': return along([0], 0.5, 0.3);
    case 'keeper': return along([0], 0.3, 0.95);
    case 'board': return along([-0.75, -0.25, 0.25, 0.75], 0.22, 2);
    case 'statue': return along([0], 0.65, 1.9);
    case 'gate': return along([-0.75, 0.75], 0.18, 2.2);
    case 'stash': return along([-0.28, 0.28], 0.3, 0.45);
  }
}
