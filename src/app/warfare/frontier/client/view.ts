/**
 * view.ts — Your Base on screen: Three.js for the land, a flat canvas over it for names and health bars. It only
 * reads the rules' state (sim/frontier.ts) and never changes it; what a tap means is decided in game.ts.
 */
import {
  Color, DirectionalLight, DoubleSide, type Group, HemisphereLight, InstancedMesh, type Material, Matrix4, Mesh, MeshBasicMaterial, type Object3D, OrthographicCamera, PCFShadowMap, Plane,
  PlaneGeometry, PMREMGenerator, PointLight, Raycaster, RingGeometry, Scene, SkinnedMesh, Vector2, Vector3, ACESFilmicToneMapping, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FrameGovernor } from '../../client/frame-governor';
import { freeGpu } from '../../client/kept';
import { baseOf, type Building, canPlace, formOf, type Frontier, type FrontierEvent, freeLands, heartOf, hero, LAND_EDGE, ME, sizeOf, snap, type Unit } from '../sim/frontier';
import { BUILDINGS, type BuildingKind, comboOn, HALF, has, type Side, TILE, UNITS, type UnitKind } from '../sim/kit';
import { animate, building } from './buildings3d';
import { type Figure, figure } from './figures3d';
import { graftKey, grafts } from './grafts3d';
import { corners, ground, Patch, ruins } from './land3d';
import { loadParts, props } from './parts';
import { Sparks } from './sparks';
import { openTools, tools, uTime } from './tools';
import type { You } from './you3d';

const EYE = new Vector3(1, 1.02, 1).normalize().multiplyScalar(260);
/** Metres from the middle of the screen to its top (its side, on an upright phone): walking, building, and the whole land. */
const NEAR = 13.5, PLOT_VIEW = 16.5, FAR = 62;
export const SIDE_COLOR: Readonly<Record<Side, number>> = { human: 0xe0903c, hive: 0xe0503a, machine: 0x7fc4d6 };
const MINE = 0x5fd4c4, THEIRS = 0xff5038, CAN = 0x8fe07a, CANNOT = 0xff4a30;

let opened: Promise<unknown> | null = null;

interface Shown { fig: Figure; kind: UnitKind; dead: number; seen: boolean; x: number; y: number; graft?: Object3D | null; look?: string }
interface Stand { o: Group; b: Building; dust: number }
export type Mode = 'claim' | 'walk' | 'build' | 'map';
/** What is being placed, and where it would go. */
export interface Ghost { kind: BuildingKind; x: number; y: number }
export interface Labels { you: string; /** Under your name: your level in the war. */ level: string; name(owner: string): string; pick: string }

