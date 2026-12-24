/**
 * raid3d.ts: the ways out of the Raid (sim/raid.ts), seen from as far as the screen goes: a column of green flare smoke
 * over an iron hatch in the street, in a painted circle of exactly the size that counts. Stand in it and the circle fills
 * clockwise, the hatch winds open and light comes up out of the shaft. Only your own two are drawn.
 *
 * The smoke is one draw: its puffs are placed by the shader from the clock, so nothing is allocated or moved per frame.
 * An exit in sight costs eight draws, shadows included; one off screen costs none. No light is added either:
 * Haven's fire has nothing to do in this mode, so it hangs over the nearest exit instead.
 *
 * Round the district stands a wall of poured slabs (one instanced field, three draws), whole from end to end: the ruins the city is
 * made of have windows and holes in them, and a hole in this wall would look like a way out.
 */
import {
  BoxGeometry, BufferAttribute, type BufferGeometry, Color, CustomBlending, CylinderGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type MeshBasicMaterial,
  Matrix4, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, type PointLight, type Scene, ShaderMaterial, Sphere, type Texture, TorusGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RAID, type RaidView } from '../sim/raid';
import { MAP_TILES, TILE } from '../sim/rules';
import type { World } from '../sim/world';
import type { Field, InstanceFields } from './instance-field';
import { puffTexture } from './textures';
import { CAP } from './world/lit';
import { zoneRing } from './world/zone-ring';

/** The circle (tiles), how tall the smoke stands, how many puffs make it, and how long one takes to the top. */
const R = RAID.exitR / TILE, TALL = 8.5, PUFFS = 34, RISE_S = 7;
/** The glow on the street reaches this much further than the circle. */
const SPILL = 1.5;
/** The hatch: half its opening, and the width of the collar round it. */
const HOLE = 0.52, COLLAR = 0.2;
/** Lid shut, and thrown all the way back. */
const OPEN = 1.9;
/** The circle's paint, brighter than paint so that it shows under the night outside your sight. */
const GREEN = new Color(0x58d13c).multiplyScalar(1.7);
/** Smoke calls from afar and hides nobody up close: this near you (tiles) it thins to a share of itself, and it always parts round your own soldier. */
const THIN_FROM = 7, THIN_TO = 3, THIN = 0.62;
/** A slab between you or an exit and the lens drops to this share of its height. */
const LOW = 0.16;

type Way = Pick<RaidView, 'phase' | 'exits' | 'outAt' | 'until'>;
/** Your raid as raidView (sim/raid.ts) tells it, without counting your bag again every frame. */
export function raidNow(w: World, id: string): Way | null {
  return w.raid?.told ?? w.soldiers.get(id)?.raid ?? null;
}
/** How far the hold has got, 0 … 1. */
export const holdOf = (r: Way, t: number): number => (r.outAt ? Math.min(1, Math.max(0, 1 - (r.outAt - t) / RAID.holdS)) : 0);

interface Exit { root: Group; ring: MeshBasicMaterial; floor: ShaderMaterial; smoke: ShaderMaterial; lid: Group; hold: number }
interface Slab { x: number; z: number; turn: boolean; low: boolean }

export class RaidArt {
  private readonly puff: Texture = puffTexture();
  private readonly exits: Exit[];
  private readonly slabs: Slab[] = [];
  private readonly wall: Field;
  private readonly m = new Matrix4();
  private cutKey = -1;
  /** The wall's own tiles (y * map + x): the ruins that would stand there make way for it. */
  readonly border: readonly number[];

