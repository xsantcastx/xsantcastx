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
  AnimationClip, AnimationMixer, type AnimationAction, type Bone, Color, Group, InterpolateSmooth, type KeyframeTrack, QuaternionKeyframeTrack, LoopOnce, type Material, type Mesh, type MeshStandardMaterial,
  type Object3D, Quaternion, Skeleton, type SkinnedMesh, Vector3,
} from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadTwice } from './city';
import { buildGun, jointOf } from './gun-parts';
import { type Cast, edgeLit } from './fx/figure-light';
import { paintGunMaterial } from './fx/gun-skins';
import { type GunStyle, gunStyle } from './gun-style';
import { gunFinish } from './fx/gun-finish';
import type { Skin } from '../sim/skins';
import { SOLDIER_SPEED, STANCES, TILE } from '../sim/rules';
import { itemDef } from '../sim/items';
import type { UndeadKind } from '../sim/zombies';

const ROOT = 'assets/warfare/models/';
const CATALOGUE = 'assets/warfare/items.json';

/**
 * Metres (the Forge's unit) to tiles. The city kit is 0.5 (a 2.7 m storey is one 1.35-tile wall); the
 * figures are drawn a touch larger, as isometric ARPGs do, so a soldier reads at this camera distance.
 */
export const MODEL_SCALE = 0.72;
/**
 * Living and dead figures alone: taller than the props, and broader than they are tall. Seen from above, true
 * proportions read as sticks; isometric games thicken everyone (their shoulders stay inside the sim's hit circle).
 */
const FIGURE_SCALE = 0.82, FIGURE_WIDE = 1.16;

/**
 * What a soldier has on where nothing is worn: the clothes they were found in. Looks only: no slot, no armour, gone
 * the moment something real covers it. Skins that no item in the catalogue is drawn with, so they are never mistaken
 * for gear.
 */
export const RAGS: Readonly<Record<string, string>> = { torso: 'jacket_field_urban', legs: 'trousers_cargo_urban', feet: 'boots_combat_black', hands: 'gloves_tactical_tan', face: 'mask_shemagh_black' };

/** Strangers' kits, one each by who they are: a street of raiders, not of twins. No plates or helmets, which they may not have. */
const STRANGERS: readonly (readonly string[])[] = [
  ['smock_padded_urban', 'trousers_cargo_jeans', 'boots_combat_black', 'beanie_red', 'backpack_assault_coyote', 'gloves_tactical_tan'],
  ['jacket_field_desert', 'trousers_cargo_desert', 'boots_combat_black', 'mask_shemagh', 'cap_patrol_black', 'backpack_assault_coyote'],
  ['jacket_field_night', 'trousers_cargo_urban', 'boots_combat_black', 'mask_shemagh_black', 'beanie', 'belt_rig'],
  ['tshirt_bloodied', 'trousers_cargo_jeans', 'boots_combat_black', 'mask_shemagh_black', 'knee_pads', 'backpack_assault_coyote'],
];
export function strangerLook(id: string): readonly string[] {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 9973;
  return STRANGERS[n % STRANGERS.length];
}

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
  crawler: ['crawler', 'walker'],
  brute: ['brute', 'bloated'],
  howler: ['ghoul', 'walker'],
  risen: ['soldier_zombie', 'walker'],
  king: ['zombie_king', 'brute'],
  foreman: ['foreman', 'brute'],
};
/** Who else walks among the common dead, once their files are in: a horde of one man is not a horde. Looks only. */
const CROWD = ['characters/walker', 'characters/ghoul', 'characters/soldier_zombie'];
/** Dead a day, a week, drowned, burnt: the colour each body is stained. */
const STAINS = [0xffffff, 0xaebccd, 0xd6bd8e, 0x9aa88c];
/** The dead whose LOD1 files carry every clip (scripts/warfare-forge/clips.py). */
const LIGHT_BODIES = /\/(walker|runner|ghoul|soldier_zombie|bloated|brute)$/;
/** Bosses few will see today: fetched when one is about (wake), not with the rest. */
const LATE: readonly UndeadKind[] = ['king', 'foreman'];
export type Boss = 'king' | 'foreman';

