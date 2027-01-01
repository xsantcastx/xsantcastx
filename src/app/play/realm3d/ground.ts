/**
 * ground.ts: the land as one sheet that follows the view: scanned earth, grass and stone that run into each other. The
 * same height-blended splat as Warfare's streets (warfare/client/world/ground3d.ts), read from a window of tiles round
 * the Keeper, because this world has no edge.
 */
import { DataTexture, Mesh, MeshStandardMaterial, NearestFilter, PlaneGeometry, RepeatWrapping } from 'three';
import { SURFACE, surfaceGlsl, type Surfaces } from '../../warfare/client/world/surfaces';
import type { Ground as GroundKind } from '../td/td-art';
import { type FrameIn, TILE_M } from './frame';

/** Tiles to a side of the window (a power of two: a tile's place in it is its address modulo this). */
const N = 128;
const WATER = 200;
const MADE: Readonly<Record<GroundKind, number>> = {
  grass: SURFACE.grass, flowers: SURFACE.grass, moss: SURFACE.grass, canopy: SURFACE.leaves, dirt: SURFACE.mud, mire: SURFACE.mud, sand: SURFACE.gravel,
  cobble: SURFACE.cobble, flagstone: SURFACE.flags, wetstone: SURFACE.flags, cave: SURFACE.rubble, rock: SURFACE.rubble, wall: SURFACE.flags, vinewall: SURFACE.moss_cobble,
  drownwall: SURFACE.flags, bark: SURFACE.planks, plank: SURFACE.planks, boardwalk: SURFACE.planks, rug: SURFACE.planks, ember: SURFACE.burnt, water: WATER, blackwater: WATER,
};
/** How much fallen leaf and bare earth creeps over it (0–1). */
const WILD: Partial<Record<GroundKind, number>> = { grass: 0.43, flowers: 0.4, moss: 0.45, dirt: 0.35, cobble: 0.3, flagstone: 0.35, sand: 0.2 };

/** Inside a wall or a hill: nothing to see. */
const SHUT: ReadonlySet<GroundKind> = new Set<GroundKind>(['rock', 'wall', 'vinewall', 'drownwall', 'bark']);

export class GroundSheet {
  readonly mesh: Mesh;
  private readonly data = new Uint8Array(N * N * 4);
  private readonly tex: DataTexture;
  private readonly time = { value: 0 };
  private readonly under = { value: 0 };
  private at: { c: number; r: number; level: string } | null = null;

