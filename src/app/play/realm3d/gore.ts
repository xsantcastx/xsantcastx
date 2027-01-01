/** gore.ts: blood. A splash where a blow lands, a pool that spreads under the fallen; wet, dark, and gone in a minute. */
import { Color, DynamicDrawUsage, type Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';

const MOST = 90, LASTS = 60, UP = new Vector3(0, 1, 0);
interface Stain { x: number; z: number; size: number; grow: number; born: number; turn: number; seed: number }
export class Gore {
  private readonly mesh: InstancedMesh;
  /** Each stain's own seed, and how much of it is left. */
  private readonly of: InstancedBufferAttribute;
  private stains: Stain[] = [];
  private readonly m = new Matrix4();
  private n = 0;
  constructor(stage: Group) {
    const mat = new MeshStandardMaterial({ color: new Color(0.085, 0.004, 0.003), roughness: 0.42, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0.25 });
    mat.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 stain; varying vec2 vStain; varying vec2 vOn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStain = stain; vOn = uv * 2.0 - 1.0;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          varying vec2 vStain; varying vec2 vOn;
          float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + vStain.x * 17.0) * 43758.5453); }
          float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + 1.0), f.x), f.y); }`)
        .replace('#include <map_fragment>', `
          float gR = length(vOn), gA = atan(vOn.y, vOn.x), gN = gNoise(vOn * 3.0) * 0.6 + gNoise(vOn * 9.0) * 0.4;
          float gPool = 1.0 - smoothstep(0.0, 0.05, gR - 0.3 - 0.32 * gN), gSpots = step(0.77, gNoise(vOn * 11.0 + 5.0)) * (1.0 - smoothstep(0.7, 1.0, gR));
          diffuseColor.a = max(gPool, gSpots) * vStain.y * 0.92;
          if (diffuseColor.a < 0.02) discard;
          diffuseColor.rgb *= 0.6 + 0.9 * gN;`)
        // Wet, but never pale: a glint on the red, not a sheen over it.
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.07; reflectedLight.indirectSpecular *= 0.2;');
    };
    this.mesh = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, MOST);
    this.of = new InstancedBufferAttribute(new Float32Array(MOST * 2), 2);
    this.mesh.geometry.setAttribute('stain', this.of);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 1;
    stage.add(this.mesh);
  }
  spill(x: number, z: number, size: number, time: number, grow = 0): void {
    const k = ++this.n;
    this.stains.push({ x, z, size, grow, born: time, turn: k * 2.4, seed: (k * 0.618) % 1 });
    if (this.stains.length > MOST) this.stains.shift();
  }
  show(time: number): void {
    this.stains = this.stains.filter(s => time - s.born < LASTS && time >= s.born - 1);
    this.stains.forEach((s, i) => {
      const age = time - s.born, k = s.size * (s.grow ? 0.5 + 0.5 * Math.min(1, age / s.grow) : 1);
      this.mesh.setMatrixAt(i, this.m.compose(new Vector3(s.x, 0.012 + i * 0.0002, s.z), new Quaternion().setFromAxisAngle(UP, s.turn), new Vector3(k, 1, k)));
      this.of.setXY(i, s.seed, Math.min(1, (LASTS - age) / 12));
    });
    this.mesh.count = this.stains.length;
    this.mesh.instanceMatrix.needsUpdate = true; this.of.needsUpdate = true;
  }
}
