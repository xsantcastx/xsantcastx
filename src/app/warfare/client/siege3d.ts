/**
 * siege3d.ts — what stands in the street during a night of Zombies vs Humans (sim/anvil.ts, sim/secret.ts): the black
 * Anvil, the dead lanterns, the tin drummers, the old drinks machine, and the Lamplighter's fire.
 *
 * The iron is built here from a few forged shapes, its wear in the vertex colours and the material, one draw call a
 * kind. Everything that shines is a card in one pool, painted by arithmetic in one shader: one more draw call for all
 * the fire, sparks, smoke and rings there are. No light is added: an extra lamp costs every frame of the game.
 */
import {
  AddEquation, BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CustomBlending, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, Group,
  IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, MeshStandardMaterial,
  type Object3D, OneFactor, OneMinusSrcAlphaFactor, Quaternion, type Scene, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WarMap } from '../sim/map';
import { floorKind, tileOf } from '../sim/nav';
import { TILE } from '../sim/rules';
import { SECRET, type SecretThing } from '../sim/secret';
import type { SiegeView } from '../sim/siege';
import type { WarEvent } from '../sim/world';
import { edgeLit } from './fx/figure-light';
import { modelRig } from './models';
import { CAP, lit } from './world/lit';

type Kind = SecretThing[0];
type Rgb = readonly [number, number, number];
type SecretEvent = Extract<WarEvent, { type: 'secret' }>;

/** The Anvil's fire at each stage of the secret: its colour, how tall it stands (tiles), how brightly its coals burn. */
const FIRES: readonly { tint: Rgb; tall: number; coal: Rgb }[] = [
  { tint: [1, 0.42, 0.13], tall: 0.42, coal: [11, 2.7, 0.6] },
  { tint: [0.36, 0.86, 0.56], tall: 1.2, coal: [3, 8, 4.8] },
  { tint: [0.5, 0.16, 0.06], tall: 0, coal: [1.1, 0.2, 0.05] },
  { tint: [1, 0.44, 0.07], tall: 1.75, coal: [16, 5, 0.8] },
];
const WARM: Rgb = [1, 0.4, 0.1], PALE: Rgb = [0.55, 1, 0.74], ASH: Rgb = [0.62, 0.66, 0.68], SPARK: Rgb = [2.4, 1.1, 0.3];
/** The Anvil's face, and where a lantern's flame hangs from its post's foot (tiles, before it is turned). */
const FACE = 0.87, LAMP = { x: 0.36, y: 1.13 };
/** The camera looks down from +x +z: this is square to it, and the Anvil stands a little off that so its side shows. */
const TO_CAMERA = Math.PI / 4, ANVIL_TURN = TO_CAMERA - 0.5;
/** How long a soul flies (s), how far the pale fire rolls when he falls (tiles) and how long that takes. */
const SOUL_S = 0.85, LAID = { r: 14, s: 1.2 }, CALL = { r: 5, s: 0.9 };
/** The machine stands this far back from the middle of its tile, against its wall. */
const BACK = 0.16;

// ── The cards ───────────────────────────────────────────────────────────────

const enum Card { glow, flame, spark, smoke, ring, wave }
const CARDS = 300, FLOATS = 17;

/** One pool of cards, written anew each frame. Premultiplied: smoke covers what is behind it, the rest adds light. */
class Cards {
  private readonly data = new Float32Array(CARDS * FLOATS);
  private readonly buffer = new InstancedInterleavedBuffer(this.data, FLOATS).setUsage(DynamicDrawUsage) as InstancedInterleavedBuffer;
  private readonly geo = new InstancedBufferGeometry();
  readonly mat: ShaderMaterial;
  readonly mesh: Mesh;
  private n = 0;

