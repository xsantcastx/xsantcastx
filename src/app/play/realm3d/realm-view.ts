/**
 * realm-view.ts: Eclipse Realms in real 3D (owner, 2027-01-01: "like this", Diablo II: Resurrected). Three.js draws the
 * same world td-engine.ts runs, from exactly its isometric angle (2:1, so 30° up), on a canvas under the engine's own
 * names, bars and effects: a tap, a quest and a fight land where they always did.
 *
 * The light is the look. A cold moon from behind rims everything; the Keeper carries a warm pool of light into the dark,
 * and fires make the others. Past them it goes nearly black.
 */
import {
  AmbientLight, Color, DirectionalLight, Group, HalfFloatType, HemisphereLight, Mesh, MeshBasicMaterial, OrthographicCamera, PCFShadowMap, PMREMGenerator, PointLight, Scene, SphereGeometry, Vector2, type Vector3,
  WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GradePass } from '../../warfare/client/world/grade';
import { loadSurfaces } from '../../warfare/client/world/surfaces';
import { setEdgeLight } from '../../warfare/client/fx/figure-light';
import { type FrameIn, U } from './frame';
import { Flames } from './flames';
import { Gore } from './gore';
import { Magic } from './magic';
import { GroundSheet } from './ground';
import { People } from './people';
import { GLOW } from './mason';
import { Walls } from './walls';
import { Growth, Props, WIND } from './scatter';
import { SEEN } from './see-through';

const C30 = Math.cos(Math.PI / 6), R2 = Math.SQRT2;
/** Iso px to metres across the lens. */
const M = U / R2;
/** Fires lit at once. */
const FIRES = 7;
/** What burns, by the engine's sprite key: how high (m), how strong, how big the flame (0: a lamp behind glass). */
const BURNS: readonly [RegExp, number, number, number][] = [[/^hearth/, 0.55, 60, 1], [/^torch-post|^brazier-1/, 1.6, 34, 0.55], [/^lamp|^lantern-post|^root-lamp|^great-lantern/, 1.9, 22, 0], [/^forge/, 0.9, 40, 0.7], [/^blessing-shrine/, 2, 14, 0], [/^house/, 1.9, 16, 0], [/^stall/, 2.3, 12, 0]];

export class RealmView {
  readonly canvas = document.createElement('canvas');
  private readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly lens = new OrthographicCamera(-1, 1, 1, -1, 1, 140);
  private readonly moon = new DirectionalLight(0x9db8e6, 1);
  private readonly back = new DirectionalLight(0x6f93d8, 1);
  private readonly sky = new HemisphereLight(0x7d8890, 0x1c1812, 1);
  private readonly fill = new AmbientLight(0x8090b0, 0.1);
  private readonly own = new PointLight(0xffd6ab, 40, 19, 1.35);
  private readonly fires: PointLight[] = [];
  private readonly flames: Flames;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade = new GradePass();
  private land: GroundSheet | null = null;
  private readonly props: Props;
  private readonly walls: Walls;
  private readonly growth: Growth;
  private readonly people: People;
  private readonly gore: Gore;
  private readonly magic: Magic;
  /** Everything has arrived: the engine keeps the old picture until then. */
  ready = false;

  /** Given up: even the lightest picture comes too slowly here. */
  tooSlow = false;
  /** How much is left out (0 nothing … 3), the times (ms) of the frames since the last look at them, and when the last was drawn. */
  private ease = 0;
  private readonly spans: number[] = [];
  private drawn = 0;
  private w = 0;
  private h = 0;

