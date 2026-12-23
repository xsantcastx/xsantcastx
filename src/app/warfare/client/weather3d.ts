/**
 * weather3d.ts — the weather you can see (sim/weather.ts): rain and its splashes, ash coming down, wet and ashen
 * streets, footprints, and what the sky does to the light.
 *
 * Rain is drawn the way it always is in Three.js: one mesh of thin quads in a box round the camera, moved and wrapped
 * in the vertex shader, so the whole downpour is one draw call and costs the processor nothing. The ash is the same
 * mesh falling slowly. Nothing falls where a house stands: the shader reads the house plan.
 */
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DataTexture, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, type MeshStandardMaterial,
  NearestFilter, PlaneGeometry, RedFormat, type Scene, ShaderMaterial, Vector3,
} from 'three';
import type { WarMap } from '../sim/map';
import { TILE } from '../sim/rules';
import { lastBolt, rainOf, type Track, WEATHER, type Weather } from '../sim/weather';
import type { World } from '../sim/world';

/** Drops (or flakes) and the splashes under them. A phone's smaller screen looks as full with under half. */
const DROPS = { desk: 1500, phone: 650 } as const, RINGS = { desk: 420, phone: 180 } as const;
/** The box round the camera they fall in, tiles: a little more than the widest screen sees. */
const BOX = 34, BOX_H = 11;
const PRINTS = 320;
/** Footprints are looked at again this often: they stand still, so not every frame. */
const PRINTS_EVERY_S = 0.12;

/** How bright a bolt is this long after it struck: up at once, then dying away. No flicker, which can hurt people. */
export function boltLight(world: World): number {
  const b = lastBolt(world), age = b ? world.time - b.at : 1;
  return age < WEATHER.flash ? Math.min(1, age / 0.04) * (1 - age / WEATHER.flash) ** 0.7 : 0;
}

