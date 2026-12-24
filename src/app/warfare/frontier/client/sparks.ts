/**
 * sparks.ts — everything that flies, burns or flashes: one cloud of soft points and one set of light bars, so a fight
 * with thirty burning, freezing, exploding bodies is still two draws.
 */
import { AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, Points, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { haloOf } from './tools';

const MANY = 1400, BARS = 90;

export class Sparks {
  readonly points: Points;
  readonly bars: InstancedMesh;
  private readonly at = new Float32Array(MANY * 3);
  private readonly go = new Float32Array(MANY * 3);
  private readonly tint = new Float32Array(MANY * 4);
  private readonly size = new Float32Array(MANY);
  private readonly left = new Float32Array(MANY);
  private readonly whole = new Float32Array(MANY).fill(1);
  private readonly fall = new Float32Array(MANY);
  private readonly grown = new Float32Array(MANY);
  private next = 0;
  private bar = 0;
  private readonly barLeft = new Float32Array(BARS);
  private readonly barLife = new Float32Array(BARS).fill(1);
  private readonly barTint = Array.from({ length: BARS }, () => new Color());
  private readonly c = new Color();
  private readonly geo = new BufferGeometry();
  /** Screen pixels to a metre: the camera has no distance, so points must be told. */
  readonly scale = { value: 40 };

  constructor() {
    this.geo.setAttribute('position', new BufferAttribute(this.at, 3));
    this.geo.setAttribute('tint', new BufferAttribute(this.tint, 4));
    this.geo.setAttribute('size', new BufferAttribute(this.size, 1));
    this.points = new Points(this.geo, new ShaderMaterial({
      uniforms: { map: { value: null }, scale: this.scale }, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: 'attribute vec4 tint;attribute float size;uniform float scale;varying vec4 vT;void main(){vT=tint;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=tint.a>0.?size*scale:0.;}',
      fragmentShader: 'uniform sampler2D map;varying vec4 vT;void main(){gl_FragColor=vec4(vT.rgb*vT.a*texture2D(map,gl_PointCoord).a*1.4,1.);}',
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.bars = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }), BARS);
    this.bars.frustumCulled = false;
    this.bars.renderOrder = 5;
    for (let i = 0; i < BARS; i++) { this.bars.setMatrixAt(i, new Matrix4().makeScale(0, 0, 0)); this.bars.setColorAt(i, this.c); }
  }

  /** The soft round picture every point wears: painted by the workbench once it is open. */
  open(): void { (this.points.material as ShaderMaterial).uniforms['map'].value = haloOf(); }

  one(color: number, x: number, y: number, z: number, size: number, life: number, vx = 0, vy = 0, vz = 0, fall = 0, grow = 0): void {
    const i = this.next;
    this.next = (i + 1) % MANY;
    this.at.set([x, y, z], i * 3);
    this.go.set([vx, vy, vz], i * 3);
    this.c.set(color);
    this.tint.set([this.c.r, this.c.g, this.c.b, 1], i * 4);
    this.size[i] = size;
    this.left[i] = this.whole[i] = life;
    this.fall[i] = fall;
    this.grown[i] = grow;
  }

  burst(color: number, x: number, y: number, z: number, n: number, speed: number, size: number, life: number, fall = 6): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, up = Math.random(), v = speed * (0.4 + 0.6 * Math.random());
      this.one(color, x, y, z, size * (0.6 + 0.8 * Math.random()), life * (0.5 + 0.7 * Math.random()), Math.cos(a) * v * (1 - up * 0.6), up * v, Math.sin(a) * v * (1 - up * 0.6), fall);
    }
  }

  /** A flash of light between two points. */
  line(color: number, a: Vector3, b: Vector3, wide: number, life: number): void {
    const i = this.bar;
    this.bar = (i + 1) % BARS;
    const d = b.clone().sub(a), long = d.length() || 0.01;
    this.bars.setMatrixAt(i, new Matrix4().compose(a.clone().addScaledVector(d, 0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), d.divideScalar(long)), new Vector3(wide, wide, long)));
    this.bars.instanceMatrix.needsUpdate = true;
    this.barTint[i].set(color);
    this.barLeft[i] = this.barLife[i] = life;
  }

  tick(dt: number): void {
    const { at, go, tint, size, left } = this;
    for (let i = 0; i < MANY; i++) {
      if (left[i] <= 0) continue;
      left[i] -= dt;
      go[i * 3 + 1] -= this.fall[i] * dt;
      for (let k = 0; k < 3; k++) at[i * 3 + k] += go[i * 3 + k] * dt;
      if (at[i * 3 + 1] < 0.05 && this.fall[i] > 0) { at[i * 3 + 1] = 0.05; go[i * 3] *= 0.6; go[i * 3 + 1] = 0; go[i * 3 + 2] *= 0.6; }
      size[i] += this.grown[i] * dt;
      tint[i * 4 + 3] = Math.max(0, left[i] / this.whole[i]);
    }
    for (const k of ['position', 'tint', 'size']) this.geo.getAttribute(k).needsUpdate = true;
    for (let i = 0; i < BARS; i++) {
      this.barLeft[i] = Math.max(0, this.barLeft[i] - dt);
      this.bars.setColorAt(i, this.c.copy(this.barTint[i]).multiplyScalar(this.barLeft[i] / this.barLife[i]));
    }
    if (this.bars.instanceColor) this.bars.instanceColor.needsUpdate = true;
  }
}