  constructor(scene: Scene, private readonly fields: InstanceFields) {
    const { x0, y0, x1, y1 } = RAID;
    for (let x = x0; x <= x1; x++) this.slabs.push({ x, z: y0, turn: false, low: false }, { x, z: y1, turn: false, low: false });
    for (let z = y0 + 1; z < y1; z++) this.slabs.push({ x: x0, z, turn: true, low: false }, { x: x1, z, turn: true, low: false });
    this.border = this.slabs.map(b => b.z * MAP_TILES + b.x);
    this.wall = fields.add(slabGeometry(), held(new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })), this.slabs.map(b => this.place(b).clone()), { name: 'raid:wall' });
    const iron = held(new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.45 }));
    const frame = frameGeometry(), lid = lidGeometry(), puffs = puffGeometry();
    const floor = new PlaneGeometry(2 * R * SPILL, 2 * R * SPILL).rotateX(-Math.PI / 2);
    this.exits = [0, 1].map(() => {
      // Turned with the camera: x is right on the screen, -z is up it.
      const root = new Group();
      root.rotation.y = Math.PI / 4;
      const ring = zoneRing(R, 'paint', 0xffffff);
      ring.material.color.copy(GREEN);
      ring.position.y = 0.04;
      ring.renderOrder = 2;
      const pool = new Mesh(floor, floorMaterial());
      pool.position.y = 0.05;
      pool.renderOrder = 3;
      const body = new Mesh(frame, iron), hinge = new Group(), top = new Mesh(lid, iron);
      body.castShadow = body.receiveShadow = top.castShadow = true;
      hinge.position.set(0, 0.15, -HOLE - 0.04);
      hinge.add(top);
      const smoke = new Mesh(puffs, smokeMaterial(this.puff));
      smoke.position.set(0, 0.1, -1.15); // behind the hatch, so it never hides who stands on it
      smoke.renderOrder = 5;
      root.add(ring, pool, body, hinge, smoke);
      root.visible = false;
      scene.add(root);
      return { root, ring: ring.material, floor: pool.material, smoke: smoke.material, lid: hinge, hold: 0 };
    });
  }

  private place(b: Slab): Matrix4 {
    this.m.makeRotationY(b.turn ? Math.PI / 2 : 0);
    // No two poured quite alike.
    const h = b.low ? LOW : 0.96 + (((b.x * 31 + b.z * 17) % 7) / 7) * 0.1;
    this.m.scale(tall.set(1, h, 1));
    return this.m.setPosition(b.x + 0.5, 0, b.z + 0.5);
  }

  /** Slabs in front of you, or of a way out, drop so that both can be seen (scene3d.ts cutAway does it for the ruins). */
  private cut(me: { x: number; y: number } | undefined, exits: Way['exits']): void {
    const px = Math.floor((me?.x ?? 0) / TILE * 2), pz = Math.floor((me?.y ?? 0) / TILE * 2), key = (exits.length ? exits[0][0] + exits[0][1] * 9 : 0) * 1e6 + px * 1e3 + pz;
    if (key === this.cutKey) return;
    this.cutKey = key;
    const hides = (b: Slab, x: number, z: number, far: number) => {
      const ahead = b.x + b.z + 1 - x - z, side = Math.abs(b.x - b.z - x + z);
      return ahead > 0.2 && ahead < far && side < far * 0.7;
    };
    this.slabs.forEach((b, i) => {
      const low = hides(b, px / 2, pz / 2, 5) || exits.some(([x, z]) => hides(b, x / TILE, z / TILE, 7));
      if (low === b.low) return;
      b.low = low;
      this.fields.set(this.wall, i, this.place(b));
    });
  }

  /** `lamp`: Haven's fire, free to hang over the exit nearest to (x, z), the middle of the screen. */
  update(world: World, me: string, x: number, z: number, day: number, dt: number, lamp: PointLight): void {
    const r = raidNow(world, me), t = world.time, on = r?.phase === 'in', s = world.soldiers.get(me);
    lamp.intensity = 0;
    this.cut(s, on ? r.exits : NONE);
    let near = Infinity;
    for (let i = 0; i < this.exits.length; i++) {
      const e = this.exits[i], at = r?.exits[i];
      e.root.visible = on && !!at;
      if (!on || !at) { e.hold = 0; continue; }
      const ex = at[0] / TILE, ez = at[1] / TILE;
      e.root.position.set(ex, 0, ez);
      const here = !!s && Math.hypot(at[0] - s.x, at[1] - s.y) < RAID.exitR * 1.5, want = here ? holdOf(r, t) : 0;
      // Fills with the clock; stepped off, it runs back in a moment instead of blinking out.
      e.hold = want >= e.hold ? want : Math.max(want, e.hold - dt * 2.5);
      const beat = 0.86 + 0.08 * Math.sin(t * 13 + i) + 0.06 * Math.sin(t * 31);
      e.ring.opacity = 0.95;
      e.lid.rotation.x = -OPEN * e.hold * (2 - e.hold);
      set(e.floor, t, e.hold, day, beat);
      set(e.smoke, t, e.hold, day, beat);
      const off = s ? Math.hypot(ex - s.x / TILE, ez - s.y / TILE) : THIN_FROM;
      e.smoke.uniforms['thick'].value = THIN + (1 - THIN) * Math.min(1, Math.max(0, (off - THIN_TO) / (THIN_FROM - THIN_TO)));
      if (s) (e.smoke.uniforms['you'].value as Vector3).set(s.x / TILE, 0.8, s.y / TILE);
      const d = Math.hypot(ex - x, ez - z);
      if (d >= near) continue;
      near = d;
      lamp.color.setHex(0x74ff58);
      lamp.position.set(ex - 0.55, 1.5, ez - 0.55);
      lamp.intensity = (13 + 22 * e.hold) * beat * (1 - 0.55 * day);
    }
  }

  /** The scene disposes what is in it (scene3d.ts); the painted puff is ours. */
  dispose(): void { this.puff.dispose(); }
}

