/**
 * dressing.ts — set dressing and atmosphere for Warfare's ruined city: debris, bones, burnt-out
 * cars, sandbag barricades, hedgehogs and street lamps (some still flickering), ground decals
 * (blood, puddles, scorch, ash), drifting ash and embers, and low fog.
 *
 * Everything is instanced or a single buffer, so the whole layer costs about twenty draw calls
 * however big the map is. It is all cosmetic: the sim's collision is the tile grid, so props stay
 * low and sit where they do not pretend to block a lane (cars hug the kerb, barricades are knee-high).
 */
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage,
  InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, Object3D,
  PlaneGeometry, Points, PointsMaterial, Quaternion, type Scene, SphereGeometry, type Texture, Vector3,
} from 'three';
import { rng, Tile, tileAt, type WarMap } from '../sim/map';
import { HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOSTS, TILE } from '../sim/rules';
import { bakeParts, type Part } from './figures';
import { ashTexture, bloodTexture, flakeTexture, fogTexture, glowTexture, puddleTexture, scorchTexture } from './textures';

const BLOCK = 12, ROAD = 3;
type V3 = [number, number, number];
const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, s = 6) => new CylinderGeometry(rt, rb, h, s);

// ── Prop geometry (one baked, vertex-coloured mesh each) ─────────────────────

function carGeo(): BufferGeometry {
  const CHAR = 0x1d1916, RUST = 0x5a2e1a, RUST2 = 0x6e3a1e, GLASS = 0x070707;
  return bakeParts([
    { geo: box(2.0, 0.34, 0.92), color: RUST, at: [0, 0.3, 0], jitter: 0.3 }, // body
    { geo: box(0.55, 0.12, 0.88), color: CHAR, at: [0.72, 0.5, 0], rot: [0, 0, -0.08], jitter: 0.3 }, // bonnet, buckled
    { geo: box(0.9, 0.34, 0.84), color: RUST2, at: [-0.15, 0.62, 0], rot: [0.03, 0, 0.02], jitter: 0.35 }, // cabin
    { geo: box(0.88, 0.04, 0.8), color: CHAR, at: [-0.15, 0.8, 0], rot: [0.04, 0, -0.03] }, // roof, sagging
    { geo: box(0.05, 0.26, 0.8), color: GLASS, at: [0.31, 0.62, 0], rot: [0, 0, 0.5] }, // windscreen hole
    { geo: box(0.7, 0.2, 0.02), color: GLASS, at: [-0.15, 0.64, 0.43] }, // side windows
    { geo: box(0.7, 0.2, 0.02), color: GLASS, at: [-0.15, 0.64, -0.43] },
    { geo: cyl(0.2, 0.2, 0.12, 8), color: 0x141210, at: [0.62, 0.17, 0.46], rot: [Math.PI / 2, 0, 0] }, // rims
    { geo: cyl(0.2, 0.2, 0.12, 8), color: 0x141210, at: [-0.62, 0.17, 0.46], rot: [Math.PI / 2, 0, 0] },
    { geo: cyl(0.2, 0.2, 0.12, 8), color: 0x141210, at: [0.62, 0.17, -0.46], rot: [Math.PI / 2, 0, 0] },
    { geo: cyl(0.2, 0.2, 0.12, 8), color: 0x141210, at: [-0.62, 0.12, -0.46], rot: [Math.PI / 2, 0, 0.1] }, // one gone flat
    { geo: box(0.08, 0.1, 0.86), color: 0x2a2622, at: [1.01, 0.26, 0] }, // bumper
    { geo: box(0.5, 0.08, 0.3), color: CHAR, at: [1.25, 0.05, 0.2], rot: [0, 0.6, 0] }, // fallen panel
  ], 41, 0.5);
}

