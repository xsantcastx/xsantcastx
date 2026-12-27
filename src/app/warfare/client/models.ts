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
  AnimationClip, AnimationMixer, BufferGeometry, MeshStandardMaterial as Standard, OctahedronGeometry, type AnimationAction, type Bone, Color, Group, InterpolateSmooth, type KeyframeTrack, QuaternionKeyframeTrack, LoopOnce, type Material, Mesh as Mesh3, type Mesh, type MeshStandardMaterial,
  type Object3D, Quaternion, Skeleton, type SkinnedMesh, Vector3,
} from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadTwice } from './city';
import { buildGun, jointOf } from './gun-parts';
import { type Cast, edgeLit, type Outfit, zones } from './fx/figure-light';
import { paintGunMaterial } from './fx/gun-skins';
import { type GunStyle, gunStyle } from './gun-style';
import { gunFinish } from './fx/gun-finish';
import type { Skin } from '../sim/skins';
import { SOLDIER_SPEED, STANCES, TILE } from '../sim/rules';
import type { MachineKind } from '../sim/machines';
import { itemDef } from '../sim/items';
import { growth } from './fx/growths';
import { lookKey, type ZombieLook } from '../sim/zombie-look';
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
const FIGURE_SCALE = 0.9, FIGURE_WIDE = 1.16;

/**
 * What a soldier has on where nothing is worn: the clothes they were found in. Looks only: no slot, no armour, gone
 * the moment something real covers it. Skins that no item in the catalogue is drawn with, so they are never mistaken
 * for gear.
 */
export const RAGS: Readonly<Record<string, string>> = { torso: 'jacket_field_urban', legs: 'trousers_cargo_urban', feet: 'boots_combat_black', hands: 'gloves_tactical_tan', face: 'mask_shemagh_black' };

/** Your own rags are not grey: a brown field jacket and a red scarf, so your eye finds you in any crowd. Colour, and how far it is lifted over the dark weave (0: dyed through, no weave left). */
const YOUR_COLOURS: Readonly<Record<string, readonly [number, number]>> = { jacket_field_urban: [0xa8713c, 3], mask_shemagh_black: [0x74120a, 0] };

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

/** Stands in a list of worn pieces for a whole body: a soldier who fights for the machines (sand steel; their own Androids are dark). */
export const ANDROID = '@android';

/** Guns every soldier spawns with (sim/rules.ts start kit): loaded up front, the rest when first held. */
const START_GUNS = ['ridgeback', 'warden'];

/** The machines have their own drawing (client/machines3d.ts). */
type DeadKind = Exclude<UndeadKind, MachineKind>;
/**
 * Which model plays each kind, best first: the next one stands in while a file is missing (the
 * dedicated runner, bloated and soldier-zombie models arrive with the Forge's zombie variants).
 */
const UNDEAD_FILES: Record<DeadKind, string[]> = {
  walker: ['walker'],
  runner: ['runner', 'ghoul'],
  bloater: ['bloated', 'brute'],
  crawler: ['crawler', 'walker'],
  brute: ['brute', 'bloated'],
  howler: ['ghoul', 'walker'],
  lamplighter: ['walker', 'brute'],
  risen: ['soldier_zombie', 'walker'],
  king: ['zombie_king', 'brute'],
  foreman: ['foreman', 'brute'],
};
/** Who else walks among the common dead, once their files are in: a horde of one man is not a horde. Looks only. */
const CROWD = ['characters/walker', 'characters/ghoul', 'characters/soldier_zombie'];
/**
 * What the dead died in, by body: every colour here is a real one at full daylight, kept apart from the street's greys and
 * from each other so a horde reads as people, not as a mass. Runners are flayed and pale,
 * bloaters sick yellow, soldiers in the drab of three armies.
 */
