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
 * Animation is layered like any ARPG rig: legs play idle / walk / run, the upper body plays aim or
 * reload on top (each clip is split by bone, so the two layers never fight). Crouch and prone have no
 * Forge clips yet, so they are posed here on top of the clips: knees bend and the feet are kept on the
 * ground, or the body lies forward propped on the elbows.
 *
 * A figure is a Group that faces +x like the code-built figures (the Forge models face glTF +z), so
 * the scene places and turns it the same way. Everything loads in the background; the scene keeps its
 * blockouts until `WarModels.load` resolves, and worn pieces and guns appear as their files arrive.
 */
import {
  AnimationClip, AnimationMixer, type AnimationAction, type Bone, Group, InterpolateSmooth, type KeyframeTrack, QuaternionKeyframeTrack, LoopOnce, type Mesh, type MeshStandardMaterial,
  type Object3D, Skeleton, type SkinnedMesh, Vector3,
} from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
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
};

/** Bones the upper-body layer owns (aim, reload); the rest (root, hips, legs) belong to the legs layer.
 * Names as three.js keeps them: the loader drops the dots (Blender's `thigh.L` is `thighL`). */
const UPPER = /^(spine|chest|neck|head|shoulder|upper_arm|forearm|hand|gun|weapon)/;

export type Stance = 'stand' | 'crouch' | 'prone';

/** What a model figure keeps in `userData.model`. */
export interface ModelRig {
  mixer: AnimationMixer;
  legs: Map<string, AnimationAction>;
  upper: Map<string, AnimationAction>;
  legClip: string;
  upperClip: string;
  /** The model under the facing turn and scale, and the group that tilts it for prone. */
  model: Object3D;
  tilt: Group;
  bones: Map<string, Object3D>;
  /** Signature of the worn pieces it was dressed in, and the gun it holds. */
  sig: string;
  gun: string;
  /** Smoothed stance pose: 0 stand, 1 crouched / prone. */
  crouch: number;
  prone: number;
}

interface Catalogue { [id: string]: { glb?: string | null; slot?: string } }

export class WarModels {
  private readonly files = new Map<string, GLTF>();
  private readonly pending = new Map<string, Promise<GLTF | null>>();
  private readonly failed = new Set<string>();
  private readonly eyeMats = new Set<MeshStandardMaterial>();
  /** Undead kind -> the file that actually loaded for it. */
  private readonly undeadFile = new Map<UndeadKind, string>();

  private constructor(private readonly loader: GLTFLoader, private readonly catalogue: Catalogue) {}

