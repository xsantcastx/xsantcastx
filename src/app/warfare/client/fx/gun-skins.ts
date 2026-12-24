/**
 * gun-skins.ts — how a rare gun shows it: paint that moves and glows, a light it trails through the street, sparks
 * off the barrel, and its own colours in every shot. Plain skins (common, uncommon) are paint and nothing more, so a
 * glow always means something. Looks only: the shape, size and timing of a shot stay the ordinary gun's (Riot's rule for
 * VALORANT's skins), only its colours and the sparks around it change.
 *
 * The colours are in client/gun-style.ts. The paint is worked out inside the gun's own material, so a glowing gun costs no light and no extra draw; what flies
 * off it comes from the pool every other effect uses (fx/particles.ts).
 */
import { Color, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { type Skin, skinDef } from '../../sim/skins';
import { gunStyle } from '../gun-style';

/** How far a skin is brightened over the gun's dark steel texture. */
const PAINT_LIFT = 3.2;
const clock = { value: 0 };

/** Turn this material (a gun's own copy) into the skin. Call it after every other change to the material's shader. */
export function paintGunMaterial(mat: MeshStandardMaterial, skin: Skin): void {
  const style = gunStyle(skin.id);
  mat.color.set(skin.color).multiplyScalar(PAINT_LIFT * (style ? 0.45 : 1)); // dark under a strong glow
  mat.metalness = Math.min(mat.metalness, 0.35);
  if (!style) return;
  const before = mat.onBeforeCompile.bind(mat), had = mat.customProgramCacheKey();
  mat.onBeforeCompile = (s, r) => {
    before(s, r);
    Object.assign(s.uniforms, { gsTime: clock, gsPattern: { value: style.pattern }, gsPower: { value: style.power }, gsGlow: { value: new Color(style.glow) }, gsHot: { value: new Color(style.hot) } });
    // The gun's own space at its size in the scene (its vertices are packed, so their scale lives in the matrix). z runs down the barrel.
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 gsAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ngsAt = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + PARS).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gsPaint(gsAt, 1.0 - abs(normalize(vNormal).z));');
  };
  mat.customProgramCacheKey = () => `gun-skin:${had}`;
  mat.needsUpdate = true;
}

const PARS = `
varying vec3 gsAt;
uniform float gsTime, gsPower; uniform int gsPattern; uniform vec3 gsGlow, gsHot;
float gsHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float gsNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 o = vec2(0.0, 1.0);
  return mix(mix(mix(gsHash(i), gsHash(i + o.yxx), f.x), mix(gsHash(i + o.xyx), gsHash(i + o.yyx), f.x), f.y),
             mix(mix(gsHash(i + o.xxy), gsHash(i + o.yxy), f.x), mix(gsHash(i + o.xyy), gsHash(i + o.yyy), f.x), f.y), f.z);
}
// Thin bright lines where the noise turns over.
float gsLine(vec3 p, float thin) { return pow(1.0 - abs(gsNoise(p) * 2.0 - 1.0), thin); }
vec3 gsPaint(vec3 p, float edge) {
  float t = gsTime, body, hot;
  // A band of light runs from the grip to the muzzle: it is what still reads when the gun is ten pixels long.
  float sweep = pow(0.5 + 0.5 * sin(p.z * 7.0 - t * 2.6), 6.0);
  if (gsPattern == 0) { hot = gsLine(p * 26.0, 9.0) * (0.5 + 0.5 * sin(t * 1.6 + p.z * 9.0)); body = 0.1 + 0.4 * hot; }
  else if (gsPattern == 1) {
    // Short strokes cut in rows, lit one after another.
    vec3 c = vec3(floor(p.z * 34.0), floor(p.y * 34.0), 3.0), q = vec3(fract(p.z * 34.0), fract(p.y * 34.0), 0.0);
    float a = gsHash(c), cut = step(0.45, a) * smoothstep(0.16, 0.05, abs(mix(q.x, mix(q.y, abs(q.x - q.y) + 0.2, step(0.85, a)), step(0.65, a)) - 0.5)) * step(0.12, q.x) * step(0.12, q.y);
    hot = cut * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(t * 1.8 - p.z * 8.0 + a * 2.0), 2.0)); body = 0.12 + 0.3 * hot;
  }
  else if (gsPattern == 2) {
    float cloud = gsNoise(p * 9.0 + vec3(0.0, t * 0.15, -t * 0.5)) * 0.65 + gsNoise(p * 21.0 - vec3(t * 0.2, 0.0, t * 0.3)) * 0.35;
    vec3 c = p * 60.0; float a = gsHash(floor(c));
    float star = step(0.9, a) * smoothstep(0.5, 0.1, length(fract(c) - 0.5)) * pow(0.5 + 0.5 * sin(t * (2.0 + a * 3.0) + a * 90.0), 4.0);
    body = 0.16 + 0.95 * smoothstep(0.35, 0.8, cloud); hot = star * 1.6 + 0.35 * smoothstep(0.62, 0.85, cloud);
  }
  else if (gsPattern == 3) {
    vec3 q = p + 0.05 * gsNoise(p * 12.0 + t * 0.3);
    float a = gsLine(q * 15.0 - vec3(0.0, 0.0, t * 0.55), 5.0), b = gsLine(q * 34.0 + vec3(0.0, t * 0.3, 0.0), 7.0);
    body = 0.1 + a + 0.45 * b; hot = pow(a, 3.0);
  }
  else {
    // Two beats, then rest.
    float h = fract(t * 0.85), beat = exp(-h * 9.0) + 0.7 * exp(-abs(h - 0.24) * 14.0);
    float v = gsLine(p * 17.0, 8.0) + 0.6 * gsLine(p * 38.0, 10.0);
    body = 0.14 + v * (0.6 + beat) + 0.2 * beat; hot = pow(v, 2.0) * beat * 0.8;
  }
  return (gsGlow * (body + sweep * 0.7 + edge * edge * 0.6) + gsHot * hot) * gsPower;
}`;

const own = new WeakMap<MeshStandardMaterial, Map<string, MeshStandardMaterial>>();
/**
 * Dress any loose gun model (one that WarModels does not hold in a hand: a gun screen's) in a skin; 'factory' or
 * undefined puts its own steel back. Then call `gunSkinTime` once a frame so the paint moves.
 */
export function skinGunModel(gun: Object3D, skinId: string | undefined): void {
  const skin = skinId === 'factory' ? undefined : skinDef(skinId);
  gun.traverse(o => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const steel = (m.userData['steel'] ??= m.material) as MeshStandardMaterial;
    if (!skin) { m.material = steel; return; }
    let painted = own.get(steel);
    if (!painted) own.set(steel, painted = new Map());
    let mat = painted.get(skin.id);
    if (!mat) { painted.set(skin.id, mat = steel.clone()); paintGunMaterial(mat, skin); }
    m.material = mat;
  });
}

/** Once a frame, in seconds. Wrapped so the shader's numbers stay small on phones. */
export function gunSkinTime(t: number): void { clock.value = t % 600; }