function sandbagGeo(): BufferGeometry {
  const parts: Part[] = [];
  const tones = [0x4c473a, 0x423e33, 0x534d3f, 0x3c382f];
  for (let layer = 0; layer < 2; layer++) for (let i = 0; i < 4 - layer; i++) {
    const x = -0.6 + i * 0.4 + layer * 0.2;
    parts.push({ geo: new SphereGeometry(0.25, 7, 4), color: tones[(i + layer) % 4], at: [x, 0.11 + layer * 0.17, 0], scale: [0.85, 0.42, 0.62], rot: [0, (i % 2) * 0.1, 0], jitter: 0.2 });
  }
  parts.push({ geo: box(0.05, 0.6, 0.05), color: 0x3a2a1a, at: [0.75, 0.3, -0.08], rot: [0.1, 0, -0.15] }); // stake
  return bakeParts(parts, 42, 0.2);
}

function hedgehogGeo(): BufferGeometry {
  const IRON = 0x2a2420;
  return bakeParts([
    { geo: box(0.08, 0.95, 0.08), color: IRON, at: [0, 0.32, 0], rot: [0.8, 0, 0.5] },
    { geo: box(0.08, 0.95, 0.08), color: IRON, at: [0, 0.32, 0], rot: [-0.8, 0, 0.5] },
    { geo: box(0.08, 0.95, 0.08), color: 0x3a2318, at: [0, 0.32, 0], rot: [0, 0, -0.9] },
  ], 43, 0.1);
}

function lampGeo(): BufferGeometry {
  const IRON = 0x1e1c1a;
  return bakeParts([
    { geo: cyl(0.09, 0.13, 0.2, 6), color: IRON, at: [0, 0.1, 0] },
    { geo: cyl(0.045, 0.06, 2.3, 6), color: IRON, at: [0, 1.25, 0] },
    { geo: box(0.55, 0.05, 0.05), color: IRON, at: [0.25, 2.35, 0] },
    { geo: box(0.05, 0.18, 0.05), color: IRON, at: [0.08, 2.24, 0], rot: [0, 0, 0.7] },
    { geo: cyl(0.06, 0.14, 0.16, 6), color: 0x2a2622, at: [0.5, 2.26, 0] }, // shade
  ], 44, 0.05);
}

function bonesGeo(): BufferGeometry {
  const B = 0xb9af93, B2 = 0x9d937a;
  return bakeParts([
    { geo: new SphereGeometry(0.1, 7, 5), color: B, at: [0.18, 0.08, 0.05], scale: [1.1, 0.95, 0.9] }, // skull
    { geo: box(0.05, 0.04, 0.1), color: 0x1a1612, at: [0.27, 0.08, 0.05] }, // eye sockets
    { geo: box(0.08, 0.035, 0.1), color: B2, at: [0.26, 0.02, 0.06] }, // jaw
    { geo: cyl(0.022, 0.022, 0.42, 5), color: B, at: [-0.1, 0.025, -0.06], rot: [0, 0.4, Math.PI / 2] }, // femur
    { geo: cyl(0.018, 0.018, 0.32, 5), color: B2, at: [0.0, 0.025, 0.14], rot: [0, -0.9, Math.PI / 2] },
    ...[0, 1, 2, 3].map(i => ({ geo: box(0.025, 0.03, 0.22), color: B2, at: [-0.05 + i * 0.06, 0.03, -0.2] as V3, rot: [0, 0.2, 0.3] as V3 })), // ribs
    { geo: box(0.3, 0.06, 0.18), color: 0x2f2a22, at: [-0.15, 0.02, 0.05], rot: [0, 0.3, 0], jitter: 0.3 }, // rag
  ], 45, 0);
}

