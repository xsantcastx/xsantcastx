/**
 * particles.ts — every spark, flame, puff and drop in the war zone, in one draw call.
 *
 * One pool of quads over one atlas (assets/warfare/fx/particles.webp, CC0 sources: scripts/warfare-fx). Glowing and
 * smoky ones share the draw through premultiplied blending: `glow` 1 adds light, 0 covers what is behind.
 * A quad is one of three shapes: a card facing the camera, a streak along its own flight, or flat on the ground.
 * The camera never turns, so its right and up are constants.
 */
import {
  AddEquation, CustomBlending, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, BufferAttribute,
  LinearFilter, LinearMipmapLinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, type Scene, ShaderMaterial, SRGBColorSpace, TextureLoader, Vector3,
} from 'three';

/** Sprites in the atlas's right half, in the order scripts/warfare-fx/build.py packs them; `film` is the explosion. */
export const Cell = {
  smoke: 0, billow: 1, wisp: 2, haze: 3, muzzleStar: 4, muzzleFork: 5, muzzleLong: 6, burst: 7,
  dot: 8, streak: 9, chips: 10, dirt: 11, ring: 12, flame: 13, fire: 14, arcs: 15, film: -1,
} as const;
const FILM_FRAMES = 64;
/** The first frames are a black pebble: the flash stands in for them. */
const FILM_FROM = 6;

export interface Puff {
  x: number; y: number; z: number;
  /** Speed (tiles/s), what gravity does to it (tiles/s², down is negative) and how fast the air stops it. */
  vx?: number; vy?: number; vz?: number; fall?: number; drag?: number;
  life: number;
  /** Seconds before it shows. */
  wait?: number;
  cell: number;
  /** Size at birth and at the end (tiles); `long` makes a streak that many times longer than wide, along its flight. */
  size: number; grow?: number; long?: number;
  /** Fixed direction for a streak that does not follow its own flight. */
  ax?: number; ay?: number; az?: number;
  flat?: boolean;
  rot?: number; spin?: number;
  /** Colour at birth and at the end, over 1 blooms. */
  color: number; bright?: number; cool?: number;
  alpha?: number;
  /** Share of its life spent fading in. */
  rise?: number;
  /** 1 = light, 0 = matter. */
  glow?: number;
  /** Called once if it reaches the ground (a drop of blood leaves its mark). */
  land?: (x: number, z: number, vx: number, vz: number) => void;
}
interface Live extends Puff { age: number; r: number; g: number; b: number; r2: number; g2: number; b2: number }