  constructor() {
    const g = this.geo;
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name: string, size: number, at: number) => g.setAttribute(name, new InterleavedBufferAttribute(this.buffer, size, at));
    attr('at', 3, 0); attr('uAxis', 3, 3); attr('vAxis', 3, 6); attr('tint', 4, 9); attr('fx', 4, 13);
    g.instanceCount = 0;
    this.mat = new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec3 at, uAxis, vAxis; attribute vec4 tint, fx; varying vec2 p; varying vec4 c; varying vec4 k;
        void main() { p = position.xy; c = tint; k = fx; gl_Position = projectionMatrix * viewMatrix * vec4(at + uAxis * p.x + vAxis * p.y, 1.0); }`,
      // k: what it is, how far along, its own seed, and one number more.
      fragmentShader: `
        uniform float t; varying vec2 p; varying vec4 c; varying vec4 k;
        float h(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        // Round the ring and back to the start without a seam.
        float ragged(float r, float many, float out_) { vec2 d = normalize(p + 1e-4); return n(d * many + r * out_ + k.z); }
        void main() {
          float r = length(p);
          if (k.x < 0.5) {
            float a = max(0.0, 1.0 - r);
            gl_FragColor = vec4(c.rgb * c.a * a * a, 0.0);
          } else if (k.x < 1.5) {
            float y = p.y * 0.5 + 0.5;
            float lick = n(vec2(p.x * 2.1 + k.z, y * 2.2 - t * 2.3)) * 0.62 + n(vec2(p.x * 4.6 - k.z, y * 4.8 - t * 4.1)) * 0.38;
            float x = abs(p.x + (lick - 0.5) * 1.5 * y);
            float wide = 0.72 * (1.0 - y * y) * smoothstep(-0.06, 0.16, y);
            float body = smoothstep(wide, wide * 0.15, x) * smoothstep(1.02, 0.45, y + (lick - 0.5) * 1.3) * smoothstep(1.0, 0.8, y);
            float heart = smoothstep(0.45, 1.0, body) * smoothstep(0.75, 0.05, y);
            // Hollow at the foot, where the coals show through.
            body *= 0.55 + 0.45 * smoothstep(0.0, 0.25, y);
            gl_FragColor = vec4((c.rgb * body * (0.35 + 0.75 * body) + mix(c.rgb, vec3(1.0), 0.3) * heart * 0.9) * c.a, 0.0);
          } else if (k.x < 2.5) {
            float a = max(0.0, 1.0 - r);
            gl_FragColor = vec4(c.rgb * c.a * a, 0.0);
          } else if (k.x < 3.5) {
            float a = smoothstep(1.0, 0.1, r + (n(p * 1.7 + k.z + t * 0.15) - 0.5) * 0.9) * c.a;
            gl_FragColor = vec4(c.rgb * a, a);
          } else if (k.x < 4.5) {
            // A line burnt into the street, k.w wide, alight as far round as it has been fed.
            if (r > 1.0) discard;
            float worn = ragged(r, 7.0, 9.0), line = smoothstep(1.0 - k.w, 1.0 - k.w * 0.6, r) * smoothstep(1.0, 1.0 - k.w * 0.35, r);
            float turn = fract(atan(p.x + p.y, p.y - p.x) / 6.2832 + 0.5), on = step(turn, k.y);
            float lit = on * (0.75 + 0.6 * n(vec2(turn * 60.0, r * 14.0 - t * 2.4))) + 0.2 * smoothstep(0.3, 0.6, worn);
            float lap = on * smoothstep(1.0 - k.w * 3.5, 1.0 - k.w, r) * step(r, 1.0 - k.w * 0.6) * 0.3 * worn;
            gl_FragColor = vec4(c.rgb * c.a * (line * lit + lap), 0.0);
          } else {
            // Fire running out along the ground: a ragged bright front and what it leaves burning behind it.
            if (r > 1.0) discard;
            float tongue = ragged(r, 5.0, 3.0) * 0.6 + ragged(r, 14.0, 8.0) * 0.4, front = r + tongue * k.w;
            float a = smoothstep(1.0 - clamp(k.w * 3.0, 0.2, 0.6), 0.95, front) * smoothstep(1.0, 0.95, front);
            gl_FragColor = vec4(c.rgb * c.a * (a * a * tongue + pow(a, 9.0) * 0.7), 0.0);
          }
        }`,
    });
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  private put(card: Card, x: number, y: number, z: number, c: Rgb, a: number, fill: number, seed: number, more: number): number {
    if (this.n >= CARDS || a <= 0.004) return -1;
    const d = this.data, i = this.n++ * FLOATS;
    d[i] = x; d[i + 1] = y; d[i + 2] = z;
    d[i + 9] = c[0]; d[i + 10] = c[1]; d[i + 11] = c[2]; d[i + 12] = a;
    d[i + 13] = card; d[i + 14] = fill; d[i + 15] = seed; d[i + 16] = more;
    return i;
  }
  private axes(i: number, ux: number, uy: number, uz: number, vx: number, vy: number, vz: number): void {
    if (i < 0) return;
    const d = this.data;
    d[i + 3] = ux; d[i + 4] = uy; d[i + 5] = uz; d[i + 6] = vx; d[i + 7] = vy; d[i + 8] = vz;
  }
  /** Facing the camera, `w` and `h` its half sides. */
  face(card: Card, x: number, y: number, z: number, w: number, h: number, c: Rgb, a: number, seed = 0): void {
    // Drawn nearer the lens by as much as it would sink into the street: from here that looks the same, without the cut.
    const k = Math.max(0, (0.06 + 0.863 * h - y) / 0.502);
    this.axes(this.put(card, x + k * 0.612, y + k * 0.502, z + k * 0.612, c, a, 0, seed, 0), S * w, 0, -S * w, -0.357 * h, 0.863 * h, -0.357 * h);
  }
  /** A flame standing on its foot. */
  flame(x: number, y: number, z: number, w: number, h: number, c: Rgb, a: number, seed: number): void {
    this.axes(this.put(Card.flame, x, y + h / 2, z, c, a, 0, seed, 0), S * w, 0, -S * w, 0, h / 2, 0);
  }
  /** Lying on the street, `r` to its edge. */
  flat(card: Card, x: number, y: number, z: number, r: number, c: Rgb, a: number, fill = 0, more = 0, seed = 0): void {
    this.axes(this.put(card, x, y, z, c, a, fill, seed, more), r, 0, 0, 0, 0, -r);
  }
  /** A spark drawn out along its flight. */
  streak(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, c: Rgb, a: number): void {
    // Seen from the camera: how fast it crosses the screen, sideways and up.
    const across = (vx - vz) * S, up = vy * 0.863 - (vx + vz) * 0.357, l = Math.hypot(across, up) || 1, ca = across / l, sa = up / l, long = size * Math.min(7, 1 + l * 1.5);
    this.axes(this.put(Card.spark, x, y, z, c, a, 0, 0, 0),
      (S * ca - 0.357 * sa) * long, 0.863 * sa * long, (-S * ca - 0.357 * sa) * long, (-S * sa - 0.357 * ca) * size, 0.863 * ca * size, (S * sa - 0.357 * ca) * size);
  }

  flush(time: number): void {
    this.mat.uniforms['t'].value = time % 600;
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) {
      this.buffer.clearUpdateRanges();
      this.buffer.addUpdateRange(0, this.n * FLOATS);
      this.buffer.needsUpdate = true;
    }
    this.n = 0;
  }
  dispose(): void { this.geo.dispose(); this.mat.dispose(); }
}
const S = Math.SQRT1_2;

// ── The scene ───────────────────────────────────────────────────────────────

interface Mote { x: number; y: number; z: number; vx: number; vy: number; vz: number; fall: number; age: number; life: number; size: number; grow: number; a: number; c: Rgb; smoke: boolean }
interface Wave { x: number; z: number; r: number; s: number; age: number; c: Rgb; tall: number }
interface Soul { x: number; z: number; age: number; bend: number }
/** One thing in the street: where it is, whether it is lit, hit or empty, how long since that changed, and how well you see it (0 to 1). */
interface Spot { x: number; y: number; on: boolean; since: number; seen: number; here: boolean; seed: number }

export class SiegeArt {
  private readonly root = new Group();
  private readonly cards = new Cards();
  private readonly iron = streetIron();
  private readonly anvil = this.forged(anvil(), 1);
  private readonly things: Readonly<Record<Kind, { mesh: InstancedMesh; spots: Spot[] }>> = {
    lantern: { mesh: this.forged(lantern(), SECRET.lanterns), spots: spots(SECRET.lanterns) },
    drummer: { mesh: this.forged(drummer(), SECRET.drummers), spots: spots(SECRET.drummers) },
    machine: { mesh: this.forged(machine(), 1), spots: spots(1) },
  };
  private readonly hat = this.forged(hat(), 1);
  private readonly lamp = this.forged(cage(0, 0, 0), 1);
  private readonly motes: Mote[] = Array.from({ length: 170 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fall: 0, age: 1, life: 0, size: 0, grow: 0, a: 0, c: WARM, smoke: false }));
  private readonly waves: Wave[] = Array.from({ length: 4 }, () => ({ x: 0, z: 0, r: 1, s: 1, age: 9, c: WARM, tall: 0 }));
  private readonly souls: Soul[] = Array.from({ length: 12 }, () => ({ x: 0, z: 0, age: 9, bend: 0 }));
  private mote = 0; private wave = 0; private soul = 0;
  private readonly at = new Vector3();
  private anvilSeen = 0;
  /** The Anvil's fire as it burns now, on its way to what the stage asks for, and what an event throws on it. */
  private readonly fire = { tint: [1, 0.42, 0.13] as [number, number, number], coal: [0, 0, 0] as [number, number, number], tall: 0, smoke: 0, flare: 0 };
  private fed = 0;
  /** Knocks still shaking the machine. */
  private shake = 0;
  private boss: Object3D | null = null;
  private readonly hand = new Vector3(); private readonly head = new Vector3();
  private readonly ember = { value: 0 };
  private due = 0;
  private readonly m = new Matrix4(); private readonly q = new Quaternion(); private readonly q2 = new Quaternion(); private readonly v = new Vector3(); private readonly one = new Vector3();

  /** `map`: with it the machine turns its back to the wall it stands against. */
  constructor(scene: Scene, private readonly map?: WarMap) {
    for (const o of [this.anvil, this.hat, this.lamp, ...Object.values(this.things).map(k => k.mesh)]) { o.visible = false; this.root.add(o); }
    this.root.add(this.cards.mesh);
    scene.add(this.root);
  }

  private forged(geo: BufferGeometry, n: number): InstancedMesh {
    geo.setAttribute('heat', new InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage));
    const mesh = new InstancedMesh(geo, this.iron, n);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // only what is near is drawn at all, and it moves
    return mesh;
  }

  /** Something happened (sim/secret.ts). */
  event(e: SecretEvent): void {
    const x = e.x / TILE, z = e.y / TILE, a = this.at;
    switch (e.what) {
      case 'forged':
        // The news comes from whoever holds the gun; the sparks come off the Anvil.
        this.fire.flare = 0.6 + e.n * 0.4;
        for (let i = 26 + e.n * 22; i > 0; i--) this.throwSpark(a.x, FACE, a.z, 1.3 + e.n * 0.5, e.n > 2 ? FIRES[3].tint : SPARK, 3.4 + e.n);
        for (let i = 6 + e.n * 4; i > 0; i--) this.flake(a.x, FACE + 0.1, a.z, 0.8 + e.n * 0.3);
        this.roll(a.x, a.z, 0.9 + e.n * 0.5, 0.45, WARM, 0);
        break;
      case 'soul': { const s = this.souls[this.soul++ % this.souls.length]; s.x = x; s.z = z; s.age = 0; s.bend = Math.random() < 0.5 ? -1 : 1; break; }
      case 'lantern': this.burst(x, 1.1, z, 22, WARM, 1.4); this.roll(x, z, 1.6, 0.5, WARM, 0); break;
      case 'awake': this.fire.flare = 2; this.burst(x, FACE, z, 40, PALE, 2.6); this.roll(x, z, CALL.r, CALL.s, PALE, 0.7); break;
      case 'called': this.fire.flare = 1.6; this.burst(x, FACE, z, 40, WARM, 2.6); this.roll(x, z, CALL.r, CALL.s, WARM, 0.7); break;
      case 'came': this.burst(x, 0.2, z, 34, WARM, 2.4); this.roll(x, z, 2.6, 0.7, WARM, 0.5); break;
      case 'laid': this.burst(x, 0.7, z, 60, PALE, 3.4); this.roll(x, z, LAID.r, LAID.s, PALE, 1.5); break;
      case 'drummer': this.burst(x, 0.25, z, 12, SPARK, 1.5); break;
      case 'knock': this.shake = 1; this.burst(x, 0.7, z, 9, SPARK, 1.4); break;
      case 'gave': this.shake = 1.6; this.burst(x, 0.45, z, 26, SPARK, 2); break;
    }
  }

  /**
   * Once a frame before `update`: the Lamplighter's figure while you see him, or null. The first time he is given his
   * burnt skin and his height; his hat and the lantern in his hand follow his bones, so nothing hangs on the figure.
   */
  lamplighter(fig: Object3D | null): void {
    const bones = fig && modelRig(fig)?.bones, hand = bones?.get('handL'), head = bones?.get('head');
    this.boss = hand && head ? fig : null;
    if (!fig || !hand || !head) return;
    if (!fig.userData['burnt']) {
      fig.userData['burnt'] = true;
      fig.userData['walk'] = 'walk3'; // the one with an arm held out: the lantern goes before him
      fig.scale.set(BOSS.wide, BOSS.tall, BOSS.wide);
      fig.traverse(o => { const m = o as Mesh; if (m.isMesh) m.material = this.burnt(m.material as MeshStandardMaterial); });
    }
    hand.updateWorldMatrix(true, false); head.updateWorldMatrix(true, false);
    this.hand.setFromMatrixPosition(hand.matrixWorld);
    this.q.setFromRotationMatrix(this.m.extractRotation(head.matrixWorld));
    this.head.setFromMatrixPosition(head.matrixWorld).add(this.v.set(0, BOSS.crown, 0).applyQuaternion(this.q));
    this.hat.setMatrixAt(0, this.m.compose(this.head, this.q, this.one.setScalar(1.12)));
    this.hat.instanceMatrix.needsUpdate = true;
    heat(this.hat, 0, WHITE, 2.4);
  }
  private skin: { of: MeshStandardMaterial; mat: MeshStandardMaterial } | null = null;
  /** Charcoal with fire still in the cracks. */
  private burnt(of: MeshStandardMaterial): MeshStandardMaterial {
    if (this.skin?.of.map === of.map) return this.skin.mat;
    const mat = of.clone();
    mat.color.setHex(0x7a6a60);
    edgeLit(mat, 'boss');
    lit(mat, 'burnt', s => {
      s.uniforms['ember'] = this.ember;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHere;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHere = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHere; uniform float ember;${NOISE}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float crack = 1.0 - abs(2.0 * n3(vHere * 7.0) - 1.0), deep = n3(vHere * 3.0 + 5.0);
          diffuseColor.rgb *= 0.55 + 0.6 * n3(vHere * 24.0);
          totalEmissiveRadiance += vec3(2.4, 0.5, 0.07) * smoothstep(0.84, 0.98, crack) * smoothstep(0.36, 0.56, deep) * ember;`);
    });
    this.skin = { of, mat };
    return mat;
  }

  update(view: SiegeView | null, time: number, dt: number, seen: (x: number, y: number, head?: number) => boolean): void {
    this.tellThings(view, dt, seen);
    this.burnAnvil(view, time, dt, seen);
    this.lanterns(time);
    this.drummers(time);
    this.drinks(time, dt);
    this.tender(time, dt);
    this.fly(dt);
    this.cards.flush(time);
  }

  // ── The Anvil ─────────────────────────────────────────────────────────────

  private burnAnvil(view: SiegeView | null, t: number, dt: number, seen: (x: number, y: number, head?: number) => boolean): void {
    const at = view?.anvil, mesh = this.anvil, f = this.fire, a = this.at;
    mesh.visible = !!at;
    if (!at) { this.anvilSeen = 0; return; }
    const x = at[0] / TILE, z = at[1] / TILE;
    if (a.x !== x || a.z !== z) {
      a.set(x, 0, z);
      mesh.setMatrixAt(0, this.m.makeRotationY(ANVIL_TURN).setPosition(a));
      mesh.instanceMatrix.needsUpdate = true;
      this.fed = 0;
    }
    const s = view.secret, stage = s?.stage ?? 0, want = FIRES[stage], k = ease(dt, 2.2);
    this.anvilSeen = toward(this.anvilSeen, seen(at[0], at[1], FACE), dt);
    f.tall += (want.tall - f.tall) * k;
    f.smoke += ((stage === 2 ? 1 : 0) - f.smoke) * k;
    f.flare = Math.max(0, f.flare - dt * 1.6);
    for (let i = 0; i < 3; i++) { f.tint[i] += (want.tint[i] - f.tint[i]) * k; f.coal[i] += (want.coal[i] - f.coal[i]) * k; }
    const breath = 0.85 + 0.15 * Math.sin(t * 2.1) + 0.08 * Math.sin(t * 13) + f.flare * 0.6;
    // Coals are part of the street: under the dark they still smoulder, only the glow around them goes.
    heat(mesh, 0, f.coal, breath * (0.3 + 0.7 * this.anvilSeen));
    const see = this.anvilSeen, tall = f.tall * (1 + f.flare * 0.7), c = this.cards;
    if (see < 0.01) return;
    if (tall > 0.05) {
      const w = 0.26 + tall * 0.13;
      c.flame(x, FACE - 0.04, z, w, tall, f.tint, 0.95 * see, 1.3);
      c.flame(x - 0.16 * S, FACE - 0.04, z + 0.16 * S, w * 0.62, tall * 0.62, f.tint, 0.7 * see, 7.1);
      c.flame(x + 0.17 * S, FACE - 0.04, z - 0.17 * S, w * 0.58, tall * 0.7, f.tint, 0.7 * see, 4.4);
    }
    const bright = (0.12 + tall * 0.09) * breath * see;
    c.face(Card.glow, x, FACE + tall * 0.35, z, 0.75 + tall * 0.75, 0.75 + tall * 0.8, f.tint, bright);
    c.flat(Card.glow, x, 0.06, z, 1.5 + tall * 1.1, f.tint, bright * 1.1);
    if (stage === 1 && s) {
      this.fed += (s.fed / Math.max(1, s.need) - this.fed) * ease(dt, 5);
      c.flat(Card.ring, x, 0.07, z, 1.35, PALE, 0.85 * see, this.fed, 0.11);
      // How near they have to fall: a thread of the same fire.
      c.flat(Card.ring, x, 0.065, z, SECRET.feedReach / TILE, PALE, 0.32 * see, 1, 0.012, 3);
    }
    // Ash always drifts off it; how much, and what with, is the stage.
    for (this.due += dt * (stage === 1 ? 11 : stage === 3 ? 13 : 5) * see; this.due > 1; this.due--) {
      if (f.smoke > 0.5 && Math.random() < 0.75) this.smoke(x, FACE, z, 1);
      else if (stage !== 2 && Math.random() < (stage ? 0.6 : 0.3)) this.throwSpark(x, FACE + 0.1, z, 0.35, stage === 1 ? PALE : SPARK, 1.1, -0.2);
      else this.flake(x, FACE, z, 0.35);
    }
  }

  // ── What is hidden ────────────────────────────────────────────────────────

  /** Match what the player is told of with what stands here: things come and go as they walk, and lie elsewhere the next night. */
  private tellThings(view: SiegeView | null, dt: number, seen: (x: number, y: number, head?: number) => boolean): void {
    const near = view?.secret?.near;
    for (const kind of KINDS) for (const s of this.things[kind].spots) s.here = false;
    if (near) {
      for (const [kind, x, y, on] of near) for (const s of this.things[kind].spots) if (s.x === x && s.y === y) { if (s.on !== !!on) { s.on = !!on; s.since = 0; } s.here = true; }
      for (const [kind, x, y, on] of near) {
        const spots = this.things[kind].spots;
        if (has(spots, x, y)) continue;
        for (const s of spots) if (!s.here) { s.x = x; s.y = y; s.on = !!on; s.since = 99; s.seen = 0; s.here = true; s.seed = (x * 0.37 + y * 0.73) % 7; break; }
      }
    }
    for (const kind of KINDS) {
      const { mesh, spots } = this.things[kind];
      let any = false;
      for (let i = 0; i < spots.length; i++) {
        const s = spots[i];
        s.since += dt;
        s.seen = toward(s.seen, s.here && seen(s.x, s.y, HEADS[kind]), dt);
        if (s.here) any = true; else mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
      }
      mesh.visible = any;
      if (any) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private lanterns(t: number): void {
    const { mesh, spots } = this.things.lantern;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (!s.here) continue;
      const x = s.x / TILE, z = s.y / TILE, turn = TO_CAMERA + (s.seed % 1 - 0.5) * 0.9, lx = x + Math.cos(turn) * LAMP.x, lz = z - Math.sin(turn) * LAMP.x;
      mesh.setMatrixAt(i, this.m.makeRotationY(turn).setPosition(x, 0, z));
      if (!s.on) {
        // Something still stirs behind the glass: a green glint every four seconds or so, and only for who is looking.
        const k = (t / 4.2 + s.seed) % 1, glint = k < 0.2 ? Math.sin(k / 0.2 * Math.PI) ** 2 * s.seen : 0;
        heat(mesh, i, PALE, 0.8 + glint * 16);
        this.cards.face(Card.glow, lx, LAMP.y, lz, 0.4, 0.4, PALE, glint * 0.42);
        continue;
      }
      // It catches with a gasp, then settles.
      const catching = Math.min(1, s.since * 2.5) * (1 + 1.4 * Math.exp(-s.since * 3)), k = catching * (0.92 + 0.08 * Math.sin(t * 11 + s.seed) + 0.05 * Math.sin(t * 27)) ;
      heat(mesh, i, GLASS, 46 * k * (0.35 + 0.65 * s.seen));
      this.cards.flame(lx, LAMP.y - 0.1, lz, 0.1, 0.26, WARM, 1.3 * k * s.seen, s.seed);
      this.cards.face(Card.glow, lx, LAMP.y, lz, 0.85, 0.85, WARM, 0.5 * k * s.seen);
      this.cards.flat(Card.glow, lx, 0.06, lz, 1.9, WARM, 0.28 * k * s.seen);
    }
  }

  private drummers(t: number): void {
    const { mesh, spots } = this.things.drummer;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (!s.here) continue;
      const x = s.x / TILE, z = s.y / TILE, turn = TO_CAMERA + (s.seed % 1 - 0.5) * 0.7;
      // Hit: up, over, and a small bounce on the tin.
      const k = s.on ? Math.min(1, s.since / 0.5) : 0, lie = k < 0.6 ? (k / 0.6) ** 2 : 1 - Math.sin((k - 0.6) / 0.4 * Math.PI) * 0.12;
      this.q.setFromAxisAngle(UP, turn + lie * 1.1).multiply(this.q2.setFromAxisAngle(ALONG, lie * Math.PI * 0.47));
      mesh.setMatrixAt(i, this.m.compose(this.v.set(x, Math.sin(k * Math.PI) * 0.3 + lie * 0.075, z), this.q, this.one.setScalar(1)));
      if (s.on) continue;
      // Tin catches the light now and then.
      const w = (t / 3.1 + s.seed) % 1, wink = w < 0.1 ? Math.sin(w / 0.1 * Math.PI) * s.seen : 0;
      this.cards.streak(x + 0.04, 0.4, z + 0.04, 0.8, 0.2, -0.8, 0.035, ASH, wink * 2.2);
      this.cards.streak(x + 0.04, 0.4, z + 0.04, 0, 1, 0, 0.035, ASH, wink * 2);
    }
  }

  private drinks(t: number, dt: number): void {
    const { mesh, spots } = this.things.machine, s = spots[0];
    this.shake = Math.max(0, this.shake - dt * 2.6);
    if (!s.here) return;
    // Its back to the wall, its front to one of the two sides the camera sees.
    const map = this.map, i = map ? tileOf(map, s.x, s.y) : 0, solid = (d: number) => !!map && floorKind(map, i + d) === 0, n = map?.size ?? 0;
    const west = solid(-1), south = solid(n), alongX = west || south;
    const x = s.x / TILE + (west ? -BACK : solid(1) ? BACK : 0), z = s.y / TILE + (solid(-n) ? -BACK : south ? BACK : 0);
    const rock = Math.sin(t * 46) * this.shake * 0.05;
    this.q.setFromAxisAngle(UP, alongX ? Math.PI / 2 : 0).multiply(this.q2.setFromAxisAngle(ALONG, rock));
    mesh.setMatrixAt(0, this.m.compose(this.v.set(x, 0, z), this.q, this.one.setScalar(1)));
    // A bad tube: mostly on, now and then stuttering, and out for good when it is empty.
    const beat = Math.sin(t * 1.3) + Math.sin(t * 2.9 + 1), on = s.on ? Math.exp(-s.since * 3) : beat > 1.25 ? 0.3 + 0.7 * +(Math.sin(t * 61) > 0) : 0.92 + 0.08 * Math.sin(t * 50);
    heat(mesh, 0, WHITE, 1.9 * on * (0.3 + 0.7 * s.seen) + this.shake);
    const fx = alongX ? 1 : 0, fz = 1 - fx;
    this.cards.flat(Card.glow, x + fx * 0.75, 0.06, z + fz * 0.75, 1.15, SIGN, 0.3 * on * s.seen);
    this.cards.face(Card.glow, x + fx * 0.3, 0.85, z + fz * 0.3, 0.8, 0.8, SIGN, 0.2 * on * s.seen);
  }

  // ── The Lamplighter ───────────────────────────────────────────────────────

  private tender(t: number, dt: number): void {
    const on = this.boss !== null;
    this.hat.visible = this.lamp.visible = on;
    // Shot down, the fire goes out of him while he falls.
    this.ember.value += ((on ? 0.8 + 0.25 * Math.sin(t * 2.6) : 0) - this.ember.value) * ease(dt, on ? 6 : 1.4);
    if (!on) return;
    const h = this.hand, c = this.cards, y = h.y - 0.42;
    this.lamp.setMatrixAt(0, this.m.compose(this.v.set(h.x, y, h.z), this.q.setFromAxisAngle(ALONG, Math.sin(t * 2.4) * 0.16), this.one.setScalar(1.5)));
    this.lamp.instanceMatrix.needsUpdate = true;
    const k = 0.9 + 0.1 * Math.sin(t * 9) + 0.06 * Math.sin(t * 23);
    heat(this.lamp, 0, GLASS, 52 * k);
    c.flame(h.x, y - 0.12, h.z, 0.13, 0.34, WARM, 1.5 * k, 2.2);
    c.face(Card.glow, h.x, y, h.z, 1.1, 1.1, WARM, 0.55 * k);
    c.flat(Card.glow, h.x, 0.06, h.z, 2.5, WARM, 0.5 * k);
    if (Math.random() < dt * 12) this.throwSpark(this.boss!.position.x, 0.5 + Math.random(), this.boss!.position.z, 0.3, SPARK, 1.1, -0.2);
  }

  // ── What flies ────────────────────────────────────────────────────────────

  private fly(dt: number): void {
    const c = this.cards, a = this.at;
    for (const s of this.souls) {
      if (s.age > SOUL_S + 0.2) continue;
      const was = s.age;
      s.age += dt;
      const dx = a.x - s.x, dz = a.z - s.z, l = Math.hypot(dx, dz) || 1, side = Math.min(1.1, l * 0.22) * s.bend;
      for (let i = 0; i < 9; i++) {
        const k = (s.age - i * 0.026) / SOUL_S;
        if (k < 0 || k > 1) continue;
        // Up out of the body, round in a bend, and down into the coals, faster all the way.
        const go = k * k * (1.6 - 0.6 * k), arc = Math.sin(go * Math.PI);
        const x = s.x + dx * go - dz / l * side * arc, z = s.z + dz * go + dx / l * side * arc, y = 0.35 + (FACE - 0.35) * go + arc * 0.75, fade = 1 - i / 9;
        c.face(Card.glow, x, y, z, 0.2 * fade + 0.06, 0.2 * fade + 0.06, PALE, 0.7 * fade * Math.min(1, k * 8));
        if (!i) c.flame(x, y - 0.12, z, 0.14, 0.46, PALE, 0.7, s.bend);
      }
      if (was < SOUL_S && s.age >= SOUL_S) { this.fire.flare = Math.max(this.fire.flare, 0.7); this.burst(a.x, FACE, a.z, 8, PALE, 1.5); }
    }
    for (const w of this.waves) {
      if (w.age >= w.s) continue;
      w.age += dt;
      const k = Math.min(1, w.age / w.s), r = w.r * (1 - (1 - k) ** 1.6), a1 = (1 - k ** 3) * Math.min(1, w.age * 12);
      c.flat(Card.wave, w.x, 0.08, w.z, r * 1.04 + 0.1, w.c, (w.tall ? 0.6 : 0.8) * a1, 0, Math.min(0.3, 0.7 / (r + 0.5)), w.r);
      // The big ones stand up: tongues of fire along the front.
      for (let i = w.tall ? Math.min(44, Math.round(9 + r * 3)) : 0; i > 0; i--) {
        const q = i * 2.39996, far = r * (0.93 + 0.07 * Math.sin(i * 5.1)), h = w.tall * (0.6 + 0.4 * Math.sin(i * 7.7)) * (0.35 + 0.65 * Math.sin(Math.min(1, k * 1.5) * Math.PI * 0.62));
        c.flame(w.x + Math.cos(q) * far, 0.02, w.z + Math.sin(q) * far, 0.32 + h * 0.3, h, w.c, 0.38 * a1, i * 1.7);
      }
    }
    for (const p of this.motes) {
      if (p.age >= p.life) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) continue;
      p.vy += p.fall * dt;
      const drag = Math.exp(-dt * (p.smoke ? 0.5 : 1.1));
      p.vx *= drag; p.vz *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.03) { p.y = 0.03; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; }
      const size = p.size + p.grow * k, fade = p.a * Math.min(1, k * 8) * (1 - k);
      if (p.smoke) c.face(Card.smoke, p.x, p.y, p.z, size, size, p.c, fade, p.life * 9);
      else c.streak(p.x, p.y, p.z, p.vx, p.vy, p.vz, size, p.c, fade);
    }
  }

  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number, fall: number, life: number, size: number, grow: number, c: Rgb, a: number, smoke: boolean): void {
    const p = this.motes[this.mote++ % this.motes.length];
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.fall = fall; p.age = 0; p.life = life; p.size = size; p.grow = grow; p.c = c; p.a = a; p.smoke = smoke;
  }
  private throwSpark(x: number, y: number, z: number, wide: number, c: Rgb, up: number, fall = -6): void {
    const q = Math.random() * 6.283, v = Math.sqrt(Math.random()) * wide;
    this.add(x + Math.cos(q) * 0.12, y, z + Math.sin(q) * 0.12, Math.cos(q) * v, up * (0.4 + Math.random() * 0.6), Math.sin(q) * v, fall, 0.5 + Math.random() * 0.8, fall < -1 ? 0.026 : 0.016, 0, c, 2.2, false);
  }
  /** Ash: slow, pale, going up. */
  private flake(x: number, y: number, z: number, wide: number): void {
    const q = Math.random() * 6.283, v = Math.random() * wide;
    this.add(x + Math.cos(q) * 0.2, y, z + Math.sin(q) * 0.2, Math.cos(q) * v + 0.12, 0.35 + Math.random() * 0.5, Math.sin(q) * v, 0.05, 1.8 + Math.random() * 1.4, 0.018 + Math.random() * 0.012, 0, GREY, 0.7, true);
  }
  private smoke(x: number, y: number, z: number, k: number): void {
    this.add(x + (Math.random() - 0.5) * 0.25, y, z + (Math.random() - 0.5) * 0.25, 0.16 + Math.random() * 0.1, 0.6 + Math.random() * 0.25, -0.12, 0, 2.2 + Math.random(), 0.16 * k, 0.6 * k, SOOT, 0.75, true);
  }
  private burst(x: number, y: number, z: number, n: number, c: Rgb, v: number): void {
    for (let i = n; i > 0; i--) this.throwSpark(x, y, z, v * 0.7, c, v * 1.5);
    this.flake(x, y, z, v * 0.4);
  }
  private roll(x: number, z: number, r: number, s: number, c: Rgb, tall: number): void {
    const w = this.waves[this.wave++ % this.waves.length];
    w.x = x; w.z = z; w.r = r; w.s = s; w.age = 0; w.c = c; w.tall = tall;
  }

  dispose(): void {
    for (const m of [this.anvil, this.hat, this.lamp, ...KINDS.map(k => this.things[k].mesh)]) { m.geometry.dispose(); m.dispose(); }
    this.iron.dispose(); this.skin?.mat.dispose(); this.cards.dispose();
    this.root.removeFromParent();
  }
}

