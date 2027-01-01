/**
 * magic.ts: what spells do to the dark. Every bolt, burst and blessing the engine is playing glows here, throws sparks,
 * and lights the ground, the walls and whoever stands by it. The engine still decides what happens and when.
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, type Group, PointLight, Points, ShaderMaterial } from 'three';
import { type GlowIn, U } from './frame';

const SPARKS = 700, LAMPS = 3;
export class Magic {
  private readonly pos = new Float32Array(SPARKS * 3);
  private readonly col = new Float32Array(SPARKS * 4);
  private readonly vel = new Float32Array(SPARKS * 3);
  private readonly life = new Float32Array(SPARKS * 2);
  private readonly geo = new BufferGeometry();
  private readonly mat: ShaderMaterial;
  private readonly lamps: PointLight[] = [];
  private next = 0;
  private readonly c = new Color();
  constructor(stage: Group) {
    this.geo.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    this.geo.setAttribute('glow', new BufferAttribute(this.col, 4).setUsage(DynamicDrawUsage));
    this.mat = new ShaderMaterial({
      uniforms: { px: { value: 30 } }, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: 'attribute vec4 glow; varying vec3 vC; uniform float px; void main() { vC = glow.rgb; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = glow.a * px; }',
      fragmentShader: 'varying vec3 vC; void main() { float r = length(gl_PointCoord * 2.0 - 1.0), k = max(0.0, 1.0 - r); gl_FragColor = vec4(vC * (k * k * 0.5 + pow(k, 8.0) * 3.0), 1.0); }',
    });
    const p = new Points(this.geo, this.mat);
    p.frustumCulled = false; p.renderOrder = 5;
    stage.add(p);
    for (let i = 0; i < LAMPS; i++) { const l = new PointLight(0xffffff, 0, 9, 1.6); this.lamps.push(l); stage.add(l); }
  }
  private spark(x: number, y: number, z: number, v: number, size: number, life: number, c: Color, k: number): void {
    const i = this.next = (this.next + 1) % SPARKS, a = Math.random() * 6.283, b = Math.random();
    this.pos.set([x, y, z], i * 3); this.vel.set([Math.cos(a) * v * b, (0.3 + Math.random()) * v * 0.9, Math.sin(a) * v * b], i * 3);
    this.life.set([life * (0.6 + 0.8 * Math.random()), life], i * 2); this.col.set([c.r * k, c.g * k, c.b * k, size], i * 4);
  }
  /** `px`: backing px to a metre. */
  show(glows: readonly GlowIn[], dt: number, px: number, room: number): void {
    (this.mat.uniforms['px'] as { value: number }).value = px;
    for (let i = 0; i < SPARKS; i++) {
      if (this.life[i * 2] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      this.life[i * 2] -= dt;
      for (let j = 0; j < 3; j++) this.pos[i * 3 + j] += this.vel[i * 3 + j] * dt;
      this.vel[i * 3 + 1] -= 3.2 * dt;
      const f = Math.pow(0.04, dt / this.life[i * 2 + 1]);
      for (let j = 0; j < 4; j++) this.col[i * 4 + j] *= j === 3 ? Math.sqrt(f) : f;
    }
    for (const g of glows) {
      this.c.set(g.color);
      const x = g.x * U, z = g.y * U;
      this.spark(x, g.up, z, 0, g.size, 0.05, this.c, 1.3 * g.k);
      for (let n = g.sparks * dt * 60; n > Math.random(); n--) this.spark(x + (Math.random() - 0.5) * g.size * 0.4, g.up + (Math.random() - 0.5) * 0.2, z + (Math.random() - 0.5) * g.size * 0.4, 1.9, 0.16 + Math.random() * 0.16, 0.45, this.c, 1.6 * g.k);
    }
    for (const a of ['position', 'glow']) this.geo.attributes[a].needsUpdate = true;
    const bright = [...glows].sort((a, b) => b.k * b.size - a.k * a.size);
    this.lamps.forEach((l, i) => { const g = bright[i]; l.intensity = g ? 15 * g.k * Math.sqrt(g.size) * room : 0; if (g) { l.color.set(g.color); l.position.set(g.x * U, g.up + 1.5, g.y * U); } });
  }
}
