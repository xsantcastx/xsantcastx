/**
 * grade.ts: the last pass over the picture: tone mapping (ACES, the film curve three.js uses), then the grade that
 * gives each district its cast: what the dark leans to, what the light leans to, how much colour is kept, and a darker
 * edge. Takes the place of three.js's OutputPass, for the cost of the same one full-screen draw.
 */
import { Vector3 } from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { DISTRICTS } from './districts';

export class GradePass extends ShaderPass {
  constructor() {
    super({
      name: 'WarfareGrade',
      uniforms: {
        tDiffuse: { value: null }, exposure: { value: 1 }, dark: { value: new Vector3(1, 1, 1) }, bright: { value: new Vector3(1, 1, 1) },
        sat: { value: 1 }, edge: { value: 0.5 }, time: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float exposure, sat, edge, time; uniform vec3 dark, bright;
        varying vec2 vUv;
        vec3 fit(vec3 v) { return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); }
        vec3 aces(vec3 c) {
          const mat3 i = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
          const mat3 o = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
          return clamp(o * fit(i * (c * exposure / 0.6)), 0.0, 1.0);
        }
        float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
        void main() {
          vec3 c = aces(texture2D(tDiffuse, vUv).rgb);
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, sat);
          c *= mix(dark, bright, smoothstep(0.02, 0.45, l));
          // A gentle S: deep darks, clear lights.
          c = mix(c, c * c * (3.0 - 2.0 * c), 0.28);
          vec2 d = vUv - 0.5;
          c *= 1.0 - edge * smoothstep(0.18, 0.62, dot(d, d) * 1.6);
          c = sRGBTransferOETF(vec4(max(c, 0.0), 1.0)).rgb;
          gl_FragColor = vec4(c + (grain(gl_FragCoord.xy) - 0.5) * 0.018, 1.0);
        }`,
    });
  }

  /** `mix`: how much each district counts here (districtMix). By day the cast is half as strong. */
  set(mix: Float32Array, exposure: number, day: number, time: number): void {
    const u = this.uniforms as Record<string, { value: unknown }>, dark = u['dark'].value as Vector3, bright = u['bright'].value as Vector3;
    dark.set(0, 0, 0); bright.set(0, 0, 0);
    let sat = 0;
    DISTRICTS.forEach((d, i) => { dark.x += d.dark[0] * mix[i]; dark.y += d.dark[1] * mix[i]; dark.z += d.dark[2] * mix[i]; bright.x += d.bright[0] * mix[i]; bright.y += d.bright[1] * mix[i]; bright.z += d.bright[2] * mix[i]; sat += d.sat * mix[i]; });
    const k = 1 - 0.4 * day;
    for (const v of [dark, bright]) v.set(1 + (v.x - 1) * k, 1 + (v.y - 1) * k, 1 + (v.z - 1) * k);
    u['sat'].value = sat;
    u['edge'].value = 0.32 + 0.18 * day;
    u['exposure'].value = exposure;
    u['time'].value = time % 7;
  }
}