/** The Lamplighter stands head and shoulders over the dead, and thin. */
const BOSS = { tall: 1.68, wide: 1.38, crown: 0.29 };
const KINDS: readonly Kind[] = ['lantern', 'drummer', 'machine'];
/** How high its top is, for whether you see it over a crate. */
const HEADS: Readonly<Record<Kind, number>> = { lantern: 1.3, drummer: 0.35, machine: 1.1 };
const UP = new Vector3(0, 1, 0), ALONG = new Vector3(0, 0, 1);
const GLASS: Rgb = [1, 0.27, 0.055], WHITE: Rgb = [1, 1, 1], SIGN: Rgb = [1, 0.42, 0.2], GREY: Rgb = [0.2, 0.205, 0.215], SOOT: Rgb = [0.05, 0.052, 0.06];

const spots = (n: number): Spot[] => Array.from({ length: n }, () => ({ x: NaN, y: NaN, on: false, since: 99, seen: 0, here: false, seed: 0 }));
const has = (list: readonly Spot[], x: number, y: number): boolean => { for (const s of list) if (s.here && s.x === x && s.y === y) return true; return false; };
const ease = (dt: number, speed: number): number => 1 - Math.exp(-dt * speed);
/** In a quarter of a second it is in sight, or out of it. */
const toward = (v: number, on: boolean, dt: number): number => on ? Math.min(1, v + dt * 4) : Math.max(0, v - dt * 4);
function heat(mesh: InstancedMesh, i: number, c: Rgb, k: number): void {
  const h = mesh.geometry.getAttribute('heat') as InstancedBufferAttribute;
  h.setXYZ(i, c[0] * k, c[1] * k, c[2] * k);
  h.needsUpdate = true;
}