export class FrontierView {
  readonly sparks = new Sparks();
  mode: Mode = 'walk';
  ghost: Ghost | null = null;
  /** The land under the pointer while choosing one. */
  hoverLand = -1;
  private readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 1, 700);
  private readonly sun = new DirectionalLight(0xffcf98, 2.5);
  private readonly lamps = [new PointLight(0xffffff, 0, 16, 1.8), new PointLight(0xffffff, 0, 16, 1.8)];
  private readonly look = new Vector3();
  /** Where the player dragged the view to, until they walk again. */
  private readonly pan = new Vector2();
  private zoom = 1;
  private half = NEAR;
  private shake = 0;
  private w = 1;
  private h = 1;
  private readonly units = new Map<number, Shown>();
  private readonly stands = new Map<number, Stand>();
  private readonly heaps: { o: Object3D; until: number }[] = [];
  private readonly patches = new Map<string, { patch: Patch; edge: Group; sig: string }>();
  private readonly rings: InstancedMesh;
  private readonly tile: Mesh;
  private readonly plots: Mesh[] = [];
  private ghostBody: { kind: BuildingKind; o: Group } | null = null;
  private readonly mark: Mesh;
  private readonly governor = new FrameGovernor();
  private readonly ray = new Raycaster();
  private readonly floor = new Plane(new Vector3(0, 1, 0), 0);
  private readonly pen: CanvasRenderingContext2D;
  private readonly m4 = new Matrix4();

  constructor(private readonly canvas: HTMLCanvasElement, private readonly over: HTMLCanvasElement, private readonly phone: boolean, private readonly labels: Labels, private readonly you: You) {
    this.gl = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.gl.setClearColor(0x0b0a09, 1);
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = PCFShadowMap;
    this.gl.toneMapping = ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.15;
    this.pen = over.getContext('2d')!;
    const pm = new PMREMGenerator(this.gl);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    const size = phone ? 1024 : 2048;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    Object.assign(this.sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 130 });
    const fill = new DirectionalLight(0xb9c4dc, 0.9);
    fill.position.set(40, 22, 14);
    this.scene.add(this.sun, this.sun.target, new HemisphereLight(0x8494c0, 0x46331f, 1.35), fill, ...this.lamps, this.sparks.points, this.sparks.bars);

    const lie = (o: Mesh, y: number) => { o.rotation.x = -Math.PI / 2; o.position.y = y; o.renderOrder = 3; return o; };
    const see = (color: number, opacity: number) => new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: DoubleSide });
    this.rings = new InstancedMesh(new RingGeometry(0.86, 1, 28).rotateX(-Math.PI / 2), see(0xffffff, 0.75), 80);
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 3;
    this.tile = lie(new Mesh(new PlaneGeometry(1, 1), see(CAN, 0.45)), 0.07);
    this.mark = lie(new Mesh(new RingGeometry(0.5, 0.7, 4), see(0xffd48a, 0)), 0.08);
    this.scene.add(this.rings, this.tile, this.mark);
  }

  /** Fetch and build everything that does not depend on the game. */
  async load(on: (share: number) => void): Promise<void> {
    // Once for each visit to the site, not for each visit to the page.
    await Promise.all([opened ??= openTools(this.phone).then(() => loadParts(on)).catch((e: unknown) => { opened = null; throw e; }), this.you.load(this.scene)]);
    this.sparks.open();
    this.scene.add(ground());
  }

  /** Lay out the land itself, once it is known. */
  settle(w: Frontier): void {
    this.scene.add(ruins(w.lands));
    for (const l of w.lands) {
      const o = new Mesh(new PlaneGeometry(HALF * 2, HALF * 2), new MeshBasicMaterial({ color: 0xffd48a, transparent: true, opacity: 0.2, depthWrite: false }));
      o.rotation.x = -Math.PI / 2;
      o.position.set(l.x, 0.05, l.y);
      this.plots.push(o);
      this.scene.add(o);
    }
  }

  resize(): void {
    this.w = this.canvas.clientWidth || innerWidth;
    this.h = this.canvas.clientHeight || innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, this.phone ? 1.5 : 2);
    this.gl.setPixelRatio(ratio * this.governor.scale);
    this.gl.setSize(this.w, this.h, false);
    this.over.width = this.w * ratio;
    this.over.height = this.h * ratio;
    this.pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.frame();
  }

  private frame(): void {
    const a = this.w / this.h, s = this.half, hw = a < 1 ? s * 0.92 : s * a, hh = a < 1 ? (s * 0.92) / a : s;
    this.cam.left = -hw; this.cam.right = hw; this.cam.top = hh; this.cam.bottom = -hh;
    this.cam.updateProjectionMatrix();
    this.sparks.scale.value = (this.h / (2 * hh)) * this.gl.getPixelRatio();
  }

  /** The spot on the ground under a point of the screen. */
  ground(px: number, py: number): { x: number; y: number } {
    this.ray.setFromCamera(new Vector2((px / this.w) * 2 - 1, 1 - (py / this.h) * 2), this.cam);
    const at = this.ray.ray.intersectPlane(this.floor, new Vector3()) ?? this.look;
    return { x: at.x, y: at.z };
  }
  screen(x: number, up: number, y: number): { x: number; y: number } {
    const v = new Vector3(x, up, y).project(this.cam);
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h };
  }

  drag(dx: number, dy: number): void {
    const k = (this.cam.right - this.cam.left) / this.w, r = dx * k * 0.7071, f = dy * k * 1.22 * 0.7071;
    this.pan.x -= r + f;
    this.pan.y += r - f;
    const far = LAND_EDGE;
    this.pan.set(Math.max(-far, Math.min(far, this.pan.x)), Math.max(-far, Math.min(far, this.pan.y)));
  }
  pinch(by: number): void { this.zoom = Math.max(0.6, Math.min(1.8, this.zoom / by)); }
  recentre(): void { this.pan.set(0, 0); }
  tapped(x: number, y: number): void { this.mark.position.set(x, 0.08, y); (this.mark.material as MeshBasicMaterial).opacity = 0.9; }

  // ── What just happened ───────────────────────────────────────────────────────────────────────────────────────
  happened(w: Frontier, e: FrontierEvent): void {
    const s = this.sparks;
    switch (e.type) {
      case 'shot': {
        const from = this.muzzle(e), to = new Vector3(e.x2, 1, e.y2), c = e.side === 'human' ? 0xffc060 : e.side === 'machine' ? 0x8fe0ff : 0xffa030;
        const heavy = e.by === 'lance' || e.by === 'colossus' || e.by === 'tank';
        if (e.by === 'spitter') {
          for (let i = 0; i < 6; i++) { const k = i / 6; s.one(0xb8e040, from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k + Math.sin(k * 3.14) * 1.4, from.z + (to.z - from.z) * k, 0.7, 0.18 + k * 0.2); }
          s.burst(0xb8e040, to.x, 0.6, to.z, 9, 3, 0.4, 0.5);
        } else s.line(c, from, to, heavy ? 0.16 : 0.05, heavy ? 0.28 : 0.08);
        s.one(c, from.x, from.y, from.z, heavy ? 3 : 1.5, 0.07);
        s.burst(c, to.x, to.y, to.z, heavy ? 12 : 2, heavy ? 6 : 3, 0.22, 0.25);
        break;
      }
      case 'hit': s.burst(0xff4030, e.x, 1.1, e.y, 5, 3.5, 0.3, 0.35); break;
      case 'zap': {
        let a = new Vector3(e.x1, 1.2, e.y1);
        for (let i = 1; i <= 4; i++) { const k = i / 4, j = i < 4 ? 0.7 : 0, b = new Vector3(e.x1 + (e.x2 - e.x1) * k + (Math.random() - 0.5) * j, 1.2 + (Math.random() - 0.5) * j, e.y1 + (e.y2 - e.y1) * k + (Math.random() - 0.5) * j); s.line(0x9fc8ff, a, b, 0.07, 0.16); a = b; }
        s.one(0x9fc8ff, e.x2, 1.2, e.y2, 1.8, 0.14);
        break;
      }
      case 'boom':
        s.one(e.fire ? 0xffa040 : 0xffd090, e.x, 0.8, e.y, e.r * 2.6, 0.22);
        s.burst(0xff7a28, e.x, 0.6, e.y, 26, e.r * 3, 0.8, 0.55, 5);
        s.burst(0x8a6a50, e.x, 0.6, e.y, 8, e.r * 1.4, 1.7, 0.8, -1);
        this.jolt(e.x, e.y, 0.25);
        break;
      case 'die': {
        const u = this.units.get(e.id);
        if (!e.mine && w.time - (hero(w)?.shotAt ?? -9) < 0.5) this.you.cheer();
        if (u) { u.dead = 0.01; if (!u.fig.die()) { s.burst(0xffb060, e.x, 1, e.y, 18, 5, 0.6, 0.6); u.dead = 9; } }
        s.burst(e.mine ? 0xb03020 : 0xc02818, e.x, 1, e.y, 8, 4, 0.35, 0.5);
        break;
      }
      case 'rise': this.drop(e.id); s.burst(0x70ff90, e.x, 0.4, e.y, 18, 3, 0.6, 0.9, -3); break;
      case 'built': { const b = this.stands.get(e.id); if (b && e.mine) s.burst(0xffe0a0, b.b.x, 0.4, b.b.y, 24, 5, 0.4, 0.7, 2); break; }
      case 'fell': {
        s.one(0xffb060, e.x, 1.2, e.y, 8, 0.3);
        s.burst(0xff7a28, e.x, 1, e.y, 34, 8, 1, 0.9, 6);
        s.burst(0x80685a, e.x, 1, e.y, 16, 3, 3, 1.6, -1);
        this.jolt(e.x, e.y, BUILDINGS[e.kind].job === 'heart' ? 1.1 : 0.45);
        if (!e.mine) { const o = props.rubble_heap.clone(); o.position.set(e.x, 0, e.y); o.scale.setScalar(BUILDINGS[e.kind].size * 0.7); this.scene.add(o); this.heaps.push({ o, until: w.time + 45 }); }
        break;
      }
      case 'form': { const h = hero(w); if (h) { s.one(SIDE_COLOR[h.side], h.x, 2, h.y, 14, 0.4); s.burst(SIDE_COLOR[h.side], h.x, 1.4, h.y, 60, 9, 0.7, 1, 2); this.jolt(h.x, h.y, 0.9); } break; }
      case 'won': { const l = w.lands[baseOf(w, e.on)!.land]; for (let i = 0; i < 5; i++) s.burst(0xffd060, l.x + (Math.random() - 0.5) * 12, 2, l.y + (Math.random() - 0.5) * 12, 22, 9, 0.5, 1.6, 5); break; }
    }
  }
  private jolt(x: number, y: number, by: number): void {
    const d = Math.hypot(x - this.look.x, y - this.look.z);
    if (d < 30) this.shake = Math.min(1.2, this.shake + by * (1 - d / 30));
  }
  private muzzle(e: { x1: number; y1: number; x2: number; y2: number; by: UnitKind | BuildingKind }): Vector3 {
    const a = Math.atan2(e.y2 - e.y1, e.x2 - e.x1), [up, out] = MUZZLE[e.by] ?? [1.35, 0.9];
    return new Vector3(e.x1 + Math.cos(a) * out, up, e.y1 + Math.sin(a) * out);
  }

  // ── Every frame ──────────────────────────────────────────────────────────────────────────────────────────────
  draw(w: Frontier, dt: number, real = dt): void {
    uTime.value += dt;
    if (!navigator.webdriver && this.governor.frame(real)) this.resize();
    this.move(w, dt);
    this.syncBases(w);
    this.syncUnits(w, dt);
    const you = hero(w);
    this.you.walk(you, !!you && !!this.units.get(you.id)?.fig.o.visible, dt);
    this.syncGhost(w);
    this.auras(w, dt);
    this.sparks.tick(dt);
    for (const h of this.heaps.slice()) if (h.until < w.time) { this.scene.remove(h.o); this.heaps.splice(this.heaps.indexOf(h), 1); }
    const mark = this.mark.material as MeshBasicMaterial;
    mark.opacity = Math.max(0, mark.opacity - dt * 1.4);
    this.gl.render(this.scene, this.cam);
    this.write(w);
  }

  private move(w: Frontier, dt: number): void {
    const h = hero(w) ?? heartOf(w, ME), me = baseOf(w, ME), home = me ? w.lands[me.land] : w.lands[0], upright = this.w < this.h;
    // The buttons cover the foot of the map: it sits a little higher, and smaller on a phone held sideways.
    const short = this.h < 520, up = this.mode === 'claim' || upright ? 0 : short ? 22 : 12;
    const to = this.mode === 'claim' || this.mode === 'map' ? { x: up, y: up } : this.mode === 'build' ? { x: home.x + (upright ? 8 : 3), y: home.y + (upright ? 8 : 3) } : h ?? home;
    if (w.steer.x || w.steer.y) this.pan.multiplyScalar(Math.max(0, 1 - dt * 6));
    const wide = this.mode === 'claim' || this.mode === 'map' ? FAR * (upright ? 1.2 : short && this.mode === 'map' ? 1.2 : 0.95) : this.mode === 'build' ? PLOT_VIEW * (upright ? 1.32 : 1) : NEAR * this.zoom * (w.formUntil > w.time ? 1.25 : 1);
    if (Math.abs(this.half - wide) > 0.01) { this.half += (wide - this.half) * Math.min(1, dt * 6); this.frame(); }
    const k = Math.min(1, dt * 7);
    this.look.x += (to.x + this.pan.x - this.look.x) * k;
    this.look.z += (to.y + this.pan.y - this.look.z) * k;
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const j = this.shake * this.shake * 0.5;
    this.cam.position.copy(this.look).add(EYE);
    this.cam.position.x += (Math.random() - 0.5) * j;
    this.cam.position.y += (Math.random() - 0.5) * j;
    this.cam.lookAt(this.cam.position.x - EYE.x, this.cam.position.y - EYE.y, this.cam.position.z - EYE.z);
    this.cam.updateMatrixWorld();
    // The shadow's own grid moves in whole steps, or every edge would crawl as you walk.
    const step = 1.5, sx = Math.round(this.look.x / step) * step, sz = Math.round(this.look.z / step) * step, reach = this.half > 30 ? 74 : 30;
    if (this.sun.shadow.camera.right !== reach) { Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach }); this.sun.shadow.camera.updateProjectionMatrix(); }
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx - 20, 42, sz + 33);
    // Two lamps for the two hearts nearest the middle of the screen: seven would cost every pixel seven times.
    const near = w.buildings.filter(b => BUILDINGS[b.kind].job === 'heart' && b.hp > 0).sort((a, b) => Math.hypot(a.x - this.look.x, a.y - this.look.z) - Math.hypot(b.x - this.look.x, b.y - this.look.z));
    this.lamps.forEach((l, i) => { const b = near[i]; l.intensity = b ? 38 : 0; if (b) { l.color.set(SIDE_COLOR[b.side]); l.position.set(b.x + 1.6, 3.4, b.y + 2.6); } });
  }

  private syncBases(w: Frontier): void {
    for (const base of w.bases) {
      const mine = w.buildings.filter(b => b.owner === base.id), land = w.lands[base.land];
      let p = this.patches.get(base.id);
      if (p && p.patch.side !== base.side) { this.scene.remove(p.patch.mesh, p.edge); p = undefined; }
      if (!p) {
        p = { patch: new Patch(base.side, land), edge: corners(base.side, land), sig: '' };
        this.patches.set(base.id, p);
        this.scene.add(p.patch.mesh, p.edge);
      }
      p.patch.grow(mine, w.time);
    }
    for (const [id, s] of this.stands) if (!w.buildings.includes(s.b)) { this.scene.remove(s.o); this.stands.delete(id); }
    for (const b of w.buildings) {
      let s = this.stands.get(b.id);
      if (!s) { s = { o: building(b.kind), b, dust: 0 }; s.o.position.set(b.x, 0, b.y); this.scene.add(s.o); this.stands.set(b.id, s); }
      const d = BUILDINGS[b.kind], up = Math.max(0.04, Math.min(1, 1 - (b.doneAt - w.time) / d.time)), big = 1 + 0.09 * (b.level - 1);
      s.o.scale.set(big, big * (b.hp <= 0 ? 0.16 : up), big);
      s.o.visible = Math.hypot(b.x - this.look.x, b.y - this.look.z) < this.half * 2.6 + 8;
      if (!s.o.visible) continue;
      if (up < 1 && Math.random() < 0.5) this.sparks.one(0xffd9a0, b.x + (Math.random() - 0.5) * d.size * 2, 0.3 + up * 2, b.y + (Math.random() - 0.5) * d.size * 2, 0.5, 0.6, 0, 1.4);
      if ((b.hp < b.max * 0.5 || (b.burnUntil ?? 0) > w.time) && Math.random() < 0.35) this.sparks.one(0xff7a28, b.x + (Math.random() - 0.5) * d.size, 0.8 + Math.random(), b.y + (Math.random() - 0.5) * d.size, 1, 0.7, 0, 2, 0, -1);
      animate(s.o, d.gun && b.cool > -0.5 && b.aim !== undefined && b.cool <= d.gun.every ? b.aim : undefined);
    }
  }

  private syncUnits(w: Frontier, dt: number): void {
    let rings = 0;
    const c = new Color(), looks = new Map(w.bases.map(b => [b.id, graftKey(b.mutations)]));
    for (const s of this.units.values()) s.seen = false;
    for (const u of w.units) {
      const kind = formOf(w, u);
      let s = this.units.get(u.id);
      if (s && s.kind !== kind) { this.drop(u.id); s = undefined; }
      if (!s) { s = { fig: (kind === 'hero' && this.you.figure(u.side)) || figure(kind, u.side, u.mini), kind, dead: 0, seen: true, x: u.x, y: u.y }; this.scene.add(s.fig.o); this.units.set(u.id, s); }
      s.seen = true;
      s.x = u.x;
      s.y = u.y;
      const o = s.fig.o, size = sizeOf(w, u);
      o.visible = Math.hypot(u.x - this.look.x, u.y - this.look.z) < this.half * 2.5 + 4;
      if (!o.visible) continue;
      o.position.set(u.x, 0, u.y);
      o.rotation.y = Math.PI / 2 - u.face;
      if (o.userData['size'] !== size) { o.scale.multiplyScalar(size / ((o.userData['size'] as number) ?? 1)); o.userData['size'] = size; }
      const look = looks.get(u.owner) ?? '';
      if (s.look !== look) {
        if (s.graft) o.remove(s.graft);
        s.graft = look ? grafts(baseOf(w, u.owner)!.mutations, s.fig.tall, UNITS[kind].r, u.id) : null;
        // The part is in metres, inside a body with its own scale: undo that one, keep the unit's size.
        if (s.graft) { s.graft.scale.setScalar(size / o.scale.x); o.add(s.graft); }
        s.look = look;
      }
      s.fig.pose(dt, { moving: u.moving, shotAge: w.time - u.shotAt, aim: this.aim(w, u) });
      if (rings < 80) {
        const r = UNITS[kind].r * size + 0.28;
        this.rings.setMatrixAt(rings, this.m4.makeScale(r, 1, r).setPosition(u.x, 0.06, u.y));
        this.rings.setColorAt(rings++, c.set(u.kind === 'hero' ? 0xffe0a0 : u.owner === ME ? MINE : THEIRS));
      }
    }
    for (const [id, s] of this.units) {
      if (s.seen) continue;
      if (s.graft) s.graft.visible = false;
      s.dead += dt;
      s.fig.pose(dt, { moving: 0, shotAge: 9, aim: 0 });
      if (s.dead > 2.6) s.fig.o.position.y -= dt * 0.6;
      if (s.dead > 4.2) this.drop(id);
    }
    this.rings.count = rings;
    this.rings.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
  }
  /** Take a body away, with the bone textures it held on the graphics card. */
  private drop(id: number): void {
    const s = this.units.get(id);
    if (!s) return;
    this.scene.remove(s.fig.o);
    s.fig.o.traverse(o => { if (o instanceof SkinnedMesh) o.skeleton.dispose(); });
    this.units.delete(id);
  }
  private aim(w: Frontier, u: Unit): number {
    const t = u.target ? w.units.find(x => x.id === u.target) ?? w.buildings.find(x => x.id === u.target) : undefined;
    if (!t || Math.hypot(t.x - u.x, t.y - u.y) > 16) return 0;
    const d = u.face - Math.atan2(t.y - u.y, t.x - u.x);
    return Math.atan2(Math.sin(d), Math.cos(d));
  }

  /** Mutations show on the body: a burning, freezing, sparking army looks like one. */
  private auras(w: Frontier, dt: number): void {
    const s = this.sparks, r = () => Math.random() - 0.5;
    for (const u of w.units) {
      const m = baseOf(w, u.owner)?.mutations, shown = this.units.get(u.id);
      if (!m || !shown?.fig.o.visible) continue;
      const t = shown.fig.tall * sizeOf(w, u) * 0.6, wide = UNITS[shown.kind].r * 1.5, often = (n: number) => Math.random() < n * dt;
      if (has(m, 'fire') && often(16)) s.one(0xff7020, u.x + r() * wide, t * (0.4 + Math.random()), u.y + r() * wide, 0.75, 0.5, 0, 1.8);
      if (has(m, 'ice') && often(9)) s.one(0xa8e4ff, u.x + r() * wide, t * (0.4 + Math.random()), u.y + r() * wide, 0.55, 0.8, 0, -0.5);
      if (has(m, 'zap') && often(3)) { const a = new Vector3(u.x + r() * wide, t * 1.4, u.y + r() * wide); s.line(0x9fc8ff, a, new Vector3(u.x + r() * wide * 1.6, t * 0.5, u.y + r() * wide * 1.6), 0.04, 0.12); }
      if (has(m, 'vampire') && often(5)) s.one(0xd01830, u.x + r() * wide, t, u.y + r() * wide, 0.6, 0.7, 0, 0.6);
      if (has(m, 'undead') && often(6)) s.one(0x50e070, u.x + r() * wide, 0.3, u.y + r() * wide, 0.6, 0.9, 0, 1);
      if (has(m, 'gold') && often(3)) s.one(0xffd860, u.x + r() * wide, t * 1.3, u.y + r() * wide, 0.4, 0.5);
      if (has(m, 'boom') && (uTime.value * 2.4 + u.id * 0.3) % 1 < dt * 2.4) s.one(comboOn(m, 'bombs') ? 0xff9020 : 0xff2818, u.x, t * 1.15, u.y, 1.2, 0.22);
      if (has(m, 'spikes') && often(4)) s.one(0xe8d8b0, u.x + r() * wide * 2, t * 0.8, u.y + r() * wide * 2, 0.3, 0.3);
      if (has(m, 'fast') && u.moving > 2 && often(14)) s.one(0xfff0c0, u.x + r() * 0.5, 0.35, u.y + r() * 0.5, 0.5, 0.35);
      if ((u.burnUntil ?? 0) > w.time && often(18)) s.one(0xff7020, u.x + r() * wide, t * (0.5 + Math.random()), u.y + r() * wide, 0.7, 0.4, 0, 2);
      if ((u.slowUntil ?? 0) > w.time && often(12)) s.one(0x90d8ff, u.x + r() * wide, 0.5, u.y + r() * wide, 0.6, 0.5);
    }
  }

  private syncGhost(w: Frontier): void {
    const g = this.ghost, free = this.mode === 'claim' ? new Set(freeLands(w).map(l => l.id)) : null;
    this.plots.forEach((p, i) => { p.visible = !!free?.has(i); (p.material as MeshBasicMaterial).opacity = i === this.hoverLand ? 0.6 : 0.3 + 0.12 * Math.sin(uTime.value * 3); });
    if (this.ghostBody && this.ghostBody.kind !== g?.kind) { this.scene.remove(this.ghostBody.o); this.ghostBody = null; }
    this.tile.visible = !!g;
    if (!g) return;
    if (!this.ghostBody) { this.ghostBody = { kind: g.kind, o: building(g.kind) }; this.scene.add(this.ghostBody.o); }
    const d = BUILDINGS[g.kind], at = snap(w.lands[baseOf(w, ME)!.land], d.size, g.x, g.y);
    this.ghostBody.o.position.set(at.x, 0.35 + 0.15 * Math.sin(uTime.value * 4), at.y);
    this.tile.position.set(at.x, 0.07, at.y);
    this.tile.scale.set(d.size * TILE, d.size * TILE, 1);
    (this.tile.material as MeshBasicMaterial).color.set(canPlace(w, ME, g.kind, at.x, at.y) ? CANNOT : CAN);
  }

  // ── Names and bars ───────────────────────────────────────────────────────────────────────────────────────────
  private write(w: Frontier): void {
    const g = this.pen, far = this.half > 30;
    g.clearRect(0, 0, this.w, this.h);
    g.textAlign = 'center';
    g.lineJoin = 'round';
    const on = (p: { x: number; y: number }) => p.x > -40 && p.y > -40 && p.x < this.w + 40 && p.y < this.h + 40;
    const say = (text: string, x: number, y: number, size: number, color: string) => {
      g.font = `700 ${size}px Cinzel, Georgia, serif`;
      g.strokeStyle = 'rgb(8 6 5 / 0.9)';
      g.lineWidth = 4;
      g.strokeText(text, x, y);
      g.fillStyle = color;
      g.fillText(text, x, y);
    };
    const bar = (x: number, y: number, wide: number, share: number, color: string) => {
      g.fillStyle = 'rgb(8 6 5 / 0.85)';
      g.fillRect(x - wide / 2 - 1.5, y - 1.5, wide + 3, 8);
      g.fillStyle = color;
      g.fillRect(x - wide / 2, y, wide * Math.max(0, Math.min(1, share)), 5);
    };
    if (!far) {
      for (const u of w.units) {
        const s = this.units.get(u.id);
        if (!s?.fig.o.visible || (u.kind !== 'hero' && u.hp >= u.max)) continue;
        const p = this.screen(u.x, s.fig.tall * sizeOf(w, u) + 0.5, u.y);
        if (on(p)) bar(p.x, p.y, UNITS[s.kind].room > 1 || u.kind === 'hero' ? 46 : 26, u.hp / u.max, u.owner === ME ? 'rgb(95 212 196)' : 'rgb(232 72 48)');
        if (u.kind === 'hero' && on(p)) {
          if (this.labels.level) say(this.labels.level, p.x, p.y - 6, 12, 'rgb(255 200 90)');
          say(this.labels.you, p.x, p.y - (this.labels.level ? 21 : 7), 15, 'rgb(255 232 190)');
        }
      }
      for (const b of w.buildings) {
        const s = this.stands.get(b.id), d = BUILDINGS[b.kind];
        if (!s?.o.visible || (b.hp >= b.max && b.doneAt <= w.time)) continue;
        const p = this.screen(b.x, d.size === 1 ? 3 : 4, b.y);
        if (!on(p)) continue;
        if (b.doneAt > w.time) bar(p.x, p.y, 54, 1 - (b.doneAt - w.time) / d.time, 'rgb(255 208 110)');
        else bar(p.x, p.y, d.job === 'heart' ? 90 : 44, b.hp / b.max, b.owner === ME ? 'rgb(95 212 196)' : 'rgb(232 72 48)');
      }
      for (const j of w.jobs) {
        const b = w.buildings.find(x => x.id === j.from);
        if (!b || j.doneAt - w.time > j.time) continue;
        const p = this.screen(b.x, b.level + 3.4, b.y);
        if (on(p)) bar(p.x, p.y, 54, 1 - (j.doneAt - w.time) / j.time, 'rgb(255 208 110)');
      }
    }
    for (const base of w.bases) {
      if (base.id === ME && !far) continue;
      const l = w.lands[base.land], p = this.screen(l.x, far ? 5 : 7.5, l.y), small = far && this.w < 700;
      if (!on(p)) continue;
      const down = base.beaten || base.shieldUntil > w.time;
      say(this.labels.name(base.id), p.x, p.y, small ? 14 : 17, down ? 'rgb(170 160 145)' : `#${new Color(SIDE_COLOR[base.side]).lerp(new Color(0xffffff), 0.35).getHexString()}`);
      if (base.id !== ME && !down) this.skulls(p.x, p.y + 15, Math.min(3, base.level));
    }
    if (this.mode === 'claim') for (const l of freeLands(w)) { const p = this.screen(l.x, 0, l.y), s = 1 + 0.05 * Math.sin(uTime.value * 3); say(this.labels.pick, p.x, p.y + 5, (this.w < 700 ? 15 : 20) * s, 'rgb(255 240 205)'); }
  }
  /** How hard a neighbour is: one mark for each level, three at most. */
  private skulls(x: number, y: number, n: number): void {
    const g = this.pen;
    for (let i = 0; i < n; i++) {
      const cx = x + (i - (n - 1) / 2) * 15;
      g.fillStyle = 'rgb(240 226 200)';
      g.beginPath();
      g.arc(cx, y, 5.5, 0, 7);
      g.fill();
      g.fillRect(cx - 3, y + 2, 6, 6);
      g.fillStyle = 'rgb(16 12 10)';
      g.fillRect(cx - 3.2, y - 1.5, 2.4, 2.6);
      g.fillRect(cx + 0.8, y - 1.5, 2.4, 2.6);
    }
  }

  // ── Pictures for the buttons ─────────────────────────────────────────────────────────────────────────────────
  /** A photograph of a building or a unit, taken with this same renderer. Call `resize` when the last one is done. */
  portrait(what: BuildingKind | UnitKind, side: Side): string {
    const px = 176, scene = new Scene(), cam = new OrthographicCamera(-1, 1, 1, -1, 1, 60), isB = what in BUILDINGS;
    let o: Object3D, wide: number, mid: number;
    if (isB) { const k = what as BuildingKind; o = building(k); wide = [0, 1.75, 2.75, 4.3][BUILDINGS[k].size]; mid = [0, 1.1, 1.4, 2.4][BUILDINGS[k].size]; } else {
      const f = figure(what as UnitKind, side);
      f.pose(0.4, { moving: 0, shotAge: 9, aim: 0 });
      o = f.o;
      wide = f.tall * 0.62;
      mid = f.tall * 0.5;
      if (what === 'tank') wide = 1.9;
      if (what === 'colossus') wide = 3.8;
      if (what === 'sentinel') wide = 1.9;
      if (what === 'behemoth') wide = 4.6;
      if (what === 'juggernaut') wide = 2.5;
      o.rotation.y = 0.45;
    }
    const sun = new DirectionalLight(0xffe6c4, 3.4), rim = new DirectionalLight(SIDE_COLOR[side], 2.2);
    sun.position.set(2, 6, 7);
    rim.position.set(-6, 3, -4);
    scene.environment = this.scene.environment;
    scene.environmentIntensity = 0.5;
    scene.add(o, sun, rim, new HemisphereLight(0xb0bcd8, 0x5a4632, 1.5));
    cam.left = -wide; cam.right = wide; cam.top = wide; cam.bottom = -wide;
    cam.updateProjectionMatrix();
    cam.position.set(14, 13, 18);
    cam.position.y += mid;
    cam.lookAt(0, mid, 0);
    this.gl.setPixelRatio(1);
    this.gl.setSize(px, px, false);
    this.gl.setClearColor(0, 0);
    this.gl.shadowMap.enabled = false;
    this.gl.render(scene, cam);
    this.gl.shadowMap.enabled = true;
    const c = document.createElement('canvas');
    c.width = c.height = px;
    c.getContext('2d')!.drawImage(this.canvas, 0, 0, px, px);
    this.gl.setClearColor(0x0b0a09, 1);
    return c.toDataURL('image/webp', 0.9);
  }

  counts(): { calls: number; triangles: number } { return { calls: this.gl.info.render.calls, triangles: this.gl.info.render.triangles }; }
  lite(): boolean { return tools.lite; }
  dispose(): void { freeGpu(); this.gl.dispose(); this.gl.forceContextLoss(); }
}

/** Where a shot leaves from: metres up, and out toward what it hits. */
const MUZZLE: Partial<Record<UnitKind | BuildingKind, readonly [number, number]>> = {
  turret: [1.45, 1.7], lance: [1.85, 2.2], spitter: [2.35, 1.4], tank: [1.2, 2.4], juggernaut: [2.2, 1.6], sentinel: [1.7, 1.9], drone: [2, 0.6], colossus: [3.4, 2.6], rifle: [1.35, 0.9],
};