/** Bones the upper-body layer owns (aim, reload); the rest (root, hips, legs) belong to the legs layer.
 * Names as three.js keeps them: the loader drops the dots (Blender's `thigh.L` is `thighL`). */
const UPPER = /^(spine|chest|neck|head|shoulder|upper_arm|forearm|hand|gun|weapon)/;

const UNDEAD_NAMES = new Set(Object.values(UNDEAD_FILES).flat());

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
  /** How the gun in hand glows (client/gun-style.ts); null or missing for a plain one. */
  style?: GunStyle | null;
  /** A swing or a throw being played, and how long it still has. */
  act?: { clip: Act; left: number; prop: Object3D | null };
  /** Recoil still in the arms (1 = just fired), and how long a hit still staggers. */
  recoil: number;
  stagger: number;
  /** Tiles its legs cover at one leg length a second (GAIT), and how far the hips are turned to where it goes. */
  leg: number;
  twist: number;
  /** It runs backwards rather than turning its hips all the way round. */
  back: boolean;
  /** Bones turned by hand after the clip, as the clip left them: the mixer skips a bone whose key did not change. */
  own: Map<Object3D, Quaternion>;
}

/** One-off moves of the upper body: the rifle butt, a blade, a throw. */
export type Act = 'butt' | 'swing' | 'throw';
/** How much bigger than life the Forge made each of these as loot (specs/loot/*.json `scale`): in a hand they go back. */
const LOOT_SCALE: Readonly<Record<string, number>> = { frag: 3, molotov: 1.8, noise_lure: 2.8, smoke: 3, flashbang: 3, knife: 1.9, machete: 1.6, crowbar: 1.3, fire_axe: 1.3, spiked_bat: 1.3 };
/** In a fist they stay a little larger than life, to read from the camera's height. */
const HELD_SCALE = 1.3;

