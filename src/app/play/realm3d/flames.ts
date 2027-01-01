/** flames.ts: fires as shader cards: tongues of noise that rise, white at the heart and red at the tips, and a few embers. */
import { AdditiveBlending, DoubleSide, type Group, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from 'three';

const MAX = 24;
export class Flames {
  private readonly mesh: InstancedMesh;
  private readonly time = { value: 0 };
  /** Faces the lens: it never turns. */
  private readonly face = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 4);
  constructor(stage: Group) {
    const mat = new ShaderMaterial({
      uniforms: { time: this.time }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      vertexShader: 'varying vec2 vUv; varying float vId; void main() { vUv = uv; vId = instanceMatrix[3].x * 3.7 + instanceMatrix[3].z * 5.1; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float time; varying vec2 vUv; varying float vId;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p) { return n(p) * 0.55 + n(p * 2.1 + 3.0) * 0.28 + n(p * 4.3 + 7.0) * 0.17; }
        void main() {
          vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
          float t = time * 1.5 + vId;
          float warp = (fbm(vec2(p.x * 2.2 + vId, p.y * 2.6 - t * 1.7)) - 0.5) * 1.1 * p.y;
          float x = p.x + warp;
          float body = 1.0 - abs(x) / (0.62 * pow(max(1.0 - p.y, 0.0), 0.75) + 0.02);
          float k = body + (fbm(vec2(x * 3.4, p.y * 3.0 - t * 2.3)) - 0.52) * 2.2 * (0.25 + p.y);
          k = clamp(k, 0.0, 1.0) * smoothstep(0.0, 0.1, p.y) * smoothstep(1.0, 0.7, p.y);
          vec3 c = mix(vec3(0.9, 0.09, 0.01), vec3(1.0, 0.42, 0.05), smoothstep(0.08, 0.5, k));
          c = mix(c, vec3(1.0, 0.85, 0.45), smoothstep(0.5, 1.0, k));
          gl_FragColor = vec4(c * smoothstep(0.02, 0.35, k) * 3.2, 1.0);
        }`,
    });
    this.mesh = new InstancedMesh(new PlaneGeometry(1, 1.5).translate(0, 0.72, 0), mat, MAX);
    this.mesh.frustumCulled = false;
    stage.add(this.mesh);
  }
  show(at: readonly { x: number; y: number; z: number; flame: number }[], time: number): void {
    this.time.value = time % 500;
    const n = Math.min(MAX, at.length);
    for (let i = 0; i < n; i++) { const a = at[i]; this.mesh.setMatrixAt(i, new Matrix4().compose(new Vector3(a.x, a.y - 0.4 * a.flame, a.z), this.face, new Vector3(a.flame, a.flame, a.flame))); }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
