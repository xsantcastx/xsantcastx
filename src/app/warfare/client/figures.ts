/**
 * figures.ts — Warfare's people and Walkers, built in code as low-poly figures with painted vertex
 * colours (owner, 2026-12-18: a dark, hand-painted Diablo 2 Resurrected kind of look, our own art).
 *
 * Each figure is a few merged meshes on pivots (upper body, two legs, a gun; a Walker adds two arms
 * and a pair of glowing eyes), so a soldier costs about five draw calls, not twenty. The factories
 * `makeSoldierMesh()` and `makeZombieMesh(type)` are the seam where real 3D models (glTF) drop in
 * later: anything they return only has to be a Group with the named pivots `animateSoldier()` /
 * `animateZombie()` move (legL, legR, upper, rifle, pistol; body, armL, armR).
 *
 * Forward is +x, up is +y, the right hand is +z.
 */
import {
  BoxGeometry, BufferAttribute, type BufferGeometry, CircleGeometry, Color,
  CylinderGeometry, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion,
  SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Chest height in tiles: where the gun sits and tracers start. */
export const FIGURE_CHEST = 0.95;

type V3 = [number, number, number];
export interface Part { geo: BufferGeometry; color: number; at?: V3; rot?: V3; scale?: V3; jitter?: number; q?: Quaternion }

/** Deterministic little hash so a figure's paint is the same every time it is built. */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Bake parts into one flat-shaded, vertex-coloured geometry. Each face gets a small tone jitter and
 * everything darkens toward the ground (grime and the painted ARPG falloff), so a few boxes read
 * as worn cloth and kit rather than plastic.
 */
export function bakeParts(parts: Part[], seed: number, grime = 0.45): BufferGeometry {
  const m = new Matrix4(), q = new Quaternion(), c = new Color();
  const list = parts.map((p, pi) => {
    let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    g.deleteAttribute('uv');
    if (p.q) q.copy(p.q); else q.setFromEuler(new Euler(...(p.rot ?? [0, 0, 0])));
    m.compose(new Vector3(...(p.at ?? [0, 0, 0])), q, new Vector3(...(p.scale ?? [1, 1, 1])));
    g.applyMatrix4(m);
    const pos = g.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    const base = new Color(p.color);
    const jit = p.jitter ?? 0.12;
    for (let v = 0; v < pos.count; v += 3) {
      const k = 1 + (hash(seed * 31 + pi * 977 + v) - 0.5) * 2 * jit;
      for (let j = 0; j < 3; j++) {
        const y = pos.getY(v + j);
        const fall = 1 - grime * Math.max(0, 1 - y / 0.9); // dirt rises from the boots
        c.copy(base).multiplyScalar(k * fall);
        col.set([c.r, c.g, c.b], (v + j) * 3);
      }
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
    // g is already non-indexed (made so above); calling toNonIndexed() again only logged a Three.js warning
    // per part, 267 of them on every load.
    return g;
  });
  const out = mergeGeometries(list, false)!;
  out.computeVertexNormals();
  return out;
}

// Shared materials and geometry cache (built once, on first use).
let paintMat: MeshStandardMaterial | null = null;
let gunMat: MeshStandardMaterial | null = null;
let eyeMat: MeshStandardMaterial | null = null;
let blobMat: MeshBasicMaterial | null = null;
const cache = new Map<string, BufferGeometry>();
const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, s = 6) => new CylinderGeometry(rt, rb, h, s);

function mats(): { paint: MeshStandardMaterial; gun: MeshStandardMaterial; eye: MeshStandardMaterial; blob: MeshBasicMaterial } {
  paintMat ??= rimmed(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.88, metalness: 0 }));
  gunMat ??= rimmed(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.42, metalness: 0.55 }));
  eyeMat ??= new MeshStandardMaterial({ color: 0x000000, emissive: 0xe2e85a, emissiveIntensity: 2.6 });
  blobMat ??= new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false });
  return { paint: paintMat, gun: gunMat, eye: eyeMat, blob: blobMat };
}