function debrisGeo(): BufferGeometry {
  return bakeParts([
    { geo: box(0.28, 0.14, 0.2), color: 0x5a3e30, at: [0.1, 0.07, 0.05], rot: [0.1, 0.5, 0.15], jitter: 0.3 }, // brick lumps
    { geo: box(0.18, 0.1, 0.12), color: 0x4e382c, at: [-0.2, 0.05, 0.15], rot: [0, 1.2, 0.2] },
    { geo: box(0.36, 0.12, 0.3), color: 0x56524b, at: [-0.05, 0.05, -0.22], rot: [0.2, 0.3, -0.1], jitter: 0.3 }, // concrete slab
    { geo: box(0.7, 0.04, 0.1), color: 0x3a2a1c, at: [0.05, 0.13, -0.02], rot: [0, -0.7, 0.18] }, // plank
    { geo: box(0.12, 0.08, 0.1), color: 0x6a4433, at: [0.3, 0.04, -0.2], rot: [0, 0.3, 0] },
    { geo: cyl(0.012, 0.012, 0.5, 4), color: 0x4a2a18, at: [-0.1, 0.12, 0.0], rot: [0.3, 0, 1.2] }, // rebar
  ], 46, 0.2);
}

function campGeo(): BufferGeometry {
  return bakeParts([
    { geo: box(0.5, 0.26, 0.3), color: 0x4a5236, at: [0, 0.13, 0], jitter: 0.15 }, // ammo box
    { geo: box(0.52, 0.04, 0.32), color: 0x363c28, at: [0, 0.27, 0] }, // lid
    { geo: box(0.12, 0.06, 0.02), color: 0xb8a860, at: [0.1, 0.16, 0.155], jitter: 0 }, // stencil plate
    { geo: box(0.2, 0.3, 0.12), color: 0x5a1e16, at: [0.4, 0.15, 0.1], jitter: 0.15 }, // jerrycan
    { geo: box(0.05, 0.05, 0.1), color: 0x2a1a14, at: [0.4, 0.33, 0.1] },
    { geo: cyl(0.09, 0.09, 0.62, 7), color: 0x5e5642, at: [-0.15, 0.09, 0.4], rot: [0, 0, Math.PI / 2] }, // bedroll
    { geo: box(0.7, 0.03, 0.42), color: 0x3a3628, at: [-0.1, 0.015, 0.6], jitter: 0.25 }, // blanket
  ], 47, 0.15);
}

function kerbGeo(): BufferGeometry {
  return bakeParts([
    { geo: box(0.49, 0.1, 0.13), color: 0x58544c, at: [-0.25, 0.05, 0], jitter: 0.2 },
    { geo: box(0.49, 0.1, 0.13), color: 0x4f4b44, at: [0.25, 0.04, 0], rot: [0, 0.03, 0.02], jitter: 0.2 },
  ], 48, 0);
}

function firePitGeo(): BufferGeometry {
  const parts: Part[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    parts.push({ geo: new SphereGeometry(0.16, 6, 4), color: i % 2 ? 0x4a4640 : 0x3c3833, at: [Math.cos(a) * 0.55, 0.06, Math.sin(a) * 0.55], scale: [1.1, 0.6, 0.9], rot: [0, a, 0], jitter: 0.2 });
  }
  parts.push({ geo: new CylinderGeometry(0.5, 0.5, 0.03, 10), color: 0x120c08, at: [0, 0.02, 0] }); // ash bed
  for (let i = 0; i < 4; i++) parts.push({ geo: cyl(0.06, 0.07, 0.8, 6), color: 0x2a1a10, at: [0, 0.14, 0], rot: [0, (i / 4) * Math.PI, Math.PI / 2 - 0.3] }); // logs
  return bakeParts(parts, 49, 0);
}

function tentGeo(): BufferGeometry {
  const CANVAS = 0x5a5440, PATCH = 0x4a4a36;
  return bakeParts([
    { geo: box(1.5, 0.025, 0.78), color: CANVAS, at: [0, 0.32, 0.27], rot: [0.85, 0, 0], jitter: 0.12 }, // roof panels
    { geo: box(1.5, 0.025, 0.78), color: CANVAS, at: [0, 0.32, -0.27], rot: [-0.85, 0, 0], jitter: 0.12 },
    { geo: box(0.4, 0.03, 0.3), color: PATCH, at: [0.25, 0.36, 0.24], rot: [0.85, 0, 0] },
    { geo: cyl(0.02, 0.02, 1.6, 4), color: 0x2a1e14, at: [0, 0.62, 0], rot: [0, 0, Math.PI / 2] }, // ridge pole
    { geo: box(0.03, 0.64, 0.03), color: 0x2a1e14, at: [0.76, 0.31, 0] }, // poles
    { geo: box(0.03, 0.64, 0.03), color: 0x2a1e14, at: [-0.76, 0.31, 0] },
    { geo: new CylinderGeometry(0.001, 0.36, 0.56, 3), color: 0x0c0a08, at: [0.755, 0.28, 0], rot: [0, Math.PI / 2, 0], scale: [0.05, 1, 1] }, // dark doorway
  ], 50, 0.25);
}

