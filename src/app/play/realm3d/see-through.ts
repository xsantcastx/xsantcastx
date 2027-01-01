/** see-through.ts: a tree or a house between the Keeper and the lens thins out round them, in an even weave. */
import { type MeshStandardMaterial, Vector3 } from 'three';

/** Where the Keeper stands (metres). */
export const SEEN = { value: new Vector3() };
export function seeThrough(mat: MeshStandardMaterial, name: string): void {
  const was = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    was.call(mat, s, r);
    s.uniforms['seen'] = SEEN;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 seen;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        vec3 off = -vViewPosition - (viewMatrix * vec4(seen, 1.0)).xyz;
        float hide = (1.0 - smoothstep(1.3, 3.2, length(off.xy * vec2(1.0, 0.85)))) * smoothstep(0.4, 1.6, off.z);
        if (hide * 0.92 > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`);
  };
  mat.customProgramCacheKey = () => `see-through:${name}:${mat.alphaTest}`;
}