const VERT = /* glsl */ `
  attribute vec4 seed;   // x, y, z in the box 0..1, and a number of its own
  attribute vec3 corner; // across, along, and 1 for a splash
  uniform vec3 focus; uniform float time, ash, amount, mapSize;
  uniform sampler2D houses;
  varying vec2 at; varying float ring, fade;
  const vec3 RIGHT = vec3(0.7071, 0.0, -0.7071);
  void main() {
    ring = corner.z; at = corner.xy; fade = step(seed.w, amount);
    vec3 box = vec3(${BOX.toFixed(1)}, ${BOX_H.toFixed(1)}, ${BOX.toFixed(1)}), low = vec3(focus.x - box.x * 0.5, 0.0, focus.z - box.z * 0.5);
    vec3 p, reach;
    if (ring > 0.5) {
      // A splash lives a moment, then lands somewhere else.
      float turn = time * 2.6 + seed.w * 17.0, n = floor(turn), age = fract(turn);
      vec2 q = fract(seed.xz + n * vec2(0.7549, 0.5698)) * box.xz;
      p = vec3(low.x + mod(q.x - low.x, box.x), 0.03, low.z + mod(q.y - low.z, box.z));
      float r = 0.05 + 0.13 * age;
      fade *= (1.0 - age) * (1.0 - ash);
      reach = vec3(corner.x * r, 0.0, corner.y * r);
    } else {
      float fall = mix(13.0 + seed.w * 4.0, 0.7 + seed.w * 0.6, ash);
      vec3 wind = mix(vec3(1.6, 0.0, 0.5), vec3(0.75, 0.0, 0.25), ash);
      vec3 q = seed.xyz * box + wind * time;
      q.y -= fall * time;
      q.xz += ash * 0.35 * vec2(sin(time * 0.9 + seed.w * 40.0), cos(time * 0.7 + seed.w * 60.0));
      p = low + mod(q - low, box);
      vec3 dir = normalize(vec3(wind.x, -fall, wind.z));
      float size = 0.022 + 0.026 * fract(seed.w * 7.0);
      reach = mix(RIGHT * corner.x * 0.011 + dir * corner.y * (0.34 + 0.2 * seed.w), RIGHT * corner.x * size + vec3(0.0, corner.y * size, 0.0), ash);
      // Thin out at the top of the box, so nothing pops in.
      fade *= smoothstep(box.y, box.y - 2.0, p.y);
    }
    // Under a roof it is dry. Asked of the middle, so a drop is there whole or not at all.
    if (texture2D(houses, p.xz / mapSize).r > 0.5) fade = 0.0;
    gl_Position = fade > 0.0 ? projectionMatrix * viewMatrix * vec4(p + reach, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const FRAG = /* glsl */ `
  uniform vec3 tint; uniform float ash, opacity;
  varying vec2 at; varying float ring, fade;
  void main() {
    float r = length(at), a;
    if (ring > 0.5) a = smoothstep(0.55, 0.8, r) * smoothstep(1.0, 0.85, r) * 0.7;
    else a = mix((1.0 - abs(at.x)) * (0.35 + 0.65 * smoothstep(-1.0, 1.0, at.y)), smoothstep(1.0, 0.35, r) * 1.6, ash);
    gl_FragColor = vec4(tint, clamp(a, 0.0, 1.0) * fade * opacity);
    #include <colorspace_fragment>
  }`;

/** One boot sole, pressed dark into the ash: heel, instep, toe. Larger than life, to be read from this high up. Drawn at its final size before its first upload. */
function sole(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.beginPath(); g.ellipse(41, 16, 19, 10.5, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(11, 16, 9, 8.5, 0, 0, Math.PI * 2); g.fill();
  g.fillRect(12, 10, 18, 12);
  return new CanvasTexture(c);
}

export class WeatherArt {
  private readonly fall: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly prints: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly pressed: InstancedBufferAttribute;
  private printsAt = -1;
  /** The prints you have had in sight: once seen they stay drawn, like everything else that lies still. */
  private readonly known = new Set<number>();
  private readonly m = new Matrix4();
  private readonly s = new Vector3();
  /** Shared with every floor's shader: how much ash lies on it. */
  private readonly ashOn = { value: 0 };
  private readonly floors: { mat: MeshStandardMaterial; rough: number; street: boolean }[] = [];

  constructor(scene: Scene, map: WarMap, phone: boolean) {
    const drops = DROPS[phone ? 'phone' : 'desk'], n = drops + RINGS[phone ? 'phone' : 'desk'];
    const seed = new Float32Array(n * 16), corner = new Float32Array(n * 12), index = new Uint16Array(n * 6);
    for (let i = 0; i < n; i++) {
      const at = [Math.random(), Math.random(), Math.random(), Math.random()];
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], j) => {
        seed.set(at, (i * 4 + j) * 4);
        corner.set([x, y, i < drops ? 0 : 1], (i * 4 + j) * 3);
      });
      index.set([0, 1, 2, 0, 2, 3].map(k => i * 4 + k), i * 6);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 12), 3)); // three.js counts the vertices here
    geo.setAttribute('seed', new BufferAttribute(seed, 4));
    geo.setAttribute('corner', new BufferAttribute(corner, 3));
    geo.setIndex(new BufferAttribute(index, 1));
    const plan = new Uint8Array(map.size * map.size);
    if (map.houseOf) for (let i = 0; i < plan.length; i++) plan[i] = map.houseOf[i] ? 255 : 0;
    const houses = new DataTexture(plan, map.size, map.size, RedFormat);
    houses.minFilter = houses.magFilter = NearestFilter;
    houses.unpackAlignment = 1;
    houses.needsUpdate = true;
    this.fall = new Mesh(geo, new ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: { focus: { value: new Vector3() }, time: { value: 0 }, ash: { value: 0 }, amount: { value: 0 }, mapSize: { value: map.size }, houses: { value: houses }, tint: { value: new Color() }, opacity: { value: 0 } },
    }));
    this.fall.frustumCulled = false;
    this.fall.visible = false;
    this.fall.renderOrder = 3; // over the low mist
    this.pressed = new InstancedBufferAttribute(new Float32Array(PRINTS), 1).setUsage(DynamicDrawUsage);
    const sheet = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    sheet.setAttribute('pressed', this.pressed);
    this.prints = new InstancedMesh(sheet, new ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
      uniforms: { map: { value: sole() }, tint: { value: new Color(0x0d0b0a) } },
      vertexShader: 'attribute float pressed; varying vec2 u; varying float k; void main() { u = uv; k = pressed; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform vec3 tint; varying vec2 u; varying float k; void main() { gl_FragColor = vec4(tint, texture2D(map, u).a * k); }',
    }), PRINTS);
    this.prints.instanceMatrix.setUsage(DynamicDrawUsage);
    this.prints.frustumCulled = false;
    this.prints.count = 0;
    this.prints.visible = false;
    this.prints.renderOrder = 1;
    scene.add(this.fall, this.prints);
  }

  /** A floor the weather lies on: it shines when wet and greys under ash. `street`: open ground, not a room. */
  floor(mat: MeshStandardMaterial, street: boolean): void {
    this.floors.push({ mat, rough: mat.roughness, street });
    if (!street) return;
    mat.onBeforeCompile = shader => {
      shader.uniforms['ashOn'] = this.ashOn;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float ashOn;').replace('#include <color_fragment>', `#include <color_fragment>
        {
          // Ash lies in drifts: thick here, thin there, and the stone still shows through.
          vec2 q = vMapUv * 5.0;
          float drift = 0.5 + 0.25 * sin(q.x * 1.7 + sin(q.y * 1.3) * 2.0) + 0.25 * sin(q.y * 2.3 + sin(q.x * 0.9) * 2.0);
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.155, 0.152, 0.15) + lum * 0.45, ashOn * (0.55 + 0.35 * drift));
        }`);
    };
  }

  /** `focus` = what the camera looks at (tiles), `day` 0 night … 1 day, `seen` = in your sight. */
  update(world: World, now: Weather, focus: Vector3, day: number, seen: (x: number, y: number, head?: number) => boolean, near: (x: number, y: number) => boolean): void {
    const ash = now.sky === 'ash', rain = rainOf(now), amount = ash ? now.k : rain * (now.sky === 'storm' ? 1 : 0.75);
    const u = this.fall.material.uniforms;
    this.fall.visible = amount > 0;
    if (amount > 0) {
      u['focus'].value.copy(focus);
      u['time'].value = world.time % 3600; // a phone's shader loses the small steps of a big number
      u['ash'].value = ash ? 1 : 0;
      u['amount'].value = amount;
      const flash = boltLight(world);
      (u['tint'].value as Color).setHex(ash ? 0x6f6b67 : 0xb4c3d2).multiplyScalar(0.45 + 0.55 * Math.max(day, flash));
      u['opacity'].value = ash ? 0.85 : 0.5 + 0.35 * flash;
    }
    this.ashOn.value = ash ? now.k : 0;
    for (const f of this.floors) {
      const wet = f.street ? rain : 0;
      f.mat.roughness = f.rough + (0.46 - f.rough) * wet;
      f.mat.color.setScalar(1 - 0.25 * wet);
    }
    this.trail(world, world.weather.tracks, seen, near);
  }

  private trail(world: World, tracks: readonly Track[], seen: (x: number, y: number, head?: number) => boolean, near: (x: number, y: number) => boolean): void {
    if (!tracks.length) { this.prints.visible = false; this.known.clear(); return; }
    if (Math.abs(world.time - this.printsAt) < PRINTS_EVERY_S) return;
    this.printsAt = world.time;
    let n = 0;
    // Newest first: with more than fit, the old ones go.
    for (let i = tracks.length - 1; i >= 0 && n < PRINTS; i--) {
      const t = tracks[i];
      if (!near(t.x, t.y) || !(this.known.has(t.id) || seen(t.x, t.y, 0.1))) continue;
      this.known.add(t.id);
      const side = t.left ? -0.15 : 0.15;
      this.m.makeRotationY(-t.a).scale(this.s.set(0.62, 1, 0.34));
      this.m.setPosition(t.x / TILE - Math.sin(t.a) * side, 0.04, t.y / TILE + Math.cos(t.a) * side);
      this.prints.setMatrixAt(n, this.m);
      this.pressed.setX(n++, 0.95 * Math.min(1, (WEATHER.trackS - (world.time - t.at)) / 12));
    }
    this.prints.count = n;
    this.prints.visible = n > 0;
    this.prints.instanceMatrix.needsUpdate = this.pressed.needsUpdate = true;
  }
}

/** What each sky does to the light: share of the sun or moon left, of the sky's own light, the colour it leans to and by how much. */
const LIGHT: Readonly<Record<Weather['sky'], { sun: number; sky: number; tint: number; lean: number }>> = {
  clear: { sun: 1, sky: 1, tint: 0xffffff, lean: 0 },
  rain: { sun: 0.5, sky: 1.25, tint: 0x9fb2c6, lean: 0.7 },
  storm: { sun: 0.32, sky: 0.95, tint: 0x8a9dba, lean: 0.8 },
  fog: { sun: 0.4, sky: 1.7, tint: 0xb9bdbd, lean: 0.85 },
  ash: { sun: 0.5, sky: 1.05, tint: 0xa8a29c, lean: 0.75 },
};
export function skyLight(now: Weather): { sun: number; sky: number; tint: number; lean: number } {
  const l = LIGHT[now.sky], k = now.k;
  return { sun: 1 + (l.sun - 1) * k, sky: 1 + (l.sky - 1) * k, tint: l.tint, lean: l.lean * k };
}