/** Haven's fire pit sits this far (in tiles) from the centre, up the screen from where you spawn. */
export const HAVEN_FIRE: readonly [number, number] = [-2.3, -2.3];

// ── Placement ────────────────────────────────────────────────────────────────

interface Placed { x: number; z: number; rot: number; s: number }

/** Sector size in tiles: props are split into sectors so the frustum (and shadow) culling skips far ones. */
const SECTOR = 20;

function instanced(scene: Scene, geo: BufferGeometry, mat: MeshStandardMaterial | MeshBasicMaterial, list: Placed[], shadows = true, y = 0): void {
  const sectors = new Map<number, Placed[]>();
  for (const p of list) {
    const k = Math.floor(p.x / SECTOR) * 1000 + Math.floor(p.z / SECTOR);
    if (!sectors.has(k)) sectors.set(k, []);
    sectors.get(k)!.push(p);
  }
  const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0);
  for (const part of sectors.values()) {
    const mesh = new InstancedMesh(geo, mat, part.length);
    part.forEach((p, i) => { m.compose(new Vector3(p.x, y, p.z), q.setFromAxisAngle(up, p.rot), new Vector3(p.s, p.s, p.s)); mesh.setMatrixAt(i, m); });
    mesh.computeBoundingSphere();
    mesh.castShadow = shadows; mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

function decalMesh(scene: Scene, tex: Texture, list: Placed[], opts: { roughness?: number; metalness?: number; y: number; opacity?: number }): void {
  const mat = new MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: opts.roughness ?? 0.9, metalness: opts.metalness ?? 0, opacity: opts.opacity ?? 1, polygonOffset: true, polygonOffsetFactor: -2 });
  instanced(scene, new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, list, false, opts.y);
}

export interface Dressing {
  /** Lamp flicker, drifting ash, embers and fog, centred on the camera focus (tile units). */
  update(t: number, dt: number, fx: number, fz: number): void;
}

