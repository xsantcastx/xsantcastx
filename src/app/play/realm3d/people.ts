/**
 * people.ts: the Keeper, townsfolk, creatures and the fallen, as the studio's own rigged models (scripts/warfare-forge),
 * dressed and animated by the code Warfare already proved (warfare/client/models.ts).
 */
import { AnimationClip, Color, Group, type Mesh, type MeshStandardMaterial, type Object3D, type SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { animateUndeadModel, fallModel, modelRig, playLegs, playUpper, WarModels } from '../../warfare/client/models';
import type { UndeadKind } from '../../warfare/sim/zombies';
import { type FigureIn, type FrameIn, U } from './frame';
import type { Gore } from './gore';
import { hash } from './scatter';
import { bareBones } from './skeleton';

/** models.ts draws people for a 1 m tile seen from far above; this brings them back to life size. */
const LIFE = 1.5;
/** The Keeper's first armour: the Gravewarden set, the one the owner already passed. */
const HERO = ['gravewarden_mail', 'gravewarden_legs', 'gravewarden_greaves', 'gravewarden_boots', 'gravewarden_chest', 'gravewarden_arms', 'gravewarden_gloves', 'gravewarden_belt', 'gravewarden_pauldrons', 'gravewarden_cape', 'hair_long_greasy', 'beard_stubble'];
/** Townsfolk: what each wears, and the dyes of it. Cloth is the Forge's; nothing on them is from Ashfall's war. */
const FOLK: readonly (readonly string[])[] = [
  ['smock_padded', 'trousers_cargo_jeans', 'boots_combat_black', 'hair_long_greasy', 'beard_full'],
  ['tshirt', 'trousers_cargo', 'boots_combat', 'gravewarden_cape', 'hair_slick'],
  ['jacket_field', 'trousers_cargo_jeans', 'boots_combat_black', 'hair_crop', 'beard_stubble'],
  ['smock_padded', 'gravewarden_legs', 'boots_combat', 'gravewarden_helm_cowl'],
  ['tshirt', 'gravewarden_legs', 'boots_combat_black', 'hair_shaved_sides', 'beard_full'],
  ['jacket_field', 'gravewarden_legs', 'boots_combat', 'gravewarden_cape', 'hair_slick_silver'],
];
const DYES = ['#8a4a38', '#56683f', '#47607a', '#9a7a42', '#6d4a68', '#7d6f5c', '#a39378', '#4a5a52'];
const CLOTH = /smock|tshirt|jacket|trousers|legs|cape|cowl/;
/** Which body plays a creature. `bones`: a bare skeleton of this colour; `form`: a beast of the Forge's; `tint` over its own colours. */
interface Look { kind?: UndeadKind; form?: string; bones?: string; tint?: string; size?: number; arm?: boolean }
const MOBS: readonly [RegExp, Look][] = [
  [/^bone-dragon|drake/, { form: 'form_bat', tint: '#c8b8a0', size: 2.2 }],
  [/^(bone-|raised-skeleton|the-uncounted|drowned-knight)/, { kind: 'walker', bones: '#b9ab8c', arm: true }],
  [/hound|wolf|hart|stalker/, { form: 'form_wolf', size: 0.82 }],
  [/weaver|crawler|lurker|gnaw|maw|worm/, { form: 'form_spider', size: 0.8 }],
  [/bat$|wisp/, { form: 'form_bat', size: 0.8 }],
  [/golem|colossus|tyrant|warden|sentinel|sovereign|warlord|bailiff/, { kind: 'brute', size: 1.15 }],
  [/orc/, { kind: 'brute', tint: '#9a8a68' }], [/sporecap|bloat|slime/, { kind: 'bloater' }], [/imp|ghoul|wraith|acolyte/, { kind: 'runner' }],
  [/./, { kind: 'walker' }],
];

/** What moves from the waist up; the legs have their own clip. */
const UPPER = /^(spine|chest|neck|head|shoulder|upper_arm|forearm|hand|weapon|gun)/;

/** Nothing in them to spill. */
const DRY = /^(bone-|raised-skeleton|the-uncounted|drowned-knight)|golem|sentinel|wisp|wraith|colossus|anvil/;
interface Body { fig: Group; kind: string; x: number; z: number; turn: number; speed: number; blow: number; swing: number; seen: number; hp?: number; dry?: boolean }

export class People {
  private readonly bodies = new Map<object, Body>();
  private models: WarModels | null = null;
  private sword: Object3D | null = null;
  private shield: Object3D | null = null;
  private tick = 0;
  private folk = 0;
  ready: Promise<void>;
  constructor(private readonly stage: Group, private readonly gore: Gore) { this.ready = this.load(); }

  private async load(): Promise<void> {
    const m = await WarModels.wardrobe(), gltf = new GLTFLoader(), arm = (n: string) => gltf.loadAsync(`assets/realms3d/${n}.glb`).then(g => { g.scene.traverse(o => { if ((o as Mesh).isMesh) o.castShadow = true; }); return g.scene as Object3D; }).catch(() => null);
    [this.sword, this.shield] = await Promise.all([arm('sword'), arm('shield'), m.fetch([...new Set([...HERO, ...FOLK.flat()])], []), ...['form_wolf', 'form_spider', 'form_bat'].map(f => m.person(f)), ...(['walker', 'runner', 'bloater', 'brute'] as const).map(k => m.raise(k))]) as unknown as [Object3D | null, Object3D | null];
    const npc = await m.person('trader');
    if (npc) this.moves = [...modelRig(npc)!.legs.values()].map(a => a.getClip());
    this.models = m;
  }

  private make(f: FigureIn): { fig: Group; kind: string } | null {
    const m = this.models!;
    if (f.kind === 'hero' || f.kind === 'peer') {
      const fig = m.soldier(m.loaded(HERO));
      // The Keeper must read at a glance: the same steel, polished.
      fig.traverse(o => { const q = o as SkinnedMesh; if (q.isSkinnedMesh && /gravewarden/.test(q.name)) q.material = this.dyed(q.material as MeshStandardMaterial, /cape|legs/.test(q.name) ? '#8a2a22' : '#b8b0a4', /cape|legs/.test(q.name) ? 4.2 : 1.7); });
      this.atEase(fig);
      this.arm(fig);
      return { fig, kind: 'hero' };
    }
    if (f.kind === 'keeper' || f.kind === 'folk') {
      const n = f.kind === 'folk' ? Math.imul(++this.folk, 2654435761) >>> 7 : [...f.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7), wear = m.loaded([...FOLK[n % FOLK.length]]), fig = m.soldier(wear);
      this.atEase(fig);
      // The pieces hang on the body in the order they were named; each bolt of cloth has its own dye.
      fig.traverse(o => { const s = o as SkinnedMesh; if (s.isSkinnedMesh) s.material = this.dyed(s.material as MeshStandardMaterial, CLOTH.test(s.name) ? DYES[(n >>> (3 + s.name.length)) % DYES.length] : ''); });
      fig.scale.setScalar(0.94 + (n % 9) * 0.012);
      return { fig, kind: 'person' };
    }
    const look = MOBS.find(([re]) => re.test(f.id))![1], fig = look.form ? m.creature(look.form, 'undead', false, null) : m.undead(look.kind!);
    if (!fig) return null;
    if (look.bones) { bareBones(fig, look.bones); this.upright(fig); }
    else if (look.tint) fig.traverse(o => { const s = o as SkinnedMesh; if (s.isSkinnedMesh) s.material = this.dyed(s.material as MeshStandardMaterial, look.tint!); });
    if (look.arm) this.arm(fig, f.id === 'bone-walker' && hash(f.x, f.y) > 0.6);
    fig.scale.multiplyScalar(look.size ?? 1);
    return { fig, kind: 'mob' };
  }

  private moves: AnimationClip[] = [];
  /** A soldier's rest is a gun held ready. People here stand and walk with their arms at their sides. */
  private atEase(fig: Group): void {
    const rig = modelRig(fig)!, clip = (n: string) => this.moves.find(c => c.name === n), cut = (c: AnimationClip, up: boolean) => new AnimationClip(`ease:${c.name}:${up}`, c.duration, c.tracks.filter(t => UPPER.test(t.name) === up));
    const idle = clip('idle'), walk = clip('walk');
    if (!idle || !walk) return;
    rig.mixer.stopAllAction();
    rig.upper.set('idle', rig.mixer.clipAction(cut(idle, true))); rig.legs.set('idle', rig.mixer.clipAction(cut(idle, false)));
    rig.upper.set('walk', rig.mixer.clipAction(cut(walk, true))); rig.legs.set('walk', rig.mixer.clipAction(cut(walk, false)));
    rig.upper.set('run', rig.mixer.clipAction(new AnimationClip('ease:run', walk.duration, cut(walk, true).tracks)));
    rig.legClip = rig.upperClip = '';
    playLegs(fig, 'idle', 0); playUpper(fig, 'idle', 0);
  }

  /** The dead stoop; a skeleton in arms stands and marches. */
  private upright(fig: Group): void {
    const rig = modelRig(fig)!;
    rig.mixer.stopAllAction();
    for (const n of ['idle', 'walk']) { const c = this.moves.find(m => m.name === n); if (c) rig.legs.set(n, rig.mixer.clipAction(new AnimationClip(`march:${n}`, c.duration, c.tracks))); }
    fig.userData['walk'] = 'walk';
    rig.legClip = '';
    playLegs(fig, 'idle', 0);
  }

  private readonly vats = new Map<string, MeshStandardMaterial>();
  /** The same material, steeped in a dye. */
  private dyed(base: MeshStandardMaterial, dye: string, lift = 5): MeshStandardMaterial {
    if (!dye) return base;
    const k = `${base.uuid}${dye}${lift}`;
    let m = this.vats.get(k);
    if (!m) { m = base.clone(); m.onBeforeCompile = base.onBeforeCompile; m.customProgramCacheKey = base.customProgramCacheKey; m.color.multiply(new Color(dye)).multiplyScalar(lift); this.vats.set(k, m); }
    return m;
  }

  /** A sword in the right hand, a kite shield on the left arm. */
  private arm(fig: Group, shield = true): void {
    const rig = modelRig(fig)!, hand = rig.bones.get('weapon'), off = rig.bones.get('forearmL');
    if (hand && this.sword) { const g = new Group(), s = this.sword.clone(); s.scale.setScalar(0.82); s.position.y = -0.16; g.add(s); g.rotation.set(0, 0, 0); hand.add(g); g.name = 'sword'; }
    if (off && shield && this.shield) { const g = new Group(), s = this.shield.clone(); s.scale.setScalar(0.72); s.position.set(0, -0.5, 0); g.add(s); g.name = 'shield'; off.add(g); }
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
        b.hp = q.hp; b.dry = DRY.test(q.id);
        this.bodies.set(q.ref, b);
        if (q.kind === 'corpse' && !b.dry) this.gore.spill(x, z, 3.4, f.time, 1.2);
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
      if (q.hp !== undefined) { if (b.hp !== undefined && q.hp < b.hp && !b.dry) this.gore.spill(x + (Math.random() - 0.5) * 0.9, z + (Math.random() - 0.5) * 0.9, 1.1 + Math.random() * 0.9, f.time); b.hp = q.hp; }
      const hit = (q.blow ?? 0) !== b.blow;
      b.blow = q.blow ?? 0;
      if (q.kind !== 'corpse') this.move(b, hit, f.dt);
    }
    for (const [ref, b] of this.bodies) if (b.seen !== this.tick) { this.stage.remove(b.fig); this.bodies.delete(ref); }
  }

  private move(b: Body, hit: boolean, dt: number): void {
    const going = b.speed > 0.25;
    if (b.kind === 'mob') { animateUndeadModel(b.fig, going, b.speed > 2.6, hit, dt, b.speed); return; }
    const inner = b.fig, rig = modelRig(inner)!;
    const clip = !going ? 'idle' : b.speed < 2.2 || !rig.legs.has('run') ? 'walk' : 'run';
    playLegs(inner, clip, 0.18, going ? Math.min(1.7, Math.max(0.6, b.speed / (clip === 'run' ? 4 : 1.5))) : 1);
    if (hit) { b.swing = 0.45; rig.upperClip = ''; playUpper(inner, 'swing', 0.05, (rig.upper.get('swing')?.getClip().duration ?? 1) / 0.45); }
    b.swing -= dt;
    if (b.swing <= 0) playUpper(inner, clip, 0.18, rig.legs.get(clip)?.timeScale ?? 1);
    rig.mixer.update(dt);
  }
}