  /** Loads the body, the undead and the catalogue; resolves once they are in. Gear and guns follow lazily. */
  static async load(): Promise<WarModels> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // Forge models are meshopt-compressed
    const catalogue = await fetch(CATALOGUE).then(r => (r.ok ? r.json() : {})).catch(() => ({})) as Catalogue;
    const m = new WarModels(loader, catalogue);
    // The start kit's guns and the stand-in kit come with the body, so the first figures are whole.
    const [body] = await Promise.all([m.file('characters/player'), ...START_GUNS.map(g => m.file(`guns/${g}`)), ...OTHER_LOOK.map(id => m.file(m.pathFor(id)))]);
    if (!body) throw new Error('Warfare: the player body did not load');
    await Promise.all((Object.keys(UNDEAD_FILES) as UndeadKind[]).map(async kind => {
      for (const id of UNDEAD_FILES[kind]) {
        if (await m.file(`characters/${id}`)) { m.undeadFile.set(kind, `characters/${id}`); return; }
      }
    }));
    for (const f of new Set(m.undeadFile.values())) {
      m.files.get(f)!.scene.traverse(o => {
        const mat = (o as Mesh).material as MeshStandardMaterial | undefined;
        if (mat?.emissiveMap || (mat?.emissiveIntensity && mat.emissive?.getHex())) m.eyeMats.add(mat);
      });
    }
    return m;
  }

  /** The file for a catalogue item id (worn gear, guns), or a Forge item file by name (skins like `tshirt_olive`). */
  private pathFor(id: string): string {
    const glb = this.catalogue[id]?.glb;
    if (glb) return glb.replace(/^assets\/warfare\/models\//, '').replace(/\.glb$/, '');
    return `items/${id}`;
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
      p = this.loader.loadAsync(`${ROOT}${path}.glb`).then(g => { this.files.set(path, g); return g; }, err => { console.warn(`Warfare model ${path} did not load.`, err); this.failed.add(path); return null; });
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
  holdGun(fig: Object3D, id: string): boolean {
    const rig = modelRig(fig);
    if (!rig || rig.gun === id) return true;
    const file = this.ready(this.catalogue[id]?.glb ? this.pathFor(id) : `guns/${id}`);
    if (!file) return false;
    const weapon = rig.bones.get('weapon');
    if (!weapon) return true;
    for (const old of [...weapon.children]) weapon.remove(old);
    const gun = file.scene.clone();
    gun.name = 'gun-model';
    gun.rotation.x = -Math.PI / 2;
    gun.traverse(o => { if ((o as Mesh).isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    weapon.add(gun);
    rig.gun = id;
    return true;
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

  /** Undead eyes glow brighter as the light goes: `night` 0 (day) to 1 (full night). */
  setEyeGlow(night: number): void {
    for (const m of this.eyeMats) m.emissiveIntensity = 0.8 + 2.2 * night;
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
    const tilt = new Group();
    tilt.add(inner);
    const fig = new Group();
    fig.add(tilt);
    const mixer = new AnimationMixer(model);
    const legs = new Map<string, AnimationAction>(), upper = new Map<string, AnimationAction>();
    for (const c of clips.map(steadyClip)) {
      if (!layered) { legs.set(c.name, mixer.clipAction(c)); continue; }
      const bone = (t: { name: string }) => t.name.split('.').slice(0, -1).join('.');
      legs.set(c.name, mixer.clipAction(new AnimationClip(`${c.name}:legs`, c.duration, c.tracks.filter(t => !UPPER.test(bone(t))))));
      upper.set(c.name, mixer.clipAction(new AnimationClip(`${c.name}:upper`, c.duration, c.tracks.filter(t => UPPER.test(bone(t))))));
    }
    const rig: ModelRig = { mixer, legs, upper, legClip: '', upperClip: '', model, tilt, bones: boneMap(model), sig: '', gun: '', crouch: 0, prone: 0 };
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
  if (clip === 'die' || clip === 'hit' || clip === 'attack') { next.setLoop(LoopOnce, 1); next.clampWhenFinished = true; }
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

const tmp = new Vector3();

/**
 * One frame of a soldier model: legs idle / walk, upper body aim or reload, then the stance pose on top.
 * Crouch bends the knees and drops the hips so the feet stay planted; prone lays the body forward,
 * chest propped up on the elbows so the rifle points ahead, and a crawl is a slow walk.
 */
export function animateSoldierModel(fig: Group, moving: boolean, stance: Stance, reloading: boolean, dt: number): void {
  const rig = modelRig(fig)!;
  const k = 1 - Math.exp(-dt * 12);
  rig.crouch += ((stance === 'crouch' ? 1 : 0) - rig.crouch) * k;
  rig.prone += ((stance === 'prone' ? 1 : 0) - rig.prone) * k;
  playLegs(fig, moving ? 'walk' : 'idle', 0.2, stance === 'stand' ? 1 : stance === 'crouch' ? 0.7 : 0.45);
  playUpper(fig, reloading ? 'reload' : 'aim');
  rig.mixer.update(dt);

  const c = rig.crouch, p = rig.prone;
  const b = rig.bones;
  // Crouch: thighs forward, shins back (one knee lower than the other reads as a combat crouch).
  if (c > 0.01) {
    bend(b.get('thighL'), -1.25 * c); bend(b.get('shinL'), 1.55 * c);
    bend(b.get('thighR'), -0.65 * c); bend(b.get('shinR'), 1.7 * c);
    bend(b.get('spine'), -0.25 * c);
  }
  // Prone: the whole body tips forward onto the ground; the chest comes back up onto the elbows.
  rig.tilt.rotation.z = -1.5 * p;
  if (p > 0.01) { bend(b.get('spine'), 0.55 * p); bend(b.get('chest'), 0.5 * p); bend(b.get('neck'), 0.35 * p); }
  // Keep the lowest foot (or, prone, the lowest point of the body) on the ground.
  rig.tilt.position.set(0, 0, 0);
  fig.updateMatrixWorld(true);
  let low = Infinity;
  for (const name of p > 0.5 ? ['toeL', 'toeR', 'handL', 'handR', 'chest', 'hips'] : ['toeL', 'toeR', 'footL', 'footR']) {
    const bone = b.get(name);
    if (bone) low = Math.min(low, fig.worldToLocal(bone.getWorldPosition(tmp)).y);
  }
  if (Number.isFinite(low)) rig.tilt.position.y = (c > 0.01 || p > 0.01) ? 0.03 * MODEL_SCALE - low : 0;
  // Prone pivots on the feet; slide back so the body lies over the soldier's own spot.
  rig.tilt.position.x = -0.75 * MODEL_SCALE * p;
}

function bend(bone: Object3D | undefined, a: number): void {
  if (bone) bone.rotateX(a);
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
