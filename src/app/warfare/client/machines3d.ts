/**
 * machines3d.ts — the machines, the third side (docs/warfare/design/machines.md), as you see them: loaded when the first
 * one is about and not before, moved by code, and broken down each in its own way.
 *
 * Android: the soldiers' skeleton and clips with a gun in hand (models.ts). The others have no clips at all: their feet
 * stay where they stand and step in turn (machine-rig.ts), the turret looks before the body turns, wheels roll by the
 * ground they cover, the drone leans into its flight. Until a model is here, or if it never comes, plain shapes with the
 * same bones stand in (machine-standins.ts). What their events look like is fx/machine-fx.ts.
 *
 * One draw call a machine (and its shadow's), one for all rotor discs, one for all warnings on the ground.
 */
import {
  AdditiveBlending, CircleGeometry, Color, Euler, Group, InstancedMesh, type Material, Matrix4, type Mesh, MeshBasicMaterial, type MeshStandardMaterial, type Object3D, Quaternion, type Scene, type SkinnedMesh, Vector3,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { isMachine, type MachineEvent, type MachineKind, MACHINES } from '../sim/machines';
import { TILE } from '../sim/rules';
import type { World, Zombie } from '../sim/world';
import { animateSoldier, makeSoldierMesh } from './figures';
import type { CombatFx } from './fx/combat-fx';
import { edgeLit } from './fx/figure-light';
import { MachineFx, type P3 } from './fx/machine-fx';
import { Gait, type GaitLook, Rig } from './machine-rig';
import { standIn } from './machine-standins';
import { animateSoldierModel, fallModel, kick, modelRig, type WarModels } from './models';

const KINDS: readonly MachineKind[] = ['android', 'drone', 'sentinel', 'mender', 'colossus'];

/** Metres to tiles, the figures' own scale (models.ts FIGURE_SCALE): beside a soldier each stands as tall as it should. */
const SCALE = 0.82;
/** The gun an android holds: the soldiers' own rifle, as the sim has it. */
const ANDROID_GUN = 'ridgeback';
/** How high the drone's belly flies, in metres: over a soldier's head, under a wall's top. */
const HOVER = 1.55;
/** How long a wreck lies there (s), and how many at once; then it sinks like every other body (scene3d.ts). */
const WRECK_S = 20, WRECKS = 10;
/** A colossus on its knees goes up after this long. */
const BLOW_S = 1.25;
/** Below this share of its health a machine smokes. */
const HURT = 0.4;
/** The weld and the drone's mark go on this long after the last word of them. */
const WELD_S = 0.45, MARK_S = 4;
const BOOT_S = 1.1;
/** Where the health bar hangs over each (tiles up), and how wide it is (px); the machines' own cold colour. */
export const MACHINE_BAR: Readonly<Record<MachineKind, { up: number; wide: number }>> = { android: { up: 1.5, wide: 26 }, drone: { up: 1.75, wide: 22 }, sentinel: { up: 1.75, wide: 38 }, mender: { up: 1.35, wide: 26 }, colossus: { up: 3.7, wide: 64 } };
export const MACHINE_BAR_COLOR = '#8fb4c8';

const GAITS: Readonly<Record<'sentinel' | 'colossus', GaitLook>> = {
  sentinel: { drift: 0.42, quick: 0.13, slow: 0.26, lift: 0.26 },
  colossus: { drift: 0.72, quick: 0.3, slow: 0.62, lift: 0.42 },
};
/** How quickly the body turns and the turret (rad/s), tiles its feet move with it. */
const TURN: Readonly<Record<MachineKind, { body: number; turret: number }>> = {
  android: { body: 9, turret: 9 }, drone: { body: 6, turret: 6 }, sentinel: { body: 2.6, turret: 6.5 }, mender: { body: 5, turret: 5 }, colossus: { body: 1.6, turret: 3 },
};
const LEGS: Readonly<Partial<Record<MachineKind, readonly (readonly [string, number])[]>>> = { sentinel: [['1', 0], ['2', 1], ['3', 1], ['4', 0]], colossus: [['l', 0], ['r', 1]] };
const NAMES = /^(root|body|eye|turret|barrel|head|core|(rotor|wheel|hip|knee|foot|cannon|arm|elbow|tip)_\w+)$/;

interface Mech {
  id: number; kind: MachineKind; fig: Group; rig: Rig | null; gait: Gait | null;
  /** Plain shapes, waiting for the model. */
  stand: boolean;
  x: number; z: number; vx: number; vz: number; ax: number; az: number;
  yaw: number; turret: number; look: number | null;
  /** Shot just now (1 … 0), a spring for the body's weight, wheels' turn, rotors' turn. */
  recoil: number; bob: number; bobV: number; roll: number; spin: number;
  /** A round's push (tiles), dying away. */
  jx: number; jz: number;
  boot: number; brace: number; seen: boolean; hp: number;
  act: { what: 'aim' | 'stomp' | 'sweep'; at: number; lands: number; x: number; z: number; x2: number; z2: number; r: number; done: boolean } | null;
  weld: { x: number; z: number; until: number } | null;
}
interface Wreck { m: Mech; age: number; dx: number; dz: number; blown: boolean; bounces: number; y: number; vy: number; spun: number; next: number }

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const towards = (a: number, b: number, most: number) => a + clamp(wrap(b - a), -most, most);
const ease = (k: number) => { const c = clamp(k, 0, 1); return c * c * (3 - 2 * c); };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** What the scene lends: who is on screen and in sight, and the street's light for a material. */
export interface Eyes { near(x: number, y: number): boolean; seen(x: number, y: number): boolean; day: number; show(fig: Group, on: boolean): void }

export class MachineArt {
  /** Every machine standing, by its id in the world (the scene lights and uncovers them with the other figures). */
  readonly figs = new Map<number, Group>();
  private readonly mechs = new Map<number, Mech>();
  private wrecks: Wreck[] = [];
  /** Broken, by id: when, and the way the blow went. Its body falls as soon as it leaves the world. */
  private readonly kills = new Map<number, { at: number; dx: number; dz: number }>();
  private marks: { who: string; until: number; since: number }[] = [];
  private readonly fx: MachineFx;
  private readonly files = new Map<MachineKind, Object3D | null>();
  private readonly tips = new Map<string, Vector3>();
  private asked = false;
  /** Told as a blow comes down (world px): the street shakes and is heard (client/game.ts). */
  landed: (what: 'stomp' | 'sweep', at: { x: number; y: number }) => void = () => undefined;
  private readonly dead = new Map<Material, MeshStandardMaterial>();
  private readonly blur: InstancedMesh<CircleGeometry, MeshBasicMaterial>;
  private readonly lights = new Set<MeshStandardMaterial>();

  constructor(private readonly scene: Scene, private readonly combat: CombatFx, private readonly models: () => WarModels | null, private readonly dress: (m: Material) => void, private readonly whereIs: (soldier: string) => { x: number; z: number } | null) {
    this.fx = new MachineFx(scene, combat);
    this.blur = new InstancedMesh(new CircleGeometry(1, 18).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0x9fb4c4, transparent: true, opacity: 0.2, depthWrite: false, blending: AdditiveBlending }), 96);
    this.blur.frustumCulled = false;
    this.blur.visible = false;
    this.blur.renderOrder = 3;
    scene.add(this.blur);
  }

  // ── Files ─────────────────────────────────────────────────────────────────

  /** The first machine is about: fetch the five models. */
  private load(): void {
    const models = this.models();
    if (this.asked || !models) return;
    this.asked = true;
    for (const kind of KINDS) void models.machine(kind).then(g => {
      if (kind !== 'android') g?.scene.traverse(o => { const mat = (o as Mesh).material as MeshStandardMaterial | undefined; if (mat?.isMeshStandardMaterial) this.lights.add(mat); });
      this.files.set(kind, g?.scene ?? null);
    });
  }
  /** Every model is here, or is known not to come (tests and pictures wait for it). */
  private get ready(): boolean { return this.files.size === KINDS.length; }
  private get real(): string[] { return [...this.files].flatMap(([k, f]) => (f ? [k] : [])); }

  /** For the browser tests: who is drawn, where their feet stand, what lies broken. */
  view(): { ready: boolean; real: string[]; wrecks: number; at: { id: number; kind: MachineKind; x: number; z: number; feet: { x: number; z: number; up: number }[] }[] } {
    return { ready: this.ready, real: this.real, wrecks: this.wrecks.length, at: [...this.mechs.values()].filter(m => m.seen).map(m => ({ id: m.id, kind: m.kind, x: m.x, z: m.z, feet: (m.gait?.feet ?? []).map(f => ({ x: f.x, z: f.z, up: f.up })) })) };
  }

  private build(z: Zombie, kind: MachineKind): Mech {
    const file = this.files.get(kind) ?? null, fig = kind === 'android' ? this.androidFigure(!!file) : new Group();
    let rig: Rig | null = null, gait: Gait | null = null;
    if (kind !== 'android') {
      const model = file ? cloneSkinned(file) : standIn(kind), inner = new Group();
      rig = new Rig(model, n => NAMES.test(n));
      inner.rotation.y = Math.PI / 2; // models face +z, figures +x
      inner.scale.setScalar(SCALE);
      inner.add(model);
      fig.add(inner);
      const legs = LEGS[kind];
      if (legs && rig.has(`foot_${legs[0][0]}`)) gait = new Gait(legs.map(([n, group]) => { const f = rig!.made(`foot_${n}`)!; return { ahead: f.z * SCALE, side: -f.x * SCALE, group }; }), GAITS[kind as 'sentinel' | 'colossus']);
    }
    fig.traverse(o => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false; // bounds are those of the pose it was made in, and they are few
      if (!file && kind !== 'android' && (mesh.material as MeshStandardMaterial).isMeshStandardMaterial) { edgeLit(mesh.material as MeshStandardMaterial, 'soldier'); this.dress(mesh.material as Material); }
    });
    const yaw = z.aim ?? z.wander;
    return {
      id: z.id, kind, fig, rig, gait, stand: !file, x: z.x / TILE, z: z.y / TILE, vx: 0, vz: 0, ax: 0, az: 0, yaw, turret: yaw, look: null,
      recoil: 0, bob: 0, bobV: 0, roll: 0, spin: Math.random() * 6, jx: 0, jz: 0, boot: 1, brace: 0, seen: false, hp: 1, act: null, weld: null,
    };
  }

  private androidFigure(real: boolean): Group {
    return (real ? this.models()?.android() : null) ?? makeSoldierMesh(false);
  }

  // ── News ──────────────────────────────────────────────────────────────────

  event(e: MachineEvent, t: number): void {
    const m = this.mechs.get(e.id), x = e.x / TILE, z = e.y / TILE, x2 = (e.x2 ?? e.x) / TILE, z2 = (e.y2 ?? e.y) / TILE;
    if (m && e.x2 !== undefined) m.look = Math.atan2(z2 - z, x2 - x);
    if ((e.what === 'aim' || e.what === 'stomp' || e.what === 'sweep') && e.at !== undefined && e.lands !== undefined) {
      const r = (e.r ?? TILE / 2) / TILE;
      if (e.what === 'stomp') this.fx.warn(e.id, x, z, r, e.at, e.lands); else this.fx.warn(e.id, x, z, r, e.at, e.lands, x2, z2);
      if (m) m.act = { what: e.what, at: e.at, lands: e.lands, x, z, x2, z2, r, done: false };
      return;
    }
    if (e.what === 'down') {
      const by = e.who ? this.whereIs(e.who) : null, d = by ? Math.hypot(x - by.x, z - by.z) || 1 : 1;
      this.kills.set(e.id, { at: t, dx: by ? (x - by.x) / d : 0, dz: by ? (z - by.z) / d : 0 });
      return;
    }
    if (e.what === 'mark') {
      const who = e.who ?? '';
      this.marks = this.marks.filter(k => k.who !== who);
      this.marks.push({ who, since: t, until: e.lands ?? t + MARK_S });
      return;
    }
    if (!m) return;
    if (e.what === 'boot') { m.boot = 0; if (m.seen) this.fx.boot(x, z, m.kind === 'colossus' ? 2.4 : 1.1); return; }
    if (e.what === 'beam' || e.what === 'mend') {
      if (m.kind === 'drone') { m.recoil = 1; if (m.seen) this.fx.zap(this.point(m, 'eye'), { x: x2, y: 0.95, z: z2 }); }
      else m.weld = { x: x2, z: z2, until: Math.max(e.lands ?? 0, t + WELD_S) };
      return;
    }
    if (e.what !== 'shot') return;
    m.recoil = 1;
    if (!m.seen) return;
    if (m.kind === 'drone') { this.fx.zap(this.point(m, 'eye'), { x: x2, y: 0.95, z: z2 }); return; }
    if (m.kind === 'android') {
      kick(m.fig, ANDROID_GUN);
      const muzzle = this.models()?.muzzle(m.fig), d = Math.hypot(x2 - x, z2 - z) || 1;
      const from = muzzle && Math.hypot(muzzle.x - x, muzzle.z - z) < 1.6 ? { x: muzzle.x, y: muzzle.y, z: muzzle.z } : { x: x + (x2 - x) / d * 0.5, y: 0.92, z: z + (z2 - z) / d * 0.5 };
      this.ended(x, z, x2, z2);
      this.fx.shot(from, { x: x2, y: 0.9, z: z2 }, 0, false);
      return;
    }
    this.fx.shot(this.point(m, 'barrel'), { x: x2, y: 0.5, z: z2 }, 1, true);
  }

  /** Leave the shot's end for the fight's own hit or wall marks to find. */
  private ended(x: number, z: number, x2: number, z2: number): void {
    const d = Math.hypot(x2 - x, z2 - z) || 1;
    this.combat.ends.push({ x: x2, z: z2, h: 0.92, dx: (x2 - x) / d, dz: (z2 - z) / d, wall: true });
  }

  /** The machine a hit at (x, z) belongs to; one of the dead beside it bleeds as ever. */
  private at(x: number, z: number): Mech | null {
    let best: Mech | null = null, near = 1;
    for (const m of this.mechs.values()) { const d = Math.hypot(m.x - x, m.z - z) / (MACHINES[m.kind].radius / TILE + 0.35); if (d < near) { near = d; best = m; } }
    return best;
  }

  /** A bullet hit something at world (px): true if it was a machine, and then the sparks are drawn. */
  hit(x: number, y: number): boolean {
    const m = this.at(x / TILE, y / TILE);
    if (!m) return false;
    const shot = this.combat.ends.find(e => Math.hypot(e.x - x / TILE, e.z - y / TILE) < 0.6), dx = shot?.dx ?? 0, dz = shot?.dz ?? 0;
    // From behind, on the two that keep their core there (sim/machines.ts counts it double).
    const core = (m.kind === 'sentinel' || m.kind === 'colossus') && dx * Math.cos(m.yaw) + dz * Math.sin(m.yaw) > 0.5;
    if (m.seen) this.fx.hit(x / TILE, y / TILE, core);
    const k = m.kind === 'colossus' ? 0.01 : m.kind === 'drone' ? 0.1 : 0.03;
    m.jx = clamp(m.jx + dx * k, -0.15, 0.15); m.jz = clamp(m.jz + dz * k, -0.15, 0.15);
    return true;
  }

  /** A soldier on the machines' side was hit at world (px): plate, like theirs. */
  spark(x: number, y: number): void { this.fx.hit(x / TILE, y / TILE, false); }

  // ── Frame ─────────────────────────────────────────────────────────────────

  update(world: World, t: number, dt: number, eyes: Eyes): void {
    const here = new Set<number>();
    for (const z of world.zombies) {
      if (!isMachine(z)) continue;
      here.add(z.id);
      this.load();
      let m = this.mechs.get(z.id);
      if (m?.stand && this.files.get(m.kind)) { this.scene.remove(m.fig); const old = m; m = Object.assign(this.build(z, m.kind), { yaw: old.yaw, turret: old.turret, act: old.act, boot: old.boot }); this.keep(m); }
      if (!m) this.keep(m = this.build(z, z.kind));
      this.move(m, z, world, t, dt, eyes);
    }
    for (const [id, k] of this.kills) if (Math.abs(t - k.at) > 1) this.kills.delete(id);
    for (const [id, m] of this.mechs) {
      if (here.has(id)) continue;
      this.mechs.delete(id); this.figs.delete(id);
      this.fx.callOff(id);
      const k = this.kills.get(id);
      if (!k || !m.seen) { this.scene.remove(m.fig); continue; }
      this.kills.delete(id);
      this.wreck(m, k);
    }
    this.breakDown(t, dt, eyes);
    this.marked(world, t, dt, eyes);
    this.fx.update(t);
    this.rotors();
    for (const m of this.lights) m.emissiveIntensity = 1.7 - 0.8 * eyes.day;
  }

  private keep(m: Mech): void { this.mechs.set(m.id, m); this.figs.set(m.id, m.fig); }

  private move(m: Mech, z: Zombie, world: World, t: number, dt: number, eyes: Eyes): void {
    const x = z.x / TILE, y = z.y / TILE, first = !m.seen;
    m.seen = eyes.near(z.x, z.y) && eyes.seen(z.x, z.y);
    eyes.show(m.fig, m.seen);
    const far = Math.hypot(x - m.x, y - m.z), k = 1 - Math.exp(-dt * 12);
    if (dt > 0) {
      const vx = far > 1.5 ? 0 : (x - m.x) / dt, vz = far > 1.5 ? 0 : (y - m.z) / dt, wasX = m.vx, wasZ = m.vz;
      m.vx += (vx - m.vx) * k; m.vz += (vz - m.vz) * k;
      m.ax += ((m.vx - wasX) / dt - m.ax) * k; m.az += ((m.vz - wasZ) / dt - m.az) * k;
    }
    m.x = x; m.z = y;
    m.hp = z.hp / (z.maxHp || 1);
    const speed = Math.hypot(m.vx, m.vz), turn = TURN[m.kind];
    if (m.act && t > m.act.lands + 0.5) m.act = null;
    if (m.weld && t > m.weld.until) m.weld = null;
    // Where it looks: down its line, at whoever it is after, at its work, or where it goes.
    const target = z.targetId ? world.soldiers.get(z.targetId) : null;
    const eye = m.act && m.act.what !== 'stomp' ? Math.atan2(m.act.z2 - m.act.z, m.act.x2 - m.act.x) : z.aim ?? (target ? Math.atan2(target.y - z.y, target.x - z.x) : m.weld ? Math.atan2(m.weld.z - m.z, m.weld.x - m.x) : speed > 0.25 ? Math.atan2(m.vz, m.vx) : m.turret);
    const dazed = (z.dazedUntil ?? 0) > t;
    if (!dazed) {
      m.turret = towards(m.turret, eye, turn.turret * dt);
      // A turret looks first and the body follows, or keeps to its road; without one the whole of it turns.
      const wants = m.gait ? (Math.abs(wrap(m.turret - m.yaw)) > 0.5 || speed < 0.2 ? m.turret : Math.atan2(m.vz, m.vx)) : m.kind === 'mender' && speed > 0.4 && !m.weld ? Math.atan2(m.vz, m.vx) : m.turret;
      m.yaw = m.gait || m.kind === 'mender' ? towards(m.yaw, wants, turn.body * dt) : m.turret;
    }
    if (first) { m.gait?.forget(); m.yaw = m.turret = eye; }
    m.recoil = Math.max(0, m.recoil - dt * (m.kind === 'colossus' ? 2 : m.kind === 'sentinel' ? 3 : 7));
    m.jx *= Math.exp(-dt * 9); m.jz *= Math.exp(-dt * 9);
    m.boot = Math.min(1, m.boot + dt / BOOT_S);
    this.lands(m, t);
    if (!m.seen) return;
    m.fig.position.set(x + m.jx, 0, y + m.jz);
    m.fig.rotation.y = -m.yaw;
    if (m.kind === 'android') this.android(m, speed, t, dt);
    else this.pose(m, t, dt, speed, dazed ? 1 : 0);
    if (m.hp < HURT || dazed) this.ailing(m, dt, dazed);
    if (m.weld) {
      const tips = ['tip_l', 'tip_r'].filter(n => m.rig?.has(n)).map(n => this.point(m, n));
      if (tips.length) this.fx.weld(tips, { x: m.weld.x, y: 0.75, z: m.weld.z }, dt);
    }
  }

  private android(m: Mech, speed: number, t: number, dt: number): void {
    if (!modelRig(m.fig)) { animateSoldier(m.fig, t, speed > 0.2, 'stand', dt); return; }
    this.models()?.holdGun(m.fig, ANDROID_GUN);
    animateSoldierModel(m.fig, speed > 0.25 ? { speed, turn: wrap(Math.atan2(m.vz, m.vx) - m.yaw) } : null, 'stand', false, dt);
  }

  /** The blow that was shown comes down: this is the moment. */
  private lands(m: Mech, t: number): void {
    const a = m.act;
    if (!a || a.done || t < a.lands) return;
    a.done = true;
    if (t > a.lands + 0.4) return;
    if (a.what !== 'aim') this.landed(a.what, { x: a.x * TILE, y: a.z * TILE });
    if (!m.seen) return;
    if (a.what === 'stomp') { m.bobV -= 3; this.fx.stomp(a.x, a.z, a.r); }
    if (a.what === 'sweep') { m.recoil = 1; this.fx.sweep([this.point(m, 'cannon_l'), this.point(m, 'cannon_r')], { x: a.x, y: 0, z: a.z }, { x: a.x2, y: 0, z: a.z2 }); }
  }

  /** Stand, walk, look and shoot, for everything but the android. */
  private pose(m: Mech, t: number, dt: number, speed: number, dazed: number): void {
    const rig = m.rig!, c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    // Speed and push as the body feels them: ahead, and to its left (model x).
    const ahead = m.vx * c + m.vz * s, left = m.vx * s - m.vz * c, pushAhead = m.ax * c + m.az * s, pushLeft = m.ax * s - m.az * c;
    // The body's weight on its legs: a spring that every footfall and shot sets off.
    const stiff = m.kind === 'colossus' ? 60 : 130, damp = m.kind === 'colossus' ? 9 : 13;
    m.bobV += (-stiff * m.bob - damp * m.bobV) * Math.min(dt, 0.05);
    m.bob = clamp(m.bob + m.bobV * Math.min(dt, 0.05), -0.25, 0.2);
    rig.rest();
    const up = ease(m.boot), look = -wrap(m.turret - m.yaw);
    if (m.kind === 'drone') {
      const flutter = Math.sin(t * 2.1 + m.id) * 0.06 + Math.sin(t * 5.3 + m.id * 2) * 0.02;
      rig.shift('root', Math.sin(t * 1.3 + m.id) * 0.05, HOVER * up + flutter - 0.35 * dazed + m.recoil * 0.05, -m.recoil * 0.12);
      rig.turn('body', X, clamp(ahead * 0.11 + pushAhead * 0.02, -0.55, 0.55) - m.recoil * 0.25);
      rig.turn('body', Z, clamp(left * -0.12 - pushLeft * 0.02, -0.6, 0.6) + dazed * Math.sin(t * 9) * 0.25);
      m.spin += dt * 38 * up;
      for (let i = 1; i <= 4; i++) rig.turn(`rotor_${i}`, Y, m.spin * (i === 1 || i === 4 ? 1 : -1) + i);
      rig.turn('eye', X, 0.25);
      rig.solve();
      return;
    }
    if (m.kind === 'mender') { this.mender(m, t, dt, ahead, pushAhead, dazed, up); return; }
    // On legs.
    const big = m.kind === 'colossus', act = m.act, windUp = act ? clamp((t - act.at) / (act.lands - act.at), 0, 1) : 0, still = act && t < act.lands + 0.25;
    m.brace += ((still && act.what !== 'stomp' ? 1 : 0) - m.brace) * (1 - Math.exp(-dt * 7));
    const down = m.gait?.step(m.x, m.z, m.yaw, m.vx, m.vz, dt) ?? [];
    for (const f of down) { m.bobV -= big ? 1.1 : 0.45; this.combat.step(f.x, f.z); if (big) { this.combat.step(f.x + 0.2, f.z); this.combat.step(f.x - 0.15, f.z + 0.2); } }
    const feet = m.gait?.feet ?? [], hip = rig.made('body')!.y;
    // The body leans to the feet that carry it: a biped steps over the one on the ground.
    let fx = 0, fz = 0, weight = 0;
    for (const f of feet) { const w = f.up > 0.01 ? 0.15 : 1; fx += f.x * w; fz += f.z * w; weight += w; }
    const over = weight ? this.toModel(m, fx / weight, 0, fz / weight) : null, sway = big ? 0.4 : 0.28;
    const stomp = act?.what === 'stomp' ? (t < act.lands ? ease(windUp / 0.8) : Math.max(0, 1 - (t - act.lands) / 0.12) * 0) : 0;
    const sink = -(1 - up) * hip * 0.55 - m.brace * hip * (big ? 0.1 : 0.16) - dazed * hip * 0.2 - Math.min(0.06, speed * 0.02);
    rig.shift('body', (over ? clamp(over.x * sway, -0.35, 0.35) : 0) + (stomp ? 0.22 * stomp : 0), m.bob + sink + (still ? 0 : Math.sin(t * 1.7 + m.id) * 0.008), (over ? clamp(over.z * sway, -0.3, 0.3) : 0) - m.recoil * (big ? 0.12 : 0.1));
    const lifted = big && feet.length === 2 ? feet[0].up - feet[1].up : 0;
    rig.turn('body', X, clamp(pushAhead * 0.012 + speed * 0.03, -0.12, 0.14) - m.recoil * 0.09 + dazed * 0.12 - stomp * 0.12);
    rig.turn('body', Z, clamp(-pushLeft * 0.012, -0.1, 0.1) - lifted * 0.09 - stomp * 0.1 + dazed * Math.sin(t * 7) * 0.05);
    rig.turn('turret', Y, clamp(look, -2.6, 2.6) + (dazed ? Math.sin(t * 3) * 0.4 : 0) + (speed < 0.1 && !act ? Math.sin(t * 0.7 + m.id) * 0.05 : 0));
    rig.turn('turret', X, stomp * 0.12 + (1 - up) * 0.35);
    // A shiver runs down the barrel as it charges, and it is thrown back by the shot.
    const shiver = act && t < act.lands && act.what !== 'stomp' ? windUp * windUp * 0.012 : 0;
    for (const [n, kickBack] of [['barrel', 0.34], ['cannon_l', 0.42], ['cannon_r', 0.42]] as const) rig.shift(n, rnd(-shiver, shiver), rnd(-shiver, shiver), -(m.recoil ** 2) * kickBack - (act?.what === 'aim' ? windUp * 0.06 : 0));
    if (big) for (const n of ['cannon_l', 'cannon_r']) rig.turn(n, X, act?.what === 'sweep' ? 0.12 * m.brace : 0.05);
    rig.solve();
    this.legs(m, stomp);
  }

  /** Every foot to where it stands, whatever the body does above it. `stomp` lifts the right one. */
  private legs(m: Mech, stomp = 0, slide?: (i: number, p: Vector3) => void): void {
    const legs = LEGS[m.kind]!, rig = m.rig!;
    m.gait?.feet.forEach((f, i) => {
      const n = legs[i][0], made = rig.made(`foot_${n}`)!, p = this.toModel(m, f.x, 0, f.z), high = stomp && i === 1 ? stomp * 0.75 : 0;
      p.y = made.y + f.up / SCALE + high;
      if (high) p.z += 0.35 * stomp;
      slide?.(i, p);
      const toe = f.k < 1 && m.kind === 'colossus' ? Math.sin(f.k * Math.PI * 2) * 0.3 : -high * 0.35;
      rig.reach(`hip_${n}`, `knee_${n}`, `foot_${n}`, p, new Quaternion().setFromEuler(new Euler(toe, -wrap(f.yaw - m.yaw), 0, 'YXZ')));
    });
  }

  private mender(m: Mech, t: number, dt: number, ahead: number, pushAhead: number, dazed: number, up: number): void {
    const rig = m.rig!, r = (rig.made('wheel_1')?.y || 0.17) * SCALE;
    const turning = wrap(m.turret - m.yaw) * 0.6;
    m.roll += ahead / r * dt;
    rig.shift('body', 0, m.bob - (1 - up) * 0.25 - dazed * 0.08 + Math.sin(m.roll * 1.3) * 0.008 * Math.min(1, Math.abs(ahead)), 0);
    rig.turn('body', X, clamp(-pushAhead * 0.03, -0.16, 0.16) + dazed * 0.15);
    rig.turn('body', Z, clamp(turning * 0.12, -0.1, 0.1));
    for (let i = 1; i <= 4; i++) rig.turn(`wheel_${i}`, X, m.roll);
    const w = m.weld ? this.toModel(m, m.weld.x, 0.75, m.weld.z) : null;
    rig.turn('head', Y, w ? clamp(Math.atan2(w.x, w.z), -1.2, 1.2) : Math.sin(t * 0.9 + m.id) * 0.35);
    rig.turn('head', X, w ? 0.25 : dazed * 0.5);
    rig.solve();
    m.brace += ((w ? 1 : 0) - m.brace) * (1 - Math.exp(-dt * 6));
    for (const [n, side] of [['l', 1], ['r', -1]] as const) {
      const rest = rig.now(`tip_${n}`);
      if (!rest) continue;
      // Reaching out to its work, each arm at its own small job on it; else folded, swaying with the road.
      const to = rest.clone().add(new Vector3(0, Math.sin(m.roll * 1.3 + side) * 0.015, 0));
      if (w) to.lerp(new Vector3(w.x + side * 0.16 + Math.sin(t * 5 + side) * 0.06, w.y + 0.1 + Math.cos(t * 6.3 + side * 2) * 0.07, w.z - 0.25), ease(m.brace));
      rig.reach(`arm_${n}`, `elbow_${n}`, `tip_${n}`, to);
    }
  }

  /** Low on health or blinded: smoke, and now and then a spark. */
  private ailing(m: Mech, dt: number, dazed: boolean): void {
    const high = m.kind === 'drone' ? HOVER * SCALE : m.kind === 'colossus' ? 2.2 : 0.9, at = { x: m.x + rnd(-0.2, 0.2), y: high, z: m.z + rnd(-0.2, 0.2) };
    if (m.hp < HURT && Math.random() < dt * 5) this.fx.smoke(at, m.kind === 'colossus' ? 1.6 : 0.8);
    if (Math.random() < dt * (dazed ? 7 : 1.6)) this.fx.sparks(at, 5);
  }

  /** A world point (tiles) in the model's own space (metres). */
  private toModel(m: Mech, x: number, y: number, z: number): Vector3 {
    const dx = (x - m.fig.position.x) / SCALE, dz = (z - m.fig.position.z) / SCALE, c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    return new Vector3(dx * s - dz * c, (y - m.fig.position.y) / SCALE, dx * c + dz * s);
  }

  /** The end of a barrel, or a bone, in the scene (tiles). */
  private point(m: Mech, bone: string): P3 {
    const b = m.rig?.now(bone);
    if (!b) return { x: m.x, y: 1, z: m.z };
    const p = b.clone(), gun = bone === 'barrel' || bone.startsWith('cannon');
    if (gun) p.addScaledVector(Z.clone().applyAxisAngle(Y, -wrap(m.turret - m.yaw)), this.reachOf(m, bone));
    const c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    return { x: m.fig.position.x + (p.z * c + p.x * s) * SCALE, y: m.fig.position.y + p.y * SCALE, z: m.fig.position.z + (p.z * s - p.x * c) * SCALE };
  }

  /** How far (metres) a gun reaches in front of its bone: measured once on the mesh. */
  private reachOf(m: Mech, bone: string): number {
    const key = `${m.kind}:${bone}:${m.stand}`, have = this.tips.get(key);
    if (have) return have.z;
    let far = 0;
    m.fig.traverse(o => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const i = mesh.skeleton.bones.findIndex(b => b.name === bone), skin = mesh.geometry.getAttribute('skinIndex'), weight = mesh.geometry.getAttribute('skinWeight'), pos = mesh.geometry.getAttribute('position');
      if (i < 0) return;
      const v = new Vector3(), inv = mesh.skeleton.boneInverses[i], q = new Quaternion(), qi = new Quaternion(), junk = new Vector3();
      // The bone's own space, turned back to the model's: how far along +z from the bone.
      inv.clone().multiply(mesh.bindMatrix).decompose(junk, q, junk);
      new Matrix4().copy(inv).invert().decompose(junk, qi, junk);
      for (let k = 0; k < pos.count; k++) {
        if (skin.getX(k) !== i || weight.getX(k) < 0.5) continue;
        v.fromBufferAttribute(pos, k).applyMatrix4(mesh.bindMatrix).applyMatrix4(inv).applyQuaternion(qi);
        far = Math.max(far, v.z);
      }
    });
    this.tips.set(key, new Vector3(0, 0, far));
    return far;
  }

  /** The air round the rotors, all drones in one draw. */
  private rotors(): void {
    let n = 0;
    const m4 = new Matrix4(), q = new Quaternion(), size = new Vector3(0.21 * SCALE, 1, 0.21 * SCALE), at = new Vector3();
    for (const m of this.mechs.values()) {
      if (m.kind !== 'drone' || !m.seen || !m.rig || n > 92) continue;
      m.fig.children[0].getWorldQuaternion(q);
      for (let i = 1; i <= 4; i++) { if (!m.rig.has(`rotor_${i}`)) continue; const p = this.point(m, `rotor_${i}`); this.blur.setMatrixAt(n++, m4.compose(at.set(p.x, p.y + 0.02, p.z), q, size)); }
    }
    this.blur.visible = n > 0;
    this.blur.count = n;
    if (n) this.blur.instanceMatrix.needsUpdate = true;
  }

  private marked(world: World, t: number, dt: number, eyes: Eyes): void {
    this.marks = this.marks.filter(k => t < k.until && t > k.since - 1);
    for (const k of this.marks) {
      // Whoever it lit up: a soldier, or one of the dead (`z:` and its number).
      const s = k.who.startsWith('z:') ? world.zombies.find(z => `z:${z.id}` === k.who) : world.soldiers.get(k.who);
      if (s && s.hp > 0 && eyes.near(s.x, s.y) && eyes.seen(s.x, s.y)) this.fx.mark({ x: s.x / TILE, y: 0, z: s.y / TILE }, t, (k.until - t) / (k.until - k.since), dt);
    }
  }

  // ── Breaking down ─────────────────────────────────────────────────────────

  private wreck(m: Mech, k: { dx: number; dz: number }): void {
    m.act = null; m.weld = null;
    this.darken(m.fig);
    if (m.kind === 'android' && modelRig(m.fig)) fallModel(m.fig, 'stand', k.dx * Math.cos(m.yaw) + k.dz * Math.sin(m.yaw) < 0.2 ? 'die' : 'die_front');
    this.wrecks.push({ m, age: 0, dx: k.dx, dz: k.dz, blown: false, bounces: 0, y: HOVER, vy: 0.6, spun: 0, next: 0 });
    this.fx.sparks({ x: m.x, y: m.kind === 'drone' ? HOVER * SCALE : m.kind === 'colossus' ? 2.2 : 0.9, z: m.z }, 14);
    if (this.wrecks.length > WRECKS) this.scene.remove(this.wrecks.shift()!.m.fig);
  }

  /** The lights go out: one dark copy a material, scorched. */
  private darken(fig: Group): void {
    fig.traverse(o => {
      const mesh = o as Mesh, mat = mesh.material as MeshStandardMaterial | undefined;
      if (!mesh.isMesh) return;
      if (!mat?.isMeshStandardMaterial) { mesh.visible = false; return; } // a stand-in's eyes
      let d = this.dead.get(mat);
      if (!d) {
        d = mat.clone();
        d.emissiveIntensity = 0;
        d.color.multiply(new Color(0x77706a));
        if (!d.flatShading) edgeLit(d, 'soldier'); // the plain soldier's paint has no normal to light
        this.dress(d);
        this.dead.set(mat, d);
      }
      mesh.material = d;
    });
  }

  private breakDown(t: number, dt: number, eyes: Eyes): void {
    for (const w of [...this.wrecks]) {
      const { m } = w;
      w.age += dt;
      if (w.age > WRECK_S) { this.scene.remove(m.fig); this.wrecks.splice(this.wrecks.indexOf(w), 1); continue; }
      m.seen = eyes.near(m.x * TILE, m.z * TILE) && eyes.seen(m.x * TILE, m.z * TILE);
      eyes.show(m.fig, m.seen);
      if (!m.seen) continue;
      const sink = Math.max(0, 1 - (WRECK_S - w.age) / 2), low = m.kind === 'colossus' ? 1.6 : 0.7;
      if (w.age < 3.4) {
        if (m.kind === 'android') { if (modelRig(m.fig)) modelRig(m.fig)!.mixer.update(dt); else m.fig.rotation.z = -1.4 * ease(w.age / 0.5); }
        else this.crumple(w, t, dt);
      }
      m.fig.position.y = -low * sink;
      // It smokes on for a while, and spits a last spark or two.
      const at = { x: m.x + rnd(-0.25, 0.25), y: m.kind === 'colossus' ? (w.blown ? 1 : 2) : 0.4, z: m.z + rnd(-0.25, 0.25) };
      if (w.age < 9 && Math.random() < dt * (6 - w.age * 0.55)) this.fx.smoke(at, m.kind === 'colossus' ? 2 : 1);
      if (w.age < 5 && t > w.next) { w.next = t + rnd(0.12, 0.3) * (1 + w.age * 1.5); this.fx.sparks(at, 6); }
    }
  }

  private crumple(w: Wreck, t: number, dt: number): void {
    const { m } = w, rig = m.rig!, a = w.age;
    rig.rest();
    if (m.kind === 'drone') {
      // Out of the sky, spinning, two bounces, on its side.
      if (w.bounces < 3) {
        w.vy -= 13 * dt; w.y += w.vy * dt; w.spun += dt * (9 - w.bounces * 3);
        m.x += w.dx * dt * 1.6 / (1 + w.bounces * 2); m.z += w.dz * dt * 1.6 / (1 + w.bounces * 2);
        if (w.y < 0.05) { w.y = 0.05; w.vy = Math.abs(w.vy) * (w.bounces ? 0.25 : 0.42); w.bounces++; this.fx.sparks({ x: m.x, y: 0.1, z: m.z }, 9); this.combat.step(m.x, m.z); if (w.vy < 0.5) w.bounces = 3; }
        m.fig.position.x = m.x; m.fig.position.z = m.z;
      } else w.y = 0.05;
      const lie = clamp(w.bounces / 2 + 0.2, 0, 1);
      rig.shift('root', 0, w.y + 0.06 * lie, 0);
      rig.turn('body', Z, 0.5 * lie + Math.sin(w.spun * 2) * 0.5 * (1 - lie));
      rig.turn('body', X, 0.35 * lie);
      rig.turn('body', Y, w.spun);
      m.spin += dt * 30 * Math.max(0, 1 - a / 0.8);
      for (let i = 1; i <= 4; i++) rig.turn(`rotor_${i}`, Y, m.spin + i * 1.3);
      rig.solve();
      return;
    }
    const drop = (from: number, over: number) => { const k = clamp((a - from) / over, 0, 1); return k < 0.7 ? (k / 0.7) ** 2 : 1 - 0.09 * Math.sin((k - 0.7) / 0.3 * Math.PI); };
    if (m.kind === 'mender') {
      // The arms go limp, and it tips over onto two wheels and lies on its side.
      const over = drop(0.25, 0.7), limp = ease(a / 0.4), side = w.dx * Math.sin(m.yaw) - w.dz * Math.cos(m.yaw) < 0 ? 1 : -1;
      const wide = Math.abs(rig.made('wheel_1')?.x ?? 0.36);
      rig.turn('root', Z, side * over * 1.35);
      rig.shift('root', -side * over * wide * 0.4, over * wide * 0.85, 0);
      rig.turn('head', X, 0.6 * limp);
      m.roll += dt * 8 * Math.max(0, 1 - a / 2.4);
      for (let i = 1; i <= 4; i++) rig.turn(`wheel_${i}`, X, m.roll * (i % 2 ? 1 : 0.6));
      for (const n of ['l', 'r']) { rig.turn(`arm_${n}`, X, 0.9 * limp); rig.turn(`elbow_${n}`, X, -0.5 * limp); }
      rig.solve();
      return;
    }
    const hip = rig.made('body')!.y, big = m.kind === 'colossus';
    if (big && !w.blown && a >= BLOW_S) { w.blown = true; this.fx.blow(m.x, m.z, 2.2); this.fx.sparks({ x: m.x, y: 1.6, z: m.z }, 24); }
    // One leg gives way and the rest cannot hold it. The colossus goes to its knees first, and then up.
    const knees = big ? drop(0, 0.8) * 0.42 : 0, all = big ? drop(BLOW_S, 0.55) : drop(0.12, 0.6), g = Math.max(knees, all * (big ? 0.74 : 0.66));
    const shake = big && !w.blown ? 0.02 * a : 0;
    rig.shift('body', (big ? 0 : 0.12 * all) + rnd(-shake, shake), -hip * g, big ? knees * 0.3 : 0.1 * all);
    rig.turn('body', X, big ? knees * 0.35 + all * 0.12 : 0.24 * all);
    rig.turn('body', Z, big ? all * -0.3 : 0.26 * -all);
    rig.turn('turret', Y, -wrap(m.turret - m.yaw) + (big ? all * 0.5 : all * 0.45));
    rig.turn('turret', X, big ? knees * 0.4 + all * 0.1 : all * 0.16);
    rig.turn('turret', Z, all * -0.12);
    rig.turn('barrel', X, 0.3 * all);
    rig.turn('cannon_l', X, knees * 0.7 + all * 0.35); rig.turn('cannon_r', X, knees * 0.4);
    rig.solve();
    for (const f of m.gait?.feet ?? []) { f.k = 1; f.up = 0; }
    this.legs(m, 0, (i, p) => { const k = i === 0 ? 0.5 : 0.18; p.x *= 1 + k * all; p.z *= 1 + k * all * (big ? 1.2 : 1); });
  }

  /** The picture jumps to another time or place. */
  clear(): void {
    for (const w of this.wrecks.splice(0)) this.scene.remove(w.m.fig);
    for (const m of this.mechs.values()) this.scene.remove(m.fig);
    this.mechs.clear(); this.figs.clear(); this.kills.clear(); this.marks = [];
    this.fx.clear();
  }

  dispose(): void { this.clear(); this.fx.dispose(); this.blur.geometry.dispose(); this.blur.material.dispose(); this.blur.dispose(); for (const d of this.dead.values()) d.dispose(); }
}