/**
 * A faint cold rim on edges that turn away from the camera: the trick isometric ARPGs use so a
 * figure stays readable against a dark floor without lighting the whole scene up.
 */
function rimmed(m: MeshStandardMaterial): MeshStandardMaterial {
  m.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float rimK = pow(1.0 - saturate(dot(normal, (isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition)))), 2.5);
      outgoingLight += vec3(0.11, 0.12, 0.16) * rimK * (0.35 + 0.65 * diffuseColor.rgb * 3.0);
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'wf-rim';
  return m;
}

function cached(key: string, build: () => BufferGeometry): BufferGeometry {
  let g = cache.get(key);
  if (!g) { g = build(); cache.set(key, g); }
  return g;
}

/** A tapered limb segment from `a` to `b` (radius r0 at a, r1 at b), plus a joint ball at `a`. */
function limb(a: V3, b: V3, r0: number, r1: number, color: number, jitter = 0.14, sides = 6): Part[] {
  const va = new Vector3(...a), vb = new Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  return [
    { geo: new CylinderGeometry(r1, r0, len, sides), color, at: [mid.x, mid.y, mid.z], q, jitter },
    { geo: new SphereGeometry(r0 * 1.02, sides, 4), color, at: a, jitter },
  ];
}

function blob(r: number): Mesh {
  const s = new Mesh(cached(`blob${r}`, () => new CircleGeometry(r, 14).rotateX(-Math.PI / 2)), mats().blob);
  s.position.y = 0.012;
  s.renderOrder = -1;
  return s;
}

function pivot(name: string, mesh: Mesh, at: V3): Group {
  const p = new Group();
  p.name = name;
  p.position.set(...at);
  p.add(mesh);
  return p;
}

// ── Soldier ──────────────────────────────────────────────────────────────────

export interface SoldierLook {
  /** Combat shirt and trousers. */
  cloth: number;
  /** Plate carrier. */
  vest: number;
  helmet: number;
  /** Arm-band / helmet-band so you can pick yourself out of a crowd. */
  band: number;
}
export const SOLDIER_ME: SoldierLook = { cloth: 0x5d6b52, vest: 0x46523f, helmet: 0x4d5e47, band: 0x35c2b8 };
export const SOLDIER_OTHER: SoldierLook = { cloth: 0x7a6650, vest: 0x5e4c38, helmet: 0x6e5c44, band: 0xc4532f };

const SKIN = 0xb98466, BOOT = 0x241e19, STRAP = 0x2e2820, PACK = 0x5a503a;

