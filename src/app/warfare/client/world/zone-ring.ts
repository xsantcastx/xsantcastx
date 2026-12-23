/**
 * zone-ring.ts: the circle on the ground that marks a safe zone or a point to hold. It is paint on stone, worn off
 * where feet go and broken over the joints, not a line drawn over the picture. The colour is the caller's to change.
 */
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicMaterial } from 'three';

/** `inlay`: brass strips and studs let into the paving (safe zones); `paint`: a stencilled line with a hatched inner edge. */
export type RingLook = 'inlay' | 'paint';

export function zoneRing(radius: number, look: RingLook, color: number): Mesh<BufferGeometry, MeshBasicMaterial> {
  const wide = look === 'inlay' ? 0.34 : 0.62, n = Math.round(radius * 14);
  const pos = new Float32Array((n + 1) * 6), uv = new Float32Array((n + 1) * 4), idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.set([c * radius, 0, s * radius, c * (radius - wide), 0, s * (radius - wide)], i * 6);
    uv.set([a * radius, 0, a * radius, 1], i * 4);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mat = new MeshBasicMaterial({ color: new Color(color), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  mat.defines = { USE_UV: '' };
  const shape = look === 'inlay'
    ? `float line = step(0.12, r) * step(r, 0.3) + step(0.86, r) * step(r, 0.95);
       vec2 stud = vec2((fract(s / 0.8) - 0.5) * 0.8, (r - 0.58) * ${wide.toFixed(2)});
       line = max(line, max(smoothstep(0.075, 0.06, abs(stud.x) + abs(stud.y)), smoothstep(0.02, 0.012, abs(abs(stud.x) - 0.24)) * step(0.45, r) * step(r, 0.72)));
       float wear = 0.45 + 0.55 * smoothstep(0.25, 0.5, blot);`
    : `float line = step(r, 0.16);
       float hatch = smoothstep(0.3, 0.36, abs(fract((s + r * ${wide.toFixed(2)}) / 0.34) - 0.5) * 1.6 - r * 0.25) * step(0.24, r) * (1.0 - r) * 0.7;
       line = max(line, hatch);
       float wear = smoothstep(0.3, 0.52, blot * 0.75 + grit * 0.3);`;
  mat.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        float zh(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
        float zn(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(zh(i), zh(i + vec2(1, 0)), f.x), mix(zh(i + vec2(0, 1)), zh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `
        float s = vUv.x, r = vUv.y;
        float blot = zn(vec2(s * 1.7, r * 2.0)) * 0.6 + zn(vec2(s * 5.0, r * 5.0 + 9.0)) * 0.4, grit = zn(vec2(s * 22.0, r * 12.0));
        ${shape}
        diffuseColor.a *= line * wear * (0.72 + 0.28 * grit);`);
  };
  mat.customProgramCacheKey = () => 'zone-ring:' + look;
  return new Mesh(geo, mat);
}
