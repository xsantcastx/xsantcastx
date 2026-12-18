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
import type { WarMap } from '../sim/map';
import { placeProps, type Placed } from '../sim/props';
import { TILE } from '../sim/rules';
import { bakeParts, type Part } from './figures';
import { ashTexture, bloodTexture, flakeTexture, fogTexture, puddleTexture, scorchTexture } from './textures';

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
  // A weathered ridge tent like the D2R camp's: canvas faded on top and mud-dark at the hem, sagging
  // between crossed poles, a patch, the door flap rolled back, guy ropes pegged out. Footprint stays
  // inside the sim's two 0.42 circles (sim/props.ts coverOf).
  const TOP = 0x6b6249, MID = 0x5a5240, HEM = 0x3a3428, PATCH = 0x4c4a35, WOOD = 0x2e2014, ROPE = 0x8a7a5a;
  const parts: Part[] = [];
  // Each roof side in three strips, the middle one dipped a little: the canvas sags between poles.
  for (const side of [1, -1]) {
    [-0.52, 0, 0.52].forEach((x, i) => {
      const sag = i === 1 ? 0.035 : 0;
      parts.push({ geo: box(0.53, 0.025, 0.5), color: TOP, at: [x, 0.47 - sag, side * 0.17], rot: [side * 0.85, 0, 0], jitter: 0.14 });
      parts.push({ geo: box(0.53, 0.03, 0.34), color: MID, at: [x, 0.2 - sag * 0.5, side * 0.37], rot: [side * 0.85, 0, 0], jitter: 0.14 });
    });
    parts.push({ geo: box(1.62, 0.07, 0.04), color: HEM, at: [0, 0.035, side * 0.46], jitter: 0.2 }); // mud-dark skirt
    // Guy ropes from the pole tops to pegs out at the corners.
    for (const end of [0.8, -0.8]) {
      parts.push({ geo: box(0.012, 0.012, 0.62), color: ROPE, at: [end * 1.05, 0.33, side * 0.26], rot: [side * 0.95, 0, 0] });
      parts.push({ geo: box(0.03, 0.1, 0.03), color: WOOD, at: [end * 1.05, 0.04, side * 0.5], rot: [side * 0.3, 0, 0] });
    }
  }
  parts.push({ geo: box(0.36, 0.03, 0.26), color: PATCH, at: [0.3, 0.42, 0.2], rot: [0.85, 0, 0.05] }); // patch
  parts.push({ geo: box(0.2, 0.03, 0.14), color: 0x5e3a24, at: [-0.45, 0.3, -0.3], rot: [-0.85, 0, 0] }); // rust-stained patch
  parts.push({ geo: cyl(0.022, 0.022, 1.7, 5), color: WOOD, at: [0, 0.71, 0], rot: [0, 0, Math.PI / 2] }); // ridge pole
  // Crossed end poles that stick out past the ridge.
  for (const x of [0.8, -0.8]) for (const lean of [0.32, -0.32]) {
    parts.push({ geo: box(0.035, 0.86, 0.035), color: WOOD, at: [x, 0.38, 0], rot: [lean, 0, 0] });
  }
  // The door end: a dark mouth with the flap rolled back on one side.
  parts.push({ geo: new CylinderGeometry(0.001, 0.4, 0.62, 3), color: 0x0a0806, at: [0.79, 0.31, 0], rot: [0, Math.PI / 2, 0], scale: [0.05, 1, 1] });
  parts.push({ geo: cyl(0.05, 0.05, 0.55, 6), color: MID, at: [0.82, 0.28, 0.2], rot: [0.55, 0, 0] }); // rolled flap
  // Back end closed with canvas.
  parts.push({ geo: new CylinderGeometry(0.001, 0.42, 0.66, 3), color: HEM, at: [-0.8, 0.33, 0], rot: [0, Math.PI / 2, 0], scale: [0.04, 1, 1] });
  return bakeParts(parts, 50, 0.25);
}

