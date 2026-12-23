/**
 * models.ts — the Warfare Forge's real 3D models in the war zone (scripts/warfare-forge builds them from
 * code; owner, 2026-12-18: the blockout cylinders are not acceptable as looks).
 *
 * Players are modular: one base body (characters/player.glb, undershirt and shorts) plus every worn
 * piece as its own skinned GLB on the same skeleton, re-bound here to the body's bones by name (the
 * standard three.js way to dress a rig: SkinnedMesh.bind with the target skeleton's bones). What a
 * soldier wears is read from their body slots, through the Forge's catalogue (assets/warfare/items.json,
 * item id -> glb). The gun in hand is the Forge gun on the `weapon` bone. Undead are single models.
 *
 * Animation is layered like any ARPG rig: the legs and the upper body each play a clip (every clip is
 * split by bone, so the two layers never fight). Standing, the legs idle or walk under an aim or a
 * reload; crouched and prone play whole-body motion (scripts/warfare-forge/clips.py), with their own
 * reload on top. A soldier who dies plays a fall once and lies there (`fallModel`).
 *
 * A figure is a Group that faces +x like the code-built figures (the Forge models face glTF +z), so
 * the scene places and turns it the same way. Everything loads in the background; the page
 * keeps its loading cover until your own soldier is whole (scene3d.ts `ready`); the blockouts only show if
 * that fails or takes too long. Pieces and guns put on later appear as their files arrive.
 */
import {
  AnimationClip, AnimationMixer, type AnimationAction, type Bone, Group, InterpolateSmooth, type KeyframeTrack, QuaternionKeyframeTrack, LoopOnce, type Material, type Mesh, type MeshStandardMaterial,
  type Object3D, Skeleton, type SkinnedMesh,
} from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadTwice } from './city';
import { SOLDIER_SPEED, STANCES, TILE } from '../sim/rules';
import type { UndeadKind } from '../sim/zombies';

const ROOT = 'assets/warfare/models/';
const CATALOGUE = 'assets/warfare/items.json';

/**
 * Metres (the Forge's unit) to tiles. The city kit is 0.5 (a 2.7 m storey is one 1.35-tile wall); the
 * figures are drawn a touch larger, as isometric ARPGs do, so a soldier reads at this camera distance.
 */
export const MODEL_SCALE = 0.72;

/** How other players look while their worn gear is not sent to us: a scavenger's light kit (Forge skins). */
export const OTHER_LOOK = ['tshirt_olive', 'trousers_cargo_jeans', 'boots_combat_black', 'beanie', 'backpack_assault_coyote'];

/** Guns every soldier spawns with (sim/rules.ts start kit): loaded up front, the rest when first held. */
const START_GUNS = ['ridgeback', 'warden'];

/**
 * Which model plays each kind, best first: the next one stands in while a file is missing (the
 * dedicated runner, bloated and soldier-zombie models arrive with the Forge's zombie variants).
 */
const UNDEAD_FILES: Record<UndeadKind, string[]> = {
  walker: ['walker'],
  runner: ['runner', 'ghoul'],
  bloater: ['bloated', 'brute'],
  risen: ['soldier_zombie', 'walker'],
  king: ['zombie_king', 'brute'],
  foreman: ['foreman', 'brute'],
};
/** Bosses few will see today: fetched when one is about (wake), not with the rest. */
const LATE: readonly UndeadKind[] = ['king', 'foreman'];
export type Boss = 'king' | 'foreman';

/** Bones the upper-body layer owns (aim, reload); the rest (root, hips, legs) belong to the legs layer.
 * Names as three.js keeps them: the loader drops the dots (Blender's `thigh.L` is `thighL`). */
const UPPER = /^(spine|chest|neck|head|shoulder|upper_arm|forearm|hand|gun|weapon)/;

export type Stance = 'stand' | 'crouch' | 'prone';

/** A throw is this quick on screen (the sim keeps the hands busy a little longer: sim/arms.ts THROW_S). */
export const THROW_CLIP_S = 0.65;

/** What a model figure keeps in `userData.model`. */
export interface ModelRig {
  mixer: AnimationMixer;
  legs: Map<string, AnimationAction>;
  upper: Map<string, AnimationAction>;
  legClip: string;
  upperClip: string;
  bones: Map<string, Object3D>;
  /** Signature of the worn pieces it was dressed in, and the gun it holds. */
  sig: string;
  gun: string;
  /** A swing or a throw being played, and how long it still has. */
  act?: { clip: Act; left: number; prop: Object3D | null };
}