export function buildDressing(scene: Scene, map: WarMap, seed = 7): Dressing {
  const r = rng(seed);
  const n = map.size;
  const at = (x: number, y: number) => tileAt(map, Math.floor(x), Math.floor(y));
  const nearWall = (tx: number, ty: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(map, tx + dx, ty + dy) === Tile.Wall);
  const paint = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
  const metal = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, metalness: 0.4 });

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
  // Haven and the Outposts: sandbag arcs round the edge with gaps to walk through, and supplies
  // stacked by the braziers.
  const camps: Placed[] = [];
  const ring = (cx: number, cz: number, rad: number, every: number) => {
    const count = Math.round((Math.PI * 2 * rad) / 1.7);
    for (let i = 0; i < count; i++) {
      if (i % every === every - 1) continue;
      const a = (i / count) * Math.PI * 2;
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      if (at(x, z) !== Tile.Plaza) continue;
      bags.push({ x, z, rot: Math.atan2(-Math.cos(a), -Math.sin(a)), s: 1 });
    }
  };
  const hc = MAP_PX / 2 / TILE;
  ring(hc, hc, HAVEN_RADIUS / TILE + 0.55, 4);
  for (const o of OUTPOSTS) ring(o.x / TILE, o.y / TILE, OUTPOST_RADIUS / TILE + 0.55, 3);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const rad = HAVEN_RADIUS / TILE - 1.4;
    camps.push({ x: hc + Math.cos(a) * rad, z: hc + Math.sin(a) * rad, rot: -a + Math.PI / 2, s: 1 });
  }

  const tents: Placed[] = [0.95, 2.55, 4.3].map(a => {
    const rad = HAVEN_RADIUS / TILE - 2.6;
    return { x: hc + Math.cos(a) * rad, z: hc + Math.sin(a) * rad, rot: -a, s: 1 };
  });
  const pit: Placed = { x: hc + HAVEN_FIRE[0], z: hc + HAVEN_FIRE[1], rot: 0.4, s: 1 };
  instanced(scene, tentGeo(), paint, tents);
  instanced(scene, firePitGeo(), paint, [pit]);
  instanced(scene, kerbGeo(), paint, kerbs, false);
  instanced(scene, campGeo(), paint, camps);
  instanced(scene, debrisGeo(), paint, debris);
  instanced(scene, bonesGeo(), paint, bones, false);
  instanced(scene, carGeo(), metal, cars);
  instanced(scene, sandbagGeo(), paint, bags);
  instanced(scene, hedgehogGeo(), metal, hogs);
  instanced(scene, lampGeo(), metal, lamps);
  decalMesh(scene, ashTexture(), ash, { y: 0.004 });
  decalMesh(scene, scorchTexture(), scorch, { y: 0.006 });
  decalMesh(scene, puddleTexture(), puddles, { y: 0.008, roughness: 0.08, metalness: 0.6 });
  decalMesh(scene, bloodTexture(), blood, { y: 0.01, roughness: 0.3 });

  // Lamps: two of three still burn. A glow on the lantern and a warm pool on the ground, flickering.
  const lit = lamps.filter(() => r() < 0.66).map(l => {
    const hx = l.x + Math.cos(-l.rot) * 0.5, hz = l.z + Math.sin(-l.rot) * 0.5;
    return { x: hx, z: hz, y: 2.2, size: 1.1, pool: 3.6, phase: r() * 100, dying: r() < 0.3 };
  });
  // The fire pit's flames: three tongues and an ember pool, on the same flicker.
  for (let i = 0; i < 3; i++) lit.push({ x: pit.x + (i - 1) * 0.18, z: pit.z - (i - 1) * 0.12, y: 0.45 + (i % 2) * 0.15, size: 1.3 - (i % 2) * 0.4, pool: i === 1 ? 5 : 0, phase: i * 9.1, dying: false });
  const glowMat = new MeshBasicMaterial({ map: glowTexture(), color: 0xffe0a8, blending: AdditiveBlending, depthWrite: false, transparent: true });
  const poolMat = new MeshBasicMaterial({ map: glowTexture(), color: 0x6a4a22, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.45 });
  const glows = new InstancedMesh(new PlaneGeometry(1, 1), glowMat, Math.max(1, lit.length));
  const pools = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat, Math.max(1, lit.length));
  glows.count = pools.count = lit.length;
  glows.frustumCulled = pools.frustumCulled = false;
  scene.add(glows, pools);
  // The camera never turns, so one fixed billboard rotation faces it.
  const face = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(1, 0.82, 1).normalize());
  const m = new Matrix4(), flat = new Quaternion();

  // Ash: grey flakes falling and drifting on the wind in a box round the camera; a few embers rise.
  const ASH = 700, EMB = 70, BOXW = 34, BOXH = 9;
  const ashPos = new Float32Array(ASH * 3), embPos = new Float32Array(EMB * 3);
  for (let i = 0; i < ASH; i++) ashPos.set([r() * BOXW, r() * BOXH, r() * BOXW], i * 3);
  for (let i = 0; i < EMB; i++) embPos.set([r() * BOXW, r() * BOXH, r() * BOXW], i * 3);
  const ashGeo = new BufferGeometry(); ashGeo.setAttribute('position', new BufferAttribute(ashPos, 3).setUsage(DynamicDrawUsage));
  const embGeo = new BufferGeometry(); embGeo.setAttribute('position', new BufferAttribute(embPos, 3).setUsage(DynamicDrawUsage));
  const ashPts = new Points(ashGeo, new PointsMaterial({ map: flakeTexture(), color: 0x8d8a86, size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false }));
  const embPts = new Points(embGeo, new PointsMaterial({ map: flakeTexture(), color: 0xff8a3a, size: 3, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false, blending: AdditiveBlending }));
  ashPts.frustumCulled = embPts.frustumCulled = false;
  scene.add(ashPts, embPts);
  const ashVel = new Float32Array(ASH).map(() => 0.25 + r() * 0.35);

  // Low fog: a lit, translucent layer just above the ground, its pattern pinned to the world.
  const fogTex = fogTexture();
  const fog = new InstancedMesh(new PlaneGeometry(BOXW * 1.6, BOXW * 1.6).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map: fogTex, transparent: true, opacity: 0.6, depthWrite: false, color: new Color(0x9aa2b4) }), 2);
  fog.frustumCulled = false;
  fog.renderOrder = 2;
  scene.add(fog);
  const FOG_SPAN = 14;
  fogTex.repeat.set((BOXW * 1.6) / FOG_SPAN, (BOXW * 1.6) / FOG_SPAN);
  const o = new Object3D();

  const wrapIn = (v: number, base: number, span: number) => base + ((((v - base) % span) + span) % span);

  return {
    update(t: number, dt: number, fx: number, fz: number): void {
      lit.forEach((l, i) => {
        let k = 0.9 + Math.sin(t * 13 + l.phase) * 0.06 + Math.sin(t * 31 + l.phase * 2) * 0.04;
        if (l.dying && Math.sin(t * 2.3 + l.phase) > 0.75) k *= Math.sin(t * 40 + l.phase) > 0 ? 0.15 : 0.7; // a failing bulb stutters
        m.compose(new Vector3(l.x, l.y, l.z), face, new Vector3(l.size * k, l.size * k * (l.y < 1 ? 1.5 : 1), 1));
        glows.setMatrixAt(i, m);
        m.compose(new Vector3(l.x, 0.02, l.z), flat, new Vector3(l.pool * k, 1, l.pool * k));
        pools.setMatrixAt(i, m);
      });
      glows.instanceMatrix.needsUpdate = pools.instanceMatrix.needsUpdate = true;

      const x0 = fx - BOXW / 2, z0 = fz - BOXW / 2;
      const wind = 0.6 + Math.sin(t * 0.3) * 0.3;
      for (let i = 0; i < ASH; i++) {
        const j = i * 3;
        ashPos[j] = wrapIn(ashPos[j] + (wind + Math.sin(t + i) * 0.2) * dt, x0, BOXW);
        ashPos[j + 1] = wrapIn(ashPos[j + 1] - ashVel[i] * dt, 0, BOXH);
        ashPos[j + 2] = wrapIn(ashPos[j + 2] + (wind * 0.4 + Math.cos(t * 0.7 + i) * 0.2) * dt, z0, BOXW);
      }
      for (let i = 0; i < EMB; i++) {
        const j = i * 3;
        embPos[j] = wrapIn(embPos[j] + (wind * 0.8 + Math.sin(t * 3 + i) * 0.5) * dt, x0, BOXW);
        embPos[j + 1] = wrapIn(embPos[j + 1] + (0.5 + (i % 5) * 0.12) * dt, 0, BOXH);
        embPos[j + 2] = wrapIn(embPos[j + 2] + Math.cos(t * 2 + i) * 0.4 * dt, z0, BOXW);
      }
      ashGeo.attributes['position'].needsUpdate = true;
      embGeo.attributes['position'].needsUpdate = true;

      // Two fog layers drifting at different speeds, so the wisps change shape.
      for (let i = 0; i < 2; i++) {
        o.position.set(fx + i * 3.1, 0.35 + i * 0.5, fz - i * 2.3);
        o.updateMatrix();
        fog.setMatrixAt(i, o.matrix);
      }
      fog.instanceMatrix.needsUpdate = true;
      fogTex.offset.set(fx / FOG_SPAN + t * 0.012, -fz / FOG_SPAN + t * 0.006);
    },
  };
}