const FLOATS = 19;
const toLinear = (c: number) => (c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const channel = (hex: number, shift: number) => toLinear(((hex >> shift) & 255) / 255);

export class Particles {
  private readonly live: Live[] = [];
  private readonly data: Float32Array;
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly geo = new InstancedBufferGeometry();
  private readonly mat: ShaderMaterial;
  private readonly right = new Vector3();
  private readonly up = new Vector3();

  constructor(scene: Scene, private readonly toCamera: Vector3, private readonly max: number) {
    this.right.set(toCamera.z, 0, -toCamera.x).normalize();
    this.up.crossVectors(toCamera, this.right).normalize();
    this.data = new Float32Array(max * FLOATS);
    this.buffer = new InstancedInterleavedBuffer(this.data, FLOATS).setUsage(DynamicDrawUsage) as InstancedInterleavedBuffer;
    const g = this.geo;
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name: string, size: number, at: number) => g.setAttribute(name, new InterleavedBufferAttribute(this.buffer, size, at));
    attr('at', 3, 0); attr('uAxis', 3, 3); attr('vAxis', 3, 6); attr('tint', 4, 9); attr('rect', 4, 13); attr('kind', 2, 17);
    g.instanceCount = 0;
    const map = new TextureLoader().load('assets/warfare/fx/particles.webp');
    map.colorSpace = SRGBColorSpace;
    map.minFilter = LinearMipmapLinearFilter; map.magFilter = LinearFilter;
    this.mat = new ShaderMaterial({
      uniforms: { map: { value: map }, light: { value: 1 } },
      transparent: true, depthWrite: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec3 at, uAxis, vAxis; attribute vec4 tint, rect; attribute vec2 kind;
        varying vec2 p; varying vec4 c; varying vec2 k;
        void main() {
          p = rect.xy + (position.xy * 0.5 + 0.5) * rect.zw; c = tint; k = kind;
          gl_Position = projectionMatrix * viewMatrix * vec4(at + uAxis * position.x + vAxis * position.y, 1.0);
        }`,
      // The film keeps its own colours: its fire is pushed over 1 so it blooms, its smoke is lit like the street.
      fragmentShader: `
        uniform sampler2D map; uniform float light; varying vec2 p; varying vec4 c; varying vec2 k;
        void main() {
          vec4 t = texture2D(map, p);
          float a = t.a * c.a, hot = smoothstep(0.12, 0.7, t.r);
          vec3 lit = c.rgb * mix(light, 1.0, k.x);
          // Its yellow turns green under the tone curve, so only its heat is kept: ember, orange, white at the heart.
          vec3 fire = mix(vec3(0.75, 0.07, 0.008), vec3(1.5, 0.42, 0.06), smoothstep(0.05, 0.5, t.g));
          fire = mix(fire, vec3(2.3, 1.25, 0.5), smoothstep(0.55, 1.0, t.g));
          vec3 film = mix(t.rgb * (light * 0.6 + 0.02), fire, hot) * c.rgb;
          gl_FragColor = vec4(mix(t.rgb * lit, film, k.y) * a, a * (1.0 - k.x));
        }`,
    });
    const mesh = new Mesh(g, this.mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    scene.add(mesh);
  }

  get count(): number { return this.live.length; }

  add(p: Puff): void {
    // Full: the oldest makes room, so the newest shot always shows.
    if (this.live.length >= this.max) this.live.shift();
    const b = p.bright ?? 1, end = p.cool ?? p.color;
    const q = p as Live;
    q.age = -(p.wait ?? 0);
    q.r = channel(p.color, 16) * b; q.g = channel(p.color, 8) * b; q.b = channel(p.color, 0) * b;
    const b2 = p.cool === undefined ? b : 1;
    q.r2 = channel(end, 16) * b2; q.g2 = channel(end, 8) * b2; q.b2 = channel(end, 0) * b2;
    this.live.push(q);
  }

  clear(): void { this.live.length = 0; }

  /** `light`: how bright smoke and dust stand in the street, 0 … 1. */
  update(dt: number, light: number): void {
    this.mat.uniforms['light'].value = light;
    const d = this.data, { right, up, toCamera } = this;
    let n = 0, keep = 0;
    for (const q of this.live) {
      q.age += dt;
      if (q.age >= q.life) continue;
      this.live[keep++] = q;
      if (q.age < 0) continue;
      const slow = q.drag ? Math.exp(-q.drag * dt) : 1;
      q.vx = (q.vx ?? 0) * slow; q.vz = (q.vz ?? 0) * slow; q.vy = (q.vy ?? 0) * slow + (q.fall ?? 0) * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.y < 0.02 && q.vy < 0 && (q.land || q.fall)) {
        if (q.land) { q.land(q.x, q.z, q.vx, q.vz); q.age = q.life; keep--; continue; }
        q.y = 0.02; q.vy *= -0.3; q.vx *= 0.5; q.vz *= 0.5;
      }
      const k = q.age / q.life, i = n++ * FLOATS;
      const size = (q.size + ((q.grow ?? q.size) - q.size) * (1 - (1 - k) * (1 - k))) / 2;
      const rise = q.rise ?? 0, fade = rise && k < rise ? k / rise : q.cell === Cell.film ? Math.min(1, (1 - k) * 5) : 1 - ((k - rise) / (1 - rise)) ** 2;
      // A card is lifted toward the lens, which looks the same from this flat a camera, so the ground does not slice it.
      const lift = q.flat || q.long ? 0 : Math.max(0, size * 0.8 - q.y) / toCamera.y;
      d[i] = q.x + toCamera.x * lift; d[i + 1] = q.y + toCamera.y * lift; d[i + 2] = q.z + toCamera.z * lift;
      if (q.long) {
        // Along its flight (or its fixed line), as wide as `size` seen from the camera.
        let ax = q.ax ?? q.vx, ay = q.ay ?? q.vy, az = q.az ?? q.vz;
        const l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
        let sx = ay * toCamera.z - az * toCamera.y, sy = az * toCamera.x - ax * toCamera.z, sz = ax * toCamera.y - ay * toCamera.x;
        const w = size / (Math.hypot(sx, sy, sz) || 1); sx *= w; sy *= w; sz *= w;
        const h = size * q.long;
        d[i + 3] = sx; d[i + 4] = sy; d[i + 5] = sz; d[i + 6] = ax * h; d[i + 7] = ay * h; d[i + 8] = az * h;
      } else {
        const a = (q.rot ?? 0) + (q.spin ?? 0) * q.age, c = Math.cos(a) * size, s = Math.sin(a) * size;
        if (q.flat) { d[i + 3] = c; d[i + 4] = 0; d[i + 5] = s; d[i + 6] = s; d[i + 7] = 0; d[i + 8] = -c; }
        else {
          d[i + 3] = right.x * c + up.x * s; d[i + 4] = up.y * s; d[i + 5] = right.z * c + up.z * s;
          d[i + 6] = up.x * c - right.x * s; d[i + 7] = up.y * c; d[i + 8] = up.z * c - right.z * s;
        }
      }
      d[i + 9] = q.r + (q.r2 - q.r) * k; d[i + 10] = q.g + (q.g2 - q.g) * k; d[i + 11] = q.b + (q.b2 - q.b) * k;
      d[i + 12] = (q.alpha ?? 1) * Math.max(0, fade);
      // Half a texel in from the edge of the cell. The atlas is 2048 x 1024, v up.
      if (q.cell === Cell.film) {
        const f = Math.min(FILM_FRAMES - 1, FILM_FROM + Math.floor(k * (FILM_FRAMES - FILM_FROM)));
        d[i + 13] = (f % 8) / 16; d[i + 14] = 1 - (Math.floor(f / 8) + 1) / 8; d[i + 15] = 1 / 16; d[i + 16] = 1 / 8;
      } else {
        d[i + 13] = 0.5 + (q.cell % 4) / 8; d[i + 14] = 1 - (Math.floor(q.cell / 4) + 1) / 4; d[i + 15] = 1 / 8; d[i + 16] = 1 / 4;
      }
      d[i + 17] = q.glow ?? 0; d[i + 18] = q.cell === Cell.film ? 1 : 0;
    }
    this.live.length = keep;
    this.geo.instanceCount = n;
    if (!n) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, n * FLOATS);
    this.buffer.needsUpdate = true;
  }
}