// ── What it is made of ──────────────────────────────────────────────────────

const NOISE = `
  float h3(vec3 q) { return fract(sin(dot(q, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float n3(vec3 q) {
    vec3 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

/** One material for all of it: colour and `surf` (rough, metal, glow, rust) come with the vertices, `heat` with each piece. */
function streetIron(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true });
  lit(mat, 'siege', s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 surf; attribute vec3 heat; varying vec4 vSurf; varying vec3 vHeat, vHere;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf; vHeat = heat; vHere = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vSurf; varying vec3 vHeat, vHere;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 bare = diffuseColor.rgb;
        float pit = n3(vHere * 19.0) * 0.6 + n3(vHere * 47.0) * 0.4, rust = smoothstep(0.52, 0.72, n3(vHere * 8.0 + 3.0) * 0.7 + pit * 0.3) * vSurf.w;
        diffuseColor.rgb = mix(bare * (0.6 + 0.8 * pit), vec3(0.17, 0.065, 0.026) * (0.5 + pit), rust);
        // Street dirt climbs up from the foot.
        diffuseColor.rgb *= 0.5 + 0.5 * smoothstep(-0.05, 0.4, vHere.y + (pit - 0.5) * 0.25);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x + (pit - 0.5) * 0.45 + rust * 0.3, 0.2, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y * (1.0 - rust);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += bare * vHeat * vSurf.z * (0.7 + 0.6 * pit);')
      // A torch held against it lights it; it must stay the black Anvil.
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${CAP}`);
  });
  return mat;
}