/** One-off moves of the upper body: the rifle butt, a blade, a throw. */
export type Act = 'butt' | 'swing' | 'throw';
/** How much bigger than life the Forge made each of these as loot (specs/loot/*.json `scale`): in a hand they go back. */
const LOOT_SCALE: Readonly<Record<string, number>> = { frag: 3, molotov: 1.8, noise_lure: 2.8, smoke: 3, flashbang: 3, knife: 1.9, machete: 1.6, crowbar: 1.3, fire_axe: 1.3, spiked_bat: 1.3 };
/** In a fist they stay a little larger than life, to read from the camera's height. */
const HELD_SCALE = 1.3;

interface Catalogue { [id: string]: { glb?: string | null; slot?: string } }

/** How far a finish is brightened over the gun's dark steel texture. */
const PAINT_LIFT = 3.2;

export class WarModels {
  private readonly paints = new Map<string, MeshStandardMaterial>();
  private readonly files = new Map<string, GLTF>();
  private readonly pending = new Map<string, Promise<GLTF | null>>();
  private readonly failed = new Set<string>();
  private readonly eyeMats = new Set<MeshStandardMaterial>();
  /** Undead kind -> the file that actually loaded for it. */
  private readonly undeadFile = new Map<UndeadKind, string>();

  private constructor(private readonly loader: GLTFLoader, private readonly catalogue: Catalogue, private readonly light: boolean) {}