  constructor(sf: Surfaces) {
    const t = this.tex = new DataTexture(this.data, N, N);
    t.minFilter = t.magFilter = NearestFilter;
    t.wrapS = t.wrapT = RepeatWrapping;
    const mat = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, { sfColor: sf.color, sfForm: sf.form, sfNoise: sf.noise, gdWhat: { value: t }, gdTime: this.time, gdUnder: this.under });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 gdAt;')
        .replace('#include <project_vertex>', '#include <project_vertex>\ngdAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          ${surfaceGlsl(sf)}
          uniform sampler2D gdWhat; uniform float gdTime; uniform float gdUnder; varying vec3 gdAt;
          vec3 gdN; float gdRough; float gdWet = 0.0; float gdShut = 0.0;
          void gdLay(int id, float w, vec2 p, vec2 px, vec2 py, inout vec4 c, inout vec4 f, inout float sum) {
            if (w < 0.006) return;
            float k = 0.9 / SF_SPAN[id];
            vec3 uv = vec3(p * k, float(id));
            vec4 form = sfAt(sfForm, uv, px * k, py * k);
            w *= w * (0.1 + form.b);
            c += vec4(sfAt(sfColor, uv, px * k, py * k).rgb, SF_ROUGH[id]) * w;
            f += vec4((form.rg * 2.0 - 1.0) * SF_RELIEF[id], form.b, 0.0) * w;
            sum += w;
          }
          vec4 gdTile(ivec2 q) { return texelFetch(gdWhat, ((q % ${N}) + ${N}) % ${N}, 0); }`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec2 gdP = gdAt.xz / ${TILE_M.toFixed(3)}, gdX = dFdx(gdP), gdY = dFdy(gdP);
          vec4 n1 = texture2D(sfNoise, gdP / 27.0), n2 = texture2D(sfNoise, gdP / 9.0 + 0.37), n3 = texture2D(sfNoise, gdP / 3.1 + 0.11);
          vec2 q = gdP - 0.5 + (vec2(n1.b, n1.a) - 0.5) * 1.5 + (n2.ba - 0.5) * 0.9 + (n3.ba - 0.5) * 0.3;
          ivec2 q0 = ivec2(floor(q));
          vec2 qf = smoothstep(0.12, 0.88, fract(q));
          vec4 a = gdTile(q0), b = gdTile(q0 + ivec2(1, 0)), c = gdTile(q0 + ivec2(0, 1)), d = gdTile(q0 + ivec2(1, 1));
          ivec4 id = ivec4(vec4(a.r, b.r, c.r, d.r) * 255.0 + 0.5);
          vec4 w = vec4((1.0 - qf.x) * (1.0 - qf.y), qf.x * (1.0 - qf.y), (1.0 - qf.x) * qf.y, qf.x * qf.y);
          float creep = dot(vec4(a.b, b.b, c.b, d.b), w);
          vec4 isWet = vec4(equal(id, ivec4(${WATER})));
          float wet = dot(isWet, w), shut = dot(vec4(a.g, b.g, c.g, d.g), w);
          id = ivec4(mix(vec4(id), vec4(${SURFACE.mud}.0), isWet) + 0.5);
          if (id.y == id.x) { w.x += w.y; w.y = 0.0; }
          if (id.z == id.x) { w.x += w.z; w.z = 0.0; } else if (id.z == id.y) { w.y += w.z; w.z = 0.0; }
          if (id.w == id.x) { w.x += w.w; w.w = 0.0; } else if (id.w == id.y) { w.y += w.w; w.w = 0.0; } else if (id.w == id.z) { w.z += w.w; w.w = 0.0; }
          vec4 col = vec4(0.0), form = vec4(0.0); float sum = 0.0;
          gdLay(id.x, w.x, gdP, gdX, gdY, col, form, sum); gdLay(id.y, w.y, gdP, gdX, gdY, col, form, sum);
          gdLay(id.z, w.z, gdP, gdX, gdY, col, form, sum); gdLay(id.w, w.w, gdP, gdX, gdY, col, form, sum);
          col /= max(sum, 1e-4); form /= max(sum, 1e-4);
          // Bare earth and dead leaves come through in patches.
          float thick = n1.r * 0.5 + n2.b * 0.3 + n3.r * 0.2 - (1.0 - creep);
          float cover = smoothstep(-0.03, 0.16, thick + (0.5 - form.b) * 0.25);
          if (cover > 0.01) {
            vec4 oc = vec4(0.0), of = vec4(0.0); float os = 0.0;
            gdLay(n2.g > 0.52 ? ${SURFACE.mud} : ${SURFACE.leaves}, 1.0, gdP + 0.31, gdX, gdY, oc, of, os);
            col = mix(col, oc / os, cover); form = mix(form, of / os, cover);
          }
          vec3 land = col.rgb * (0.55 + 0.8 * mix(n1.g, n2.r, 0.45)) * (0.7 + 0.45 * form.b);
          // The moor is green: what grass there is pulls the scan's straw colour toward it.
          land = mix(land, vec3(0.5, 0.95, 0.4) * dot(land, vec3(0.4, 0.5, 0.1)) * 1.25, (1.0 - cover * 0.6) * creep * step(0.38, creep) * 0.85);
          vec2 slope = form.rg;
          gdRough = col.a;
          // Water: a dark sheet over its bed, a wet bank round it.
          float bank = smoothstep(0.15, 0.5, wet + (n3.g - 0.5) * 0.12), deep = smoothstep(0.5, 0.62, wet + (n3.g - 0.5) * 0.12 - form.b * 0.06);
          land *= 1.0 - 0.5 * bank; gdRough = mix(gdRough, 0.5, bank);
          if (deep > 0.0) {
            vec2 r1 = texture2D(sfNoise, gdP / 5.0 + vec2(gdTime * 0.012, gdTime * 0.02)).rg - texture2D(sfNoise, gdP / 4.1 - vec2(gdTime * 0.017, gdTime * 0.008)).gb;
            land = mix(land, mix(land * 0.5, vec3(0.008, 0.016, 0.02), smoothstep(0.58, 0.85, wet)), deep);
            slope = mix(slope, r1 * 0.16, deep); gdRough = mix(gdRough, 0.24, deep); gdWet = deep;
          }
          // Under the ground no sun ever warmed the stone: grey, and a little cold.
          land = mix(land, mix(vec3(dot(land, vec3(0.3, 0.55, 0.15))), land, 0.42) * vec3(0.8, 0.84, 0.88), gdUnder);
          gdShut = smoothstep(0.55, 0.95, shut); land *= 1.0 - 0.99 * gdShut;
          gdN = normalize(vec3(slope.x, 1.0, -slope.y));
          diffuseColor.rgb = land;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gdRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gdN, 0.0)).xyz);')
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.5)) * (1.0 - 0.8 * gdWet);\nreflectedLight.indirectSpecular *= mix(0.5, 0.1, gdWet) * (1.0 - gdShut); reflectedLight.directSpecular *= 1.0 - gdShut;');
    };
    this.mesh = new Mesh(new PlaneGeometry(90, 90).rotateX(-Math.PI / 2), mat);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** Follow the view's middle (metres), and read the tiles again when it has moved far enough. */
  follow(f: FrameIn, x: number, z: number): void {
    this.time.value = f.time % 1000; this.under.value = f.under ? 1 : 0;
    this.mesh.position.set(x, 0, z);
    const c = Math.floor(x / TILE_M), r = Math.floor(z / TILE_M), a = this.at;
    if (a && a.level === f.level && Math.abs(a.c - c) < 12 && Math.abs(a.r - r) < 12) return;
    this.at = { c, r, level: f.level };
    for (let j = r - N / 2; j < r + N / 2; j++) for (let i = c - N / 2; i < c + N / 2; i++) {
      const g = f.ground(i, j), k = ((((j % N) + N) % N) * N + (((i % N) + N) % N)) * 4;
      this.data[k] = MADE[g] ?? SURFACE.mud; this.data[k + 1] = SHUT.has(g) ? 255 : 0; this.data[k + 2] = (WILD[g] ?? 0.1) * 255; this.data[k + 3] = 255;
    }
    this.tex.needsUpdate = true;
  }
}