interface Stuff { c: number; rough: number; metal: number; glow?: number; rust?: number }
const IRON: Stuff = { c: 0x34343a, rough: 0.48, metal: 0.45, rust: 0.25 }, WORN: Stuff = { c: 0x5c5c62, rough: 0.36, metal: 0.55 }, BAND: Stuff = { c: 0x4a443f, rough: 0.6, metal: 0.4, rust: 0.8 };
const CHAR: Stuff = { c: 0x1d1816, rough: 0.95, metal: 0 }, STONE: Stuff = { c: 0x4a4744, rough: 0.95, metal: 0 }, CINDER: Stuff = { c: 0x4f4d4a, rough: 1, metal: 0 };

/** Pieces to be merged: each keeps flat facets, which is what a hammer leaves. */
class Smith {
  private readonly parts: BufferGeometry[] = [];
  /** `smooth` keeps the normals it came with. */
  add(geo: BufferGeometry, s: Stuff, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, smooth = false): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    if (!smooth) g.computeVertexNormals();
    g.rotateZ(rz).rotateX(rx).rotateY(ry).translate(x, y, z);
    const n = g.getAttribute('position').count, col = new Float32Array(n * 3), surf = new Float32Array(n * 4), c = new Color(s.c);
    for (let i = 0; i < n; i++) { c.toArray(col, i * 3); surf.set([s.rough, s.metal, s.glow ?? 0, s.rust ?? 0], i * 4); }
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.setAttribute('surf', new BufferAttribute(surf, 4));
    this.parts.push(g);
    return this;
  }
  box(w: number, h: number, d: number, s: Stuff, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(new BoxGeometry(w, h, d), s, x, y, z, rx, ry, rz); }
  rod(r0: number, r1: number, h: number, sides: number, s: Stuff, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this { return this.add(new CylinderGeometry(r1, r0, h, sides), s, x, y, z, rx, ry, rz); }
  done(): BufferGeometry { return mergeGeometries(this.parts)!; }
}