const O = (skin: number, top: number, legs: number): Outfit => ({ skin, top, legs });
const TOWNSFOLK = [
  O(0x9c9a82, 0x9a2f26, 0x35507c), O(0x8f9b94, 0xc4b893, 0x33302c), O(0xa39a88, 0x33688a, 0x5a4a38), O(0x87917a, 0xc08a2c, 0x2f3a4c),
  O(0x9aa3a0, 0x4f6f45, 0x6e6250), O(0xa89684, 0xb9bcb8, 0x40506a), O(0x8c9488, 0x6d3f66, 0x3a3a3e), O(0x99917c, 0xb4592c, 0x51606a),
];
/** Nothing left on top but themselves. */
const STARVED = [O(0xa9a797, 0xa9a797, 0x55462f), O(0x8d9ba3, 0x8d9ba3, 0x34405a), O(0xb09a86, 0xb09a86, 0x3a3a34), O(0x9a9f86, 0x7b2a24, 0x4a4238)];
const OUTFITS: Readonly<Record<string, readonly Outfit[]>> = {
  walker: TOWNSFOLK, ghoul: STARVED,
  soldier_zombie: [O(0x6f7350, 0x64693e, 0x575a38), O(0x8c7a56, 0x96825a, 0x86734e), O(0x5a6470, 0x4c5a6c, 0x3c4654)],
  runner: [O(0xc9ada0, 0xb4877a, 0x3a2a2a), O(0xc4b4a6, 0xb0705f, 0x2c2e38)],
  brute: [O(0x8d8474, 0x7a7062, 0x3f3a38), O(0x7b8a86, 0x6a7672, 0x3a3f4a), O(0x9a7a6a, 0x8a6a5c, 0x45403a)],
  crawler: TOWNSFOLK,
  bloated: [O(0xaca06c, 0xa3935c, 0x5a4a38), O(0xb8a07c, 0xb08a60, 0x44444a)],
};

/** A soldier turned ghoul is not one of the crowd: ash white, soaked red from the waist down. */
const CHANGED: Outfit = O(0xb9b6b0, 0xb9b6b0, 0x5a0f0c);

/** The edge light also brightens a soldier's drab cloth; creatures keep to the dark they were painted in. */
const CREATURE_DARK = 0.72;
/** The bat's thin wings came out salmon in the street's sun: this much of the red, green and blue stays. */
const BAT_WINGS = new Color(0.42, 0.3, 0.32);
/** A player's own zombie: whose file each part comes from, and what each colour id is. */
const PART_FILES: Readonly<Record<ZombieLook['body'], string>> = { drifter: 'walker', starved: 'ghoul', trooper: 'soldier_zombie', runner: 'runner', swollen: 'bloated', brute: 'brute' };
export const LOOK_COLOURS = {
  skin: { rot: 0x97a07a, bone: 0xcfc4ac, ash: 0x8a8c90, drowned: 0x6f95a8, moss: 0x5f8a48, flayed: 0xb0564a, plum: 0x86608c, coal: 0x3c3836 },
  top: { bare: 0, red: 0x9a2f26, blue: 0x2f6a98, mustard: 0xc08a2c, cream: 0xc8bb98, green: 0x477040, violet: 0x6d3f80, black: 0x2c2a2c },
  legs: { jeans: 0x35507c, black: 0x2a2a2e, khaki: 0x8a7a54, olive: 0x575a38, grey: 0x74767a, maroon: 0x6a2a2c, white: 0xb8b4aa, orange: 0xb4602c },
  eyes: { white: 0xffffff, yellow: 0xffd23a, red: 0xff2a14, green: 0x5aff3a, blue: 0x3aa8ff, violet: 0xc060ff },
  glow: { none: 0, ember: 0xff5a14, toxic: 0x6aff1e, frost: 0x3cc0ff, void: 0xa03cff, gold: 0xffb428 },
} as const satisfies { [S in 'skin' | 'top' | 'legs' | 'eyes' | 'glow']: Record<ZombieLook[S], number> };
const GORE = { clean: 0, bitten: 1, soaked: 2 } as const;
/** Where every Forge skull has its eyes, from its head bone (measured off their own glowing texture), a little proud of the lids. */
let balls: BufferGeometry | null = null;
const eyeballs = (): BufferGeometry => balls ??= mergeGeometries([1, -1].map(k => new OctahedronGeometry(0.0125, 1).translate(k * 0.039, 0.121, 0.081)))!;
/** The bones that make a head and a pair of arms: cut there, one body's fit another's. */
const HEAD_BONES = /^head/, ARM_BONES = /^(forearm|hand)/;
type Part = 'head' | 'arms' | 'trunk' | 'headless' | 'armless';