interface Catalogue { [id: string]: { glb?: string | null; slot?: string } }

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
   * `light` (phones): worn pieces, guns and the common dead come from their LOD1 files, half the triangles and a quarter of
   * the texture memory, on a figure about a centimetre tall.
   */
  static async load(light = false): Promise<WarModels> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // Forge models are meshopt-compressed
    const catalogue = await fetch(CATALOGUE).then(r => (r.ok ? r.json() : {})).catch(() => ({})) as Catalogue;
    const m = new WarModels(loader, catalogue, light);
    // The start kit's guns and the clothes underneath come with the body, so the first figures are whole.
    const [body] = await Promise.all([m.file('characters/player'), ...START_GUNS.map(g => m.file(`guns/${g}`)), ...Object.values(RAGS).map(id => m.file(m.pathFor(id)))]);
    if (!body) throw new Error('Warfare: the player body did not load');
    await Promise.all((Object.keys(UNDEAD_FILES) as UndeadKind[]).filter(k => !LATE.includes(k)).map(k => m.raise(k)));
    void m.fetch([...new Set(STRANGERS.flat())], []); // the others' clothes, before the first of them is met
    for (const c of CROWD) void m.file(c).then(f => { if (f) m.noteEyes(f); });
    return m;
  }

  /** Fetch the best model there is for one kind of the dead, and note its glowing eyes. */
  private async raise(kind: UndeadKind): Promise<void> {
    for (const id of UNDEAD_FILES[kind]) {
      const f = await this.file(`characters/${id}`);
      if (!f) continue;
      this.noteEyes(f);
      this.undeadFile.set(kind, `characters/${id}`);
      return;
    }
  }

  private noteEyes(f: GLTF): void {
    f.scene.traverse(o => {
      const mat = (o as Mesh).material as MeshStandardMaterial | undefined;
      if (mat?.emissiveMap || (mat?.emissiveIntensity && mat.emissive?.getHex())) this.eyeMats.add(mat);
    });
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
      const lod = this.light && (!path.startsWith('characters/') || LIGHT_BODIES.test(path)); // other bodies' LODs don't have all the clips
      p = (lod ? this.loader.loadAsync(`${ROOT}${path}_lod1.glb`).catch(full) : full()).then(g => { this.light3d(path, g); this.files.set(path, g); g.scene.traverse(o => { if ((o as Mesh).isMesh) this.onMaterial?.((o as Mesh).material as Material); }); return g; }, err => { console.warn(`Warfare model ${path} did not load.`, err); this.failed.add(path); return null; });
      this.pending.set(path, p);
    }
    return p;
  }

  /** Everything a figure is made of gets its edge light (fx/figure-light.ts); scenery does not. */
  private light3d(path: string, g: GLTF): void {
    if (!/^(characters|items|guns)\//.test(path)) return;
    const name = path.split('/')[1], cast: Cast = /^(zombie_king|foreman)/.test(name) ? 'boss' : UNDEAD_NAMES.has(name) ? 'undead' : 'soldier';
    g.scene.traverse(o => { if ((o as Mesh).isMesh) edgeLit((o as Mesh).material as MeshStandardMaterial, cast); });
  }

  private readonly tip = new Vector3();
  private readonly grip = new Vector3();
  /** The glowing gun in this figure's hands: its style, and where it runs from and to in the scene. Null for a plain one. */
  glowing(fig: Object3D): { style: GunStyle; from: Vector3; to: Vector3 } | null {
    const rig = modelRig(fig), gun = rig?.style && rig.bones.get('weapon');
    const to = gun && gun.children[0]?.visible ? this.muzzle(fig) : null;
    return to ? { style: rig!.style!, from: gun!.getWorldPosition(this.grip), to } : null;
  }

  /** Where the barrel of the gun in this figure's hands ends, in the scene; null without one. */
  muzzle(fig: Object3D): Vector3 | null {
    const end = modelRig(fig)?.bones.get('weapon')?.getObjectByName('socket_muzzle');
    return end ? end.getWorldPosition(this.tip) : null;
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

  /** Put gun `id` (a weapon id) in the figure's hands, its attachments on; returns false while its file is still loading. */
  holdGun(fig: Object3D, id: string, finish?: Skin, atts: readonly { id: string }[] = []): boolean {
    const rig = modelRig(fig);
    if (!rig) return true;
    // An attachment goes on when its file is in; until then the gun is drawn without it.
    let want = finish ? `${id}:${finish.id}` : id;
    for (const a of atts) if (this.ready(this.pathFor(a.id))) want += `+${a.id}`;
    if (rig.gun === want) return true;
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
      if (finish) m.material = this.painted(m.material as MeshStandardMaterial, finish, m);
    });
    buildGun(gun, id, atts.flatMap(a => {
      const mount = itemDef(a.id)?.attachment?.mount, part = mount && this.ready(this.pathFor(a.id))?.scene.clone();
      if (!mount || !part) return [];
      part.traverse(o => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.frustumCulled = false; // too small for a shadow of its own to be missed
        if (finish && jointOf(id, mount)) m.material = this.painted(m.material as MeshStandardMaterial, finish, m);
      });
      return [[mount, a.id, part] as const];
    }));
    weapon.add(gun);
    rig.gun = want;
    rig.style = gunStyle(finish?.id);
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

  /** A gun material in a finish: the scan's own wear and light, in the skin's colours. One per material and skin. */
  private painted(base: MeshStandardMaterial, skin: Skin, mesh: Mesh): MeshStandardMaterial {
    const key = `${base.uuid}:${skin.id}`;
    let mat = this.paints.get(key);
    if (!mat) {
      mat = base.clone();
      edgeLit(mat, 'soldier');
      this.onMaterial?.(mat); // a copy leaves the street's light behind
      paintGunMaterial(mat, skin);
      gunFinish(mat, mesh, skin);
      this.paints.set(key, mat);
    }
    return mat;
  }

  /** One of the dead's materials in another stain. One per material and colour. */
  private stained(base: MeshStandardMaterial, stain: number): MeshStandardMaterial {
    const key = `${base.uuid}:${stain}`;
    let mat = this.paints.get(key);
    if (!mat) {
      mat = base.clone();
      edgeLit(mat, 'undead');
      this.onMaterial?.(mat);
      mat.color.multiply(new Color(stain));
      if (this.eyeMats.has(base)) this.eyeMats.add(mat);
      this.paints.set(key, mat);
    }
    return mat;
  }

  /** One of the undead (Walker, Runner, Bloater, a risen soldier); null if none of its files loaded. */
  undead(kind: UndeadKind): Group | null {
    const path = this.undeadFile.get(kind);
    const crowd = kind === 'walker' ? CROWD.filter(c => this.files.has(c)) : [];
    const file = path ? this.files.get(crowd[Math.floor(Math.random() * crowd.length)] ?? path) : undefined;
    if (!file) return null;
    const fig = this.wrap(cloneSkinned(file.scene), file.animations, false);
    // A crowd: each has a walk of its own, and no two are quite the same size.
    const walks = file.animations.map(c => c.name).filter(n => n.startsWith('walk'));
    fig.userData['walk'] = walks[Math.floor(Math.random() * walks.length)];
    if (!LATE.includes(kind)) {
      fig.scale.setScalar(0.95 + Math.random() * 0.12);
      const stain = STAINS[Math.floor(Math.random() * STAINS.length)];
      if (stain !== STAINS[0]) fig.traverse(o => { const m = o as Mesh; if (m.isMesh) m.material = this.stained(m.material as MeshStandardMaterial, stain); });
    }
    playLegs(fig, kind === 'runner' ? 'run' : fig.userData['walk'] as string, 0);
    fig.userData['blood'] = kind === 'bloater' ? 'bile' : 'dead';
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

  /** Loose copies of these items' full files, whatever the figures are drawn from (the gun screen is close up); null for any that will not load. */
  async whole(ids: readonly string[]): Promise<(Object3D | null)[]> {
    return Promise.all(ids.map(async id => {
      const path = this.catalogue[id]?.slot === 'gun' || this.catalogue[id]?.slot === 'sidearm' ? this.gunPath(id) : this.pathFor(id);
      let p = this.close.get(path);
      if (!p) {
        p = this.light ? loadTwice(this.loader, `${ROOT}${path}.glb`).catch(() => null) : this.file(path);
        this.close.set(path, p);
      }
      const g = await p;
      if (!g) this.close.delete(path); // ask again next time
      return g?.scene.clone() ?? null;
    }));
  }
  private readonly close = new Map<string, Promise<GLTF | null>>();

  /** Undead eyes glow brighter as the light goes: `night` 0 (day) to 1 (full night). */
  setEyeGlow(night: number): void {
    for (const m of this.eyeMats) m.emissiveIntensity = 0.8 + 2.2 * night;
  }

  /** The light goes out of a killed zombie's eyes (one dark-eyed copy per material; the living keep theirs). */
  dimEyes(fig: Object3D): void {
    fig.traverse(o => {
      const mesh = o as Mesh;
      if (!this.eyeMats.has(mesh.material as MeshStandardMaterial)) return;
      const base = mesh.material as MeshStandardMaterial, key = `${base.uuid}:dead`;
      let dead = this.paints.get(key);
      if (!dead) {
        dead = base.clone();
        edgeLit(dead, 'undead'); // the copy keeps its edge and the street's light, or the body turns black as it falls
        this.onMaterial?.(dead);
        dead.emissiveIntensity = 0;
        this.paints.set(key, dead);
      }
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
    inner.scale.set(FIGURE_SCALE * FIGURE_WIDE, FIGURE_SCALE, FIGURE_SCALE * FIGURE_WIDE);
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
    const rig: ModelRig = { mixer, legs, upper, legClip: '', upperClip: '', bones: boneMap(model), sig: '', gun: '', recoil: 0, stagger: 0, leg: 1, twist: 0, back: false, own: new Map() };
    rig.leg = (rig.bones.get('hips')?.position.z || 1) * FIGURE_SCALE * FIGURE_WIDE;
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
 * How fast (tiles a second) the low crawl clips carry the body when played as made, measured on the
 * planted foot or hand. Played at the soldier's real speed over this, nothing slides.
 */
const CROUCH_WALK_PACE = 0.45, CRAWL_PACE = 0.6;
const PACE = SOLDIER_SPEED / TILE;
/** The same for the recorded walks and runs, in leg lengths a second, so it fits every body (ModelRig.leg). */
const GAIT: Readonly<Record<string, number>> = { walk: 1.16, run: 2.88 };
const DEAD_GAIT: Readonly<Record<string, number>> = { walk: 1, walk2: 0.79, walk3: 0.8, run: 2.81 };
/** Faster than this and steps blur into a flicker; the last bit of speed is let slide. */
const FASTEST = 1.9;
const step = (gait: Readonly<Record<string, number>>, clip: string, rig: ModelRig, fig: Object3D, speed: number) =>
  Math.min(FASTEST, Math.max(0.55, speed / ((gait[clip] ?? 1) * rig.leg * fig.scale.x)));

/** How a figure is really moving: tiles a second, and which way against where it looks (radians, 0 = straight ahead). */
export interface Going { speed: number; turn: number }

const UP = new Vector3(0, 1, 0), spin = new Quaternion(), before = new Quaternion(), lie = new Quaternion();
const wrapped = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Put back what was turned by hand last frame, then play the clips on. */
function advance(rig: ModelRig, dt: number): void {
  for (const [bone, q] of rig.own) bone.quaternion.copy(q);
  rig.own.clear();
  rig.mixer.update(dt);
}
function bend(rig: ModelRig, name: string, x: number): void {
  const bone = rig.bones.get(name);
  if (!bone) return;
  if (!rig.own.has(bone)) rig.own.set(bone, bone.quaternion.clone());
  bone.rotateX(x);
}

/**
 * Turn the hips and legs to where the body goes while the chest and gun keep to where it aims (what shooters call
 * orientation warping): one recorded run serves every direction. Past a side step it runs backwards instead.
 */
function warp(rig: ModelRig, turn: number, dt: number): void {
  if (Math.abs(turn) > (rig.back ? 1.45 : 1.75)) rig.back = true; else rig.back = false;
  const want = rig.back ? wrapped(turn - Math.PI) : turn;
  rig.twist += (Math.max(-1.35, Math.min(1.35, want)) - rig.twist) * (1 - Math.exp(-dt * 12));
  const hips = rig.bones.get('hips'), spine = rig.bones.get('spine');
  if (!hips?.parent || !spine || Math.abs(rig.twist) < 0.01) return;
  rig.own.set(hips, hips.quaternion.clone()); rig.own.set(spine, spine.quaternion.clone());
  before.copy(hips.quaternion);
  hips.parent.getWorldQuaternion(lie);
  spin.setFromAxisAngle(up.copy(UP).applyQuaternion(lie.invert()), -rig.twist);
  hips.quaternion.premultiply(spin);
  spine.quaternion.premultiply(before).premultiply(lie.copy(hips.quaternion).invert());
}
const up = new Vector3();

/**
 * One frame of a soldier model. On their feet: a recorded stand, walk or run, hips to where they go and gun to where
 * they aim. Crouched and prone: one motion for the whole body, still or moving. A reload takes over the upper body.
 * `acting`: a swing or a throw has the upper body (WarModels.act), the legs go on.
 */
export function animateSoldierModel(fig: Group, going: Going | null, stance: Stance, reloading: boolean, dt: number, acting = false): void {
  const rig = modelRig(fig)!;
  if (stance === 'stand') {
    const up = !['idle', 'walk', 'run'].includes(rig.legClip); // getting up takes a moment longer than a step
    const clip = !going ? 'idle' : going.speed < 2 ? 'walk' : 'run', still = clip === 'idle';
    const speed = still ? 1 : step(GAIT, clip, rig, fig, going!.speed) * (rig.back ? -1 : 1);
    playLegs(fig, clip, up ? 0.3 : 0.16, speed);
    if (!acting) playUpper(fig, reloading ? 'reload' : still ? 'aim' : clip, up ? 0.3 : 0.16, reloading ? 1 : speed);
  } else {
    const [still, go] = stance === 'crouch' ? ['crouch', 'crouch_walk'] : ['prone', 'crawl'];
    const clip = going ? go : still;
    const speed = going ? PACE * STANCES[stance].speed / (stance === 'crouch' ? CROUCH_WALK_PACE : CRAWL_PACE) : 1;
    playLegs(fig, clip, 0.3, speed);
    if (!acting) playUpper(fig, reloading ? `${stance}_reload` : clip, 0.3, reloading ? 1 : speed);
  }
  // The two halves of one motion keep the same beat, also when a reload ends mid-stride.
  if (rig.upperClip === rig.legClip) rig.upper.get(rig.upperClip)!.time = rig.legs.get(rig.legClip)!.time;
  advance(rig, dt);
  warp(rig, stance === 'stand' && going ? going.turn : 0, dt);
  if (rig.recoil > 0) {
    // On top of the clip: the shoulder takes it, the barrel climbs.
    const k = rig.recoil * rig.recoil;
    bend(rig, 'chest', -0.16 * k);
    bend(rig, 'head', 0.1 * k);
    bend(rig, 'upper_armR', -0.1 * k);
    rig.recoil = Math.max(0, rig.recoil - dt * 9);
  }
}

/** The kick of a shot, heavier for the big guns. */
export function kick(fig: Object3D, weapon: string): void {
  const rig = modelRig(fig);
  if (rig) rig.recoil = KICK[weapon] ?? 0.8;
}
const KICK: Readonly<Record<string, number>> = { longreach: 1.7, mule12: 1.6, stag: 1.3, vigil: 1.1, gravedigger: 0.9, hornet: 0.6, warden: 0.8 };

/** A bullet hit one of the dead: it reels for a moment, and keeps coming. */
export function flinch(fig: Object3D): void {
  const rig = modelRig(fig);
  if (rig && rig.stagger < -0.25) rig.stagger = 0.26;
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
 * `speed` (tiles a second) keeps the feet on the ground.
 */
export function animateUndeadModel(fig: Group, moving: boolean, running: boolean, bit: boolean, dt: number, speed = 0): void {
  const rig = modelRig(fig)!;
  const lunge = rig.legs.get('attack');
  rig.stagger -= dt;
  if (rig.stagger > 0 && !bit && rig.legs.has('hit')) { playLegs(fig, 'hit', 0.05, 2.2); rig.mixer.update(dt); return; }
  if (bit && lunge) {
    const prev = rig.legs.get(rig.legClip);
    lunge.reset().setLoop(LoopOnce, 1).play();
    lunge.clampWhenFinished = true; // hold the last frame until the walk fades in (never a blend to the bind pose)
    if (prev && prev !== lunge) prev.crossFadeTo(lunge, 0.08, false);
    rig.legClip = 'attack';
  } else if (rig.legClip !== 'attack' || !lunge?.isRunning()) {
    const clip = !moving ? 'idle' : running ? 'run' : (fig.userData['walk'] as string | undefined) ?? 'walk';
    playLegs(fig, clip, 0.2, moving && speed ? step(DEAD_GAIT, clip, rig, fig, speed) : 1);
  }
  rig.mixer.update(dt);
}
