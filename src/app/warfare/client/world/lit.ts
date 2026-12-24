/**
 * lit.ts: hangs the baked light map (light-map.ts) on any standard material: `lit(material)` and it is lit by every
 * lamp and fire in the city for two texture samples. The light arrives as one more real light, with the direction it
 * mostly comes from, so roughness and normal maps answer it.
 */
import { Matrix4, type MeshStandardMaterial, Vector3, Vector4, type WebGLProgramParametersWithUniforms } from 'three';
import type { LightMap } from './light-map';

type Shader = WebGLProgramParametersWithUniforms;
type Patch = (s: Shader) => void;

/** Shared by every lit material; WorldArt writes them once a frame. */
export const LIGHT = {
  wlColor: { value: null as LightMap['color'] | null },
  wlDir: { value: null as LightMap['dir'] | null },
  /** Camera to world. */
  wlCam: { value: new Matrix4() },
  /** Fire's flicker, how bright the lamps are, map size in tiles, seconds. */
  wlK: { value: new Vector4(1, 1, 100, 0) },
  /** Sky seen in wet stone. */
  wlSky: { value: new Vector3() },
};

const PARS = /* glsl */ `
  uniform sampler2D wlColor, wlDir; uniform mat4 wlCam; uniform vec4 wlK; uniform vec3 wlSky;
  vec3 wlWorld() { return (wlCam * vec4(-vViewPosition, 1.0)).xyz; }`;
const LIGHTS = /* glsl */ `
  {
    vec3 wlAt = wlWorld(), wlN = (wlCam * vec4(geometryNormal, 0.0)).xyz;
    // A wall reads the light in front of its face, not inside itself.
    vec2 wlUv = (wlAt.xz + wlN.xz * 0.3) / wlK.z;
    vec4 wlC = texture2D(wlColor, wlUv), wlD = texture2D(wlDir, wlUv);
    vec3 wlTo = wlD.xyz * 2.0 - 1.0;
    float wlEven = clamp(length(wlTo), 0.0, 1.0);
    IncidentLight wlLight;
    wlLight.visible = true;
    wlLight.color = wlC.rgb * mix(wlK.x, wlK.y, wlC.a) * (1.0 - 0.75 * smoothstep(1.8, 4.5, wlAt.y));
    // Lit from all round, it comes from above.
    wlLight.direction = normalize((viewMatrix * vec4(wlTo + vec3(0.0, 0.25 + 0.6 * (1.0 - wlEven), 0.0), 0.0)).xyz);
    RE_Direct(wlLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    // Some of it has bounced: nothing beside a fire is black on its far side.
    reflectedLight.indirectDiffuse += wlLight.color * material.diffuseColor * 0.1;
    float wlAo = 1.0 - wlD.a * 0.62 * (1.0 - smoothstep(0.0, 1.1, wlAt.y));
    reflectedLight.indirectDiffuse *= wlAo;
    reflectedLight.directDiffuse *= mix(1.0, wlAo, 0.55);
  }
  #include <lights_fragment_end>`;

/** Fragment shader: a torch held against a wall lights it; it does not burn it white. */
export const CAP = 'reflectedLight.directDiffuse = min(reflectedLight.directDiffuse, material.diffuseColor * 2.4); reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.5));';

const done = new WeakSet<MeshStandardMaterial>();

/** `extra` may change the shader further; give each different one its own `key`. */
export function lit(mat: MeshStandardMaterial, key = '', extra?: Patch): void {
  if (done.has(mat) || !mat.isMeshStandardMaterial) return;
  done.add(mat);
  const before = mat.onBeforeCompile.bind(mat), had = mat.customProgramCacheKey();
  mat.onBeforeCompile = (s, r) => {
    before(s, r);
    Object.assign(s.uniforms, LIGHT);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + PARS).replace('#include <lights_fragment_end>', LIGHTS);
    extra?.(s);
  };
  mat.customProgramCacheKey = () => `lit:${key}:${had}`;
  mat.needsUpdate = true;
}