/** The dead that change a fight have to be known at a glance: a shape and a light nothing else in the horde has. */
const SPECIAL_DEAD: Partial<Record<UndeadKind, { outfit: Outfit; scale: number; growth: ZombieLook['growth']; skin: ZombieLook['skin'] }>> = {
  howler: { outfit: { skin: 0xd9d2c6, top: 0xd9d2c6, legs: 0x2c2430, eyes: 0x7fe8ff, gore: 0, glow: 0x35c8ff }, scale: 1.18, growth: 'crest', skin: 'bone' },
  brute: { outfit: { skin: 0x8a5a50, top: 0x8a5a50, legs: 0x35302e, eyes: 0xff3a14, gore: 2, glow: 0xff4a10 }, scale: 1.12, growth: 'spines', skin: 'ash' },
};

/** The dead whose LOD1 files carry every clip (scripts/warfare-forge/clips.py). */
const LIGHT_BODIES = /\/(walker|runner|ghoul|soldier_zombie|bloated|brute|machine_\w+|form_\w+)$/;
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
  /** The figure is you: its pieces and its gun are lit as yours. */
  you?: boolean;
  /** It has landed; it has no head left. */
  down?: boolean;
  headless?: boolean;
  /** What it wore before a bullet lit it up, and how long that still lasts. */
  flare?: { left: number; was: Map<Mesh, Material> };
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
  /** Who wears each figure material, and which outfit: a copy keeps both. */
  private readonly casts = new Map<Material, { cast: Cast; outfit?: Outfit }>();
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
    await Promise.all((Object.keys(UNDEAD_FILES) as DeadKind[]).filter(k => !LATE.includes(k)).map(k => m.raise(k)));
    void m.fetch([...new Set(STRANGERS.flat())], []); // the others' clothes, before the first of them is met
    for (const c of CROWD) void m.file(c).then(f => { if (f) m.noteEyes(f); });
    return m;
  }

  /** Only the body and the catalogue, for one soldier at their base: no street full of others. `fetch` what they wear next. */
  static async wardrobe(): Promise<WarModels> {
    const catalogue = await fetch(CATALOGUE).then(r => (r.ok ? r.json() : {})).catch(() => ({})) as Catalogue;
    const m = new WarModels(new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), catalogue, true);
    if (!await m.file('characters/player')) throw new Error('Warfare: the player body did not load');
    return m;
  }

  /** Fetch the best model there is for one kind of the dead, and note its glowing eyes. */
  async raise(kind: DeadKind): Promise<void> {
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
    if (id === ANDROID) return 'characters/machine_android_sand';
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
    const name = path.split('/')[1];
    const cast: Cast = /^(zombie_king|foreman)/.test(name) ? 'boss' : name === 'runner' ? 'runner' : name === 'bloated' ? 'bloater' : UNDEAD_NAMES.has(name) ? 'undead' : 'soldier';
    g.scene.traverse(o => {
      const m = o as SkinnedMesh;
      if (!m.isMesh) return;
      edgeLit(m.material as MeshStandardMaterial, cast);
      this.casts.set(m.material as Material, { cast });
      if (OUTFITS[name] && m.isSkinnedMesh) zones(m);
    });
  }

  /** A copy of a figure's material, one per `key`: it keeps its edge, the street's light and its glowing eyes, which clone() drops. */
  private copy(base: MeshStandardMaterial, key: string, how: { cast?: Cast; outfit?: Outfit; struck?: boolean } = {}, tune?: (m: MeshStandardMaterial) => void): MeshStandardMaterial {
    key = `${base.uuid}:${key}`;
    let mat = this.paints.get(key);
    if (!mat) {
      const had = this.casts.get(base), cast = how.cast ?? had?.cast ?? 'soldier', outfit = how.outfit ?? had?.outfit;
      mat = base.clone();
      edgeLit(mat, cast, outfit, how.struck);
      this.onMaterial?.(mat);
      this.casts.set(mat, { cast, outfit });
      if (this.eyeMats.has(base)) this.eyeMats.add(mat);
      tune?.(mat);
      this.paints.set(key, mat);
    }
    return mat;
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
  soldier(pieces: string[], you = false): Group {
    // A soldier of the machines is one of them, on the same bones and with the same moves; nothing is worn over it.
    const steel = pieces[0] === ANDROID ? this.files.get(this.pathFor(ANDROID)) : undefined;
    if (steel) { this.noteEyes(steel); pieces = [ANDROID]; }
    const base = steel ?? this.files.get('characters/player')!;
    const body = cloneSkinned(base.scene);
    const bones = boneMap(body);
    if (!steel) for (const id of pieces) {
      const file = this.files.get(this.pathFor(id));
      if (!file) continue;
      const piece = cloneSkinned(file.scene);
      const meshes: SkinnedMesh[] = [];
      piece.traverse(o => { if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh); });
      for (const m of meshes) {
        const mine = you && YOUR_COLOURS[id];
        if (mine) m.material = this.copy(m.material as MeshStandardMaterial, 'yours', {}, c => { c.color.set(mine[0]).multiplyScalar(mine[1] || 1); if (!mine[1]) { c.map = c.metalnessMap = c.roughnessMap = null; c.metalness = 0; c.roughness = 0.95; } });
        const mapped = m.skeleton.bones.map(b => bones.get(b.name) ?? b);
        m.bind(new Skeleton(mapped as Bone[], m.skeleton.boneInverses), m.bindMatrix);
        body.add(m);
      }
    }
    const fig = this.wrap(body, base.animations, true);
    modelRig(fig)!.sig = pieces.join(',');
    if (steel) fig.userData['blood'] = 'oil';
    if (you) { modelRig(fig)!.you = true; this.mine(fig); }
    return fig;
  }

  /** The same soldier, turned by the side they took at their base: skin, burning eyes and what has grown out of them. Right after `soldier`, before it moves. */
  turn(fig: Group, look: Pick<ZombieLook, 'skin' | 'eyes' | 'growth' | 'glow'>): void {
    const flesh = new Set<BufferGeometry>();
    this.files.get('characters/player')!.scene.traverse(o => { if ((o as Mesh).isMesh) flesh.add((o as Mesh).geometry); });
    fig.traverse(o => { const m = o as Mesh; if (m.isMesh && flesh.has(m.geometry)) m.material = this.copy(m.material as MeshStandardMaterial, `turned:${look.skin}`, {}, c => { c.color.set(LOOK_COLOURS.skin[look.skin]); }); });
    this.graft(fig.children[0].children[0], look.growth, look.skin, LOOK_COLOURS.glow[look.glow], LOOK_COLOURS.eyes[look.eyes]);
  }

  /** Light these meshes as yours. */
  private mine(o: Object3D): void {
    o.traverse(c => { const m = c as Mesh; if (m.isMesh) m.material = this.copy(m.material as MeshStandardMaterial, 'you', { cast: 'you' }); });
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
    if (rig.you) this.mine(gun); // before the paint: a copy would lose it
    gun.traverse(o => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.castShadow = true; m.frustumCulled = false;
      if (finish) m.material = this.painted(m.material as MeshStandardMaterial, finish, m);
    });
    buildGun(gun, id, atts.flatMap(a => {
      const mount = itemDef(a.id)?.attachment?.mount, part = mount && this.ready(this.pathFor(a.id))?.scene.clone();
      if (!mount || !part) return [];
      if (rig.you) this.mine(part);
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
    return this.copy(base, skin.id, {}, m => { paintGunMaterial(m, skin); gunFinish(m, mesh, skin); });
  }

  /** A bullet landed: the whole body flares for `seconds`. */
  strike(fig: Object3D, seconds = 0.07): void {
    const rig = modelRig(fig);
    if (!rig) return;
    if (rig.flare) { rig.flare.left = seconds; return; }
    const was = new Map<Mesh, Material>();
    fig.traverse(o => {
      const m = o as Mesh;
      if (!m.isMesh || !this.casts.has(m.material as Material)) return;
      was.set(m, m.material as Material);
      m.material = this.copy(m.material as MeshStandardMaterial, 'struck', { struck: true });
    });
    rig.flare = { left: seconds, was };
  }

  /** Count a flare down, and put it out when it is done (`dt` Infinity: now). */
  settle(fig: Object3D, dt: number): void {
    const rig = modelRig(fig);
    if (!rig?.flare || (rig.flare.left -= dt) > 0) return;
    for (const [m, mat] of rig.flare.was) m.material = mat;
    rig.flare = undefined;
  }

  /** One of the undead (Walker, Runner, Bloater, a risen soldier); null if none of its files loaded. */
  undead(kind: UndeadKind, look?: ZombieLook, yours = false): Group | null {
    if (look) return this.own(look, yours);
    const path = this.undeadFile.get(kind);
    const crowd = kind === 'walker' ? CROWD.filter(c => this.files.has(c)) : [];
    const from = crowd[Math.floor(Math.random() * crowd.length)] ?? path, file = from && this.files.get(from);
    if (!file) return null;
    const body = cloneSkinned(file.scene), special = SPECIAL_DEAD[kind];
    if (special) this.graft(body, special.growth, special.skin, special.outfit.glow!, special.outfit.eyes);
    const fig = this.wrap(body, file.animations, false);
    // A crowd: each has a walk of its own, and no two are quite the same size.
    const walks = file.animations.map(c => c.name).filter(n => n.startsWith('walk'));
    fig.userData['walk'] = walks[Math.floor(Math.random() * walks.length)];
    if (special) {
      fig.scale.setScalar(special.scale);
      fig.traverse(o => { const m = o as SkinnedMesh; if (m.isSkinnedMesh) m.material = this.copy(m.material as MeshStandardMaterial, kind, { cast: 'undead', outfit: special.outfit }); });
    } else if (!LATE.includes(kind)) {
      // The swollen ones loom, the runners are slight, and no two of a crowd are of one size.
      fig.scale.setScalar((kind === 'bloater' ? 1.1 : kind === 'runner' ? 0.94 : 0.95) + Math.random() * 0.12);
      const worn = OUTFITS[from!.split('/')[1]], n = Math.floor(Math.random() * (worn?.length ?? 0));
      if (worn) fig.traverse(o => { const m = o as Mesh; if (m.isMesh) m.material = this.copy(m.material as MeshStandardMaterial, `outfit${n}`, { outfit: worn[n] }); });
    }
    playLegs(fig, kind === 'runner' ? 'run' : fig.userData['walk'] as string, 0);
    fig.userData['blood'] = kind === 'bloater' ? 'bile' : 'dead';
    return fig;
  }

  /**
   * A creature somebody turned into (client/forms3d.ts), rimmed as `cast`: a new body when `have` is not the best there is,
   * the ghoul's while the file is on its way. `split`: arms and legs move apart, so it bites as it runs.
   */
  creature(name: string, cast: Cast, split: boolean, have: Group | null): Group | null {
    const own = this.ready(`characters/${name}`), as = own ? name : 'ghoul', g = own ?? this.files.get('characters/ghoul');
    if (!g || have?.userData['as'] === as) return have;
    this.noteEyes(g);
    const fig = this.wrap(cloneSkinned(g.scene), g.animations, split || !own);
    fig.traverse(o => { const m = o as Mesh; if (m.isMesh) m.material = this.copy(m.material as MeshStandardMaterial, `form-${cast}`, { cast, outfit: as === 'ghoul' ? CHANGED : undefined }, c => { c.color.multiplyScalar(CREATURE_DARK); if (as === 'form_bat') c.color.multiply(BAT_WINGS); }); });
    fig.userData['as'] = as;
    return fig;
  }

  /** Have what this look is made of ready. */
  async ownParts(look: ZombieLook): Promise<void> {
    await Promise.all([look.body, look.head, look.arms].map(p => this.file(`characters/${PART_FILES[p]}`).then(f => { if (f) this.noteEyes(f); })));
  }

  /** The triangles of a body that are its head, its arms, or what is left without them; they share the body's points. */
  private readonly cuts = new Map<string, BufferGeometry>();
  private cut(mesh: SkinnedMesh, part: Part): BufferGeometry {
    const key = `${mesh.geometry.uuid}:${part}`;
    let out = this.cuts.get(key);
    if (out) return out;
    const g = mesh.geometry, at = g.getAttribute('skinIndex'), w = g.getAttribute('skinWeight'), index = g.getIndex()!;
    const kind = mesh.skeleton.bones.map(b => (HEAD_BONES.test(b.name) ? 1 : ARM_BONES.test(b.name) ? 2 : 0));
    const of = new Uint8Array(at.count);
    for (let i = 0; i < at.count; i++) {
      const sum = [0, 0, 0];
      for (let k = 0; k < 4; k++) sum[kind[at.getComponent(i, k)] ?? 0] += w.getComponent(i, k);
      // The body keeps a little of what it loses, to reach into limbs made for another.
      const share = part === 'head' || part === 'arms' ? 0.5 : 0.95;
      of[i] = sum[1] > share ? 1 : sum[2] > share ? 2 : 0;
    }
    // A triangle across the cut goes to both sides, so no gap shows.
    const keep = (a: number, b: number, c: number): boolean => {
      const has = (n: number) => a === n || b === n || c === n, all = (n: number) => a === n && b === n && c === n;
      return part === 'head' ? has(1) : part === 'arms' ? has(2) : part === 'headless' ? !all(1) : part === 'armless' ? !all(2) : !all(1) && !all(2);
    };
    const kept: number[] = [];
    // A limb's open end is drawn to a point up inside the body, so that a thick arm on a thin elbow is closed, not a cup.
    const mine = part === 'head' ? 1 : part === 'arms' ? 2 : 0;
    const pos = g.getAttribute('position').clone(), ends = new Map<string, { sum: Vector3; past: Set<number> }>();
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (!keep(of[tri[0]], of[tri[1]], of[tri[2]])) continue;
      kept.push(...tri);
      if (mine) for (const v of tri) if (of[v] !== mine) {
        const which = mine === 1 ? 'neck' : pos.getX(v) > 0 ? 'left' : 'right', end = ends.get(which) ?? { sum: new Vector3(), past: new Set() };
        ends.set(which, end);
        if (!end.past.has(v)) { end.past.add(v); end.sum.add(new Vector3(pos.getX(v), pos.getY(v), pos.getZ(v))); }
      }
    }
    for (const { sum, past } of ends.values()) for (const v of past) pos.setXYZ(v, sum.x / past.size, sum.y / past.size, sum.z / past.size);
    out = new BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) out.setAttribute(name, name === 'position' ? pos : attr);
    out.setIndex(kept);
    this.cuts.set(key, out);
    return out;
  }

  /** A player's own zombie, any mix of parts on the one skeleton; null while its files load. */
  private own(look: ZombieLook, yours: boolean): Group | null {
    const files = Object.fromEntries((['body', 'head', 'arms'] as const).map(s => [s, this.ready(`characters/${PART_FILES[look[s]]}`)])) as Record<'body' | 'head' | 'arms', GLTF | null>;
    if (!files.body || !files.head || !files.arms) return null;
    const skin = LOOK_COLOURS.skin[look.skin], glow = LOOK_COLOURS.glow[look.glow];
    const outfit: Outfit = { skin, top: LOOK_COLOURS.top[look.top] || skin, legs: LOOK_COLOURS.legs[look.legs], eyes: LOOK_COLOURS.eyes[look.eyes], gore: GORE[look.gore], glow };
    const key = `own:${yours}:${lookKey(look)}`, cast: Cast = yours ? 'you' : 'undead'; // the one you steer keeps your own warm edge
    const dressed = (root: Object3D, part: Part | null): SkinnedMesh[] => {
      const out: SkinnedMesh[] = [];
      root.traverse(o => {
        const m = o as SkinnedMesh;
        if (!m.isSkinnedMesh) return;
        if (part) m.geometry = this.cut(m, part);
        m.material = this.copy(m.material as MeshStandardMaterial, key, { cast, outfit });
        out.push(m);
      });
      return out;
    };
    const body = cloneSkinned(files.body.scene), bones = boneMap(body);
    const head = look.head !== look.body, arms = look.arms !== look.body;
    dressed(body, head && arms ? 'trunk' : head ? 'headless' : arms ? 'armless' : null);
    for (const [on, file, part] of [[head, files.head, 'head'], [arms, files.arms, 'arms']] as const) {
      if (!on) continue;
      for (const m of dressed(cloneSkinned(file.scene), part)) {
        m.bind(new Skeleton(m.skeleton.bones.map(b => bones.get(b.name) ?? b) as Bone[], m.skeleton.boneInverses), m.bindMatrix);
        body.add(m);
      }
    }
    this.graft(body, look.growth, look.skin, glow, outfit.eyes);
    const fig = this.wrap(body, files.body.animations, false);
    fig.userData['walk'] = 'walk';
    fig.userData['blood'] = look.body === 'swollen' ? 'bile' : 'dead';
    playLegs(fig, 'walk', 0);
    return fig;
  }

  /** Hang what has grown out of a body on it, and burning eyes in its skull. Before it moves: both are set by how it stands as made. */
  private graft(body: Object3D, kind: ZombieLook['growth'], skin: ZombieLook['skin'], glow: number, eyes?: number): void {
    const bones = boneMap(body), hang = (bone: string, geometry: BufferGeometry, mat: MeshStandardMaterial) => {
      const on = bones.get(bone);
      if (!on) return;
      const mesh = new Mesh3(geometry, mat);
      on.getWorldQuaternion(mesh.quaternion).invert().multiply(body.getWorldQuaternion(new Quaternion()));
      on.add(mesh);
    };
    body.updateMatrixWorld(true);
    if (kind !== 'none') { const g = growth(kind); hang(g.bone, g.geometry, this.horn(skin, glow)); }
    // At this height painted eyes are a pixel, and the phones' lighter bodies have lost them.
    if (eyes !== undefined) hang('head', eyeballs(), this.ember(eyes));
  }

  /** Burning eyes in one colour: they go out with the rest when it dies. */
  private ember(color: number): MeshStandardMaterial {
    const key = `ember:${color}`;
    let mat = this.paints.get(key);
    if (!mat) {
      mat = new Standard({ color: 0x050505, roughness: 1, emissive: color });
      mat.userData['own'] = true;
      edgeLit(mat, 'undead');
      this.casts.set(mat, { cast: 'undead' });
      this.eyeMats.add(mat);
      this.paints.set(key, mat);
    }
    return mat;
  }

  /** Bone and torn skin, a little of the body's own colour in it, lit from inside with the rest. */
  private horn(skin: ZombieLook['skin'], glow: number): MeshStandardMaterial {
    const key = `horn:${skin}:${glow}`;
    let mat = this.paints.get(key);
    if (!mat) {
      mat = new Standard({ color: new Color(0x6e5c44).lerp(new Color(LOOK_COLOURS.skin[skin]), 0.3).multiplyScalar(0.7), roughness: 0.85, vertexColors: true, emissive: glow, emissiveIntensity: 0.05 });
      edgeLit(mat, 'undead');
      this.onMaterial?.(mat);
      this.casts.set(mat, { cast: 'undead' });
      this.paints.set(key, mat);
    }
    return mat;
  }

  /** One of Haven's keepers (Mags, Doc Ivy): a single model that idles, or talks when you are close. */
  async person(file: string): Promise<Group | null> {
    const g = await this.file(`characters/${file}`);
    if (!g) return null;
    const fig = this.wrap(cloneSkinned(g.scene), g.animations, false);
    playLegs(fig, 'idle', 0);
    return fig;
  }

  /** One of the machines (client/machines3d.ts): the file as it is, and the android as a figure with the soldiers' layers. */
  async machine(kind: string): Promise<GLTF | null> {
    const g = await this.file(`characters/machine_${kind}`);
    if (g && kind === 'android') this.noteEyes(g); // its visor burns by night like the eyes of the dead
    return g;
  }
  android(): Group | null {
    const g = this.files.get('characters/machine_android');
    return g ? this.wrap(cloneSkinned(g.scene), g.animations, true) : null;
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
    // A chosen eye colour stays a colour: any brighter and the lens burns it white.
    for (const m of this.eyeMats) m.emissiveIntensity = m.userData['own'] ? 0.9 + 0.4 * night : 0.8 + 2.2 * night;
  }

  /** The light goes out of a killed zombie's eyes (one dark-eyed copy per material; the living keep theirs). */
  dimEyes(fig: Object3D): void {
    this.settle(fig, Infinity);
    fig.traverse(o => {
      const mesh = o as Mesh, base = mesh.material as MeshStandardMaterial;
      if (!this.eyeMats.has(base)) return;
      mesh.material = this.copy(base, 'dead');
      this.eyeMats.delete(mesh.material as MeshStandardMaterial);
      (mesh.material as MeshStandardMaterial).emissiveIntensity = 0;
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
export const DEAD_GAIT: Readonly<Record<string, number>> = { walk: 1, walk2: 0.79, walk3: 0.8, run: 2.81 };
/** Faster than this and steps blur into a flicker; the last bit of speed is let slide. */
const FASTEST = 1.9;
export const step = (gait: Readonly<Record<string, number>>, clip: string, rig: ModelRig, fig: Object3D, speed: number) =>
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

/** A bullet hit one of the dead: it reels for a moment, longer from a big gun, and keeps coming. */
export function flinch(fig: Object3D, weapon = ''): void {
  const rig = modelRig(fig);
  if (rig && rig.stagger < -0.25) rig.stagger = (KICK[weapon] ?? 0.8) >= BIG ? 0.36 : 0.26;
}

/** Guns that kick this hard take people off their feet. */
const BIG = 1.3;
export const bigGun = (weapon: string): boolean => (KICK[weapon] ?? 0) >= BIG;

/** How a body goes down: `die` on its back, `die_front` on its face, `die_blown` off its feet, `die_spin` turned round, `die_drop` as if switched off. */
export type Fall = 'die' | 'die_front' | 'die_blown' | 'die_spin' | 'die_drop';

/**
 * Start a soldier's or a zombie's fall, once. From a crouch or prone the forward fall is joined where the body is
 * already that low. A body without the clip (soldiers, bosses) falls on its back or its face.
 */
export function fallModel(fig: Group, stance: Stance, fall: Fall): void {
  const rig = modelRig(fig)!;
  const plain: Fall = stance === 'stand' && fall !== 'die_front' ? 'die' : 'die_front';
  const clip = stance === 'stand' && rig.legs.has(fall) ? fall : rig.legs.has(plain) ? plain : 'die';
  playLegs(fig, clip, clip === 'die_blown' ? 0.05 : 0.12);
  playUpper(fig, clip, clip === 'die_blown' ? 0.05 : 0.12);
  const at = clip !== 'die_front' || stance === 'stand' ? 0 : stance === 'crouch' ? 0.42 : 0.8;
  for (const a of [rig.legs.get(clip), rig.upper.get(clip)]) if (a) a.time = at * a.getClip().duration;
}

/** A fallen body one frame on. True on the frame its head meets the street. */
export function animateFallen(fig: Group, dt: number): boolean {
  const rig = modelRig(fig)!, head = rig.bones.get('head');
  rig.mixer.update(dt);
  if (rig.headless) head?.scale.setScalar(0.01);
  if (rig.down || !head || head.matrixWorld.elements[13] > 0.42) return false;
  return rig.down = true;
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