function soldierUpper(l: SoldierLook): BufferGeometry {
  // Origin at the hips (y 0.5 above the ground). Hands meet the rifle: grip at (0.3, 0.27, 0.08),
  // handguard at (0.6, 0.3, 0.08).
  const GLOVE = 0x2a2520;
  return bakeParts([
    { geo: cyl(0.15, 0.14, 0.16, 7), color: l.cloth, at: [0, 0.02, 0], scale: [0.85, 1, 1.15] }, // pelvis
    { geo: cyl(0.19, 0.15, 0.4, 7), color: l.cloth, at: [0.01, 0.27, 0], scale: [0.8, 1, 1.08] }, // torso
    { geo: box(0.27, 0.3, 0.38), color: l.vest, at: [0.02, 0.3, 0], rot: [0, 0, -0.06], jitter: 0.16 }, // plate carrier
    { geo: box(0.3, 0.07, 0.4), color: STRAP, at: [0.02, 0.14, 0] }, // belt / cummerbund
    { geo: box(0.07, 0.1, 0.08), color: l.vest, at: [0.17, 0.21, -0.11], rot: [0, 0, -0.06] }, // mag pouches
    { geo: box(0.07, 0.1, 0.08), color: l.vest, at: [0.17, 0.21, 0.0], rot: [0, 0, -0.06] },
    { geo: box(0.07, 0.1, 0.08), color: l.vest, at: [0.17, 0.21, 0.11], rot: [0, 0, -0.06] },
    { geo: box(0.06, 0.08, 0.06), color: 0x3a3a2c, at: [0.14, 0.4, 0.13] }, // radio on the chest
    { geo: cyl(0.008, 0.008, 0.3, 3), color: 0x111111, at: [-0.2, 0.62, -0.12], rot: [0.2, 0, 0.15] }, // antenna
    { geo: box(0.19, 0.3, 0.3), color: PACK, at: [-0.23, 0.3, 0], rot: [0, 0, -0.06], jitter: 0.18 }, // pack
    { geo: box(0.1, 0.14, 0.24), color: PACK, at: [-0.33, 0.22, 0], jitter: 0.2 }, // pack pocket
    { geo: cyl(0.065, 0.065, 0.34, 7), color: 0x5e5642, at: [-0.24, 0.5, 0], rot: [Math.PI / 2, 0, 0] }, // bedroll
    { geo: box(0.03, 0.32, 0.05), color: STRAP, at: [-0.13, 0.34, -0.14] }, // straps
    { geo: box(0.03, 0.32, 0.05), color: STRAP, at: [-0.13, 0.34, 0.14] },
    { geo: cyl(0.065, 0.075, 0.1, 6), color: l.cloth, at: [0.01, 0.5, 0] }, // neck / scarf
    { geo: new SphereGeometry(0.12, 8, 6), color: SKIN, at: [0.03, 0.61, 0], jitter: 0.06 }, // head
    { geo: box(0.03, 0.06, 0.14), color: 0x2a2420, at: [0.14, 0.56, 0], jitter: 0 }, // stubble / face shadow
    { geo: new SphereGeometry(0.155, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), color: l.helmet, at: [0.0, 0.63, 0], scale: [1.08, 0.95, 1.02] }, // helmet
    { geo: cyl(0.172, 0.172, 0.03, 10), color: l.helmet, at: [0.0, 0.64, 0], scale: [1.06, 1, 1] }, // rim
    { geo: cyl(0.16, 0.16, 0.03, 10), color: l.band, at: [0.0, 0.67, 0], jitter: 0 }, // band
    { geo: box(0.05, 0.05, 0.08), color: 0x1a1a1a, at: [0.15, 0.71, 0] }, // NVG mount
    ...limb([0.0, 0.43, 0.19], [0.1, 0.24, 0.22], 0.058, 0.05, l.cloth), // right arm
    ...limb([0.1, 0.24, 0.22], [0.29, 0.25, 0.1], 0.05, 0.042, l.cloth),
    { geo: box(0.07, 0.07, 0.07), color: GLOVE, at: [0.3, 0.25, 0.09] },
    ...limb([0.0, 0.43, -0.19], [0.22, 0.3, -0.18], 0.058, 0.05, l.cloth), // left arm
    ...limb([0.22, 0.3, -0.18], [0.57, 0.29, 0.06], 0.05, 0.042, l.cloth),
    { geo: box(0.07, 0.07, 0.07), color: GLOVE, at: [0.58, 0.29, 0.07] },
    { geo: new SphereGeometry(0.08, 6, 4), color: l.vest, at: [0.0, 0.44, 0.19] }, // shoulder pads
    { geo: new SphereGeometry(0.08, 6, 4), color: l.vest, at: [0.0, 0.44, -0.19] },
    { geo: box(0.07, 0.05, 0.02), color: l.band, at: [0.02, 0.36, 0.235], jitter: 0 }, // arm band
  ], l.cloth & 0xff, 0.2);
}

