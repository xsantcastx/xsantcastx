/**
 * people.ts: the Keeper, townsfolk, creatures and the fallen, as the studio's own rigged models (scripts/warfare-forge),
 * dressed and animated by the code Warfare already proved (warfare/client/models.ts).
 */
import { Group, type Mesh, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { animateUndeadModel, fallModel, modelRig, playLegs, playUpper, WarModels } from '../../warfare/client/models';
import type { UndeadKind } from '../../warfare/sim/zombies';
import { type FigureIn, type FrameIn, U } from './frame';

/** models.ts draws people for a 1 m tile seen from far above; this brings them back to life size. */
const LIFE = 1.5;
/** The Keeper's first armour: the Gravewarden set, the one the owner already passed. */
const HERO = ['gravewarden_mail', 'gravewarden_legs', 'gravewarden_greaves', 'gravewarden_boots', 'gravewarden_chest', 'gravewarden_arms', 'gravewarden_gloves', 'gravewarden_belt', 'gravewarden_pauldrons', 'gravewarden_cape', 'gravewarden_helm_cowl'];
const FOLK = ['trader', 'doc_ivy', 'bounty_keeper', 'broker'];
/** Which body plays a creature, until each has its own. */
const MOBS: readonly [RegExp, UndeadKind][] = [[/brute|colossus|tyrant|warden|golem|hulk|bear|ogre/, 'brute'], [/hound|wolf|runner|imp|rat|boar|spider|crawl/, 'runner'], [/bloat|slime|toad|spore/, 'bloater'], [/./, 'walker']];

interface Body { fig: Group; kind: string; x: number; z: number; turn: number; speed: number; blow: number; swing: number; seen: number; fell?: boolean }

export class People {
  private readonly bodies = new Map<object, Body>();
  private models: WarModels | null = null;
  private sword: Object3D | null = null;
  private shield: Object3D | null = null;
  private tick = 0;
  ready: Promise<void>;
  constructor(private readonly stage: Group) { this.ready = this.load(); }

  private async load(): Promise<void> {
    const m = await WarModels.wardrobe(), gltf = new GLTFLoader(), arm = (n: string) => gltf.loadAsync(`assets/realms3d/${n}.glb`).then(g => { g.scene.traverse(o => { if ((o as Mesh).isMesh) o.castShadow = true; }); return g.scene as Object3D; }).catch(() => null);
    [this.sword, this.shield] = await Promise.all([arm('sword'), arm('shield'), m.fetch(HERO, []), ...(['walker', 'runner', 'bloater', 'brute'] as const).map(k => m.raise(k))]) as unknown as [Object3D | null, Object3D | null];
    this.models = m;
  }

  private make(f: FigureIn): { fig: Group; kind: string } | null {
    const m = this.models!;
    if (f.kind === 'hero') {
      const fig = m.soldier(m.loaded(HERO));
      playUpper(fig, 'idle', 0);
      this.arm(fig);
      return { fig, kind: 'hero' };
    }
    if (f.kind === 'keeper' || f.kind === 'folk') {
      const holder = new Group(), n = [...f.id].reduce((a, c) => a + c.charCodeAt(0), 0);
      void m.person(FOLK[n % FOLK.length]).then(p => { if (p) { holder.add(p); holder.userData['in'] = p; } });
      return { fig: holder, kind: 'person' };
    }
    const fig = m.undead(MOBS.find(([re]) => re.test(f.id))![1]);
    return fig && { fig, kind: 'mob' };
  }

  /** A sword in the right hand, a kite shield on the left arm. */
  private arm(fig: Group): void {
    const rig = modelRig(fig)!, hand = rig.bones.get('weapon'), off = rig.bones.get('forearmL');
    if (hand && this.sword) { const g = new Group(), s = this.sword.clone(); s.scale.setScalar(0.82); s.position.y = -0.16; g.add(s); g.rotation.set(0, 0, 0); hand.add(g); g.name = 'sword'; }
    if (off && this.shield) { const g = new Group(), s = this.shield.clone(); s.scale.setScalar(0.72); s.position.set(0, -0.5, 0); g.add(s); g.name = 'shield'; off.add(g); }
  }

  show(f: FrameIn): void {
    if (!this.models) return;
    this.tick++;
    this.models.setEyeGlow(f.dark);
    for (const q of f.figures) {
      let b = this.bodies.get(q.ref);
      const x = q.x * U, z = q.y * U;
      if (!b) {
        const made = this.make(q);
        if (!made) continue;
        made.fig.scale.multiplyScalar(LIFE);
        b = { ...made, x, z, turn: q.face < 0 ? Math.PI * 0.75 : -Math.PI * 0.25, speed: 0, blow: q.blow ?? 0, swing: 0, seen: 0 };
        if (q.kind === 'hero') b.turn = -Math.PI * 0.42;
        this.bodies.set(q.ref, b);
        this.stage.add(b.fig);
        if (q.kind === 'corpse') { fallModel(b.fig, 'stand', 'die'); modelRig(b.fig)!.mixer.update(9); }
      }
      b.seen = this.tick;
      const dx = x - b.x, dz = z - b.z, step = Math.hypot(dx, dz);
      b.x = x; b.z = z;
      b.speed += ((step < 2 ? step / Math.max(f.dt, 1 / 120) : 0) - b.speed) * Math.min(1, f.dt * 10);
      if (step > 0.004 && step < 2) { const want = -Math.atan2(dz, dx), d = Math.atan2(Math.sin(want - b.turn), Math.cos(want - b.turn)); b.turn += d * Math.min(1, f.dt * 12); }
      b.fig.position.set(x, 0, z);
      b.fig.rotation.y = b.turn;
      const hit = (q.blow ?? 0) !== b.blow;
      b.blow = q.blow ?? 0;
      if (q.kind !== 'corpse') this.move(b, hit, f.dt);
    }
    for (const [ref, b] of this.bodies) if (b.seen !== this.tick) { this.stage.remove(b.fig); this.bodies.delete(ref); }
  }

  private move(b: Body, hit: boolean, dt: number): void {
    const going = b.speed > 0.25;
    if (b.kind === 'mob') { animateUndeadModel(b.fig, going, b.speed > 2.6, hit, dt, b.speed); return; }
    const inner = b.kind === 'person' ? b.fig.userData['in'] as Group | undefined : b.fig, rig = inner && modelRig(inner);
    if (!inner || !rig) return;
    const clip = !going ? 'idle' : b.speed < 2.2 || !rig.legs.has('run') ? 'walk' : 'run';
    playLegs(inner, clip, 0.18, going ? Math.min(1.7, Math.max(0.6, b.speed / (clip === 'run' ? 4 : 1.5))) : 1);
    if (hit) { b.swing = 0.45; rig.upperClip = ''; playUpper(inner, 'swing', 0.05, (rig.upper.get('swing')?.getClip().duration ?? 1) / 0.45); }
    b.swing -= dt;
    if (b.swing <= 0) playUpper(inner, clip, 0.18, rig.legs.get(clip)?.timeScale ?? 1);
    rig.mixer.update(dt);
  }
}
