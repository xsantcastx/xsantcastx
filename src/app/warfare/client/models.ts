/**
 * models.ts — the Warfare Forge's real 3D models in the war zone (scripts/warfare-forge builds them
 * from code; owner, 2026-12-18: the blockout cylinders are not acceptable as looks).
 *
 * Players are modular: one base body (player.glb, undershirt and shorts) plus every piece of gear as
 * its own skinned GLB on the same skeleton, re-bound here to the body's bones by name. A loadout is
 * just the list of pieces (and skins) to put on. Undead are single models. Every figure carries its
 * own AnimationMixer with the clips baked in the Forge (idle, walk, run, aim, fire, reload, hit, die
 * for soldiers; idle, walk, run, attack, hit, die for undead).
 *
 * A figure is a Group that faces +x like the code-built figures (the Forge models face glTF +z), so
 * the scene places and turns it the same way. Guns hang on the `weapon` bone, named `rifle` and
 * `pistol`, so the scene's gun switch works unchanged.
 */
import {
  AnimationMixer, type AnimationAction, type AnimationClip, Group, LoopOnce, type Material, type Mesh,
  type MeshStandardMaterial, type Object3D, Skeleton, type SkinnedMesh,
} from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { UndeadKind } from '../sim/zombies';

const ROOT = '/assets/warfare/models/';

/** Metres (the Forge's unit) to tiles: a 1.8 m soldier stands about 1.3 tiles tall. */
const SCALE = 0.72;

/** A loadout: the pieces to wear, and a skin for some of them (Forge specs/loadouts). */
export interface Loadout { items: string[]; skins?: Record<string, string> }

/** Fully kitted: what you wear (the Forge's soldier loadout). */
export const SOLDIER_LOADOUT: Loadout = {
  items: ['jacket_field', 'trousers_cargo', 'boots_combat', 'gloves_tactical', 'helmet_combat', 'goggles',
    'mask_shemagh', 'plate_carrier', 'belt_rig', 'backpack_assault', 'knee_pads', 'armband_team'],
};
/** Light kit: how other players read until gear is in the game (the Forge's scavenger loadout). */
export const SCAVENGER_LOADOUT: Loadout = {
  items: ['tshirt', 'trousers_cargo', 'boots_combat', 'beanie', 'backpack_assault'],
  skins: { tshirt: 'olive', trousers_cargo: 'jeans', boots_combat: 'black', backpack_assault: 'coyote' },
};

/** Which undead model plays each kind: the Ghoul sprints, the Brute is the big slow one. */
const UNDEAD_MODEL: Record<UndeadKind, string> = { walker: 'walker', runner: 'ghoul', bloater: 'brute', risen: 'walker' };

/** What a model figure keeps in `userData.model`. */
export interface ModelRig {
  mixer: AnimationMixer;
  actions: Map<string, AnimationAction>;
  clip: string;
}

export class WarModels {
  private readonly eyeMats = new Set<MeshStandardMaterial>();

  private constructor(private readonly files: Map<string, GLTF>) {
    for (const id of new Set(Object.values(UNDEAD_MODEL))) {
      files.get(`characters/${id}`)?.scene.traverse(o => {
        const m = (o as Mesh).material as MeshStandardMaterial | undefined;
        if (m?.emissiveMap) this.eyeMats.add(m);
      });
    }
  }