function soldierLeg(l: SoldierLook): BufferGeometry {
  // Origin at the hip joint; the leg hangs down 0.5.
  return bakeParts([
    ...limb([0, 0, 0], [0.04, -0.25, 0], 0.075, 0.062, l.cloth),
    ...limb([0.04, -0.25, 0], [0, -0.44, 0], 0.06, 0.05, l.cloth),
    { geo: box(0.09, 0.08, 0.12), color: 0x2e2a24, at: [0.08, -0.25, 0] }, // knee pad
    { geo: box(0.08, 0.1, 0.1), color: l.vest, at: [0.0, -0.1, 0.07] }, // thigh pocket
    { geo: box(0.21, 0.08, 0.12), color: BOOT, at: [0.04, -0.47, 0], jitter: 0.05 },
  ], 7, 0.15);
}

function rifleGeo(): BufferGeometry {
  // Origin at the grip, barrel along +x.
  return bakeParts([
    { geo: box(0.2, 0.08, 0.05), color: 0x1d1d1f, at: [-0.14, 0.02, 0] }, // stock
    { geo: box(0.3, 0.08, 0.06), color: 0x2a2b2d, at: [0.1, 0.03, 0] }, // receiver
    { geo: box(0.05, 0.14, 0.04), color: 0x232325, at: [0.12, -0.07, 0], rot: [0, 0, 0.25] }, // magazine
    { geo: box(0.04, 0.08, 0.04), color: 0x1a1a1a, at: [0.0, -0.05, 0], rot: [0, 0, -0.3] }, // grip
    { geo: box(0.2, 0.07, 0.07), color: 0x34352f, at: [0.34, 0.03, 0] }, // handguard
    { geo: cyl(0.016, 0.016, 0.2, 5), color: 0x161616, at: [0.53, 0.04, 0], rot: [0, 0, Math.PI / 2] }, // barrel
    { geo: box(0.04, 0.03, 0.03), color: 0x111111, at: [0.64, 0.04, 0] }, // muzzle
    { geo: box(0.1, 0.045, 0.04), color: 0x161618, at: [0.12, 0.1, 0] }, // optic
  ], 3, 0);
}

function pistolGeo(): BufferGeometry {
  return bakeParts([
    { geo: box(0.2, 0.06, 0.04), color: 0x2b2b2d, at: [0.1, 0.03, 0] },
    { geo: box(0.05, 0.11, 0.04), color: 0x1a1a1a, at: [0.0, -0.04, 0], rot: [0, 0, -0.25] },
  ], 4, 0);
}

/**
 * A modern-military soldier: helmet with band, plate carrier, pack, rifle shouldered. `me` picks the
 * teal-banded look so you can find yourself; everyone else wears dust-brown with a rust band.
 */
export function makeSoldierMesh(me: boolean): Group {
  const look = me ? SOLDIER_ME : SOLDIER_OTHER;
  const key = me ? 'me' : 'other';
  const { paint, gun } = mats();
  const g = new Group();
  g.add(blob(0.32));
  const upper = new Group();
  upper.name = 'upper';
  upper.position.y = 0.5;
  const body = new Mesh(cached(`up-${key}`, () => soldierUpper(look)), paint);
  const rifle = new Mesh(cached('rifle', rifleGeo), gun); rifle.name = 'rifle';
  rifle.position.set(0.3, 0.27, 0.08);
  const pistol = new Mesh(cached('pistol', pistolGeo), gun); pistol.name = 'pistol';
  pistol.position.set(0.42, 0.27, 0.06);
  upper.add(body, rifle, pistol);
  const leg = cached(`leg-${key}`, () => soldierLeg(look));
  g.add(upper, pivot('legL', new Mesh(leg, paint), [0, 0.5, -0.09]), pivot('legR', new Mesh(leg, paint), [0, 0.5, 0.09]));
  g.traverse(o => { if ((o as Mesh).isMesh && o.parent !== g) o.castShadow = true; });
  return g;
}

/** A body pose: hip height, torso pitch (negative leans forward), each leg's swing (positive is forward). */
interface Pose { hip: number; pitch: number; legL: number; legR: number; roll: number; splay: number }