  /** `best`: never trade the picture for speed (photographs). */
  constructor(private readonly best = false) {
    const gl = this.gl = new WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = PCFShadowMap;
    Object.assign(this.canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none' });
    this.canvas.setAttribute('aria-hidden', 'true');
    const stage = new Group();
    this.scene.background = new Color(0x020304);
    this.scene.add(stage, this.sky, this.fill, this.moon, this.moon.target, this.back, this.back.target, this.own);
    for (let i = 0; i < FIRES; i++) { const p = new PointLight(0xff8a3c, 0, 13, 1.6); this.fires.push(p); this.scene.add(p); }
    const s = this.moon.shadow;
    this.moon.castShadow = true;
    s.mapSize.set(2048, 2048); s.bias = -0.0006; s.normalBias = 0.03; s.radius = 2.5;
    this.own.castShadow = true;
    this.own.shadow.mapSize.set(512, 512); this.own.shadow.bias = -0.004; this.own.shadow.normalBias = 0.05; this.own.shadow.radius = 4;
    this.reflections();
    this.flames = new Flames(stage);
    this.props = new Props(stage);
    this.growth = new Growth(stage);
    this.walls = new Walls(stage);
    this.gore = new Gore(stage);
    this.magic = new Magic(stage);
    this.people = new People(stage, this.gore);
    const target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(gl, target);
    this.composer.addPass(new RenderPass(this.scene, this.lens));
    this.composer.addPass(this.bloom = new UnrealBloomPass(new Vector2(4, 4), 0.35, 0.6, 1.1));
    this.composer.addPass(this.grade);
    void Promise.all([loadSurfaces(false).then(sf => { this.land = new GroundSheet(sf); stage.add(this.land.mesh); }), this.people.ready]).then(() => { this.ready = true; if (navigator.webdriver) (window as unknown as Record<string, unknown>)['__realReady'] = true; });
  }

  /** What metal sees: a dark room with a cold window behind and a fire in front. */
  private reflections(): void {
    const room = new Scene(), lamp = (x: number, y: number, z: number, r: number, c: number, k: number) => { const m = new Mesh(new SphereGeometry(r, 12, 8), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(k) })); m.position.set(x, y, z); room.add(m); };
    room.background = new Color(0x07090d);
    lamp(-7, 5, -7, 3, 0x86a8e0, 5); lamp(0, 9, 0, 3, 0x42536e, 2.2); lamp(7, 1, 5, 2, 0xff9a55, 4); lamp(3, 2, 9, 1.6, 0xb0825e, 1.6);
    const pm = new PMREMGenerator(this.gl);
    this.scene.environment = pm.fromScene(room, 0.03).texture;
    pm.dispose();
  }

  has(key: string): boolean { return this.props.has(key); }

  /** Backing px of the screen; drawn smaller when the device needs it. */
  resize(w: number, h: number): void {
    if (this.w === w && this.h === h) return;
    this.w = w; this.h = h;
    this.fit();
  }
  private fit(): void {
    const k = [1, 0.8, 0.66, 0.5][this.ease], w = Math.max(1, Math.round(this.w * k)), h = Math.max(1, Math.round(this.h * k));
    this.gl.setPixelRatio(1);
    this.gl.setSize(w, h, false);
    this.composer.setPixelRatio(1);
    this.composer.setSize(w, h);
  }
  /** Keep it moving: when frames come slower than 24 a second, draw less; when nothing is left to leave out, give up. */
  private keepPace(): void {
    const now = performance.now(), took = now - this.drawn;
    this.drawn = now;
    if (this.best || typeof document === 'undefined') return;
    if (document.hidden) { this.spans.length = 0; return; }
    if (this.spans.push(took) < 75 && !(this.spans.length >= 6 && this.spans.reduce((a, b) => a + b, 0) > 4000)) return;
    // The middle frame, so one hitch while a model loads does not count against the device.
    const pace = this.spans.sort((a, b) => a - b)[this.spans.length >> 1];
    this.spans.length = 0;
    if (pace < 42) return;
    if (this.ease === 3) { this.tooSlow = pace > 70; return; }
    if (pace > 150) this.ease = 2;
    this.ease++;
    this.own.castShadow = false;
    if (this.ease > 1) { this.bloom.enabled = false; this.moon.shadow.mapSize.set(1024, 1024); this.moon.shadow.map?.dispose(); this.moon.shadow.map = null; }
    this.fit();
  }

  draw(f: FrameIn): void {
    const X = f.cam.x + f.cam.w / 2, Y = f.cam.y + f.cam.h / 2, cx = (Y + X / 2) * U, cz = (Y - X / 2) * U, hw = f.cam.w / 2 * M, hh = f.cam.h / 2 * M;
    const L = this.lens;
    L.left = -hw; L.right = hw; L.top = hh; L.bottom = -hh;
    L.position.set(cx + 60 * C30 / R2, 30, cz + 60 * C30 / R2);
    L.lookAt(cx, 0, cz);
    L.updateProjectionMatrix();
    WIND.value = f.time;
    SEEN.value.set(f.hero.x * U, 1.1, f.hero.y * U);
    const reach = Math.max(hw, hh * 2);
    this.land?.follow(f, cx, cz);
    this.growth.sow(f, cx, cz, reach);
    this.walls.raise(f, cx, cz, reach);
    this.props.show(f.things);
    this.people.show(f);
    this.gore.show(f.time);
    this.magic.show(f.glows, f.dt, this.canvas.height / (2 * hh), 0.35 + 0.65 * f.dark);
    this.light(f, cx, cz, reach);
    this.composer.render(f.dt);
    this.keepPace();
  }

  private light(f: FrameIn, cx: number, cz: number, reach: number): void {
    GLOW.value = 0.25 + 0.75 * f.dark;
    const n = f.dark, day = 1 - n, hx = f.hero.x * U, hz = f.hero.y * U;
    // The moon stands behind the scene and to the left, so shadows fall toward the lens.
    const aim = (l: DirectionalLight, x: number, y: number, z: number) => { l.position.set(cx + x, y, cz + z); l.target.position.set(cx, 0, cz); };
    aim(this.moon, -24, 24, 21); aim(this.back, -4, 16, -34);
    this.moon.color.set(0xb4bfcc).lerp(warmSun, day);
    this.moon.intensity = f.under ? 0.5 : 1.5 + 3.4 * day;
    this.back.intensity = 0.5 + 0.3 * day;
    this.sky.intensity = f.under ? 0.42 : 0.62 + 1.7 * day;
    this.fill.intensity = 0.06 + 0.3 * day;
    const c = this.moon.shadow.camera;
    if (c.right !== reach * 1.3) { c.left = c.bottom = -reach * 1.3; c.right = c.top = reach * 1.3; c.near = 1; c.far = 110; c.updateProjectionMatrix(); }
    // The Keeper's own light, held up in front of them.
    this.own.position.set(hx + 1.3, 5.2, hz + 1.6);
    this.own.intensity = ((f.under ? 56 : 76) + 3 * Math.sin(f.time * 7.3) * Math.sin(f.time * 3.1)) * (0.45 + 0.55 * n);
    const lit = f.things.flatMap(t => { const b = BURNS.find(([re]) => re.test(t.key)); return b ? [{ x: t.x * U, y: b[1], z: (t.y - 6) * U, k: b[2], flame: b[3] }] : []; })
      .sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
    this.fires.forEach((p, i) => {
      const l = lit[i];
      p.intensity = l ? l.k * (f.under ? 0.5 : 1) * (0.3 + 0.7 * n) * (0.88 + 0.12 * Math.sin(f.time * 9 + i * 2) * Math.sin(f.time * 5.3 + i)) : 0;
      if (l) { p.position.set(l.x, l.y + 0.35, l.z); p.color.set(l.flame ? 0xff8f45 : 0xffb478); }
    });
    this.flames.show(lit.filter(l => l.flame > 0), f.time);
    setEdgeLight(day * 0.6);
    const u = this.grade.uniforms as Record<string, { value: unknown }>;
    (u['dark'].value as Vector3).set(0.94 + 0.04 * day, 1, 1.06 - 0.04 * day);
    (u['bright'].value as Vector3).set(1.06, 1, 0.92);
    u['sat'].value = 0.86; u['edge'].value = 0.75 - 0.35 * day; u['exposure'].value = f.under ? 1.1 : 1.45 - 0.3 * day; u['time'].value = f.time % 7;
  }

  dispose(): void { this.canvas.remove(); this.composer.dispose(); this.gl.dispose(); }
}
const warmSun = new Color(0xffdcae);