  /**
   * Loads the body, the undead and the catalogue; resolves once they are in. Gear and guns follow lazily.
   * `light` (phones): worn pieces and guns come from their LOD1 files, half the triangles and a quarter of
   * the texture memory, on a figure about a centimetre tall.
   */
  static async load(light = false): Promise<WarModels> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // Forge models are meshopt-compressed
    const catalogue = await fetch(CATALOGUE).then(r => (r.ok ? r.json() : {})).catch(() => ({})) as Catalogue;
    const m = new WarModels(loader, catalogue, light);
    // The start kit's guns and the stand-in kit come with the body, so the first figures are whole.
    const [body] = await Promise.all([m.file('characters/player'), ...START_GUNS.map(g => m.file(`guns/${g}`)), ...OTHER_LOOK.map(id => m.file(m.pathFor(id)))]);
    if (!body) throw new Error('Warfare: the player body did not load');
    await Promise.all((Object.keys(UNDEAD_FILES) as UndeadKind[]).filter(k => !LATE.includes(k)).map(k => m.raise(k)));
    return m;
  }

  /** Fetch the best model there is for one kind of the dead, and note its glowing eyes. */
  private async raise(kind: UndeadKind): Promise<void> {
    for (const id of UNDEAD_FILES[kind]) {
      const f = await this.file(`characters/${id}`);
      if (!f) continue;
      f.scene.traverse(o => {
        const mat = (o as Mesh).material as MeshStandardMaterial | undefined;
        if (mat?.emissiveMap || (mat?.emissiveIntensity && mat.emissive?.getHex())) this.eyeMats.add(mat);
      });
      this.undeadFile.set(kind, `characters/${id}`);
      return;
    }
  }

  /** A boss is on his way: have his model ready. True once it is. */
  private readonly woken = new Set<Boss>();
  wake(boss: Boss): boolean {
    if (!this.woken.has(boss)) { this.woken.add(boss); void this.raise(boss); }
    return this.undeadFile.has(boss);
  }

  /** The file for a catalogue item id (worn gear, guns), or a Forge item file by name (skins like `tshirt_olive`). */
  private pathFor(id: string): string {
    const glb = this.catalogue[id]?.glb;
    if (glb) return glb.replace(/^assets\/warfare\/models\//, '').replace(/\.glb$/, '');
    return `items/${id}`;
  }

  /** Told of every material as its file arrives: the scene hangs the city's light on it. */
  onMaterial: ((m: Material) => void) | null = null;

  /** The materials of everything loaded so far (to send their textures to the GPU ahead of time). */
  materials(): Material[] {
    const out: Material[] = [];
    for (const f of this.files.values()) f.scene.traverse(o => { if ((o as Mesh).isMesh) out.push((o as Mesh).material as Material); });
    return out;
  }

  /** Does this worn item have a model? */
  wearable(id: string): boolean {
    const c = this.catalogue[id];
    return !!c?.glb && c.slot !== 'gun' && c.slot !== 'sidearm' && c.slot !== 'attachment' && c.slot !== 'bag';
  }

  private file(path: string): Promise<GLTF | null> {
    const have = this.files.get(path);
    if (have) return Promise.resolve(have);
    let p = this.pending.get(path);
    if (!p) {
      const full = () => loadTwice(this.loader, `${ROOT}${path}.glb`);
      const lod = this.light && !path.startsWith('characters/'); // bodies carry the clips, and their LODs don't have them all
      p = (lod ? this.loader.loadAsync(`${ROOT}${path}_lod1.glb`).catch(full) : full()).then(g => { this.files.set(path, g); g.scene.traverse(o => { if ((o as Mesh).isMesh) this.onMaterial?.((o as Mesh).material as Material); }); return g; }, err => { console.warn(`Warfare model ${path} did not load.`, err); this.failed.add(path); return null; });
      this.pending.set(path, p);
    }
    return p;
  }

  /** The loaded file now, else null (and start loading it). */
  private ready(path: string): GLTF | null {
    const g = this.files.get(path);
    if (!g && !this.failed.has(path)) void this.file(path);
    return g ?? null;
  }

  /** Resolves once these pieces and guns are in, or have failed to load. */
  async fetch(pieces: string[], guns: string[]): Promise<void> {
    await Promise.all([...pieces.map(id => this.file(this.pathFor(id))), ...guns.map(id => this.file(this.gunPath(id)))]);
  }

  private gunPath(id: string): string {
    return this.catalogue[id]?.glb ? this.pathFor(id) : `guns/${id}`;
  }

  /** Of these pieces, the ones whose files are in (the rest start loading). Their join is a figure's signature. */
  loaded(pieces: string[]): string[] {
    return pieces.filter(id => this.ready(this.pathFor(id)));
  }

  /** A soldier dressed in `pieces` (call `loaded` first so the signature matches what is drawn). */
  soldier(pieces: string[]): Group {
    const base = this.files.get('characters/player')!;
    const body = cloneSkinned(base.scene);
    const bones = boneMap(body);
    for (const id of pieces) {
      const file = this.files.get(this.pathFor(id));
      if (!file) continue;
      const piece = cloneSkinned(file.scene);
      const meshes: SkinnedMesh[] = [];
      piece.traverse(o => { if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh); });
      for (const m of meshes) {
        const mapped = m.skeleton.bones.map(b => bones.get(b.name) ?? b);
        m.bind(new Skeleton(mapped as Bone[], m.skeleton.boneInverses), m.bindMatrix);
        body.add(m);
      }
    }
    const fig = this.wrap(body, base.animations, true);
    modelRig(fig)!.sig = pieces.join(',');
    return fig;
  }

  /** Put gun `id` (a weapon id) in the figure's hands; returns false while its file is still loading. */
  holdGun(fig: Object3D, id: string, finish?: string): boolean {
    const rig = modelRig(fig);
    const want = finish ? `${id}:${finish}` : id;
    if (!rig || rig.gun === want) return true;
    const file = this.ready(this.gunPath(id));
    if (!file) return false;
    const weapon = rig.bones.get('weapon');
    if (!weapon) return true;
    for (const old of [...weapon.children]) weapon.remove(old);
    const gun = file.scene.clone();
    gun.name = 'gun-model';
    gun.rotation.set(-Math.PI / 2, 0, Math.PI); // down the barrel, sights up
    gun.traverse(o => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.castShadow = true; m.frustumCulled = false;
      if (finish) m.material = this.painted(m.material as MeshStandardMaterial, finish);
    });
    weapon.add(gun);
    rig.gun = want;
    return true;
  }

  /** A loose copy of a thrown or swung item in real size, or null while its file loads. */
  loose(id: string): Object3D | null {
    const file = this.ready(this.pathFor(id));
    if (!file) return null;
    const o = file.scene.clone();
    o.scale.setScalar(1 / (LOOT_SCALE[id] ?? 1));
    o.traverse(m => { m.castShadow = true; });
    return o;
  }

  /**
   * Swing or throw `item`, once, over `seconds`. A blade takes the gun's place in the right hand for the move; a
   * grenade sits in the throwing hand until it is let go. The butt needs neither.
   */
  act(fig: Object3D, clip: Act, item: string, seconds: number): void {
    const rig = modelRig(fig), a = rig?.upper.get(clip);
    if (!rig || !a) return;
    this.endAct(rig);
    const held = clip === 'butt' ? null : this.loose(item), hand = rig.bones.get(clip === 'swing' ? 'weapon' : 'handR');
    let prop: Group | null = null;
    if (held && hand) {
      prop = new Group();
      held.scale.multiplyScalar(HELD_SCALE);
      if (clip === 'swing') {
        prop.rotation.set(-Math.PI / 2, 0, Math.PI); // along the fist like a gun's barrel (holdGun)
        held.rotation.z = -Math.PI / 2; // it was modelled lying on its side: stand it on its edge
        for (const o of hand.children) o.visible = false;
      } else prop.position.y = 0.08;
      prop.add(held);
      hand.add(prop);
    }
    a.time = 0;
    if (rig.upperClip === clip) a.reset().play();
    playUpper(fig, clip, 0.06, a.getClip().duration / seconds);
    rig.act = { clip, left: seconds, prop };
  }

  /** The move is over (or cut short): the hands go back to the gun. */
  private endAct(rig: ModelRig): void {
    rig.act?.prop?.removeFromParent();
    rig.act = undefined;
    for (const o of rig.bones.get('weapon')?.children ?? []) o.visible = true;
  }

  /** Count a move down; true while it has the upper body. */
  acting(fig: Object3D, dt: number): boolean {
    const rig = modelRig(fig), act = rig?.act;
    if (!rig || !act) return false;
    const was = act.left;
    act.left -= dt;
    // The grenade leaves the hand early in the move (arms3d.ts RELEASE_S).
    if (act.clip === 'throw' && act.prop && was < THROW_CLIP_S - 0.14) { act.prop.removeFromParent(); act.prop = null; }
    if (act.left <= 0) { this.endAct(rig); return false; }
    return true;
  }

  /** A gun material in a finish: the scan's own wear and light, over the finish's colour. One per material and colour. */
  private painted(base: MeshStandardMaterial, color: string): MeshStandardMaterial {
    const key = `${base.uuid}:${color}`;
    let mat = this.paints.get(key);
    if (!mat) {
      mat = base.clone();
      // Gun textures are dark steel: the finish is lifted so it reads from the camera's height.
      mat.color.set(color).multiplyScalar(PAINT_LIFT);
      mat.metalness = Math.min(mat.metalness, 0.35);
      this.paints.set(key, mat);
    }
    return mat;
  }

  /** One of the undead (Walker, Runner, Bloater, a risen soldier); null if none of its files loaded. */
  undead(kind: UndeadKind): Group | null {
    const path = this.undeadFile.get(kind);
    const file = path ? this.files.get(path) : undefined;
    if (!file) return null;
    const fig = this.wrap(cloneSkinned(file.scene), file.animations, false);
    playLegs(fig, kind === 'runner' ? 'run' : 'walk', 0);
    return fig;
  }

  /** One of Haven's keepers (Mags, Doc Ivy): a single model that idles, or talks when you are close. */
  async person(file: string): Promise<Group | null> {
    const g = await this.file(`characters/${file}`);
    if (!g) return null;
    const fig = this.wrap(cloneSkinned(g.scene), g.animations, false);
    playLegs(fig, 'idle', 0);
    return fig;
  }

  /** A piece of the camp by file (env/…): a copy that stands still. */
  async prop(path: string): Promise<Group | null> {
    const g = await this.file(path);
    if (!g) return null;
    const copy = g.scene.clone();
    copy.traverse(o => { if ((o as Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return copy as Group;
  }

  /** Undead eyes glow brighter as the light goes: `night` 0 (day) to 1 (full night). */
  setEyeGlow(night: number): void {
    for (const m of this.eyeMats) m.emissiveIntensity = 0.8 + 2.2 * night;
  }

  /** The light goes out of a killed zombie's eyes (its own material copy; the living keep theirs). */
  dimEyes(fig: Object3D): void {
    fig.traverse(o => {
      const mesh = o as Mesh;
      if (!this.eyeMats.has(mesh.material as MeshStandardMaterial)) return;
      const dead = (mesh.material as MeshStandardMaterial).clone();
      dead.emissiveIntensity = 0;
      mesh.material = dead;
    });
  }

  private wrap(model: Object3D, clips: AnimationClip[], layered: boolean): Group {
    model.traverse(o => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Bind-pose bounds don't follow the animation, and the figures are few: just draw them.
      mesh.frustumCulled = false;
    });
    const inner = new Group();
    inner.rotation.y = Math.PI / 2; // glTF faces +z; the scene's figures face +x
    inner.scale.setScalar(MODEL_SCALE);
    inner.add(model);
    const fig = new Group();
    fig.add(inner);
    const mixer = new AnimationMixer(model);
    const legs = new Map<string, AnimationAction>(), upper = new Map<string, AnimationAction>();
    for (const c of clips.map(steadyClip)) {
      if (!layered) { legs.set(c.name, mixer.clipAction(c)); continue; }
      const bone = (t: { name: string }) => t.name.split('.').slice(0, -1).join('.');
      legs.set(c.name, mixer.clipAction(new AnimationClip(`${c.name}:legs`, c.duration, c.tracks.filter(t => !UPPER.test(bone(t))))));
      upper.set(c.name, mixer.clipAction(new AnimationClip(`${c.name}:upper`, c.duration, c.tracks.filter(t => UPPER.test(bone(t))))));
    }
    const rig: ModelRig = { mixer, legs, upper, legClip: '', upperClip: '', bones: boneMap(model), sig: '', gun: '' };
    fig.userData['model'] = rig;
    if (layered) { playLegs(fig, 'idle', 0); playUpper(fig, 'aim', 0); }
    return fig;
  }
}

/**
 * The Forge's clips come out of Blender as glTF CUBICSPLINE tracks whose tangents overshoot between keys:
 * played as exported, a standing soldier's head swings ~9 cm about eight times a second (the "seizure"
 * idle, owner playtest 2026-12-19). The keys themselves are the animator's poses, so keep them and drop
 * the tangents: positions and scales ease through the keys (Catmull-Rom, three.js InterpolateSmooth),
 * rotations slerp between them. Measured on player.glb's idle: head swing 9 cm at 8 Hz becomes a 1 cm breath.
 */
const steadied = new WeakMap<AnimationClip, AnimationClip>();
function steadyClip(clip: AnimationClip): AnimationClip {
  let out = steadied.get(clip);
  if (out) return out;
  out = new AnimationClip(clip.name, clip.duration, clip.tracks.map(t => {
    // GLTFLoader marks its cubic-spline tracks by swapping in its own interpolant factory.
    const factory = (t as unknown as { createInterpolant?: { isInterpolantFactoryMethodGLTFCubicSpline?: boolean } }).createInterpolant;
    if (!factory?.isInterpolantFactoryMethodGLTFCubicSpline) return t;
    // Each key is stored as [in-tangent, value, out-tangent]; keep the value.
    const n = t.getValueSize() / 3, values = new Float32Array(t.times.length * n);
    for (let i = 0; i < t.times.length; i++) values.set(t.values.subarray(i * 3 * n + n, i * 3 * n + 2 * n), i * n);
    const track = new (t.constructor as new (name: string, times: ArrayLike<number>, values: ArrayLike<number>) => KeyframeTrack)(t.name, t.times, values);
    if (!(track instanceof QuaternionKeyframeTrack)) track.setInterpolation(InterpolateSmooth);
    return track;
  }));
  steadied.set(clip, out);
  return out;
}

function boneMap(root: Object3D): Map<string, Object3D> {
  const bones = new Map<string, Object3D>();
  root.traverse(o => { if ((o as { isBone?: boolean }).isBone && !bones.has(o.name)) bones.set(o.name, o); });
  return bones;
}

/** The rig of a model figure, or null for a code-built one. */
export const modelRig = (fig: Object3D): ModelRig | null => (fig.userData['model'] as ModelRig | undefined) ?? null;

function play(rig: ModelRig, actions: Map<string, AnimationAction>, from: string, clip: string, fade: number, speed: number): boolean {
  const next = actions.get(clip);
  if (!next) return false;
  next.timeScale = speed;
  if (from === clip) return false;
  const prev = actions.get(from);
  next.reset();
  if (clip.startsWith('die') || clip === 'hit' || clip === 'attack' || clip === 'butt' || clip === 'swing' || clip === 'throw') { next.setLoop(LoopOnce, 1); next.clampWhenFinished = true; }
  next.play();
  if (prev && fade > 0) prev.crossFadeTo(next, fade, false); else prev?.stop();
  // Out of step with its neighbours, so a crowd doesn't march in time.
  if (!from) next.time = Math.random() * next.getClip().duration;
  return true;
}

/** Cross-fade the legs (or the whole body, for the undead) to `clip`. */
export function playLegs(fig: Object3D, clip: string, fade = 0.2, speed = 1): void {
  const rig = modelRig(fig);
  if (rig && play(rig, rig.legs, rig.legClip, clip, fade, speed)) rig.legClip = clip;
}

/** Cross-fade the upper body to `clip`. */
export function playUpper(fig: Object3D, clip: string, fade = 0.15, speed = 1): void {
  const rig = modelRig(fig);
  if (rig && play(rig, rig.upper, rig.upperClip, clip, fade, speed)) rig.upperClip = clip;
}

/**
 * How fast (tiles a second) each ground-covering clip carries the body when played as made, measured on the
 * planted foot or hand. Played at the soldier's real speed over this, nothing slides.
 */
const CROUCH_WALK_PACE = 0.45, CRAWL_PACE = 0.6;
const PACE = SOLDIER_SPEED / TILE;

/**
 * One frame of a soldier model. Standing: legs idle / walk, upper body aim or reload. Crouched and
 * prone: one motion for the whole body, still or moving, and a reload that takes over the upper body.
 * `acting`: a swing or a throw has the upper body (WarModels.act), the legs go on.
 */
export function animateSoldierModel(fig: Group, moving: boolean, stance: Stance, reloading: boolean, dt: number, acting = false): void {
  const rig = modelRig(fig)!;
  if (stance === 'stand') {
    const up = rig.legClip !== 'idle' && rig.legClip !== 'walk'; // getting up takes a moment longer than a step
    playLegs(fig, moving ? 'walk' : 'idle', up ? 0.3 : 0.2);
    if (!acting) playUpper(fig, reloading ? 'reload' : 'aim', up ? 0.3 : 0.15);
  } else {
    const [still, go] = stance === 'crouch' ? ['crouch', 'crouch_walk'] : ['prone', 'crawl'];
    const clip = moving ? go : still;
    const speed = moving ? PACE * STANCES[stance].speed / (stance === 'crouch' ? CROUCH_WALK_PACE : CRAWL_PACE) : 1;
    playLegs(fig, clip, 0.3, speed);
    if (!acting) playUpper(fig, reloading ? `${stance}_reload` : clip, 0.3, reloading ? 1 : speed);
    // The two halves of one motion keep the same beat, also when a reload ends mid-stride.
    if (rig.upperClip === rig.legClip) rig.upper.get(clip)!.time = rig.legs.get(clip)!.time;
  }
  rig.mixer.update(dt);
}

/**
 * Start a soldier's or a zombie's fall, once: onto their back when shot from the front, onto their
 * face otherwise. From a crouch or prone the forward fall is joined where the body is already that low.
 */
export function fallModel(fig: Group, stance: Stance, fromFront: boolean): void {
  const rig = modelRig(fig)!;
  const clip = stance === 'stand' && fromFront || !rig.legs.has('die_front') ? 'die' : 'die_front';
  playLegs(fig, clip, 0.15);
  playUpper(fig, clip, 0.15);
  const at = clip === 'die' || stance === 'stand' ? 0 : stance === 'crouch' ? 0.42 : 0.8;
  for (const a of [rig.legs.get(clip), rig.upper.get(clip)]) if (a) a.time = at * a.getClip().duration;
}

/**
 * One frame of an undead model: walk / run when moving, idle when still, and a lunge each time it
 * bites (`bit` is true on the frame a bite landed; the lunge plays once, then the walk takes over).
 */
export function animateUndeadModel(fig: Group, moving: boolean, running: boolean, bit: boolean, dt: number): void {
  const rig = modelRig(fig)!;
  const lunge = rig.legs.get('attack');
  if (bit && lunge) {
    const prev = rig.legs.get(rig.legClip);
    lunge.reset().setLoop(LoopOnce, 1).play();
    lunge.clampWhenFinished = true; // hold the last frame until the walk fades in (never a blend to the bind pose)
    if (prev && prev !== lunge) prev.crossFadeTo(lunge, 0.08, false);
    rig.legClip = 'attack';
  } else if (rig.legClip !== 'attack' || !lunge?.isRunning()) {
    playLegs(fig, moving ? (running ? 'run' : 'walk') : 'idle');
  }
  rig.mixer.update(dt);
}