/**
 * Stand, crouch or prone, walking or still (owner's playtest, 2026-12-18: crouch and prone looked wrong).
 * Crouched: hips drop to crate height on one knee, torso tipped forward, short careful steps.
 * Prone: flat on the belly, rifle out in front, legs straight back; moving is a crawl, elbows and knees
 * working in turn. Poses blend over ~0.15 s, so going down or getting up is a movement, not a snap.
 * `phase` is seconds; `dt` the frame time used for the blend.
 */
export function animateSoldier(fig: Group, phase: number, moving: boolean, stance: 'stand' | 'crouch' | 'prone' = 'stand', dt = 1 / 60): void {
  let target: Pose;
  if (stance === 'prone') {
    const c = moving ? Math.sin(phase * 5) : 0;
    target = { hip: 0.13 + Math.abs(c) * 0.012, pitch: -Math.PI / 2 + 0.06, legL: -Math.PI / 2 + 0.06 + c * 0.12, legR: -Math.PI / 2 + 0.06 - c * 0.12, roll: c * 0.07, splay: 0.12 + c * 0.1 };
  } else if (stance === 'crouch') {
    const c = moving ? Math.sin(phase * 6) : 0;
    target = { hip: 0.3 + (moving ? Math.abs(Math.cos(phase * 6)) * 0.02 : Math.sin(phase * 1.8) * 0.004), pitch: -0.32, legL: 0.95 + c * 0.3, legR: -1.15 - c * 0.3, roll: c * 0.03, splay: 0 };
  } else {
    const c = moving ? Math.sin(phase * 9) : 0;
    target = { hip: 0.5 + (moving ? Math.abs(Math.cos(phase * 9)) * 0.035 : Math.sin(phase * 1.8) * 0.006), pitch: moving ? -0.06 : 0, legL: c * 0.55, legR: -c * 0.55, roll: c * 0.04, splay: 0 };
  }
  const cur = (fig.userData['pose'] as Pose | undefined) ?? { ...target };
  const k = 1 - Math.exp(-dt * 14);
  // Legs and pitch follow the stance quickly but never jump, so the stride itself is not smoothed away.
  const blend = (a: number, b: number, fast: boolean) => (fast ? b : a + (b - a) * k);
  const settled = Math.abs(cur.hip - target.hip) < 0.03 && Math.abs(cur.pitch - target.pitch) < 0.08;
  const pose: Pose = {
    hip: blend(cur.hip, target.hip, false),
    pitch: blend(cur.pitch, target.pitch, false),
    legL: blend(cur.legL, target.legL, settled),
    legR: blend(cur.legR, target.legR, settled),
    roll: blend(cur.roll, target.roll, settled),
    splay: blend(cur.splay, target.splay, settled),
  };
  fig.userData['pose'] = pose;
  const upper = fig.getObjectByName('upper') as Group;
  const legL = fig.getObjectByName('legL') as Group, legR = fig.getObjectByName('legR') as Group;
  upper.position.y = pose.hip;
  upper.rotation.z = pose.pitch;
  upper.rotation.x = pose.roll;
  legL.position.y = legR.position.y = pose.hip;
  legL.rotation.z = pose.legL;
  legR.rotation.z = pose.legR;
  legL.rotation.x = -pose.splay;
  legR.rotation.x = pose.splay;
  // Guns ride the torso; keep them level with the ground and, going prone, slide them out in front of the
  // head so the rifle lies forward on the ground instead of pointing into it.
  const w = Math.min(1, Math.max(0, -pose.pitch / (Math.PI / 2)));
  const lie = w * w;
  for (const [name, x0, x1, y1] of [['rifle', 0.3, 0.08, 0.62], ['pistol', 0.42, 0.1, 0.66]] as const) {
    const gunMesh = fig.getObjectByName(name);
    if (!gunMesh) continue;
    gunMesh.rotation.z = -pose.pitch;
    gunMesh.position.x = x0 + (x1 - x0) * lie;
    gunMesh.position.y = 0.27 + (y1 - 0.27) * lie;
  }
}