  /** Loads every file the war zone needs; resolves once all are in (the scene keeps the blockouts until then). */
  static async load(loadouts: Loadout[] = [SOLDIER_LOADOUT, SCAVENGER_LOADOUT]): Promise<WarModels> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const want = new Set<string>(['characters/player', 'guns/ridgeback', 'guns/warden']);
    for (const id of Object.values(UNDEAD_MODEL)) want.add(`characters/${id}`);
    for (const l of loadouts) for (const it of l.items) want.add(`items/${itemFile(l, it)}`);
    const files = new Map<string, GLTF>();
    await Promise.all([...want].map(async f => files.set(f, await loader.loadAsync(`${ROOT}${f}.glb`))));
    return new WarModels(files);
  }

  /** A soldier in a loadout, rifle and pistol on the weapon bone. */
  soldier(loadout: Loadout): Group {
    const base = this.files.get('characters/player')!;
    const body = cloneSkinned(base.scene);
    const bones = new Map<string, Object3D>();
    body.traverse(o => { if ((o as SkinnedMesh).isSkinnedMesh) for (const b of (o as SkinnedMesh).skeleton.bones) bones.set(b.name, b); });
    for (const it of loadout.items) {
      const piece = cloneSkinned(this.files.get(`items/${itemFile(loadout, it)}`)!.scene);
      const meshes: SkinnedMesh[] = [];
      piece.traverse(o => { if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh); });
      for (const m of meshes) {
        const mapped = m.skeleton.bones.map(b => bones.get(b.name) ?? b);
        m.bind(new Skeleton(mapped as never, m.skeleton.boneInverses), m.bindMatrix);
        body.add(m);
      }
    }
    const weapon = body.getObjectByName('weapon');
    for (const [id, name] of [['ridgeback', 'rifle'], ['warden', 'pistol']] as const) {
      const gun = this.files.get(`guns/${id}`)!.scene.clone();
      gun.name = name;
      gun.rotation.x = -Math.PI / 2;
      (weapon ?? body).add(gun);
    }
    return this.wrap(body, base.animations, 'aim');
  }

  /** One of the undead (Walker, Runner, Bloater, a risen soldier). */
  undead(kind: UndeadKind): Group {
    const file = this.files.get(`characters/${UNDEAD_MODEL[kind]}`)!;
    return this.wrap(cloneSkinned(file.scene), file.animations, kind === 'runner' ? 'run' : 'walk');
  }

  /** Undead eyes glow brighter as the light goes: `night` 0 (day) to 1 (full night). */
  setEyeGlow(night: number): void {
    for (const m of this.eyeMats) m.emissiveIntensity = 0.6 + 1.8 * night;
  }

  private wrap(model: Object3D, clips: AnimationClip[], start: string): Group {
    model.traverse(o => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // The bind-pose bounds don't follow the animation; the figures are few and small, so just draw them.
      mesh.frustumCulled = false;
    });
    const inner = new Group();
    inner.rotation.y = Math.PI / 2;
    inner.scale.setScalar(SCALE);
    inner.add(model);
    const fig = new Group();
    fig.add(inner);
    const mixer = new AnimationMixer(model);
    const actions = new Map(clips.map(c => [c.name, mixer.clipAction(c)]));
    const rig: ModelRig = { mixer, actions, clip: '' };
    fig.userData['model'] = rig;
    playClip(fig, start, 0);
    // Out of step with its neighbours, so a crowd doesn't march in time.
    const a = actions.get(start);
    if (a) a.time = Math.random() * a.getClip().duration;
    return fig;
  }
}

/** The rig of a model figure, or null for a code-built one. */
export const modelRig = (fig: Object3D): ModelRig | null => (fig.userData['model'] as ModelRig | undefined) ?? null;

/** Cross-fade a model figure to `clip` (looping, or once and hold for `die`). Does nothing if it's already playing. */
export function playClip(fig: Object3D, clip: string, fade = 0.18, speed = 1): void {
  const rig = modelRig(fig);
  if (!rig) return;
  const next = rig.actions.get(clip);
  if (!next) return;
  next.timeScale = speed;
  if (rig.clip === clip) return;
  const prev = rig.actions.get(rig.clip);
  next.reset();
  if (clip === 'die') { next.setLoop(LoopOnce, 1); next.clampWhenFinished = true; }
  next.play();
  if (prev && fade > 0) prev.crossFadeTo(next, fade, false); else prev?.stop();
  rig.clip = clip;
}

function itemFile(l: Loadout, item: string): string {
  const skin = l.skins?.[item];
  return skin ? `${item}_${skin}` : item;
}

export type { Material };
