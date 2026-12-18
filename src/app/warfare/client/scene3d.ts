/**
 * scene3d.ts — the Warfare world in Three.js: an angled isometric camera over a dark, torch-lit
 * ruined city (owner, 2026-12-18: the Diablo 2 Resurrected kind of look, with our own art).
 *
 * The sim is flat (x, y in pixels); here one tile is one unit, sim (x, y) → (X = x / TILE, Z = y / TILE)
 * with Y up. Darkness is the default: a faint cold moon (the only shadow-casting light), a warm
 * lantern that follows you, braziers at the safe zones and a flash for every shot. Walls and crates
 * are instanced; soldiers and Walkers are small built figures, pooled by id.
 */
import {
  ACESFilmicToneMapping, AdditiveBlending, AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry,
  CanvasTexture, CircleGeometry, Color, CylinderGeometry, DirectionalLight, DynamicDrawUsage, Group, HemisphereLight,
  InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D,
  OrthographicCamera, PCFSoftShadowMap, Plane, PlaneGeometry, PointLight, Raycaster, RingGeometry, Scene, SphereGeometry,
  Sprite, SpotLight, SpriteMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, type Material,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { Tile, tileAt } from '../sim/map';
import { activeOutpost, HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOST_WARN_S, OUTPOSTS, TILE } from '../sim/rules';
import type { Soldier, World, Zombie } from '../sim/world';
import { brickTexture, floorTextures, stoneTopTexture, woodTexture } from './textures';
import { clockAt, kindOf } from '../sim/zombies';
import { placeholderZombieFigure, setZombieEyeGlow, type ZombieFigureFactory } from './zombie-figures';

const WALL_H = 1.35;
const CRATE_H = 0.6;
const CHEST = 0.95;
/** Camera direction: 45° round, about 30° down, like the classic isometric ARPGs. */
const CAM_DIR = new Vector3(1, 0.82, 1).normalize();

interface Fx { mesh: Object3D; age: number; life: number }

export class WarScene {
  readonly renderer: WebGLRenderer;
  /** Render → bloom (fire, muzzle flashes, eyes glow into the dark) → tone map. */
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
  private readonly moon = new DirectionalLight(0x9db4e6, 1.15);
  private readonly lantern = new PointLight(0xffb066, 30, 9, 1.4);
  private readonly flash = new PointLight(0xffd27a, 0, 7, 2);
  /** The torch on your rifle: lights the cone you can see, and casts its own shadows. */
  private readonly torch = new SpotLight(0xffe2b8, 38, 18, 0.78, 0.6, 0.9);
  private readonly havenFire = new PointLight(0xff9a3c, 60, 16, 1.4);
  private readonly outpostFire = new PointLight(0xff9a3c, 40, 10, 1.4);
  private readonly soldiers = new Map<string, Group>();
  private readonly walkers = new Map<number, Group>();
  private readonly fx: Fx[] = [];
  private readonly tracerGeo = new BufferGeometry();
  private readonly tracerPos = new Float32Array(6 * 64);
  private readonly tracerAge = new Float32Array(64);
  private tracerHead = 0;
  private readonly rings: { haven: Mesh; outposts: Mesh[] };
  private readonly ray = new Raycaster();
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0);
  private readonly mats: Record<string, MeshStandardMaterial>;
  private readonly geos: Record<string, BufferGeometry>;
  private ppu = 48;
  private w = 1;
  private h = 1;
  private flashAt = -1;
  private readonly focus = new Vector3();
  private readonly glows: Sprite[] = [];
  /** Wall instances, by tile, so the ones between the camera and you can be cut down. */
  private wallMesh: InstancedMesh | null = null;
  private wallIndex = new Map<number, { i: number; x: number; y: number; h: number }>();
  private cutaway = new Set<number>();
  private cutawayKey = -1;
  private mapSize = 0;
  /** Builds Runners, Bloaters and risen soldiers (Walkers when it returns null use walkerFigure). Swap for real models. */
  zombieFactory: ZombieFigureFactory = placeholderZombieFigure;
  private readonly risen = new Map<string, Group>();
  private readonly ambient = new AmbientLight(0x4a4660, 0.9);
  private readonly hemi = new HemisphereLight(0x5a6688, 0x1a120c, 0.55);

  constructor(canvas: HTMLCanvasElement, world: World, private readonly meId: string) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.scene.background = new Color(0x050507);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new Vector2(256, 256), 0.65, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.scene.add(this.ambient, this.hemi);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(1536, 1536);
    const sc = this.moon.shadow.camera;
    sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 80;
    this.moon.shadow.bias = -0.0015;
    this.torch.castShadow = true;
    this.torch.shadow.mapSize.set(1024, 1024);
    this.torch.shadow.bias = -0.002;
    this.scene.add(this.torch, this.torch.target);
    this.scene.add(this.moon, this.moon.target, this.lantern, this.flash, this.havenFire, this.outpostFire);

    this.mats = {
      uniform: new MeshStandardMaterial({ color: 0x3b4a3a, roughness: 0.9 }),
      uniformMe: new MeshStandardMaterial({ color: 0x2f6f73, roughness: 0.85 }),
      uniformBot: new MeshStandardMaterial({ color: 0x5a3f2c, roughness: 0.9 }),
      dark: new MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.8 }),
      gun: new MeshStandardMaterial({ color: 0x232426, roughness: 0.45, metalness: 0.6 }),
      skin: new MeshStandardMaterial({ color: 0xc08a62, roughness: 0.8 }),
      helmetMe: new MeshStandardMaterial({ color: 0x2c5e5a, roughness: 0.7, metalness: 0.1 }),
      helmetBot: new MeshStandardMaterial({ color: 0x7a5432, roughness: 0.6, metalness: 0.2 }),
      rot: new MeshStandardMaterial({ color: 0x5f7a48, roughness: 0.95 }),
      rag: new MeshStandardMaterial({ color: 0x3e3348, roughness: 1 }),
      eyes: new MeshStandardMaterial({ color: 0x000000, emissive: 0xd8e04a, emissiveIntensity: 2.2 }),
      blood: new MeshStandardMaterial({ color: 0x3a0707, roughness: 0.4, transparent: true, opacity: 0.85, depthWrite: false }),
    };
    this.geos = {
      torso: new CapsuleGeometry(0.2, 0.32, 4, 10),
      head: new SphereGeometry(0.15, 14, 10),
      helmet: new SphereGeometry(0.17, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      leg: new BoxGeometry(0.12, 0.45, 0.14),
      arm: new BoxGeometry(0.34, 0.1, 0.1),
      rifle: new BoxGeometry(0.62, 0.07, 0.07),
      pistol: new BoxGeometry(0.26, 0.07, 0.07),
      shadow: new CircleGeometry(0.32, 16),
      blood: new CircleGeometry(0.45, 12),
      spark: new BoxGeometry(0.05, 0.05, 0.05),
    };

    this.buildMap(world);
    this.rings = this.buildSafeZones();

    // Tracers: one pooled line set, additive so they glow in the dark.
    this.tracerGeo.setAttribute('position', new BufferAttribute(this.tracerPos, 3).setUsage(DynamicDrawUsage));
    this.tracerAge.fill(1);
    const tracers = new LineSegments(this.tracerGeo, new LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false }));
    tracers.frustumCulled = false;
    this.scene.add(tracers);
  }

  // ── Static world ──────────────────────────────────────────────────────────

  private buildMap(world: World): void {
    const map = world.map;
    const n = map.size;
    const floors = floorTextures();
    const m = new Matrix4();
    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    // Floors: one instanced mesh per (kind, variant).
    const buckets = new Map<string, [number, number][]>();
    for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
      const t = tileAt(map, tx, ty);
      const key = `${t}:${(tx * 7 + ty * 13) % 3}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push([tx, ty]);
    }
    for (const [key, cells] of buckets) {
      const [t, v] = key.split(':').map(Number);
      const mat = new MeshStandardMaterial({ map: floors.get(t)![v], roughness: t === Tile.Road ? 0.55 : 0.95, metalness: 0 });
      const mesh = new InstancedMesh(plane, mat, cells.length);
      cells.forEach(([tx, ty], i) => { m.makeTranslation(tx + 0.5, 0, ty + 0.5); mesh.setMatrixAt(i, m); });
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    // Walls and crates.
    const walls: [number, number][] = [], crates: [number, number][] = [];
    for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
      const t = tileAt(map, tx, ty);
      if (t === Tile.Wall) walls.push([tx, ty]);
      if (t === Tile.Crate) crates.push([tx, ty]);
    }
    const brick = brickTexture(), top = stoneTopTexture(), wood = woodTexture();
    const side = new MeshStandardMaterial({ map: brick, roughness: 0.92 });
    const cap = new MeshStandardMaterial({ map: top, roughness: 0.85 });
    const wallMesh = new InstancedMesh(new BoxGeometry(1, WALL_H, 1), [side, side, cap, cap, side, side], walls.length);
    walls.forEach(([tx, ty], i) => {
      // Ruins: heights vary a little so the skyline is broken.
      const h = 0.75 + ((tx * 31 + ty * 17) % 5) * 0.1;
      m.makeScale(1, h, 1).setPosition(tx + 0.5, (WALL_H * h) / 2, ty + 0.5);
      wallMesh.setMatrixAt(i, m);
      this.wallIndex.set(ty * n + tx, { i, x: tx, y: ty, h });
    });
    this.wallMesh = wallMesh;
    this.mapSize = n;
    wallMesh.castShadow = true; wallMesh.receiveShadow = true;
    this.scene.add(wallMesh);
    const crateMat = new MeshStandardMaterial({ map: wood, roughness: 0.9 });
    const crateMesh = new InstancedMesh(new BoxGeometry(0.8, CRATE_H, 0.8), crateMat, Math.max(1, crates.length));
    crates.forEach(([tx, ty], i) => {
      m.makeRotationY(((tx * 13 + ty * 7) % 7) * 0.08).setPosition(tx + 0.5, CRATE_H / 2, ty + 0.5);
      crateMesh.setMatrixAt(i, m);
    });
    crateMesh.count = crates.length;
    crateMesh.castShadow = true; crateMesh.receiveShadow = true;
    this.scene.add(crateMesh);
  }

  private buildSafeZones(): { haven: Mesh; outposts: Mesh[] } {
    const ringMat = (color: number) => new MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false });
    const ring = (x: number, y: number, r: number) => {
      const mesh = new Mesh(new RingGeometry(r / TILE - 0.08, r / TILE, 96).rotateX(-Math.PI / 2), ringMat(0xd9a441));
      mesh.position.set(x / TILE, 0.02, y / TILE);
      this.scene.add(mesh);
      return mesh;
    };
    // Braziers: an iron bowl with a glowing coal, round each zone.
    const bowl = new CylinderGeometry(0.22, 0.12, 0.5, 10);
    const coal = new SphereGeometry(0.16, 10, 8);
    const iron = new MeshStandardMaterial({ color: 0x222020, roughness: 0.5, metalness: 0.7 });
    const ember = new MeshStandardMaterial({ color: 0x000000, emissive: 0xff7a1a, emissiveIntensity: 3 });
    const glowMat = new SpriteMaterial({ map: glowTexture(), color: 0xff8a2a, blending: AdditiveBlending, depthWrite: false, transparent: true });
    const braziers = (x: number, y: number, r: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const bx = (x + Math.cos(a) * (r - TILE * 0.6)) / TILE, bz = (y + Math.sin(a) * (r - TILE * 0.6)) / TILE;
        const b = new Mesh(bowl, iron); b.position.set(bx, 0.25, bz); b.castShadow = true;
        const c = new Mesh(coal, ember); c.position.set(bx, 0.5, bz);
        const glow = new Sprite(glowMat); glow.position.set(bx, 0.8, bz); glow.scale.set(1.6, 1.6, 1);
        this.glows.push(glow);
        this.scene.add(b, c, glow);
      }
    };
    const c = MAP_PX / 2;
    braziers(c, c, HAVEN_RADIUS, 8);
    for (const o of OUTPOSTS) braziers(o.x, o.y, OUTPOST_RADIUS, 4);
    this.havenFire.position.set(c / TILE, 2.4, c / TILE);
    return { haven: ring(c, c, HAVEN_RADIUS), outposts: OUTPOSTS.map(o => ring(o.x, o.y, OUTPOST_RADIUS)) };
  }

  /**
   * Walls between the camera and you drop to stumps, the way isometric ARPGs keep the hero in
   * view: every wall tile up to 3 tiles in front of you (toward the camera) and 2 to the side.
   */
  private cutAway(px: number, py: number): void {
    const mesh = this.wallMesh;
    if (!mesh) return;
    const key = Math.floor(px * 2) * 100000 + Math.floor(py * 2);
    if (key === this.cutawayKey) return;
    this.cutawayKey = key;
    const want = new Set<number>();
    const n = this.mapSize;
    for (let dy = -1; dy <= 4; dy++) for (let dx = -1; dx <= 4; dx++) {
      const tx = Math.floor(px) + dx, ty = Math.floor(py) + dy;
      // In front means closer to the camera: larger x + y. Beside means |x − y| offset small.
      const ahead = (tx + 0.5 + ty + 0.5) - (px + py);
      const side = Math.abs((tx + 0.5 - ty - 0.5) - (px - py));
      if (ahead > 0.2 && ahead < 5 && side < 2.6) want.add(ty * n + tx);
    }
    const m = new Matrix4();
    const set = (k: number, low: boolean) => {
      const w = this.wallIndex.get(k);
      if (!w) return;
      const h = low ? 0.18 : w.h;
      m.makeScale(1, h, 1).setPosition(w.x + 0.5, (WALL_H * h) / 2, w.y + 0.5);
      mesh.setMatrixAt(w.i, m);
    };
    for (const k of this.cutaway) if (!want.has(k)) set(k, false);
    for (const k of want) if (!this.cutaway.has(k)) set(k, true);
    this.cutaway = want;
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ── Figures ───────────────────────────────────────────────────────────────

  private soldierFigure(me: boolean): Group {
    const g = new Group();
    const shadow = new Mesh(this.geos['shadow'], new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.01;
    const legL = new Mesh(this.geos['leg'], this.mats['dark']); legL.position.set(0, 0.23, -0.09); legL.name = 'legL';
    const legR = new Mesh(this.geos['leg'], this.mats['dark']); legR.position.set(0, 0.23, 0.09); legR.name = 'legR';
    const torso = new Mesh(this.geos['torso'], me ? this.mats['uniformMe'] : this.mats['uniformBot']); torso.position.y = 0.72;
    const head = new Mesh(this.geos['head'], this.mats['skin']); head.position.y = 1.12;
    const helmet = new Mesh(this.geos['helmet'], me ? this.mats['helmetMe'] : this.mats['helmetBot']); helmet.position.y = 1.15;
    const arms = new Mesh(this.geos['arm'], me ? this.mats['uniformMe'] : this.mats['uniformBot']); arms.position.set(0.18, CHEST, 0.08);
    const rifle = new Mesh(this.geos['rifle'], this.mats['gun']); rifle.position.set(0.42, CHEST, 0.08); rifle.name = 'rifle';
    const pistol = new Mesh(this.geos['pistol'], this.mats['gun']); pistol.position.set(0.38, CHEST, 0.08); pistol.name = 'pistol';
    for (const part of [legL, legR, torso, head, helmet, arms, rifle, pistol]) part.castShadow = true;
    g.add(shadow, legL, legR, torso, head, helmet, arms, rifle, pistol);
    this.scene.add(g);
    return g;
  }

  private walkerFigure(): Group {
    const g = new Group();
    const shadow = new Mesh(this.geos['shadow'], new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.01;
    const legL = new Mesh(this.geos['leg'], this.mats['rag']); legL.position.set(0, 0.23, -0.09); legL.name = 'legL';
    const legR = new Mesh(this.geos['leg'], this.mats['rag']); legR.position.set(0, 0.23, 0.09); legR.name = 'legR';
    const torso = new Mesh(this.geos['torso'], this.mats['rag']); torso.position.set(0.08, 0.68, 0); torso.rotation.z = -0.45;
    const head = new Mesh(this.geos['head'], this.mats['rot']); head.position.set(0.3, 1.0, 0);
    const eyeL = new Mesh(this.geos['spark'], this.mats['eyes']); eyeL.position.set(0.43, 1.03, -0.05);
    const eyeR = new Mesh(this.geos['spark'], this.mats['eyes']); eyeR.position.set(0.43, 1.03, 0.05);
    const armL = new Mesh(this.geos['arm'], this.mats['rot']); armL.position.set(0.38, 0.86, -0.15); armL.name = 'armL';
    const armR = new Mesh(this.geos['arm'], this.mats['rot']); armR.position.set(0.38, 0.86, 0.15); armR.name = 'armR';
    for (const part of [legL, legR, torso, head, armL, armR]) part.castShadow = true;
    g.add(shadow, legL, legR, torso, head, eyeL, eyeR, armL, armR);
    this.scene.add(g);
    return g;
  }

  // ── Effects ───────────────────────────────────────────────────────────────

  addTracer(x1: number, y1: number, x2: number, y2: number): void {
    const i = this.tracerHead;
    this.tracerHead = (this.tracerHead + 1) % 64;
    this.tracerPos.set([x1 / TILE, CHEST, y1 / TILE, x2 / TILE, CHEST, y2 / TILE], i * 6);
    this.tracerAge[i] = 0;
    // Muzzle flash light at the newest shot.
    this.flash.position.set(x1 / TILE, CHEST + 0.2, y1 / TILE);
    this.flashAt = 0;
  }

  addHit(x: number, y: number, zombie: boolean): void {
    const mat = new MeshBasicMaterial({ color: zombie ? 0x9acd5a : 0xd23a2a });
    for (let i = 0; i < 4; i++) {
      const s = new Mesh(this.geos['spark'], mat);
      s.position.set(x / TILE, CHEST, y / TILE);
      s.userData['v'] = new Vector3((Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3);
      this.scene.add(s);
      this.fx.push({ mesh: s, age: 0, life: 0.35 });
    }
  }

  addBlood(x: number, y: number): void {
    const d = new Mesh(this.geos['blood'], this.mats['blood']);
    d.rotation.x = -Math.PI / 2; d.rotation.z = Math.random() * Math.PI;
    d.scale.setScalar(0.7 + Math.random() * 0.6);
    d.position.set(x / TILE, 0.015, y / TILE);
    this.scene.add(d);
    this.fx.push({ mesh: d, age: 0, life: 25 });
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  resize(w: number, h: number, dpr: number): void {
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(Math.min(dpr, 2));
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(Math.min(dpr, 2));
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    // About 11 tiles across the short side.
    this.ppu = Math.max(36, Math.min(80, Math.min(w, h) / 11));
    this.camera.left = -w / 2 / this.ppu; this.camera.right = w / 2 / this.ppu;
    this.camera.top = h / 2 / this.ppu; this.camera.bottom = -h / 2 / this.ppu;
    this.camera.updateProjectionMatrix();
  }

  /** `seen(x, y)`: is that point in your sight? Soldiers and Walkers outside it are not drawn. */
  render(world: World, camX: number, camY: number, dt: number, seen: (x: number, y: number) => boolean): void {
    const t = world.time;
    this.focus.set(camX / TILE, 0, camY / TILE);
    this.camera.position.copy(this.focus).addScaledVector(CAM_DIR, 40);
    this.camera.lookAt(this.focus);
    this.moon.position.copy(this.focus).add(new Vector3(-14, 26, 8));
    this.moon.target.position.copy(this.focus);

    const me = world.soldiers.get(this.meId);
    if (me) {
      this.lantern.position.set(me.x / TILE - Math.cos(me.aim) * 0.6, 3, me.y / TILE - Math.sin(me.aim) * 0.6);
      this.torch.visible = me.alive;
      this.torch.position.set(me.x / TILE + Math.cos(me.aim) * 0.3, 1.1, me.y / TILE + Math.sin(me.aim) * 0.3);
      this.torch.target.position.set(me.x / TILE + Math.cos(me.aim) * 6, 0, me.y / TILE + Math.sin(me.aim) * 6);
    }
    this.lantern.intensity = 30 + Math.sin(t * 9) * 1.4 + Math.sin(t * 23) * 0.8;
    this.havenFire.intensity = 55 + Math.sin(t * 7) * 4;
    this.applyDaylight(t);

    // Safe-zone rings: gold when safe, grey when closed, pulsing red while you are tagged.
    const tagged = !!me && !me.inSafe && t < me.combatUntil;
    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    const setRing = (mesh: Mesh, color: number, opacity: number) => {
      const mat = mesh.material as MeshBasicMaterial;
      mat.color.setHex(color); mat.opacity = opacity;
    };
    setRing(this.rings.haven, tagged ? 0xc0392b : 0xd9a441, tagged ? 0.4 + pulse * 0.5 : 0.85);
    const { index, closesIn } = activeOutpost(t);
    this.rings.outposts.forEach((mesh, i) => {
      if (i !== index) setRing(mesh, 0x5a5650, 0.35);
      else if (tagged) setRing(mesh, 0xc0392b, 0.4 + pulse * 0.5);
      else setRing(mesh, closesIn < OUTPOST_WARN_S ? 0xff7a1a : 0xd9a441, closesIn < OUTPOST_WARN_S ? 0.4 + pulse * 0.5 : 0.85);
    });
    const o = OUTPOSTS[index];
    this.outpostFire.position.set(o.x / TILE, 2.2, o.y / TILE);

    this.glows.forEach((g, i) => { const k = 1.5 + Math.sin(t * 11 + i * 1.7) * 0.12 + Math.sin(t * 27 + i) * 0.06; g.scale.set(k, k, 1); });
    if (me) this.cutAway(me.x / TILE, me.y / TILE);
    this.syncSoldiers(world, t, seen);
    this.syncWalkers(world, t, seen);
    this.syncRisen(world, t, seen);

    // Effects.
    for (let i = 0; i < 64; i++) {
      this.tracerAge[i] += dt;
      if (this.tracerAge[i] > 0.07) this.tracerPos.fill(0, i * 6, i * 6 + 6);
    }
    (this.tracerGeo.getAttribute('position') as BufferAttribute).needsUpdate = true;
    if (this.flashAt >= 0) {
      this.flashAt += dt;
      this.flash.intensity = this.flashAt < 0.05 ? 14 : 0;
      if (this.flashAt >= 0.05) this.flashAt = -1;
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.age += dt;
      const v = f.mesh.userData['v'] as Vector3 | undefined;
      if (v) { f.mesh.position.addScaledVector(v, dt); v.y -= 9 * dt; }
      if (f.age >= f.life) {
        this.scene.remove(f.mesh);
        this.fx.splice(i, 1);
      }
    }
    this.composer.render(dt);
  }

  private syncSoldiers(world: World, t: number, seen: (x: number, y: number) => boolean): void {
    for (const s of world.soldiers.values()) {
      let fig = this.soldiers.get(s.id);
      if (!fig) { fig = this.soldierFigure(s.id === this.meId); this.soldiers.set(s.id, fig); }
      fig.visible = s.alive && !s.risen && (s.id === this.meId || seen(s.x, s.y));
      if (!s.alive) continue;
      this.place(fig, s.x, s.y, s.aim, t, s.input.mx !== 0 || s.input.my !== 0, 9);
      fig.getObjectByName('rifle')!.visible = s.guns[s.active].id === 'ridgeback';
      fig.getObjectByName('pistol')!.visible = s.guns[s.active].id === 'warden';
    }
  }

  private syncWalkers(world: World, t: number, seen: (x: number, y: number) => boolean): void {
    const alive = new Set<number>();
    for (const z of world.zombies) {
      alive.add(z.id);
      let fig = this.walkers.get(z.id);
      if (!fig) { fig = this.zombieFigure(kindOf(z)); this.walkers.set(z.id, fig); }
      fig.visible = seen(z.x, z.y);
      const facing = this.walkerFacing(world, z, fig);
      this.place(fig, z.x, z.y, facing, t + z.id, true, 4);
      const reach = Math.sin((t + z.id) * 3) * 0.06;
      fig.getObjectByName('armL')!.position.x = 0.38 + reach;
      fig.getObjectByName('armR')!.position.x = 0.38 - reach;
    }
    for (const [id, fig] of this.walkers) {
      if (alive.has(id)) continue;
      this.scene.remove(fig);
      this.walkers.delete(id);
    }
  }

  /** A figure from the zombie factory, or the scene's own Walker when it has none for that kind. */
  private zombieFigure(kind: Parameters<ZombieFigureFactory>[0]): Group {
    const fig = this.zombieFactory(kind);
    if (!fig) return this.walkerFigure();
    this.scene.add(fig);
    return fig;
  }

  /** Soldiers playing a zombie for their risen minute: the soldier figure hides, this one shows. */
  private syncRisen(world: World, t: number, seen: (x: number, y: number) => boolean): void {
    for (const s of world.soldiers.values()) {
      let fig = this.risen.get(s.id);
      if (!s.alive || !s.risen) { if (fig) { this.scene.remove(fig); this.risen.delete(s.id); } continue; }
      if (!fig) { fig = this.zombieFigure('risen'); this.risen.set(s.id, fig); }
      fig.visible = s.id === this.meId || seen(s.x, s.y);
      this.place(fig, s.x, s.y, s.aim, t, s.input.mx !== 0 || s.input.my !== 0, 6);
    }
  }

  /**
   * The 40-minute day on the wall clock (sim/zombies.ts): a cold moonlit night, and by day a flat grey
   * light through the ash, still dim and dirty. Dusk and dawn blend between them.
   */
  private applyDaylight(t: number): void {
    const day = clockAt(t).daylight;
    const mix = (night: number, dayHex: number, out: Color) => out.setHex(night).lerp(new Color(dayHex), day);
    mix(0x9db4e6, 0xb9b4a8, this.moon.color);
    this.moon.intensity = 1.15 + 1.9 * day;
    mix(0x4a4660, 0x77736b, this.ambient.color);
    this.ambient.intensity = 0.9 + 1.1 * day;
    mix(0x5a6688, 0x9a978f, this.hemi.color);
    mix(0x1a120c, 0x2c261f, this.hemi.groundColor);
    this.hemi.intensity = 0.55 + 0.75 * day;
    mix(0x050507, 0x1d1c1a, this.scene.background as Color);
    this.lantern.intensity *= 1 - 0.7 * day;
    this.torch.intensity = 38 * (1 - 0.6 * day);
    this.bloom.strength = 0.65 - 0.2 * day;
    setZombieEyeGlow(1 - day);
  }

  addBlast(x: number, y: number): void {
    const mat = new MeshBasicMaterial({ color: 0xc8c040 });
    for (let i = 0; i < 14; i++) {
      const s = new Mesh(this.geos['spark'], mat);
      s.scale.setScalar(2);
      s.position.set(x / TILE, 0.6, y / TILE);
      s.userData['v'] = new Vector3((Math.random() - 0.5) * 7, 1.5 + Math.random() * 3, (Math.random() - 0.5) * 7);
      this.scene.add(s);
      this.fx.push({ mesh: s, age: 0, life: 0.6 });
    }
    this.flash.position.set(x / TILE, 1, y / TILE);
    this.flashAt = 0;
  }

  private walkerFacing(world: World, z: Zombie, fig: Group): number {
    const target = z.targetId ? world.soldiers.get(z.targetId) : null;
    if (target) return Math.atan2(target.y - z.y, target.x - z.x);
    const last = fig.userData['last'] as { x: number; y: number } | undefined;
    let a = (fig.userData['a'] as number | undefined) ?? z.wander;
    if (last && Math.hypot(z.x - last.x, z.y - last.y) > 0.3) a = Math.atan2(z.y - last.y, z.x - last.x);
    fig.userData['last'] = { x: z.x, y: z.y };
    fig.userData['a'] = a;
    return a;
  }

  /** Stand a figure at sim (x, y), facing sim angle `a` (0 = +x), with a walking swing. */
  private place(fig: Group, x: number, y: number, a: number, t: number, moving: boolean, speed: number): void {
    fig.position.set(x / TILE, 0, y / TILE);
    fig.rotation.y = -a;
    const swing = moving ? Math.sin(t * speed) * 0.5 : 0;
    fig.getObjectByName('legL')!.rotation.z = swing;
    fig.getObjectByName('legR')!.rotation.z = -swing;
  }

  // ── Screen ↔ world ────────────────────────────────────────────────────────

  /** CSS-pixel position on the canvas → sim world point on the ground. */
  groundPoint(cssX: number, cssY: number): { x: number; y: number } | null {
    const ndc = new Vector2((cssX / this.w) * 2 - 1, -(cssY / this.h) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const hit = new Vector3();
    if (!this.ray.ray.intersectPlane(this.ground, hit)) return null;
    return { x: hit.x * TILE, y: hit.z * TILE };
  }

  /** Sim world point (at a height in tiles) → CSS pixels. */
  toScreen(x: number, y: number, height = 0): { x: number; y: number } {
    const v = new Vector3(x / TILE, height, y / TILE).project(this.camera);
    return { x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h };
  }

  /** Screen-relative stick or keys (x right, y down) → sim world direction, so W walks up the screen. */
  screenToWorldDir(sx: number, sy: number): { x: number; y: number } {
    // Camera looks along −CAM_DIR: screen right is world (1, −1)/√2, screen up is world (−1, −1)/√2.
    const k = Math.SQRT1_2;
    return { x: sx * k - sy * -k, y: -sx * k - sy * -k };
  }

  dispose(): void {
    this.scene.traverse(o => {
      const mesh = o as Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as Material | Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(m => m.dispose()); else mat?.dispose();
    });
    this.composer.dispose();
    this.renderer.dispose();
  }
}

/** A soft round glow for fire and embers. */
function glowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,230,170,1)');
  r.addColorStop(0.25, 'rgba(255,150,50,0.75)');
  r.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export type { Soldier };