// ── Walkers ──────────────────────────────────────────────────────────────────

/** How each kind of Walker is built. Unknown types fall back to the plain Walker. */
interface ZombieKind { scale: number; width: number; hunch: number; skin: number; rag: number; belly: number; speed: number }
const ZOMBIE_KINDS: Record<string, ZombieKind> = {
  walker: { scale: 1, width: 1, hunch: 0.8, skin: 0x66724f, rag: 0x524840, belly: 0, speed: 4 },
  runner: { scale: 0.95, width: 0.85, hunch: 1.05, skin: 0x74664f, rag: 0x4c4440, belly: 0, speed: 8 },
  brute: { scale: 1.35, width: 1.4, hunch: 0.6, skin: 0x6a7656, rag: 0x463f30, belly: 0, speed: 3 },
  bloater: { scale: 1.1, width: 1.2, hunch: 0.45, skin: 0x7a7c4c, rag: 0x5a4e3c, belly: 0.26, speed: 2.5 },
  king: { scale: 1.6, width: 1.4, hunch: 0.3, skin: 0x5a5f56, rag: 0x8e0f12, belly: 0, speed: 3 },
  screamer: { scale: 0.92, width: 0.8, hunch: 0.35, skin: 0x948d80, rag: 0x40364a, belly: 0, speed: 5 },
};
function kindOf(type: string): ZombieKind {
  return ZOMBIE_KINDS[type] ?? ZOMBIE_KINDS['walker'];
}

const ROT = 0x4a1414, BONE = 0xb7ae94;

function zombieBody(k: ZombieKind, seed: number): BufferGeometry {
  const w = k.width, h = k.hunch;
  // Origin at the hips (0.48 up); the spine pitches forward by `hunch`.
  const sp = (d: number, side = 0): V3 => [Math.sin(h) * d, Math.cos(h) * d, side];
  const neck = sp(0.5);
  const head: V3 = [neck[0] + 0.1, neck[1] - 0.02, 0.02];
  const parts: Part[] = [
    { geo: cyl(0.14 * w, 0.13 * w, 0.14, 7), color: k.rag, at: [0, 0.02, 0], scale: [0.8, 1, 1.1] }, // hips
    ...limb([0, 0, 0], neck, 0.13 * w, 0.17 * w, k.skin, 0.22, 7), // spine and chest
    // Torn shirt: a shorter, looser sleeve of cloth over the chest, with strips hanging.
    ...limb(sp(0.12), sp(0.44), 0.15 * w, 0.185 * w, k.rag, 0.3, 6),
    { geo: box(0.02, 0.2, 0.06), color: k.rag, at: [sp(0.12)[0] + 0.12, sp(0.12)[1] - 0.1, 0.1 * w], rot: [0.2, 0, 0.3] },
    { geo: box(0.02, 0.24, 0.05), color: k.rag, at: [sp(0.12)[0] + 0.1, sp(0.12)[1] - 0.12, -0.07 * w], rot: [-0.15, 0, 0.15] },
    { geo: box(0.02, 0.17, 0.05), color: k.rag, at: [sp(0.12)[0] - 0.12, sp(0.12)[1] - 0.06, 0.05], rot: [0, 0, -0.2] },
    // Wound: exposed ribs on the flank.
    { geo: box(0.14, 0.14, 0.02), color: ROT, at: [...sp(0.3).slice(0, 2), 0.17 * w] as V3, rot: [0, 0, -h], jitter: 0.1 },
    { geo: box(0.11, 0.018, 0.03), color: BONE, at: [...sp(0.33).slice(0, 2), 0.18 * w] as V3, rot: [0, 0, -h] },
    { geo: box(0.11, 0.018, 0.03), color: BONE, at: [...sp(0.28).slice(0, 2), 0.18 * w] as V3, rot: [0, 0, -h] },
    { geo: box(0.11, 0.018, 0.03), color: BONE, at: [...sp(0.23).slice(0, 2), 0.18 * w] as V3, rot: [0, 0, -h] },
    // Head lolling forward and to one side, jaw hanging.
    ...limb(neck, head, 0.05, 0.05, k.skin, 0.2, 5),
    { geo: new SphereGeometry(0.12, 7, 5), color: k.skin, at: head, scale: [1.1, 1.05, 0.92], rot: [0.3, 0, 0], jitter: 0.24 },
    { geo: box(0.07, 0.05, 0.1), color: 0x1b0d0b, at: [head[0] + 0.1, head[1] - 0.08, head[2]], rot: [0, 0, 0.3] }, // slack jaw
    { geo: box(0.03, 0.03, 0.12), color: 0x150806, at: [head[0] + 0.115, head[1] + 0.005, head[2]] }, // brow shadow
    { geo: box(0.13, 0.05, 0.18), color: 0x2e251e, at: [head[0] - 0.03, head[1] + 0.09, head[2]], rot: [0, 0, -0.25], jitter: 0.3 }, // matted hair
    { geo: box(0.06, 0.03, 0.08), color: ROT, at: [head[0] + 0.02, head[1] + 0.06, head[2] + 0.08] }, // scalp wound
  ];
  if (k.belly > 0) parts.push(
    { geo: new SphereGeometry(k.belly, 8, 6), color: k.skin, at: [sp(0.22)[0] + 0.1, sp(0.22)[1], 0], jitter: 0.3 },
    { geo: new SphereGeometry(k.belly * 0.4, 6, 4), color: 0x5a6b2a, at: [sp(0.22)[0] + 0.1 + k.belly * 0.8, sp(0.22)[1] + 0.05, 0.1] },
    { geo: new SphereGeometry(k.belly * 0.3, 6, 4), color: 0x6b7a30, at: [sp(0.3)[0], sp(0.3)[1] + 0.08, -0.15] });
  return bakeParts(parts, seed, 0.35);
}