/** Blocks stacked up: [height, half width, half depth] from the foot, corners cut by `cut`. */
function loft(rings: readonly (readonly [number, number, number])[], cut = 0.03): BufferGeometry {
  const pos: number[] = [];
  const at = ([y, w, d]: readonly [number, number, number], i: number): number[] => {
    const k = Math.min(cut, w * 0.6, d * 0.6), X = [w, w - k, k - w, -w, -w, k - w, w - k, w][i % 8], Z = [d - k, d, d, d - k, k - d, -d, -d, k - d][i % 8];
    return [X, y, Z];
  };
  for (let i = 0; i < 8; i++) {
    for (let r = 0; r + 1 < rings.length; r++) { const a = at(rings[r], i), b = at(rings[r], i + 1), c = at(rings[r + 1], i + 1), d = at(rings[r + 1], i); pos.push(...a, ...d, ...c, ...a, ...c, ...b); }
    const top = rings[rings.length - 1];
    pos.push(0, top[0], 0, ...at(top, i + 1), ...at(top, i));
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(pos.length), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  return g;
}

/** A sum of its own for each lump, so the Anvil is the same Anvil every night. */
const odd = (i: number, k: number): number => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

/** The black Anvil: a split face full of coals, on a charred stump bound in iron and chained to the street. */
function anvil(): BufferGeometry {
  const s = new Smith(), coal: Stuff = { c: 0x5a5049, rough: 1, metal: 0, glow: 0.9 }, dull: Stuff = { c: 0x2e2927, rough: 1, metal: 0, glow: 0.35 };
  // The stump, its bark burnt into ridges, on a bed of ash and broken setts.
  s.rod(0.44, 0.36, 0.4, 13, CHAR, 0, 0.2, 0).rod(0.455, 0.44, 0.06, 13, BAND, 0, 0.09, 0).rod(0.4, 0.39, 0.055, 13, BAND, 0, 0.31, 0);
  for (let i = 0; i < 13; i++) { const q = i / 13 * 6.283 + 0.24; s.box(0.05, 0.3 + odd(i, 1) * 0.1, 0.06, CHAR, Math.cos(q) * 0.4, 0.17, Math.sin(q) * 0.4, 0, -q, 0.18); }
  s.add(new SphereGeometry(0.62, 14, 4, 0, 6.3, 0, Math.PI / 2).scale(1, 0.1, 0.95), CINDER, 0, 0, 0);
  for (let i = 0; i < 11; i++) { const q = i / 11 * 6.283 + odd(i, 2) * 0.3, r = 0.54 + odd(i, 3) * 0.12; s.add(loft([[0, 0.1, 0.07], [0.06 + odd(i, 4) * 0.05, 0.09, 0.06], [0.09 + odd(i, 4) * 0.05, 0.06, 0.035]]), STONE, Math.cos(q) * r, 0, Math.sin(q) * r, odd(i, 5) * 0.3, -q + 1.57, 0); }
  // Foot, waist and body, then the heel and the horn.
  s.add(loft([[0.39, 0.31, 0.21], [0.46, 0.31, 0.21], [0.51, 0.2, 0.14], [0.59, 0.16, 0.115], [0.67, 0.24, 0.14], [0.71, 0.33, 0.18], [0.85, 0.34, 0.19]]), IRON);
  s.add(loft([[0.71, 0.05, 0.12], [0.78, 0.12, 0.15], [0.85, 0.13, 0.155]]), IRON, -0.41, 0, 0);
  s.add(loft([[0, 0.085, 0.13], [0.12, 0.08, 0.115], [0.26, 0.055, 0.07], [0.38, 0.018, 0.02]], 0.05).rotateZ(-Math.PI / 2 + 0.09), WORN, 0.33, 0.765, 0);
  // The face: two worn steel lips and the split between them.
  for (const side of [-1, 1]) s.add(loft([[0.85, 0.35, 0.048], [0.885, 0.335, 0.036]], 0.02), WORN, 0, 0, side * 0.145);
  s.add(loft([[0.85, 0.12, 0.15], [0.875, 0.11, 0.14]], 0.02), WORN, -0.43, 0, 0);
  s.box(0.6, 0.02, 0.2, coal, 0, 0.852, 0);
  for (let i = 0; i < 24; i++) s.add(new IcosahedronGeometry(0.036 + odd(i, 6) * 0.034, 0), i % 3 ? coal : dull, (odd(i, 7) - 0.5) * 0.56, 0.872 + odd(i, 8) * 0.045 - Math.abs(odd(i, 7) - 0.5) * 0.04, (odd(i, 9) - 0.5) * 0.17, i, i * 2, 0);
  // It has cracked down its front, and the fire shows.
  const crack = [[-0.02, 0.85], [0.03, 0.79], [-0.03, 0.74], [0.02, 0.69]];
  for (let i = 0; i + 1 < crack.length; i++) { const [x0, y0] = crack[i], [x1, y1] = crack[i + 1]; s.box(0.024 - i * 0.004, Math.hypot(x1 - x0, y1 - y0) + 0.012, 0.012, coal, (x0 + x1) / 2, (y0 + y1) / 2, 0.186 - i * 0.004, 0, 0, Math.atan2(x1 - x0, y0 - y1)); }
  // Chains over the foot, down to spikes in the street.
  for (const q of [0.75, 2.35, 4.1, 5.5]) {
    const link = (k: number): [number, number, number] => { const r = 0.2 + k * 0.52; return [Math.cos(q) * r, k < 0.36 ? 0.53 - k * 0.12 : 0.487 - Math.pow((k - 0.36) / 0.64, 0.75) * 0.45, Math.sin(q) * r]; };
    for (let i = 0; i < 10; i++) { const [x, y, z] = link(i / 9), n = link(i / 9 + 0.05), pitch = Math.atan2(n[1] - y, 0.05 * 0.52); s.add(new TorusGeometry(0.036, 0.0125, 4, 7).scale(1.35, 0.8, 1).rotateX(i % 2 ? 1.57 : 0.3), BAND, x, y + 0.012, z, 0, -q, pitch); }
    s.rod(0.03, 0.045, 0.13, 6, IRON, Math.cos(q) * 0.75, 0.055, Math.sin(q) * 0.75, 0, 0, 0.2);
  }
  // The hammer rests against it, head down.
  const ash: Stuff = { c: 0x6b4c30, rough: 0.8, metal: 0 };
  s.rod(0.021, 0.026, 0.74, 7, ash, -0.36, 0.42, 0.4, -0.5, 0, -0.32);
  s.add(loft([[-0.12, 0.055, 0.055], [-0.09, 0.07, 0.07], [0.09, 0.07, 0.07], [0.12, 0.055, 0.055]], 0.02), WORN, -0.47, 0.085, 0.59, 0, 0.35, Math.PI / 2);
  return s.done();
}

/** The lantern itself, its flame at (x, y, z): glass between six bars, under a pointed cap. */
function cage(x: number, y: number, z: number, s = new Smith()): BufferGeometry {
  s.rod(0.075, 0.115, 0.21, 6, { c: 0x26332c, rough: 0.18, metal: 0.1, glow: 1 }, x, y, z);
  for (let i = 0; i < 6; i++) { const q = i / 6 * 6.283; s.box(0.018, 0.225, 0.018, IRON, x + Math.sin(q) * 0.102, y, z + Math.cos(q) * 0.102, 0.17 * Math.cos(q), 0, -0.17 * Math.sin(q)); }
  s.rod(0.155, 0.045, 0.1, 6, IRON, x, y + 0.155, z).rod(0.045, 0.03, 0.05, 6, BAND, x, y + 0.225, z).rod(0.06, 0.09, 0.045, 6, IRON, x, y - 0.125, z).rod(0.012, 0.035, 0.05, 6, BAND, x, y - 0.17, z);
  return s.add(new TorusGeometry(0.035, 0.01, 4, 8), BAND, x, y + 0.275, z).done();
}

/** On a post somebody has leant on for years: bent, mended with a strap, a step to reach it from. */
function lantern(): BufferGeometry {
  const s = new Smith(), way = [[0, 0.1, 0], [0.04, 0.45, 0], [-0.06, 0.85, 0.02], [-0.05, 1.25, 0], [0.06, 1.5, 0], [0.22, 1.56, 0], [0.35, 1.49, 0], [LAMP.x, LAMP.y + 0.28, 0]].map(p => new Vector3(p[0], p[1], p[2]));
  s.add(loft([[0, 0.2, 0.2], [0.1, 0.19, 0.19], [0.14, 0.14, 0.14]]), STONE).rod(0.1, 0.055, 0.16, 8, IRON, 0, 0.2, 0);
  s.add(new TubeGeometry(new CatmullRomCurve3(way), 22, 0.036, 6), IRON, 0, 0, 0, 0, 0, 0, true);
  s.rod(0.056, 0.056, 0.1, 6, BAND, -0.045, 0.78, 0.017, 0, 0, 0.12).rod(0.05, 0.05, 0.05, 6, BAND, 0.02, 0.36, 0);
  // The bracket's curl, and the bar his ladder leant on.
  s.add(new TorusGeometry(0.1, 0.014, 4, 12, 4.4), BAND, 0.08, 1.34, 0, 0, 0, 0.6).rod(0.014, 0.014, 0.36, 5, BAND, -0.05, 1.18, 0, 0, 0, Math.PI / 2);
  return cage(LAMP.x, LAMP.y, 0, s);
}

/** A tin drummer of the company that built the wall: mustard coat, bone belts, a tall cap with a red brush. */
function drummer(): BufferGeometry {
  const tin = (c: number, rust = 0.3): Stuff => ({ c, rough: 0.36, metal: 0.25, rust });
  const coat = tin(0xd29424), bone = tin(0xd8cdb0), black = tin(0x26242a), red = tin(0xb8301f), face = tin(0xe0b090, 0), brass = tin(0xe0b050);
  const s = new Smith().rod(0.125, 0.115, 0.03, 12, tin(0x3f4a34), 0, 0.015, 0);
  for (const x of [-0.036, 0.036]) s.rod(0.026, 0.031, 0.12, 7, bone, x, 0.09, 0).rod(0.036, 0.028, 0.035, 7, black, x, 0.045, 0.008);
  s.rod(0.075, 0.05, 0.05, 10, coat, 0, 0.158, 0).rod(0.05, 0.066, 0.11, 10, coat, 0, 0.235, 0);
  s.box(0.018, 0.15, 0.012, bone, 0.002, 0.235, 0.058, 0.13, 0, 0.62).box(0.018, 0.15, 0.012, bone, -0.002, 0.235, 0.056, 0.13, 0, -0.62);
  for (const k of [-1, 1]) s.rod(0.021, 0.026, 0.1, 6, coat, k * 0.082, 0.245, 0.012, -0.35, 0, k * 0.3).rod(0.018, 0.02, 0.08, 6, coat, k * 0.082, 0.195, 0.06, -1.25, 0, -k * 0.35).add(new SphereGeometry(0.03, 8, 5), brass, k * 0.07, 0.286, 0, 0, 0, 0, true).rod(0.006, 0.006, 0.11, 4, bone, k * 0.045, 0.2, 0.125, -1.1, 0, -k * 0.5);
  s.add(new SphereGeometry(0.043, 10, 7), face, 0, 0.325, 0, 0, 0, 0, true).rod(0.042, 0.054, 0.095, 10, black, 0, 0.392, -0.002).rod(0.047, 0.047, 0.014, 10, brass, 0, 0.352, 0).box(0.07, 0.008, 0.03, black, 0, 0.345, 0.045, 0.3).rod(0.02, 0.012, 0.07, 6, red, 0, 0.468, 0.02);
  s.rod(0.062, 0.062, 0.075, 12, red, 0, 0.15, 0.115, 0.35).rod(0.066, 0.066, 0.014, 12, bone, 0, 0.184, 0.128, 0.35).rod(0.066, 0.066, 0.014, 12, bone, 0, 0.116, 0.102, 0.35);
  // The key that wound him up.
  return s.rod(0.008, 0.008, 0.06, 5, brass, 0, 0.23, -0.08, Math.PI / 2).add(new TorusGeometry(0.022, 0.008, 4, 8), brass, -0.022, 0.23, -0.11, 0, 1.57, 0).add(new TorusGeometry(0.022, 0.008, 4, 8), brass, 0.022, 0.23, -0.11, 0, 1.57, 0).done();
}

/** The old drinks machine: round shoulders, a sunburst behind the glass, a row of bottles nobody came for. */
function machine(): BufferGeometry {
  const enamel: Stuff = { c: 0x3f7f78, rough: 0.42, metal: 0.1, rust: 0.75 }, cream: Stuff = { c: 0xb9ab8a, rough: 0.5, metal: 0.05, rust: 0.6 }, chrome: Stuff = { c: 0xa8a8a4, rough: 0.25, metal: 0.5, rust: 0.35 };
  const dark: Stuff = { c: 0x141416, rough: 0.7, metal: 0.2 }, shine = (c: number, glow = 1): Stuff => ({ c, rough: 0.4, metal: 0, glow });
  const arch = (w: number, h: number, r: number) => { const q = new Shape(); q.moveTo(-w, 0); q.lineTo(w, 0); q.lineTo(w, h - r); q.quadraticCurveTo(w, h, w - r, h); q.lineTo(r - w, h); q.quadraticCurveTo(-w, h, -w, h - r); return q; };
  const slab = (w: number, h: number, r: number, d: number, bevel: number) => new ExtrudeGeometry(arch(w - bevel, h, r), { depth: d, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 5 });
  const s = new Smith().box(0.62, 0.08, 0.44, dark, 0, 0.04, 0);
  s.add(slab(0.34, 1.06, 0.2, 0.4, 0.03), enamel, 0, 0.11, -0.2);
  s.add(slab(0.29, 0.98, 0.17, 0.02, 0.012), cream, 0, 0.13, 0.22);
  // The lit window, in two halves of night, and a sun coming up in it.
  s.add(slab(0.245, 0.52, 0.14, 0.01, 0.006), shine(0x0f4650, 0.8), 0, 0.565, 0.245);
  for (let i = 0; i < 7; i++) { const q = (i - 3) * 0.42; s.box(0.03 + (i % 2) * 0.012, 0.24, 0.012, shine(i % 2 ? 0xff8a2a : 0xffc860), Math.sin(q) * 0.19, 0.735 + Math.cos(q) * 0.19, 0.262, 0, 0, -q); }
  s.add(new CylinderGeometry(0.085, 0.085, 0.02, 14, 1, false, -Math.PI / 2, Math.PI), shine(0xffe2a0, 1.3), 0, 0.735, 0.262, -Math.PI / 2);
  s.box(0.44, 0.014, 0.02, chrome, 0, 0.728, 0.264);
  for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.085; if (i !== 3) s.rod(0.026, 0.026, 0.08, 7, shine([0xd0502a, 0x3fae6a, 0xe0a030, 0, 0xd0502a][i], 0.7), x, 0.63, 0.265).rod(0.02, 0.01, 0.05, 7, shine([0xd0502a, 0x3fae6a, 0xe0a030, 0, 0xd0502a][i], 0.5), x, 0.695, 0.265); }
  s.box(0.46, 0.02, 0.05, chrome, 0, 0.575, 0.265);
  // A tube runs over its shoulders.
  const way = arch(0.315, 1.05, 0.2).getSpacedPoints(26).slice(8, 27).map(p => new Vector3(p.x, p.y, 0));
  s.add(new TubeGeometry(new CatmullRomCurve3(way), 26, 0.014, 5), shine(0xff5a28, 1.5), 0, 0.115, 0.245, 0, 0, 0, true);
  // Below: ribs, the slot and the buttons, and the mouth it gives from.
  for (const x of [-0.25, 0.25]) s.rod(0.016, 0.016, 0.42, 6, chrome, x, 0.35, 0.248);
  s.box(0.12, 0.2, 0.03, chrome, 0.15, 0.42, 0.25).box(0.05, 0.01, 0.01, dark, 0.15, 0.48, 0.268);
  for (let i = 0; i < 3; i++) s.rod(0.014, 0.014, 0.02, 7, shine(0xffc860, 0.9), 0.15, 0.44 - i * 0.036, 0.268, Math.PI / 2);
  s.box(0.26, 0.15, 0.03, dark, -0.07, 0.24, 0.24).box(0.29, 0.02, 0.07, chrome, -0.07, 0.325, 0.262).box(0.29, 0.02, 0.09, chrome, -0.07, 0.16, 0.27);
  for (let i = 0; i < 4; i++) s.box(0.2, 0.012, 0.012, enamel, -0.07, 0.5 - i * 0.035, 0.25);
  // Somebody has kicked it, and somebody has mended it.
  return s.box(0.012, 0.22, 0.18, BAND, 0.345, 0.45, 0.02, 0.1).box(0.16, 0.012, 0.13, BAND, -0.12, 1.2, 0.02, 0, 0.3).done();
}

/** His hat, the band still smouldering. */
function hat(): BufferGeometry {
  const felt: Stuff = { c: 0x2c2624, rough: 1, metal: 0 }, ember: Stuff = { c: 0x8a3a18, rough: 1, metal: 0, glow: 1 };
  return new Smith().rod(0.2, 0.19, 0.022, 11, felt, 0, 0, 0, 0.06, 0, 0.05).rod(0.105, 0.125, 0.25, 9, felt, 0.012, 0.13, 0, 0, 0, -0.09).rod(0.114, 0.114, 0.03, 9, ember, 0.003, 0.035, 0).done();
}