/** Your torch lights it and does not burn it white, like the city's own walls (client/world/lit.ts). */
function held(m: MeshStandardMaterial): MeshStandardMaterial {
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + CAP); };
  m.customProgramCacheKey = () => 'raid-held';
  return m;
}
const NONE: Way['exits'] = [];
const tall = new Vector3();

function set(m: ShaderMaterial, t: number, hold: number, day: number, beat: number): void {
  const u = m.uniforms;
  u['t'].value = t % 7000; // a whole number of rises, so the smoke never jumps
  u['hold'].value = hold; u['day'].value = day; u['beat'].value = beat;
}
const uniforms = () => ({ t: { value: 0 }, hold: { value: 0 }, day: { value: 0 }, beat: { value: 1 } });

// ── Light on the street ────────────────────────────────────────────────────

/** The flare's glow, the circle filling clockwise from the top of the screen, and the shaft under the lid. */
const floorMaterial = (): ShaderMaterial => new ShaderMaterial({
  uniforms: uniforms(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
  blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  vertexShader: `varying vec2 p; void main() { p = (uv * 2.0 - 1.0) * ${SPILL.toFixed(2)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    varying vec2 p; uniform float t, hold, day, beat;
    void main() {
      float r = length(p), px = fwidth(r);
      vec3 green = vec3(0.16, 0.9, 0.1);
      float glow = pow(max(0.0, 1.0 - length(p - vec2(0.0, 0.42)) / 1.05), 2.0) * beat;
      vec3 c = green * glow * mix(0.62, 0.22, day) * (1.0 + hold);
      float a = 0.0;
      // What has filled: a bright band inside the painted line, with a hot front edge.
      float turn = fract(atan(p.x, p.y) / 6.2831853), done = step(turn, hold) * step(0.001, hold);
      float band = smoothstep(0.80 - px, 0.80 + px, r) * smoothstep(1.0 + px, 1.0 - px, r);
      float front = done * smoothstep(hold - 0.03, hold, turn);
      c += done * band * (green * (0.8 - 0.3 * day) + vec3(0.4, 0.5, 0.3) * front);
      a = max(a, done * band * 0.75);
      c += done * step(r, 0.8) * green * 0.13;
      // Down the shaft: rungs against the light, once the lid is off it.
      vec2 q = abs(p) * ${R.toFixed(3)};
      if (max(q.x, q.y) < ${HOLE.toFixed(2)}) {
        float rung = step(0.72, fract(p.y * 9.0)) * step(q.x, 0.24), rail = step(0.2, q.x) * step(q.x, 0.25);
        float deep = 0.5 + 0.5 * p.y * ${(R / HOLE).toFixed(3)};
        c = vec3(0.35, 1.5, 0.22) * (1.0 - 0.45 * day) * (0.25 + 1.3 * hold) * (0.35 + 0.65 * deep) * (1.0 - 0.8 * max(rung, rail));
        a = 1.0;
      }
      gl_FragColor = vec4(c, a);
    }`,
});

// ── Smoke ──────────────────────────────────────────────────────────────────

/** One quad, and for every puff where in the rise it starts and three rolls of its own. */
function puffGeometry(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry(), seed = new Float32Array(PUFFS * 4);
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  // The golden angle spreads them round the column without a pattern.
  for (let i = 0; i < PUFFS; i++) seed.set([i / PUFFS, (i * 0.618034) % 1, (i * 0.754878) % 1, (i * 0.56984) % 1], i * 4);
  g.setAttribute('seed', new InstancedBufferAttribute(seed, 4));
  g.instanceCount = PUFFS;
  g.boundingSphere = new Sphere(new Vector3(0.6, TALL / 2, 0), TALL / 2 + 2);
  return g;
}

const smokeMaterial = (map: Texture): ShaderMaterial => new ShaderMaterial({
  uniforms: { ...uniforms(), map: { value: map }, thick: { value: 1 }, you: { value: new Vector3() } }, transparent: true, depthWrite: false,
  blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  vertexShader: `
    attribute vec4 seed; uniform float t; uniform vec3 you; varying vec2 p, off; varying float k, up;
    void main() {
      k = fract(t / ${RISE_S.toFixed(1)} + seed.x);
      float y = pow(k, 0.86) * ${TALL.toFixed(1)}, a = seed.y * 6.2831853, size = 0.3 + 1.05 * pow(k, 0.75) + 0.3 * seed.w;
      // Narrow at the flare, then the wind has it: it leans and wanders the higher it gets.
      float wide = 0.06 + 0.5 * k, sway = sin(y * 0.7 - t * 0.5) * 0.35 * k;
      vec4 at = modelViewMatrix * vec4(cos(a) * wide + sway + k * k * 1.5, y, sin(a) * wide, 1.0);
      float r = seed.z * 6.2831853 + (seed.w - 0.5) * t * 0.5, c = cos(r), s = sin(r);
      at.xy += mat2(c, s, -s, c) * position.xy * size;
      at.z += max(0.0, size - y); // toward the lens: the street does not slice it, and it looks the same
      up = clamp(at.y - (modelViewMatrix * vec4(0.0, y, 0.0, 1.0)).y + 0.5, 0.0, 1.0);
      p = position.xy * 0.5 + 0.5;
      off = at.xy - (viewMatrix * vec4(you, 1.0)).xy;
      gl_Position = projectionMatrix * at;
    }`,
  fragmentShader: `
    uniform sampler2D map; uniform float hold, day, beat, thick; varying vec2 p, off; varying float k, up;
    void main() {
      vec4 s = texture2D(map, p);
      float a = s.a * smoothstep(0.0, 0.05, k) * (1.0 - k) * 0.6 * thick * (0.2 + 0.8 * smoothstep(0.7, 2.2, length(off)));
      // Lit from its foot by the flare, and by the sky higher up.
      float foot = exp(-k * 5.5) * beat * (1.0 + 1.1 * hold);
      vec3 smoke = mix(vec3(0.055, 0.30, 0.04), vec3(0.10, 0.50, 0.07), day) * (0.45 + 0.9 * s.r) * (0.75 + 0.4 * up);
      vec3 c = smoke + vec3(0.22, 1.25, 0.12) * foot * (0.4 + s.r) + vec3(0.9, 2.2, 0.6) * exp(-k * 45.0) * beat;
      gl_FragColor = vec4(c * a, a * (1.0 - 0.5 * foot));
    }`,
});

// ── The hatch ──────────────────────────────────────────────────────────────

const IRON = new Color(0x3a3530), RUST = new Color(0x5a3420), DARK = new Color(0x17140f), YELLOW = new Color(0xb98a1a);
const paint = (g: BufferGeometry, c: Color, worn = 0.25): BufferGeometry => {
  const out = g.toNonIndexed(), pos = out.getAttribute('position'), col = new Float32Array(pos.count * 3), k = new Color();
  out.deleteAttribute('uv');
  // One tone to a face (two triangles), some of them rusted.
  for (let i = 0; i < pos.count; i += 6) {
    const n = Math.sin(pos.getX(i) * 91.7 + pos.getZ(i) * 47.3 + pos.getY(i) * 23.1) * 43758.5453, roll = n - Math.floor(n);
    k.copy(c).lerp(RUST, roll < 0.4 ? worn : 0).multiplyScalar(0.85 + roll * 0.3);
    for (let v = 0; v < 6 && i + v < pos.count; v++) k.toArray(col, (i + v) * 3);
  }
  out.setAttribute('color', new BufferAttribute(col, 3));
  return out;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry => new BoxGeometry(w, h, d).translate(x, y, z);

/** The collar with its hazard stripes, a rail to hold on to at the back, and two flares stuck in the street behind it. */
function frameGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [], mid = HOLE + COLLAR / 2, side = 2 * HOLE + 2 * COLLAR, n = 8, step = side / n;
  for (const s of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const at = -side / 2 + (i + 0.5) * step, c = i % 2 ? DARK : YELLOW;
      parts.push(paint(box(step, 0.13, COLLAR, at, 0.065, s * mid), c, 0.5));
      if (i && i < n - 1) parts.push(paint(box(COLLAR, 0.13, step, s * mid, 0.065, at), c, 0.5));
    }
    // The rail, and a flare.
    parts.push(paint(new CylinderGeometry(0.035, 0.045, 1.05, 7).translate(s * 0.62, 0.52, -mid), IRON));
    parts.push(paint(new CylinderGeometry(0.035, 0.045, 0.8, 7).translate(s * 0.62, 0.4, -mid + 0.45), IRON));
    parts.push(paint(new CylinderGeometry(0.03, 0.03, 0.52, 6).rotateX(Math.PI / 2 - 0.5).translate(s * 0.62, 0.92, -mid + 0.22), IRON));
    parts.push(paint(new CylinderGeometry(0.03, 0.03, 0.26, 6).rotateZ(s * 0.35).translate(s * 0.07, 0.12, -1.15), RUST));
  }
  return mergeGeometries(parts);
}