function zombieArm(k: ZombieKind, seed: number): BufferGeometry {
  // Origin at the shoulder; the arm reaches forward (+x) and droops; the sleeve is torn at the elbow.
  return bakeParts([
    ...limb([0, 0, 0], [0.24, -0.05, 0], 0.055, 0.048, k.rag, 0.25),
    ...limb([0.24, -0.05, 0], [0.48, -0.06, 0], 0.04, 0.034, k.skin, 0.22),
    { geo: box(0.09, 0.03, 0.08), color: k.skin, at: [0.52, -0.08, 0], rot: [0, 0, -0.5] }, // hand
    { geo: box(0.08, 0.014, 0.014), color: 0x2a221a, at: [0.57, -0.11, 0.028], rot: [0, 0, -0.8] }, // claws
    { geo: box(0.08, 0.014, 0.014), color: 0x2a221a, at: [0.57, -0.11, 0], rot: [0, 0, -0.8] },
    { geo: box(0.08, 0.014, 0.014), color: 0x2a221a, at: [0.57, -0.11, -0.028], rot: [0, 0, -0.8] },
  ], seed, 0);
}

function zombieLeg(k: ZombieKind, seed: number): BufferGeometry {
  // Knees bent: the dead never quite straighten up.
  return bakeParts([
    ...limb([0, 0, 0], [0.09, -0.24, 0], 0.07, 0.058, k.rag, 0.25),
    ...limb([0.09, -0.24, 0], [0, -0.44, 0], 0.052, 0.045, k.skin, 0.2),
    { geo: box(0.17, 0.06, 0.1), color: 0x1f1913, at: [0.04, -0.46, 0] },
  ], seed, 0.3);
}

/**
 * A Walker: hunched, ragged, one arm reaching. `type` comes from the sim (walker, runner, brute,
 * bloater, …); an unknown type builds as a plain Walker so new kinds never break the renderer.
 */