function barrelsGeo(): BufferGeometry {
  // The camp's other stack (D2R camp: barrels and split logs by the tents), inside the 0.3 cover circle.
  const OAK = 0x4a3220, OAK2 = 0x3c2818, HOOP = 0x1e1b18;
  const parts: Part[] = [];
  const barrel = (x: number, z: number, h: number, tone: number) => {
    parts.push({ geo: cyl(0.13, 0.11, h, 9), color: tone, at: [x, h / 2, z], jitter: 0.15 });
    for (const y of [0.15, 0.85]) parts.push({ geo: cyl(0.135, 0.135, 0.025, 9), color: HOOP, at: [x, h * y, z] });
    parts.push({ geo: cyl(0.115, 0.115, 0.01, 9), color: 0x231710, at: [x, h + 0.003, z] }); // lid
  };
  barrel(-0.12, -0.08, 0.36, OAK);
  barrel(0.14, -0.1, 0.32, OAK2);
  for (let i = 0; i < 3; i++) parts.push({ geo: cyl(0.045, 0.05, 0.5, 6), color: i % 2 ? 0x4e3a26 : 0x3e2c1c, at: [-0.02 + (i - 1) * 0.1, 0.05, 0.2], rot: [0, 0.15, Math.PI / 2], jitter: 0.2 }); // logs
  for (let i = 0; i < 2; i++) parts.push({ geo: cyl(0.045, 0.05, 0.48, 6), color: 0x4a3622, at: [0.03 + (i - 0.5) * 0.1, 0.13, 0.2], rot: [0, 0.1, Math.PI / 2], jitter: 0.2 });
  parts.push({ geo: box(0.08, 0.06, 0.08), color: 0x6e5a3c, at: [0.28, 0.03, 0.18], rot: [0, 0.6, 0] }); // split chunk
  return bakeParts(parts, 51, 0.15);
}

export { HAVEN_FIRE } from '../sim/props';

// ── Placement ────────────────────────────────────────────────────────────────


/** Sector size in tiles: props are split into sectors so the frustum (and shadow) culling skips far ones. */
const SECTOR = 20;

function instanced(scene: Scene, geo: BufferGeometry, mat: MeshStandardMaterial | MeshBasicMaterial, list: Placed[], shadows = true, y = 0): InstancedMesh[] {
  const made: InstancedMesh[] = [];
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
    made.push(mesh);
  }
  return made;
}

function decalMesh(scene: Scene, tex: Texture, list: Placed[], opts: { roughness?: number; metalness?: number; y: number; opacity?: number }): void {
  const mat = new MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: opts.roughness ?? 0.9, metalness: opts.metalness ?? 0, opacity: opts.opacity ?? 1, polygonOffset: true, polygonOffsetFactor: -2 });
  instanced(scene, new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, list, false, opts.y);
}

export interface Dressing {
  /** Lamp flicker, drifting ash, embers and fog, centred on the camera focus (tile units). */
  /** `day` 0 (night) … 1 (full day): street lamps fade out by day; the fire pit keeps burning. */
  update(t: number, dt: number, fx: number, fz: number, day?: number): void;
  /** The built-in car, sandbag and lamp meshes, hidden once the city kit (city.ts) draws those props. */
  readonly kitted: InstancedMesh[];
}

export function buildDressing(scene: Scene, map: WarMap, seed = 7): Dressing {
  const { debris, bones, cars, bags, hogs, lamps, blood, puddles, scorch, ash, kerbs, camps, tents, pit, r } = placeProps(map, seed);
  const paint = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
  const metal = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, metalness: 0.4 });
  instanced(scene, tentGeo(), paint, tents);
  instanced(scene, firePitGeo(), paint, [pit]);
  instanced(scene, kerbGeo(), paint, kerbs, false);
  // Alternate the camp stacks round Haven: ammo and bedroll, then barrels and split logs.
  instanced(scene, campGeo(), paint, camps.filter((_, i) => i % 2 === 0));
  instanced(scene, barrelsGeo(), paint, camps.filter((_, i) => i % 2 === 1));
  instanced(scene, debrisGeo(), paint, debris);
  instanced(scene, bonesGeo(), paint, bones, false);
  const kitted = [
    ...instanced(scene, carGeo(), metal, cars),
    ...instanced(scene, sandbagGeo(), paint, bags),
    ...instanced(scene, lampGeo(), metal, lamps),
  ];
  instanced(scene, hedgehogGeo(), metal, hogs);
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
  const flake = flakeTexture();
  const glowMat = new MeshBasicMaterial({ map: flake, color: 0xffd49a, blending: AdditiveBlending, depthWrite: false, transparent: true });
  const poolMat = new MeshBasicMaterial({ map: flake, color: 0x6e5532, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.32 });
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
  const ashPts = new Points(ashGeo, new PointsMaterial({ map: flake, color: 0x8d8a86, size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false }));
  const embPts = new Points(embGeo, new PointsMaterial({ map: flake, color: 0xff8a3a, size: 3, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false, blending: AdditiveBlending }));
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
    kitted,
    update(t: number, dt: number, fx: number, fz: number, day = 0): void {
      lit.forEach((l, i) => {
        let k = 0.9 + Math.sin(t * 13 + l.phase) * 0.06 + Math.sin(t * 31 + l.phase * 2) * 0.04;
        if (l.y > 1) k *= 1 - 0.9 * day; // a lamp's glow is lost in daylight (they read as lit lamps at noon)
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
