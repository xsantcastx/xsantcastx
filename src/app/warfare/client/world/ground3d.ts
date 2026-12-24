/**
 * ground3d.ts: Ashfall's ground as one mesh: scanned stone, mud, grass and ballast that run into each other.
 *
 * The usual terrain way (splatting with a height blend): a small map says what each tile is made of, noise bends the
 * borders between tiles, and where two surfaces meet the higher one wins, so mud fills the joints before it covers the
 * stones. Each district's own growth (leaves, soot, mud) creeps over the top the same way, and standing water lies in
 * what is lowest.
 */
import { DataTexture, LinearFilter, Mesh, MeshStandardMaterial, NearestFilter, PlaneGeometry } from 'three';
import { Tile, tileAt, type WarMap } from '../../sim/map';
import { DISTRICTS, districtIndex, districtMix } from './districts';
import { lit } from './lit';
import { SURFACE, SURFACE_GLSL, type Surfaces } from './surfaces';

/** Ash and burnt earth go on this far (tiles) past the city wall. */
const APRON = 40;

export interface Ground { mesh: Mesh; ash: { value: number }; rain: { value: number } }

export function buildGround(map: WarMap, sf: Surfaces): Ground {
  const n = map.size, what = new Uint8Array(n * n * 4), tone = new Uint8Array(n * n * 4), mix = new Float32Array(DISTRICTS.length);
  const kind = (x: number, y: number): number => {
    const d = DISTRICTS[districtIndex(x + 0.5, y + 0.5)], t = tileAt(map, x, y);
    if (t === Tile.Road) return SURFACE[d.road];
    if (t === Tile.Plaza) return map.battle ? SURFACE[d.walk] : SURFACE.flags; // the hive's ground is its own, not a swept square
    if (t === Tile.Rubble) return SURFACE[d.hole];
    if (t === Tile.Ground) return SURFACE[d.walk];
    if (t !== Tile.Wall) return SURFACE[d.room];
    // Under a wall: the open ground beside it, so its border falls inside the wall's foot.
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const o = tileAt(map, x + dx, y + dy);
      if (o !== Tile.Wall && o !== Tile.Floor) return o === Tile.Road ? SURFACE[d.road] : SURFACE[d.walk];
    }
    return SURFACE[d.walk];
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, d = DISTRICTS[districtIndex(x + 0.5, y + 0.5)], t = tileAt(map, x, y);
    what[i] = kind(x, y);
    what[i + 1] = SURFACE[d.over];
    const m = districtMix(x + 0.5, y + 0.5, mix);
    let r = 0, g = 0, b = 0, wet = 0, creep = 0;
    DISTRICTS.forEach((q, k) => { r += q.tint[0] * m[k]; g += q.tint[1] * m[k]; b += q.tint[2] * m[k]; wet += q.wet * m[k]; creep += q.creep * m[k]; });
    // The wild comes in from the pavements: streets stay clearer, rooms clearer still, a safe zone is swept.
    const open = t === Tile.Road ? 0.72 : t === Tile.Plaza ? 0.55 : t === Tile.Ground || t === Tile.Rubble ? 1.1 : 0.6;
    const room = t === Tile.Floor || t === Tile.Crate || t === Tile.Door || t === Tile.Window || t === Tile.Furniture;
    what[i + 2] = Math.min(255, creep * open * 255);
    what[i + 3] = room ? 0 : 255;
    tone[i] = r * 128; tone[i + 1] = g * 128; tone[i + 2] = b * 128; tone[i + 3] = Math.min(255, (room ? 0.25 : 1) * wet * 255);
  }
  const ids = new DataTexture(what, n, n), tones = new DataTexture(tone, n, n);
  ids.minFilter = ids.magFilter = NearestFilter;
  tones.minFilter = tones.magFilter = LinearFilter;
  ids.needsUpdate = tones.needsUpdate = true;

  const ash = { value: 0 }, rain = { value: 0 };
  const mat = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  lit(mat, 'ground', s => {
    Object.assign(s.uniforms, { sfColor: sf.color, sfForm: sf.form, sfNoise: sf.noise, gdWhat: { value: ids }, gdTone: { value: tones }, gdAsh: ash, gdRain: rain });
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        ${SURFACE_GLSL}
        uniform sampler2D gdWhat, gdTone; uniform float gdAsh, gdRain;
        vec3 gdN; float gdRough, gdWet, gdCloud;
        void gdLay(int id, float w, vec2 p, vec2 px, vec2 py, inout vec4 c, inout vec4 f, inout float sum) {
          if (w < ${sf.lite ? '0.08' : '0.004'}) return;
          float k = 1.0 / SF_SPAN[id];
          vec3 uv = vec3(p * k, float(id));
          vec4 form = textureGrad(sfForm, uv, px * k, py * k);
          w *= w * (0.12 + form.b);
          c += vec4(textureGrad(sfColor, uv, px * k, py * k).rgb, SF_ROUGH[id]) * w;
          f += vec4((form.rg * 2.0 - 1.0) * SF_RELIEF[id], form.b, 0.0) * w;
          sum += w;
        }`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 gdAt = wlWorld();
        vec2 gdP = gdAt.xz, gdX = dFdx(gdP), gdY = dFdy(gdP);
        vec4 n1 = texture2D(sfNoise, gdP / 23.0), n2 = texture2D(sfNoise, gdP / 9.0 + 0.37);
        // What each of the four nearest tiles is made of, the borders between them bent out of true.
        vec2 q = gdP - 0.5 + (vec2(n1.b, n1.a) - 0.5) * 0.7 + (n2.ba - 0.5) * 0.35;
        ivec2 q0 = ivec2(floor(q)), top = ivec2(int(wlK.z) - 1);
        vec2 qf = smoothstep(${sf.lite ? '0.36, 0.64' : '0.22, 0.78'}, fract(q));
        vec4 a = texelFetch(gdWhat, clamp(q0, ivec2(0), top), 0), b = texelFetch(gdWhat, clamp(q0 + ivec2(1, 0), ivec2(0), top), 0);
        vec4 c = texelFetch(gdWhat, clamp(q0 + ivec2(0, 1), ivec2(0), top), 0), d = texelFetch(gdWhat, clamp(q0 + ivec2(1, 1), ivec2(0), top), 0);
        ivec4 id = ivec4(vec4(a.r, b.r, c.r, d.r) * 255.0 + 0.5);
        vec4 w = vec4((1.0 - qf.x) * (1.0 - qf.y), qf.x * (1.0 - qf.y), (1.0 - qf.x) * qf.y, qf.x * qf.y);
        float out_ = dot(vec4(a.a, b.a, c.a, d.a), w), creep = dot(vec4(a.b, b.b, c.b, d.b), w);
        float apron = smoothstep(0.0, 1.5, max(max(-gdP.x, -gdP.y), max(gdP.x, gdP.y) - wlK.z));
        // The same surface twice is laid once.
        if (id.y == id.x) { w.x += w.y; w.y = 0.0; }
        if (id.z == id.x) { w.x += w.z; w.z = 0.0; } else if (id.z == id.y) { w.y += w.z; w.z = 0.0; }
        if (id.w == id.x) { w.x += w.w; w.w = 0.0; } else if (id.w == id.y) { w.y += w.w; w.w = 0.0; } else if (id.w == id.z) { w.z += w.w; w.w = 0.0; }
        vec4 col = vec4(0.0), form = vec4(0.0); float sum = 0.0;
        gdLay(id.x, w.x, gdP, gdX, gdY, col, form, sum);
        gdLay(id.y, w.y, gdP, gdX, gdY, col, form, sum);
        gdLay(id.z, w.z, gdP, gdX, gdY, col, form, sum);
        gdLay(id.w, w.w, gdP, gdX, gdY, col, form, sum);
        col /= max(sum, 1e-4); form /= max(sum, 1e-4);
        // What has crept over it: into the joints first, over the stones where it is thick.
        float thick = n1.r * 0.55 + n1.g * 0.3 + n2.b * 0.15 - (1.0 - max(creep, apron * 0.9));
        float cover = smoothstep(-0.02, 0.2, thick + (0.5 - form.b) * 0.22);
        if (cover > ${sf.lite ? '0.06' : '0.01'}) {
          int o = apron > 0.5 ? ${SURFACE.burnt} : int((qf.x < 0.5 ? a.g : b.g) * 255.0 + 0.5);
          vec4 oc = vec4(0.0), of = vec4(0.0); float os = 0.0;
          gdLay(o, 1.0, gdP + 0.31, gdX, gdY, oc, of, os);
          col = mix(col, oc / os, cover); form = mix(form, of / os, cover);
        }
        // Broad light and dark, so no two streets are the same grey.
        vec4 tone = texture2D(gdTone, gdP / wlK.z);
        vec3 stone = col.rgb * (0.62 + 0.76 * mix(n1.g, n2.r, 0.4)) * tone.rgb * 2.0;
        stone *= 0.72 + 0.4 * form.b;
        // Water stands where the ground is low.
        float wetness = tone.a, deep = max(wetness, gdRain * out_);
        float pool = smoothstep(0.0, 0.16, (n1.g * 0.5 + n2.g * 0.5) - (0.78 - 0.3 * deep) - form.b * 0.12) * out_ * step(0.02, deep) * (1.0 - apron);
        float damp = clamp(deep * 0.45 * out_ + pool, 0.0, 1.0);
        stone *= (1.0 - 0.5 * damp) * (1.0 - 0.35 * pool);
        gdWet = pool; gdCloud = n2.a;
        gdRough = mix(mix(col.a, col.a * 0.62, damp), 0.24, pool);
        // Ash lies in drifts, and the stone still shows through.
        float drift = gdAsh * out_ * smoothstep(0.1, 0.7, n2.r * 0.6 + n1.b * 0.4 + 0.15);
        stone = mix(stone, vec3(0.16, 0.157, 0.155) + stone * 0.4, drift * 0.8);
        vec2 slope = form.rg * (1.0 - pool) * (1.0 - 0.5 * drift);
        gdN = normalize(vec3(slope.x, 1.0, -slope.y));
        diffuseColor.rgb = stone * (1.0 - 0.55 * apron);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gdRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gdN, 0.0)).xyz);')
      // A lamp in a puddle glints; it does not burn a hole in the street.
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.45));')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += wlSky * (gdWet * (0.2 + 0.45 * gdCloud) + 0.1 * (1.0 - gdRough));');
  });
  const mesh = new Mesh(new PlaneGeometry(n + APRON * 2, n + APRON * 2).rotateX(-Math.PI / 2), mat);
  mesh.position.set(n / 2, 0, n / 2);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1; // after everything that stands on it, so what they cover is never painted
  return { mesh, ash, rain };
}