export function makeZombieMesh(type = 'walker'): Group {
  const k = kindOf(type);
  const key = ZOMBIE_KINDS[type] ? type : 'walker';
  const { paint, eye } = mats();
  const g = new Group();
  g.userData['speed'] = k.speed;
  // Arms: Walkers reach with both, runners pump them, the heavy ones drag one along.
  g.userData['pose'] = type === 'runner' ? 'swing' : type === 'brute' || type === 'bloater' ? 'one' : 'reach';
  g.add(blob(0.3 * k.width));
  const rig = new Group();
  rig.name = 'rig';
  rig.scale.setScalar(k.scale);
  const body = new Group();
  body.name = 'body';
  body.position.y = 0.48;
  body.add(new Mesh(cached(`zb-${key}`, () => zombieBody(k, 11)), paint));
  const h = k.hunch;
  const head: V3 = [Math.sin(h) * 0.5 + 0.1, Math.cos(h) * 0.5 - 0.02, 0.02];
  const eyes = new Mesh(cached('eyes', () => {
    const e = mergeGeometries([new BoxGeometry(0.03, 0.025, 0.035).translate(0, 0, -0.045), new BoxGeometry(0.03, 0.025, 0.035).translate(0, 0, 0.045)])!;
    return e;
  }), eye);
  eyes.position.set(head[0] + 0.115, head[1] - 0.01, head[2]);
  body.add(eyes);
  const sh = Math.sin(h) * 0.42, shy = Math.cos(h) * 0.42;
  const arm = cached(`za-${key}`, () => zombieArm(k, 5));
  const armL = pivot('armL', new Mesh(arm, paint), [sh, shy, -0.2 * k.width]);
  const armR = pivot('armR', new Mesh(arm, paint), [sh, shy, 0.2 * k.width]);
  body.add(armL, armR);
  const leg = cached(`zl-${key}`, () => zombieLeg(k, 9));
  rig.add(body, pivot('legL', new Mesh(leg, paint), [0, 0.48, -0.09 * k.width]), pivot('legR', new Mesh(leg, paint), [0, 0.48, 0.09 * k.width]));
  g.add(rig);
  g.traverse(o => { if ((o as Mesh).isMesh && o !== eyes && o.parent !== g) o.castShadow = true; });
  return g;
}

/** The shamble: uneven stride, a sway, the reaching arm bobbing, the head lolling. */
export function animateZombie(fig: Group, phase: number, moving: boolean): void {
  const sp = (fig.userData['speed'] as number | undefined) ?? 4;
  const p = phase * sp;
  const s = moving ? Math.sin(p) : 0;
  // A limp: one leg strides further than the other.
  (fig.getObjectByName('legL') as Group).rotation.z = s * 0.5;
  (fig.getObjectByName('legR') as Group).rotation.z = -s * 0.3 - (moving ? 0.08 : 0);
  const body = fig.getObjectByName('body') as Group;
  body.rotation.x = Math.sin(p * 0.5) * 0.12; // side-to-side sway
  body.rotation.z = Math.sin(p) * 0.05;
  body.position.y = 0.48 + Math.abs(Math.cos(p)) * 0.03;
  const armL = fig.getObjectByName('armL') as Group, armR = fig.getObjectByName('armR') as Group;
  const pose = fig.userData['pose'] as string;
  if (pose === 'swing') {
    armL.rotation.z = -0.6 + s * 0.8; armR.rotation.z = -0.6 - s * 0.8;
  } else {
    armL.rotation.z = 0.2 + Math.sin(p * 0.7 + 1) * 0.15;
    armL.rotation.y = Math.sin(p * 0.5) * 0.12;
    armR.rotation.z = pose === 'one' ? -1.0 + Math.sin(p * 0.6) * 0.2 : 0.1 + Math.sin(p * 0.8) * 0.15;
    armR.rotation.y = pose === 'one' ? 0 : -Math.sin(p * 0.5 + 2) * 0.12;
  }
}