/** The lid, lying forward from its hinge: a ribbed plate, its wheel on top, a yellow stripe across the inside. */
function lidGeometry(): BufferGeometry {
  const w = 2 * HOLE + 0.06, mid = HOLE + 0.04, parts = [paint(box(w, 0.07, w, 0, 0.035, mid), IRON, 0.6)];
  for (const s of [-1, 1]) parts.push(paint(box(0.07, 0.04, w * 0.9, s * w * 0.36, 0.09, mid), DARK), paint(box(0.16, 0.08, 0.1, s * w * 0.3, 0.05, 0), DARK));
  parts.push(
    paint(new TorusGeometry(0.22, 0.032, 6, 16).rotateX(Math.PI / 2).translate(0, 0.17, mid), YELLOW, 0.5),
    paint(box(0.42, 0.03, 0.04, 0, 0.17, mid), IRON), paint(box(0.04, 0.03, 0.42, 0, 0.17, mid), IRON),
    paint(new CylinderGeometry(0.05, 0.07, 0.12, 8).translate(0, 0.12, mid), IRON),
    paint(box(w * 0.92, 0.02, 0.14, 0, -0.01, mid), YELLOW, 0.5),
  );
  return mergeGeometries(parts);
}

const CONCRETE = new Color(0x67645d), STAIN = new Color(0x3f3c37);
/** One slab of the wall, a tile long: a foot to stand on, a sloped shoulder, the slab, its lifting eyes and a stencilled band. */
function slabGeometry(): BufferGeometry {
  const foot = new BoxGeometry(0.98, 0.3, 0.7).translate(0, 0.15, 0), body = new BoxGeometry(0.98, 1.3, 0.34).translate(0, 0.95, 0), neck = new BoxGeometry(0.98, 0.18, 0.7).translate(0, 0.39, 0);
  // The shoulder: the top edge of a box drawn in to the slab's own width.
  const pos = neck.getAttribute('position');
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.4) pos.setZ(i, Math.sign(pos.getZ(i)) * 0.17);
  neck.computeVertexNormals();
  const parts = [paint(foot, STAIN, 0), paint(neck, CONCRETE, 0), paint(body, CONCRETE, 0)];
  for (const s of [-1, 1]) {
    parts.push(paint(box(0.05, 0.1, 0.05, s * 0.28, 1.64, 0), RUST));
    parts.push(paint(box(0.7, 0.09, 0.01, 0, 1.28, s * 0.172), YELLOW, 0), paint(box(0.98, 0.05, 0.01, 0, 1.57, s * 0.172), STAIN, 0));
  }
  return mergeGeometries(parts);
}
