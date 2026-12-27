/**
 * scene3d.ts — the Warfare world in Three.js: an angled isometric camera over a dark, torch-lit
 * ruined city (owner, 2026-12-18: the Diablo 2 Resurrected kind of look, with our own art).
 *
 * The sim is flat (x, y in pixels); here one tile is one unit, sim (x, y) → (X = x / TILE, Z = y / TILE)
 * with Y up. Darkness is the default: a faint cold moon (the only shadow-casting light), a warm
 * lantern that follows you, braziers at the safe zones and a flash for every shot. Walls and crates
 * are instanced; soldiers and the undead are the Forge's rigged models (client/models.ts), pooled by id,
 * with the old built figures standing in until the models have loaded.
 */
import {
  AdditiveBlending, AmbientLight, BoxGeometry,
  Color, CylinderGeometry, DirectionalLight, Group, HalfFloatType, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  OrthographicCamera, PCFShadowMap, Plane, PlaneGeometry, PointLight, Raycaster, Scene, SphereGeometry,
  Sprite, SpotLight, SpriteMaterial, SRGBColorSpace, type Texture, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, type Material,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { Tile, tileAt, type WarMap } from '../sim/map';
import { activeOutpost, EXIT_WIDTH, HAVEN_KEEPERS, HAVEN_RADIUS, type KeeperId, MAP_PX, OUTPOST_RADIUS, OUTPOST_WARN_S, OUTPOSTS, PIT, STANCES, TILE } from '../sim/rules';
import { gogglesOn, type Goggles, type Soldier, torchLit, type World, type Zombie, type WarEvent } from '../sim/world';
import { gunRecord } from '../sim/guns';
import { type Skin, skinDef } from '../sim/skins';
import { buildCity, type CityKit } from './city';
import { buildHouseArt, planHouses, type HouseArt } from './houses3d';
import { freeGpu } from './kept';
import { buildDressing, type Dressing, HAVEN_FIRE } from './dressing';
import { carried } from '../sim/bounty';
import { BountyBoard, mugshot } from './board3d';
import { type GunShot, type RoomPiece, shootGun, shootRoom } from './gun-portrait';
import { type Closeup, ZombieCamera } from './zombie-portrait';
import { lookKey, lookOf, type ZombieLook } from '../sim/zombie-look';
import type { Wanted } from './bounty-view';
import { exitLanes, placeProps, safeZones } from '../sim/props';
import { animateSoldier, animateZombie, FIGURE_CHEST, makeSoldierMesh, makeZombieMesh } from './figures';
import { brickTexture, glowTexture, stoneTopTexture, woodTexture } from './textures';
import { GradePass } from './world/grade';
import { type Glow } from './world/light-map';
import { growScenery } from './world/scenery';
import { useDistricts } from './world/districts';
import { WorldArt } from './world/world-art';
import { zoneRing } from './world/zone-ring';
import { clockAt, kindOf } from '../sim/zombies';
import type { SiegeView } from '../sim/siege';
import { placeholderZombieFigure, setZombieEyeGlow, type ZombieFigureFactory } from './zombie-figures';
import { FrameGovernor } from './frame-governor';
import { InstanceFields } from './instance-field';
import { leanShading } from './lean-shading';
import { bodyOf, everybody, GLADIATORS } from '../sim/arena';
import { sideIn } from '../sim/battle';
import { PIT_MID, PitArt, pitCut, type PitFrame } from './pit3d';
import { outlineOf } from './gun-parts';
import { ANDROID, animateFallen, animateSoldierModel, animateUndeadModel, bigGun, type Fall, fallModel, flinch, kick, modelRig, RAGS, strangerLook, playLegs, type Stance, THROW_CLIP_S, WarModels } from './models';
import { GEAR_SLOTS, itemDef, type Mount } from '../sim/items';
import { BUTT } from '../sim/arms';
import { equipped } from '../sim/inventory';
import { KEEPER_REACH } from '../sim/shop';
import { ArmsArt } from './arms3d';
import { BattleArt } from './battle3d';
import { type Blood, CombatFx } from './fx/combat-fx';
import { setEdgeLight } from './fx/figure-light';
import { gunSkinTime } from './fx/gun-skins';
import { LootBeams } from './loot-beams';
import { PetArt } from './pets3d';
import { rainOf, weatherNow } from '../sim/weather';
import { boltLight, skyLight, WeatherArt } from './weather3d';
import { FormArt } from './forms3d';
import { KingArt } from './king3d';
import { MeltArt } from './melt3d';
import { MachineArt } from './machines3d';
import { isMachine } from '../sim/machines';
import { SiegeArt } from './siege3d';
import { RaidArt } from './raid3d';
import { SupplyArt } from './supply3d';
import { stashArt } from './stash3d';
import { GateArt } from './gates3d';
import { GATES } from '../sim/places';
import { FameArt } from './fame3d';
import { ScreenArt } from './screen3d';
import { TerritoryArt } from './territory3d';
import { fameFor } from './war-view';

const WALL_H = 1.35;
const CRATE_H = 0.6;
const CHEST = FIGURE_CHEST;
/** How long a fallen soldier or zombie lies there (s), and how many bodies at once. */
const FALLEN_S = 20, FALLEN_MAX = 16;
/** The longest fall clip, with a margin. */
const FALLING_S = 4;
/** How long a killing hit hangs in the air before the body falls: long enough to feel, too short to see. */
const HANG_S = 0.06;
/** Where a head is, in tiles off the street. */
const FIGURE_HEAD = 1.45;
/** Camera direction: 45° round, about 30° down, like the classic isometric ARPGs. */
const CAM_DIR = new Vector3(1, 0.82, 1).normalize();
/** Screen right and screen depth (toward the camera), along the ground. */
const GROUND_RIGHT = new Vector3(1, 0, -1).normalize(), GROUND_NEAR = new Vector3(1, 0, 1).normalize();
/** How far a tile of height moves a point up the screen, counted in ground depth. */
const HEIGHT_DEPTH = Math.hypot(CAM_DIR.x, CAM_DIR.z) / CAM_DIR.y;
/** The tallest thing that shows a shadow on itself (roof ridges), in tiles. */
const TALLEST = 3.4;
/** Moon shadow sharpness (map texels per tile), and the largest map side; phones get a lighter one. */
const SHADOW = { desk: { perTile: 36, max: 2048, torch: 1024 }, phone: { perTile: 26, max: 1024, torch: 512 } };
/** Moon shadow bias, in tiles. */
const SHADOW_BIAS = 0.12;
/** Figures this far (tiles) past the edge of the screen are still drawn, for the shadows they throw in. */
const EDGE = 2.5;
/** Seconds into the King's attack clip that his arms come down. */
const KING_BLOW_S = 0.7;
/** The loading cover lifts by now (ms), whatever is still on its way: then the built stand-ins show. */
const READY_MAX_MS = 20_000;
/** The armoury behind the gun screen: racks and crates from the city's own kit, in metres. */
const ARMOURY: readonly { id: string; x: number; y?: number; z: number; turn?: number; scale?: number }[] = [
  ...[-4, -2, 0, 2, 4].map(x => ({ id: 'wall_concrete', x: x * 1.5, z: -6, scale: 1.6 })),
  ...[-2, -1, 0, 1, 2].flatMap(x => [-2, -1, 0, 1].map(z => ({ id: 'slab_floor', x: x * 2, z: z * 2 - 1 }))),
  { id: 'wardrobe', x: 0.4, z: -5.2 }, { id: 'bookcase', x: 2.1, z: -5.2 }, { id: 'crate_wood', x: 3.9, z: -4.4, turn: 0.4 },
  { id: 'crate_wood_small', x: 3.7, y: 0.95, z: -4.4, turn: 0.1 }, { id: 'barrel_rust', x: 5.2, z: -3.6 }, { id: 'crate_wood', x: 1.7, y: -0.15, z: 1, turn: 0.12 },
];
/** Time (ms) a frame may spend sending textures to the GPU while new models wait to be shown. */
const UPLOAD_MS = 6;

const KEEPER_MODEL: Readonly<Record<KeeperId, string>> = { mags: 'trader', ivy: 'doc_ivy', judge: 'bounty_keeper', broker: 'broker', lucky: 'lucky' };

/** No graphics card behind the page: the browser draws every pixel on the processor. `xw.full` in the browser's storage
 * says no, to take pictures of the full look on such a machine. */
function drawnBySoftware(r: WebGLRenderer): boolean {
  const gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  try { if (localStorage.getItem('xw.full')) return false; } catch { /* storage is shut */ }
  return /swiftshader|llvmpipe|softpipe|basic render/i.test(name);
}

export class WarScene {
  readonly renderer: WebGLRenderer;
  /** Render → bloom (fire, muzzle flashes, eyes glow into the dark) → tone map. */
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  /** Tone mapping and the district's colour cast (client/world/grade.ts). */
  private readonly grade = new GradePass();
  private exposure = 1;
  /** Fewer look-ups a pixel and rougher edges: phones, and computers without a graphics card. */
  private readonly light: boolean;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
  private readonly moon = new DirectionalLight(0x9db4e6, 1.15);
  private readonly lantern = new PointLight(0xffb066, 30, 9, 1.4);
  private readonly flash = new PointLight(0xffd27a, 0, 7, 2);
  /** The torch on your rifle: lights the cone you can see, and casts its own shadows. */
  private readonly torch = new SpotLight(0xffd9a8, 36, 18, 0.78, 0.6, 0.9);
  private readonly havenFire = new PointLight(0xff9a3c, 60, 16, 1.4);
  private readonly soldiers = new Map<string, Group>();
  private readonly walkers = new Map<number, Group>();
  /** Flashes, tracers, blood, blasts (client/fx/combat-fx.ts). */
  private readonly combat: CombatFx;
  private readonly map: WarMap;
  private readonly rings: { haven: Mesh; outposts: Mesh[] };
  private readonly ray = new Raycaster();
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0);
  /** CSS pixels to a tile. */
  ppu = 48;
  private w = 1;
  private h = 1;
  private eyes: Goggles = null;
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
  /** Mags and Doc Ivy at their posts (sim/rules.ts HAVEN_KEEPERS), once their models are in. */
  private readonly keepers: Group[] = [];
  /** The Wanted board by the Judge, and every face photographed for it (null: their clothes are still loading). */
  private board: BountyBoard | null = null;
  private readonly faces = new Map<string, HTMLCanvasElement>();
  /** Soldiers and zombies who just died: the body falls where it stood, lies there a while, then sinks away. */
  private readonly fallen: { id: string; fig: Group; x: number; y: number; age: number; /** How far the blow carries them (tiles). */ dx: number; dy: number }[] = [];
  /** Zombie kills whose zombie is still drawn: online it leaves the snapshots a moment after the news. */
  private zombieKills: { x: number; y: number; by: string; at: number }[] = [];
  private readonly ambient = new AmbientLight(0x4a4660, 0.9);
  private readonly hemi = new HemisphereLight(0x5a6688, 0x1a120c, 0.55);
  /** Daylight 0 (night) … 1 (full day), from applyDaylight. */
  private day = 0;
  private readonly sunOffset = new Vector3();
  /** The moon's shadow box, fitted to what the camera sees (fitMoon): its axes, texel size, and the day it was fitted for. */
  private readonly moonX = new Vector3();
  private readonly moonY = new Vector3();
  private moonTexel = 1;
  private moonDay = -1;
  /** Half the ground the camera sees, in tiles: across the screen, and in depth. */
  private readonly view = { x: 10, z: 10 };
  private frameNo = 0;
  private disposed = false;
  private dpr = 1;
  private readonly governor = new FrameGovernor();
  /** Automated browsers draw on the CPU: they would always end at the smallest picture, so they keep the full one. */
  private readonly governed = typeof navigator !== 'undefined' && !navigator.webdriver;
  private dressing: Dressing | null = null;
  /** Ground, walls, baked lamplight and the districts' moods (client/world/), once loaded. */
  private look3d: WorldArt | null = null;
  /** The braziers at the gates and Haven's fire, for the baked light. */
  private readonly fires: Glow[] = [];
  /** The city's walls, props and decals, packed to what the camera sees. */
  private readonly fields = new InstanceFields(this.scene);
  /** The Forge city kit once loaded: it replaces the box walls, crates and built-in props. */
  private city: CityKit | null = null;
  /** Doors, windows and roofs of the enterable houses (client/houses3d.ts) once loaded. */
  private houses: HouseArt | null = null;
  /**
   * Your soldier, in everything they wear, and the city are in: only now is the world worth showing. Shown
   * earlier, you saw a stand-in soldier in kit you don't own turn into your own (owner, 2026-12-23: "two
   * different skins"). Never rejects; a failed or slow download gives the stand-ins instead.
   */
  readonly ready: Promise<void>;
  /** The Forge's soldier and undead models once loaded (client/models.ts); built figures until then. */
  private models: WarModels | null = null;
  /** Settles once they are in, or have failed. */
  private readonly modelsIn: Promise<void>;
  /** The supply plane, its crate and the flare (client/supply3d.ts). */
  private readonly supply: SupplyArt;
  /** The points' poles and banners, and Haven's wall of today's best with the Hall of Fame. */
  private readonly territory: TerritoryArt;
  private fame: FameArt | null = null;
  /** The four gates in Haven (client/gates3d.ts). */
  private readonly gates: GateArt | null;
  /** The Raid's ways out (client/raid3d.ts), in that mode only: the war's own things in Haven and the streets are not there. */
  private readonly raid: RaidArt | null;
  private readonly screen = new ScreenArt();
  /** The Zombie King's attacks on the ground (client/king3d.ts). */
  readonly king: KingArt;
  /** Soldiers turned into creatures (client/forms3d.ts). */
  readonly forms: FormArt;
  /** The melted Power Plant and its Foreman (client/melt3d.ts). */
  readonly melt: MeltArt;
  /** The Anvil and what a night of Zombies vs Humans hides (client/siege3d.ts); null in the war. */
  readonly siege: SiegeArt | null = null;
  /** The round as this player may know it (game.ts sets it before each frame). */
  round: SiegeView | null = null;
  /** Grenades, fire and lures (client/arms3d.ts). */
  private readonly arms: ArmsArt;
  /** The machines, the third side (client/machines3d.ts). */
  readonly machines: MachineArt;
  /** Zones, buildings and building spots of a zone battle (client/battle3d.ts). */
  private readonly battle: BattleArt | null;
  private readonly pitArt: PitArt;
  private readonly beams = new LootBeams(this.scene);
  /** The small ones that follow soldiers (client/pets3d.ts). */
  readonly pets = new PetArt(this.scene);
  /** Rain, ash, wet streets and footprints (client/weather3d.ts). */
  private weather!: WeatherArt;

  /** `phone`: lighter shadow maps, each redrawn every other frame, and the smaller model files. */
  constructor(canvas: HTMLCanvasElement, world: World, private readonly meId: string, private readonly phone = false) {
    this.map = world.map;
    useDistricts(world.map);
    // No MSAA on the canvas: the scene is drawn into the composer's own targets, and only a flat copy lands here.
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.light = phone || drawnBySoftware(this.renderer);
    leanShading(this.light);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    // PCFSoftShadowMap is gone from Three.js (it fell back to this with a warning on every load).
    this.renderer.shadowMap.type = PCFShadowMap;
    this.scene.background = new Color(0x050507);
    // Drawn with smooth edges (resize): thin guns and limbs against the street crawl with steps otherwise.
    this.composer = new EffectComposer(this.renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new Vector2(256, 256), 0.6, 0.55, 0.9);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
    // Draw-call budget check for playtests: counts every pass of the frame (shadows, bloom).
    this.renderer.info.autoReset = false;
    if (typeof navigator !== 'undefined' && navigator.webdriver) {
      (window as unknown as Record<string, unknown>)['__warfareGl'] = () => ({ ...this.renderer.info.render, programs: this.renderer.info.programs?.length });
    }

    this.scene.add(this.ambient, this.hemi);
    this.moon.castShadow = true;
    this.moon.shadow.camera.up.copy(GROUND_NEAR); // the box turns with the screen, so it can hug it
    this.torch.castShadow = true;
    this.torch.shadow.mapSize.setScalar(SHADOW[phone ? 'phone' : 'desk'].torch);
    if (phone) this.moon.shadow.autoUpdate = this.torch.shadow.autoUpdate = false; // render() takes turns
    this.torch.shadow.bias = -0.002;
    this.scene.add(this.torch, this.torch.target);
    this.scene.add(this.moon, this.moon.target, this.lantern, this.flash, this.havenFire);

    this.combat = new CombatFx(this.scene, CAM_DIR, this.flash, phone);

    this.weather = new WeatherArt(this.scene, world.map, phone);
    this.rings = this.buildSafeZones(world.map);
    this.gates = world.map.battle || world.raid ? null : new GateArt(this.scene);
    this.fires.push(...this.gates?.lights ?? []);
    const city = this.buildMap(world);
    this.supply = new SupplyArt(this.scene);
    // What belongs to the war stands in a scene nobody draws while a zone battle is on.
    const war = world.map.battle ? new Scene() : this.scene;
    this.territory = new TerritoryArt(war, !!world.siege || !!world.raid);
    this.raid = world.raid ? new RaidArt(this.scene, this.fields) : null;
    if (this.raid) for (const ring of [this.rings.haven, ...this.rings.outposts]) ring.visible = false;
    else war.add(this.screen.group);
    this.king = new KingArt(this.scene);
    this.forms = new FormArt(this.scene, this.combat, world, meId, (x, y) => this.blasts.push({ x, y, at: world.time }));
    this.melt = new MeltArt(war);
    this.machines = new MachineArt(this.scene, this.combat, () => this.models, m => this.look3d?.dress(m), id => this.soldiers.get(id)?.position ?? null);
    if (world.siege) this.siege = new SiegeArt(this.scene, world.map);
    this.pitArt = new PitArt(this.glows[0].material);
    war.add(this.pitArt.group);
    this.battle = world.battle ? new BattleArt(this.scene, world, this.combat) : null;
    this.arms = new ArmsArt(this.scene, CAM_DIR, id => this.models?.loose(id) ?? null);
    const soldiers = WarModels.load(phone).then(async m => {
      const me = world.soldiers.get(meId);
      if (me) await m.fetch(this.worn(me, m), me.guns.map(g => g.id));
      await this.upload(m.materials());
      this.models = m;
      this.dressModels();
      this.dropFigures();
      if (this.raid) void this.pitArt.furnish(m);
      else if (!world.map.battle) {
        void this.addKeepers(m);
        void this.pitArt.furnish(m);
        void BountyBoard.load(m).then(b => { if (b) { this.board = b; this.scene.add(b.group); } });
        void stashArt(m).then(g => this.scene.add(g));
        void this.gates?.furnish(m);
        void FameArt.load(m).then(f => { this.fame = f; this.scene.add(f.group); });
      }
      if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__warfareModels'] = true;
    }).catch(err => console.warn('Warfare models did not load; keeping the built figures.', err));
    this.modelsIn = soldiers;
    this.ready = Promise.race([Promise.all([city, soldiers]), new Promise(r => setTimeout(r, READY_MAX_MS))]).then(() => undefined);
  }

  // ── Static world ──────────────────────────────────────────────────────────

  private buildMap(world: World): Promise<void> {
    const map = world.map;
    const n = map.size;
    const m = new Matrix4();
    // Bare earth until the scanned ground has loaded (or if it can't be).
    const bare = new Mesh(new PlaneGeometry(n, n).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x2a251f, roughness: 0.95 }));
    bare.position.set(n / 2, -0.01, n / 2);
    bare.receiveShadow = true;
    this.scene.add(bare);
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
    const tint = new Color();
    walls.forEach(([tx, ty], i) => wallMesh.setColorAt(i, tint.setScalar(0.78 + valueNoise(tx / 4, ty / 4, 3) * 0.5)));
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
    const props = placeProps(map, 7);
    this.dressing = buildDressing(this.scene, this.fields, map, props);
    const look = WorldArt.load(this.scene, map, [...this.fires, ...this.dressing.glows], this.light).catch(err => { console.warn('Warfare ground did not load; keeping bare earth.', err); return null; });
    // The city kit streams in after the first frame; the boxes stand in until it has (or if it fails).
    return planHouses(map).then(async houses => {
      const [city, art, dress] = await Promise.all([
        buildCity(this.fields, map, props, houses.statics),
        buildHouseArt(this.scene, map, houses).catch(err => { console.warn('Warfare house art did not load.', err); return null; }),
        look,
        growScenery(this.fields, map, props.exits, this.phone).catch(err => console.warn('Warfare plants did not load.', err)),
      ]);
      if (dress) {
        for (const f of this.fields.fields) dress.dress(f.mesh.material as Material, f.mesh.name.replace('city:', ''));
        for (const mesh of art?.meshes() ?? []) dress.dress(mesh.material as Material, mesh.name, mesh.position.x, mesh.position.z);
        this.pitArt.group.traverse(o => { if ((o as Mesh).isMesh) dress.dress((o as Mesh).material as Material); });
        for (const mat of this.gates?.materials ?? []) dress.dress(mat);
        this.look3d = dress;
        this.dressModels();
        bare.visible = false;
      }
      await this.upload([...city.fields.map(f => f.mesh), ...(art?.meshes() ?? [])].map(mesh => mesh.material as Material));
      for (const f of city.fields) this.fields.show(f, true);
      art?.show();
      this.houses = art;
      this.city = city;
      wallMesh.visible = false;
      crateMesh.visible = false;
      for (const f of this.dressing?.kitted ?? []) this.fields.show(f, false);
      city.cut(this.cutaway);
      if (!this.governed) (window as unknown as Record<string, unknown>)['__warfareCity'] = true;
    }).catch(err => console.warn('Warfare city kit did not load; keeping the plain walls.', err));
  }

  /** Soldiers, the undead and what they carry take the street's light too. */
  private dressModels(): void {
    const look = this.look3d, models = this.models;
    if (!look || !models) return;
    for (const m of models.materials()) look.dress(m);
    models.onMaterial = m => look.dress(m);
  }

  private buildSafeZones(map: WarMap): { haven: Mesh; outposts: Mesh[] } {
    const ring = (x: number, y: number, r: number) => {
      const mesh = zoneRing(r / TILE, 'inlay', 0xd9a441);
      mesh.position.set(x / TILE, 0.02, y / TILE);
      this.scene.add(mesh);
      return mesh;
    };
    // Braziers: an iron bowl with a glowing coal, a pair flanking each gate so the way out reads from across
    // the camp (exit standard, sim/rules.ts). They have no collision, so they stand just outside the lane.
    const bowl = new CylinderGeometry(0.22, 0.12, 0.5, 10);
    const coal = new SphereGeometry(0.16, 10, 8);
    const iron = new MeshStandardMaterial({ color: 0x222020, roughness: 0.5, metalness: 0.7 });
    const ember = new MeshStandardMaterial({ color: 0x000000, emissive: 0xff7a1a, emissiveIntensity: 3 });
    const glowMat = new SpriteMaterial({ map: glowTexture(), color: 0xff8a2a, blending: AdditiveBlending, depthWrite: false, transparent: true });
    const zones = safeZones(map), battle = map.battle;
    for (const gate of exitLanes(map)) {
      if (battle && battle.bases[gate.zone].side !== 'humans') continue; // nothing burns at the hive's door
      const z = zones[gate.zone], r = z.r - TILE * 0.6;
      const half = (EXIT_WIDTH / 2 + TILE * 0.45) / r;
      for (const a of [gate.angle - half, gate.angle + half]) {
        const bx = (z.x + Math.cos(a) * r) / TILE, bz = (z.y + Math.sin(a) * r) / TILE;
        if (!battle && GATES.some(q => Math.hypot(q.x / TILE - bx, q.y / TILE - bz) < 2)) continue; // that gate has its own light, and a fire would stand in its way
        const b = new Mesh(bowl, iron); b.position.set(bx, 0.25, bz); b.castShadow = true;
        const c = new Mesh(coal, ember); c.position.set(bx, 0.5, bz);
        const glow = new Sprite(glowMat); glow.position.set(bx, 0.8, bz); glow.scale.set(1.6, 1.6, 1);
        this.glows.push(glow);
        this.fires.push({ x: bx, y: bz, h: 0.7, color: 0xff8f3c, power: 8, reach: 5.5, fire: true });
        this.scene.add(b, c, glow);
      }
    }
    const c = MAP_PX / 2, camp = battle?.bases.find(b => b.side === 'humans') ?? { x: c, y: c }, fx = camp.x / TILE + HAVEN_FIRE[0], fz = camp.y / TILE + HAVEN_FIRE[1];
    this.havenFire.position.set(fx, 1.6, fz);
    this.fires.push({ x: fx, y: fz, h: 1.1, color: 0xff8a34, power: 13, reach: 11, fire: true });
    if (battle) { // its zones are drawn by whose they are (client/battle3d.ts)
      return { haven: ring(camp.x, camp.y, zones[battle.bases.findIndex(b => b.side === 'humans')].r), outposts: [] };
    }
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
    const want = this.pit ? pitCut(this.mapSize) : new Set<number>();
    const n = this.mapSize;
    if (!this.pit) for (let dy = -1; dy <= 4; dy++) for (let dx = -1; dx <= 4; dx++) {
      const tx = Math.floor(px) + dx, ty = Math.floor(py) + dy;
      // In front means closer to the camera: larger x + y. Beside means |x − y| offset small.
      const ahead = (tx + 0.5 + ty + 0.5) - (px + py);
      const side = Math.abs((tx + 0.5 - ty - 0.5) - (px - py));
      if (ahead > 0.2 && ahead < 5 && side < 2.6) want.add(ty * n + tx);
    }
    for (const k of this.raid?.border ?? []) want.add(k); // its own wall stands there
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
    this.city?.cut(want);
  }

  // ── Figures ───────────────────────────────────────────────────────────────

  private soldierFigure(s: Soldier): Group {
    return this.models ? this.models.soldier(this.models.loaded(this.worn(s)), s.id === this.meId) : makeSoldierMesh(s.id === this.meId);
  }

  /** The Forge pieces a soldier is drawn in: what they wear, or a scavenger's kit when their body isn't sent to us. */
  private worn(s: Soldier, models = this.models): string[] {
    const house = this.gladiators.get(s.id);
    if (house !== undefined) return [...GLADIATORS[house].worn];
    if (this.steel.has(s.id) && models?.loaded([ANDROID]).length) return [ANDROID];
    if (!s.inv?.equip) return [...strangerLook(s.id)];
    const ids: string[] = [];
    for (const slot of GEAR_SLOTS) {
      const it = equipped(s.inv, slot);
      if (it && models?.wearable(it.id)) ids.push(it.id);
    }
    // A bot with nothing on is a stranger in their own kit; anyone else wears rags wherever they have found nothing yet.
    const look = !ids.length && s.bot ? [...strangerLook(s.id)] : [...ids, ...GEAR_SLOTS.flatMap(slot => (RAGS[slot] && !equipped(s.inv, slot) ? [RAGS[slot]] : []))];
    return this.sacks.has(s.id) ? [...look, 'bounty_sack_worn'] : look;
  }

  /** The gear your figure is drawn in right now (rags left out): item ids, or null for the built stand-in (tests). */
  look(): string[] | null {
    const fig = this.soldiers.get(this.meId), rig = fig && modelRig(fig);
    return rig ? rig.sig.split(',').filter(p => p && !Object.values(RAGS).includes(p)) : null;
  }

  /** The house's fighters in the pit, by id: which of them it is. */
  private gladiators = new Map<string, number>();
  /** Who fights for the machines in a zone battle: they are drawn as one. */
  private readonly steel = new Set<string>();

  /** Who carries a head right now: the sack hangs from their belt. */
  private sacks = new Set<string>();

  /** News for the board, about once a second: who is wanted, and who walks about with a head. */
  bounties(world: World, list: readonly Wanted[], t: (key: string, vars?: Record<string, string | number>) => string): void {
    this.sacks = new Set([...world.soldiers.values()].filter(s => s.alive && carried(world, s).length).map(s => s.id));
    const c = MAP_PX / 2 / TILE;
    if (Math.hypot(this.focus.x - c, this.focus.z - c) < 30) {
      this.board?.show(list, t, id => this.face(world, id));
      this.fame?.show(fameFor(world, this.meId), t);
      this.screen.show(list, t, id => this.face(world, id));
    }
  }

  /** This soldier's mugshot for their poster, taken once; null while their models load. */
  face(world: World, id: string): HTMLCanvasElement | null {
    const have = this.faces.get(id), s = world.soldiers.get(id);
    if (have || !s || !this.models) return have ?? null;
    const look = this.worn(s).filter(p => p !== 'bounty_sack_worn'), ready = this.models.loaded(look);
    if (ready.length < look.length) return null;
    let turn = 0;
    for (const ch of id + s.name) turn = (turn * 31 + ch.charCodeAt(0)) % 1000;
    const cv = mugshot(this.renderer, this.models.soldier(ready), (turn / 1000 - 0.5) * 1.1);
    if (cv) this.faces.set(id, cv);
    return cv;
  }

  /** This gun, its attachments on, photographed for the gun screen; null if its file fails. */
  async gunShot(weapon: string, atts: readonly (readonly [Mount, string])[], paint: Skin | undefined, w: number, h: number): Promise<GunShot | null> {
    await this.modelsIn;
    if (!this.models) return null;
    const [gun, ...parts] = await this.models.whole([weapon, ...atts.map(a => a[1])]);
    if (!gun || this.disposed) return null;
    return shootGun(this.renderer, gun, weapon, atts.flatMap(([m, id], i) => (parts[i] ? [[m, id, parts[i]!] as const] : [])), paint, w, h);
  }

  private room: Promise<HTMLCanvasElement | null> | null = null;
  /** The dark armoury behind the gun screen, photographed once. */
  gunRoom(): Promise<HTMLCanvasElement | null> {
    return this.room ??= (async () => {
      await this.modelsIn;
      const models = this.models;
      if (!models) return null;
      const props = await Promise.all(ARMOURY.map(p => models.prop(`env/${p.id}`)));
      const pieces: RoomPiece[] = props.flatMap((o, i) => (o ? [{ o, ...ARMOURY[i] }] : []));
      for (const [i, id] of ['armoury-1', 'armoury-2'].entries()) {
        const fig = models.soldier(models.loaded([...strangerLook(id)]));
        animateSoldierModel(fig, null, 'stand', false, 0.1);
        pieces.push({ o: fig, x: i ? -2.9 : -1.9, z: i ? -2.6 : -3.2, turn: -Math.PI / 2 + (i ? 0.5 : -0.3), scale: 1.35 });
      }
      return this.disposed ? null : shootRoom(this.renderer, pieces, 960, 540);
    })();
  }

  /** The zombie maker's two cameras: one on the whole figure, one for the pictures of its parts. */
  private closet: { live: ZombieCamera; near: ZombieCamera } | null = null;
  /**
   * A player's own zombie, `time` seconds into its walk and turned by `turn`: whole, or one part from near by. While a
   * look's files load, the last whole one stays on (a part waits: null). The canvas is used again: copy it.
   */
  async zombieShot(look: ZombieLook, w: number, h: number, turn: number, time: number, near?: Closeup): Promise<HTMLCanvasElement | null> {
    await this.modelsIn;
    const models = this.models;
    if (!models || this.disposed) return null;
    this.closet ??= { live: new ZombieCamera(this.renderer), near: new ZombieCamera(this.renderer) };
    const cam = near ? this.closet.near : this.closet.live, key = lookKey(look);
    if (!cam.wears(key)) {
      const fig = models.undead('risen', look);
      if (fig) cam.wear(fig, look);
      else { void models.ownParts(look); if (near || cam.empty) return null; }
    }
    models.setEyeGlow(0.6);
    return cam.shoot(w, h, turn, time, near);
  }
  /** The maker closed: give its cameras back. */
  closeCloset(): void { this.closet?.live.dispose(); this.closet?.near.dispose(); this.closet = null; }

  private walkerFigure(type: string): Group {
    return this.models?.undead(type as Parameters<WarModels['undead']>[0]) ?? makeZombieMesh(type);
  }

  /** A figure in or out of the scene: out of it, its bones cost nothing. */
  private show(fig: Group, on: boolean): void {
    fig.visible = on;
    if (on && !fig.parent) {
      // Copies made for this figure (skins, eyes) are new materials: they need the light as well.
      if (this.look3d) fig.traverse(o => { const mat = (o as Mesh).material; if (mat && !Array.isArray(mat)) this.look3d!.dress(mat); });
      this.scene.add(fig);
    }
    else if (!on && fig.parent) this.scene.remove(fig);
  }

  /** Is sim point (x, y) on screen, or close enough that a figure there could reach in? */
  private near(x: number, y: number): boolean {
    const dx = x / TILE - this.focus.x, dz = y / TILE - this.focus.z;
    return Math.abs(dx - dz) * Math.SQRT1_2 < this.view.x + EDGE && Math.abs(dx + dz) * Math.SQRT1_2 < this.view.z + EDGE * HEIGHT_DEPTH;
  }

  /** Send these materials' textures to the GPU a few a frame, so nothing freezes when their models appear. */
  private async upload(materials: Iterable<Material>): Promise<void> {
    const maps = new Set<Texture>();
    for (const m of new Set(materials)) for (const v of Object.values(m)) if ((v as Texture | null)?.isTexture) maps.add(v as Texture);
    let from = performance.now();
    for (const t of maps) {
      if (this.disposed) return;
      this.renderer.initTexture(t);
      if (this.governed && performance.now() - from > UPLOAD_MS) {
        await new Promise(r => requestAnimationFrame(r));
        from = performance.now();
      }
    }
  }

  /** Models arrived: drop every built figure; each is made again, as a model, on the next frame. */
  private dropFigures(): void {
    for (const pool of [this.soldiers, this.walkers, this.risen] as Map<unknown, Group>[]) {
      for (const fig of pool.values()) this.scene.remove(fig);
      pool.clear();
    }
    for (const f of this.fallen.splice(0)) this.scene.remove(f.fig);
  }

  // ── Effects ───────────────────────────────────────────────────────────────

  /** A shot from (x1, y1) to (x2, y2), in world px. `by` and `weapon` put the flash on the gun that fired it. */
  addTracer(x1: number, y1: number, x2: number, y2: number, by = '', weapon = 'ridgeback'): void {
    const d = Math.hypot(x2 - x1, y2 - y1) || 1, dx = (x2 - x1) / d, dy = (y2 - y1) / d;
    const fig = this.soldiers.get(by), muzzle = fig?.visible ? this.models?.muzzle(fig) : null;
    const from = { x: x1 / TILE + dx * 0.55, y: CHEST, z: y1 / TILE + dy * 0.55 };
    if (muzzle && Math.hypot(muzzle.x - x1 / TILE, muzzle.z - y1 / TILE) < 1.6) { from.x = muzzle.x; from.y = muzzle.y; from.z = muzzle.z; }
    if (fig) kick(fig, weapon);
    this.lastShot = { dx, dy, weapon };
    this.combat.shot(by, weapon, from, { x: x2 / TILE, z: y2 / TILE }, this.solid(x2 / TILE + dx * 0.3, y2 / TILE + dy * 0.3), fig ? this.models?.glowing(fig)?.style : null);
  }

  private solid(tx: number, ty: number): boolean {
    const t = tileAt(this.map, Math.floor(tx), Math.floor(ty));
    return t === Tile.Wall || t === Tile.Crate;
  }

  addHit(x: number, y: number, zombie: boolean, who = ''): void {
    if (zombie && this.machines.hit(x, y)) return;
    let blood: Blood = 'red';
    if (zombie) {
      const fig = this.walkerAt(x, y);
      blood = fig?.userData['blood'] as Blood | undefined ?? 'dead';
      if (fig) {
        flinch(fig, this.lastShot.weapon);
        this.models?.strike(fig);
        // Every round shoves the body it meets (the picture only: the sim has it where it was).
        const shove = Math.min(0.3, (fig.userData['shove'] as number | undefined ?? 0) + (bigGun(this.lastShot.weapon) ? 0.24 : 0.1));
        Object.assign(fig.userData, { shove, shoveX: this.lastShot.dx, shoveY: this.lastShot.dy });
      }
    } else for (const fig of this.soldiers.values()) if (fig.visible && Math.hypot(fig.position.x - x / TILE, fig.position.z - y / TILE) < 0.6) {
      this.models?.strike(fig);
      break;
    }
    if (!zombie && this.steel.has(who)) { this.machines.spark(x, y); return; }
    this.combat.hit(x / TILE, y / TILE, blood);
  }

  /** The last round fired: which way it flew, and from what. */
  private lastShot = { dx: 1, dy: 0, weapon: '' };

  /** The dead one drawn at this world point, if there is one. */
  private walkerAt(x: number, y: number): Group | null {
    let best: Group | null = null, near = 0.9;
    for (const fig of this.walkers.values()) {
      const d = Math.hypot(fig.position.x - x / TILE, fig.position.z - y / TILE);
      if (d < near) { near = d; best = fig; }
    }
    return best;
  }

  /** The supply crate broken open: planks fly. */
  addBurst(x: number, y: number, how: 'planks' | 'glory' | 'grave' = 'planks'): void {
    this.combat[how](x / TILE, y / TILE);
  }

  /** A throw, a burst or a swing, as the sim tells it (sim/arms.ts). */
  addArms(e: Extract<WarEvent, { type: 'throw' | 'burst' | 'swing' }>, now: number): void {
    if (e.type === 'burst') {
      
      const does = itemDef(e.item)?.throwable?.does;
      if (does === 'blast') { this.combat.blast(e.x / TILE, e.y / TILE, itemDef(e.item)!.throwable!.radius / TILE); this.blasts.push({ x: e.x, y: e.y, at: now }); }
      else if (does === 'flash') this.combat.dazzle(e.x / TILE, e.y / TILE);
      return;
    }
    if (e.type === 'throw') this.arms.thrown(e);
    const fig = this.soldiers.get(e.by);
    if (!fig?.visible) return;
    if (e.type === 'throw') this.models?.act(fig, 'throw', e.item, THROW_CLIP_S);
    else this.models?.act(fig, e.item === 'butt' ? 'butt' : 'swing', e.item, Math.min(0.6, (itemDef(e.item)?.melee ?? BUTT).every));
  }

  /** A building fired or came down (sim/buildings.ts). */
  battleEvent(e: Extract<WarEvent, { type: 'fired' | 'razed' }>): void {
    if (e.type === 'razed') { if (this.near(e.x, e.y)) this.battle?.razed(e); }
    else if (this.near(e.x1, e.y1) || this.near(e.x2, e.y2)) this.battle?.fired(e);
  }

  /** Explosions of the last moment: who dies in one is thrown, or torn apart. */
  private blasts: { x: number; y: number; at: number }[] = [];
  private blastBy(x: number, y: number, now: number): { x: number; y: number } | null {
    this.blasts = this.blasts.filter(b => Math.abs(now - b.at) < 0.5);
    return this.blasts.find(b => Math.hypot(b.x - x, b.y - y) < 4 * TILE) ?? null;
  }

  /** Somebody died at (x, y), by `by`: what is left on the street. */
  addBlood(x: number, y: number, by = '', zombie = false, who = ''): void {
    const killer = this.soldiers.get(by)?.position ?? null;
    const blood = zombie ? this.walkerAt(x, y)?.userData['blood'] as Blood | undefined ?? 'dead' : this.steel.has(who) ? 'oil' : 'red';
    this.combat.death(x / TILE, y / TILE, blood, killer && { x: killer.x, z: killer.z });
    this.combat.trophy(by, x / TILE, y / TILE);
  }

  /** Where soldier `id` stood in the last picture (world px), or null when they were not in it. */
  drawnAt(id: string): { x: number; y: number } | null {
    const fig = [this.risen.get(id), this.soldiers.get(id)].find(f => f?.visible);
    return fig ? { x: fig.position.x * TILE, y: fig.position.z * TILE } : null;
  }

  /** Soldier `id` died, by soldier `by` or the dead: their figure becomes a falling body, `at` that place when given. */
  addFallen(world: World, id: string, by: string, at?: { x: number; y: number }): void {
    const s = bodyOf(world, id);
    const pool = this.risen.has(id) ? this.risen : this.soldiers;
    const fig = pool.get(id);
    // Killed by the dead, they get up as one on the spot (syncRisen), so no body is left.
    if (!s || !fig || !modelRig(fig) || (by === 'zombie' && pool === this.soldiers)) return;
    pool.delete(id);
    this.forms.off(fig);
    if (pool === this.risen) this.models?.dimEyes(fig);
    this.fall(world, id, fig, at?.x ?? s.x, at?.y ?? s.y, s.aim, pool === this.risen ? 'stand' : s.stance, by);
  }

  /** A zombie was killed at (x, y): it falls as soon as it leaves the world (syncWalkers). */
  addZombieFallen(world: World, x: number, y: number, by: string): void {
    this.zombieKills.push({ x, y, by, at: world.time });
  }

  /** A figure facing sim angle `aim` goes down at (x, y), away from the killer: how depends on what killed them. */
  private fall(world: World, id: string, fig: Group, x: number, y: number, aim: number, stance: Stance, by: string): void {
    const killer = bodyOf(world, by), gun = killer?.guns[killer.active]?.id ?? '';
    const boom = this.blastBy(x, y, world.time), src = boom ?? killer, a = src ? Math.atan2(y - src.y, x - src.x) : 0;
    const dead = id.startsWith('z:'), blood = (fig.userData['blood'] as Blood | undefined) ?? 'red', tx = x / TILE, ty = y / TILE;
    let how: Fall = !src || Math.cos(a + Math.PI - aim) > 0 ? 'die' : 'die_front';
    if (dead && src) {
      const far = Math.hypot(x - src.x, y - src.y) / TILE, luck = Math.random();
      // A blast, or a big gun up close: off their feet, if the street behind them is clear.
      const clear = [0.6, 1.2, 1.8].every(d => !this.solid(tx + Math.cos(a) * d, ty + Math.sin(a) * d));
      if ((boom || bigGun(gun) && far < 7) && blood !== 'bile' && clear) { how = 'die_blown'; fig.rotation.y = -(a + Math.PI); }
      else if (luck < 0.25) how = 'die_drop';
      else if (luck < 0.5 && blood !== 'bile') how = 'die_spin';
      if (!boom && blood === 'dead' && (how === 'die_drop' || bigGun(gun) && luck > 0.6)) {
        modelRig(fig)!.headless = true;
        this.combat.head(tx, ty, FIGURE_HEAD * fig.scale.y, blood, Math.cos(a), Math.sin(a));
      }
    }
    fallModel(fig, stance, how);
    this.models?.strike(fig, 0.09);
    this.show(fig, true);
    // The last shot carries them back a step; a blast throws them (`die_blown` travels by itself).
    if (boom) this.combat.burstBody(tx, ty, blood, { x: boom.x / TILE, z: boom.y / TILE });
    const push = !src || how === 'die_blown' ? 0 : boom ? 1.5 : 0.42;
    this.fallen.push({ id, fig, x, y, age: 0, dx: Math.cos(a) * push, dy: Math.sin(a) * push });
    if (this.fallen.length > FALLEN_MAX) this.scene.remove(this.fallen.shift()!.fig);
  }

  private syncFallen(seen: (x: number, y: number, head?: number, lit?: boolean) => boolean, dt: number): void {
    for (let i = this.fallen.length - 1; i >= 0; i--) {
      const f = this.fallen[i];
      f.age += dt;
      if (f.age > FALLEN_S) { this.scene.remove(f.fig); this.fallen.splice(i, 1); continue; }
      this.show(f.fig, this.near(f.x, f.y) && seen(f.x, f.y, STANCES.prone.head));
      f.fig.position.y = -0.5 * Math.max(0, 1 - (FALLEN_S - f.age) / 2);
      if (f.age < 0.6) {
        const k = 1 - (1 - f.age / 0.6) ** 3, px = f.x / TILE + f.dx * k, py = f.y / TILE + f.dy * k;
        if (!this.solid(px, py)) { f.fig.position.x = px; f.fig.position.z = py; }
      }
      this.models?.settle(f.fig, dt);
      // The instant of the last hit hangs, then the body goes. Once down, it lies still.
      if (f.age < FALLING_S && animateFallen(f.fig, f.age < HANG_S ? dt * 0.1 : dt * 1.1) && f.fig.visible) {
        const head = modelRig(f.fig)!.bones.get('head')!.matrixWorld.elements;
        this.combat.thud(head[12], head[14], (f.fig.userData['blood'] as Blood | undefined) ?? 'red');
      }
    }
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  resize(w: number, h: number, dpr: number): void {
    this.w = w; this.h = h; this.dpr = dpr;
    const ratio = Math.min(dpr, 2) * this.governor.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    // The first thing a struggling device gives up is the smoothing of edges, which costs more than it shows there.
    const samples = this.governor.scale < 1 ? 0 : this.light ? 2 : 4;
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) if (t.samples !== samples) { t.samples = samples; t.dispose(); }
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    // The glow is a blur: phones make it from a quarter of the points and nobody can tell.
    if (this.light) this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
    // 11 tiles across the short side, on every screen: a big monitor shows bigger fighters, not more street.
    this.ppu = Math.max(36, Math.min(w, h) / 11);
    // At the Arena the whole pit fits between the plates, corner to corner, with a wall's height above it.
    if (this.pit) { const across = PIT.size * Math.SQRT2; this.ppu = Math.min(this.ppu * 1.3, (w - 16) / across, (this.pit.bottom - this.pit.top) / (across * CAM_DIR.y + 0.9)); }
    this.camera.left = -w / 2 / this.ppu; this.camera.right = w / 2 / this.ppu;
    this.camera.top = h / 2 / this.ppu; this.camera.bottom = -h / 2 / this.ppu;
    this.camera.updateProjectionMatrix();
    this.view.x = this.camera.right;
    this.view.z = this.camera.top / CAM_DIR.y;
    this.fitMoon(true);
  }

  private pit: PitFrame | null = null;
  /** Show the Arena's pit in this part of the screen, or (null) go back to following the camera. */
  setPit(frame: PitFrame | null): void {
    if (frame?.top === this.pit?.top && frame?.bottom === this.pit?.bottom) return;
    this.pit = frame;
    this.cutawayKey = -1;
    this.resize(this.w, this.h, this.dpr);
  }

  /**
   * Fit the moon's shadow box to the ground on screen (and roofs above it), so every texel is spent on
   * something you see and the shadow pass skips the walls you don't. `resized` also picks the map size.
   */
  private fitMoon(resized = false): void {
    if (!resized && Math.abs(this.day - this.moonDay) < 0.01) return;
    this.moonDay = this.day;
    const sh = this.moon.shadow, cam = sh.camera, q = SHADOW[this.phone ? 'phone' : 'desk'];
    const at = this.sunAt(new Vector3());
    const m = new Matrix4().lookAt(at, new Vector3(), GROUND_NEAR);
    const back = new Vector3().setFromMatrixColumn(m, 2);
    this.moonX.setFromMatrixColumn(m, 0); this.moonY.setFromMatrixColumn(m, 1);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, far = 0;
    const p = new Vector3();
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, TALLEST]) {
      p.set(0, y, 0).addScaledVector(GROUND_RIGHT, sx * this.view.x).addScaledVector(GROUND_NEAR, sz * this.view.z + y * HEIGHT_DEPTH);
      const x = p.dot(this.moonX), v = p.dot(this.moonY);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
      far = Math.max(far, at.length() - p.dot(back));
    }
    // A little over, for the frame the phone draws with the shadow of the frame before.
    const PAD = 0.5;
    cam.left = x0 - PAD; cam.right = x1 + PAD; cam.bottom = y0 - PAD; cam.top = y1 + PAD;
    cam.near = 1; cam.far = far + PAD;
    cam.updateProjectionMatrix();
    sh.bias = -SHADOW_BIAS / (cam.far - cam.near);
    const w = cam.right - cam.left, h = cam.top - cam.bottom;
    if (resized) {
      const side = (tiles: number) => Math.min(q.max, Math.ceil((tiles * q.perTile) / 128) * 128);
      if (sh.mapSize.x !== side(w) || sh.mapSize.y !== side(h)) {
        sh.mapSize.set(side(w), side(h));
        sh.map?.dispose();
        sh.map = null;
        sh.needsUpdate = true;
      }
    }
    this.moonTexel = Math.max(w / sh.mapSize.x, h / sh.mapSize.y);
  }

  /** The key light from the ground it lights: a high moon, by day a low sun (long shadows, the D2R daylight ref). */
  private sunAt(out: Vector3): Vector3 {
    return out.set(-9 - 3 * this.day, 26 - 9 * this.day, 17 + 3 * this.day);
  }

  /** A door or window changed (WarEvent 'opening'): redraw it. */
  refreshOpening(tile: number): void {
    this.houses?.refresh(tile);
  }

  /** The picture jumps to another time or place (the war screen): bodies, blood and smoke of the one before go. */
  jump(): void {
    for (const f of this.fallen.splice(0)) this.scene.remove(f.fig);
    this.combat.clear();
    this.machines.clear();
    this.battle?.clear();
    this.blasts = [];
    this.zombieKills = [];
  }

  /** `seen(x, y)`: is that point in your sight? Soldiers and Walkers outside it are not drawn. `lead`: who the war screen is on; the lights go with them instead of you. */
  render(world: World, camX: number, camY: number, dt: number, seen: (x: number, y: number, head?: number, lit?: boolean) => boolean, lead: Soldier | null = null): void {
    const t = world.time;
    this.renderer.info.reset();
    if (this.governed && this.governor.frame(dt)) this.resize(this.w, this.h, this.dpr);
    this.focus.set(camX / TILE, 0, camY / TILE);
    // The middle of the pit in the middle of the free part of the screen (its back wall stands up into it).
    if (this.pit) this.focus.set(PIT_MID.x, 0, PIT_MID.z).addScaledVector(GROUND_NEAR, -((this.pit.top + this.pit.bottom) / 2 + 0.45 * this.ppu - this.h / 2) / (this.ppu * CAM_DIR.y));
    this.camera.position.copy(this.focus).addScaledVector(CAM_DIR, 40);
    this.camera.lookAt(this.focus);
    this.camera.updateMatrixWorld();
    // The shadow box moves in whole texels, so shadow edges hold still while you walk.
    this.fitMoon();
    const snap = (v: number) => Math.round(v / this.moonTexel) * this.moonTexel - v;
    const lit = this.moon.target.position.copy(this.focus);
    const sx = snap(this.focus.dot(this.moonX)), sy = snap(this.focus.dot(this.moonY));
    lit.addScaledVector(this.moonX, sx).addScaledVector(this.moonY, sy);
    this.moon.position.copy(lit).add(this.sunAt(this.sunOffset));
    if (this.phone) {
      this.frameNo++;
      if (this.frameNo % 2) this.moon.shadow.needsUpdate = true; else this.torch.shadow.needsUpdate = true;
    }

    const me = lead ?? world.soldiers.get(this.meId);
    if (me) {
      // The lantern hangs on the camera side of you, so your own figure is lit where we see it.
      this.lantern.position.set(me.x / TILE + 1.3, 2.3, me.y / TILE + 1.3);
      this.torch.position.set(me.x / TILE + Math.cos(me.aim) * 0.3, 1.1, me.y / TILE + Math.sin(me.aim) * 0.3);
      this.torch.target.position.set(me.x / TILE + Math.cos(me.aim) * 6, 0, me.y / TILE + Math.sin(me.aim) * 6);
    }
    this.lantern.intensity = 17 + Math.sin(t * 9) * 0.8 + Math.sin(t * 23) * 0.5;
    this.havenFire.intensity = 11 + Math.sin(t * 7) * 2;
    this.applyDaylight(t, !!me?.alive || !!this.pit);
    this.applyWeather(world);
    if (this.raid) this.raid.update(world, this.meId, this.focus.x, this.focus.z, this.day, dt, this.havenFire);
    else if (this.pit) this.lightPit();
    else if (this.map.battle) this.lightHeart(t);
    else {
      // One light does for Haven's fire and the open Outpost's: they are never on screen together.
      const out = OUTPOSTS[activeOutpost(t).index], hx = MAP_PX / 2 / TILE + HAVEN_FIRE[0], hz = MAP_PX / 2 / TILE + HAVEN_FIRE[1];
      if (Math.hypot(out.x / TILE - this.focus.x, out.y / TILE - this.focus.z) < Math.hypot(hx - this.focus.x, hz - this.focus.z)) this.havenFire.position.set(out.x / TILE, 2.2, out.y / TILE);
      else this.havenFire.position.set(hx, 1.6, hz);
    }
    // The gun torch is a real beam; without one only a weak glow goes ahead of you.
    if (!this.pit && me?.alive && this.day < 0.5) this.torch.intensity = torchLit(world, me) ? 60 : 14;
    this.goggles(me && !lead ? gogglesOn(world, me) : null);

    // Safe-zone rings: old brass when safe, grey when closed, pulsing red while you are tagged. The resting
    // ring is a worn inlay in the stone (D2R refs: no glowing UI lines in the world), not a neon stroke.
    const BRASS = 0xa8783a, BRASS_A = 0.5;
    const tagged = !!me && !lead && !me.inSafe && t < me.combatUntil;
    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    const setRing = (mesh: Mesh, color: number, opacity: number) => {
      const mat = mesh.material as MeshBasicMaterial;
      mat.color.setHex(color); mat.opacity = opacity;
    };
    setRing(this.rings.haven, tagged ? 0xc0392b : BRASS, tagged ? 0.4 + pulse * 0.5 : BRASS_A);
    const { index, closesIn } = activeOutpost(t);
    this.rings.outposts.forEach((mesh, i) => {
      if (i !== index) setRing(mesh, 0x5a5650, 0.35);
      else if (tagged) setRing(mesh, 0xc0392b, 0.4 + pulse * 0.5);
      else setRing(mesh, closesIn < OUTPOST_WARN_S ? 0xff7a1a : BRASS, closesIn < OUTPOST_WARN_S ? 0.4 + pulse * 0.5 : BRASS_A);
    });

    this.glows.forEach((g, i) => { const k = 1.5 + Math.sin(t * 11 + i * 1.7) * 0.12 + Math.sin(t * 27 + i) * 0.06; g.scale.set(k, k, 1); });
    if (me) this.cutAway(me.x / TILE, me.y / TILE);
    this.fields.update(this.focus.x, this.focus.z, this.view.x, this.view.z);
    this.houses?.update(me && me.alive ? me.x : -1, me && me.alive ? me.y : -1, dt);
    if (this.look3d) {
      const others: number[] = [];
      for (const pool of [this.soldiers, this.walkers, this.risen, this.machines.figs] as Map<unknown, Group>[]) for (const f of pool.values()) if (f.visible) others.push(f.position.x, f.position.z);
      this.look3d.uncover(me ? me.x / TILE : -99, me ? me.y / TILE : -99, others, dt);
    }
    const sky = weatherNow(world);
    this.look3d?.update(t, this.focus.x, this.focus.z, this.day, this.camera, rainOf(sky), sky.sky === 'ash' ? sky.k : 0);
    if (this.look3d) this.grade.set(this.look3d.mix, this.exposure, this.day, t);
    this.dressing?.update(t, dt, this.focus.x, this.focus.z, this.day, sky.sky === 'fog' ? sky.k : 0, this.look3d);
    this.weather.update(world, sky, this.focus, this.day, seen, (x, y) => this.near(x, y));
    gunSkinTime(t);
    this.syncSoldiers(world, t, seen, dt);
    this.syncWalkers(world, t, seen, dt);
    this.machines.update(world, t, dt, { near: (x, y) => this.near(x, y), seen, day: this.day, show: (fig, on) => this.show(fig, on) });
    this.syncRisen(world, t, seen, dt);
    this.syncKeepers(lead ? undefined : me, dt);
    this.pets.update(world, this.models, dt, id => !!this.soldiers.get(id)?.visible);
    this.syncFallen(seen, dt);
    if (!world.raid) this.supply.update(world);
    this.forms.update(t);
    if (!world.siege && !world.raid) this.territory.update(world, this.meId);
    this.battle?.update(world, sideIn(world, this.meId), t, dt);
    this.siege?.update(this.round, t, dt, seen);
    this.arms.update(t, seen);
    this.beams.update(world, (x, y) => this.near(x, y), seen);

    this.combat.update(dt, this.day);
    this.composer.render(dt);
  }

  /** One light for the hearts of a zone battle's bases: the camp's fire, the hive's slow breath, or the machines' stone, which hums. */
  private lightHeart(t: number): void {
    const far = (b: { x: number; y: number }) => Math.hypot(b.x / TILE - this.focus.x, b.y / TILE - this.focus.z);
    const near = this.map.battle!.bases.reduce((a, b) => (far(b) < far(a) ? b : a)), camp = near.side === 'humans';
    this.havenFire.color.setHex(camp ? 0xff9a3c : near.side === 'hive' ? 0xd050ff : 0x9cc8ff);
    if (camp) this.havenFire.position.set(near.x / TILE + HAVEN_FIRE[0], 1.6, near.y / TILE + HAVEN_FIRE[1]);
    else { this.havenFire.position.set(near.x / TILE + 1.6, 3.4, near.y / TILE + 1.6); this.havenFire.intensity = near.side === 'hive' ? 13 + 7 * Math.sin(t * 1.6) : 17 + 1.5 * Math.sin(t * 2.2); }
  }

  /** Haven's fire is out of sight from here: its light hangs over the pit instead, and your torch shines down into it. */
  private lightPit(): void {
    this.havenFire.position.set(PIT_MID.x, 3.4, PIT_MID.z);
    this.havenFire.intensity *= 1.2;
    this.torch.position.set(PIT_MID.x - 4, 9, PIT_MID.z - 1);
    this.torch.target.position.set(PIT_MID.x, 0, PIT_MID.z);
    this.torch.intensity = 110 * (1 - 0.7 * this.day);
    this.lantern.position.set(PIT_MID.x + 3, 3.2, PIT_MID.z + 3);
    this.lantern.intensity = 70;
  }

  private syncSoldiers(world: World, t: number, seen: (x: number, y: number, head?: number, lit?: boolean) => boolean, dt: number): void {
    // Online, players come and go.
    for (const figs of [this.soldiers, this.risen]) for (const [id, fig] of figs) if (!bodyOf(world, id)) { this.scene.remove(fig); figs.delete(id); }
    this.steel.clear();
    for (const [id, side] of world.battle?.side ?? []) if (side === 'robots') this.steel.add(id);
    this.gladiators = new Map(world.arena.sides.flat().flatMap(q => (q.house === undefined ? [] : [[q.id, q.house] as const])));
    for (const s of everybody(world)) {
      // Online the death arrives before the last drawn steps run out: the body already lies there.
      if (this.fallen.some(f => f.id === s.id && f.age < 1)) continue;
      let fig = this.soldiers.get(s.id);
      // A model is dressed again when what it wears changes (or a worn piece's file arrives).
      if (fig && this.models && modelRig(fig) && modelRig(fig)!.sig !== this.models.loaded(this.worn(s)).join(',')) {
        this.scene.remove(fig);
        fig = undefined;
      }
      if (!fig) { fig = this.soldierFigure(s); this.soldiers.set(s.id, fig); }
      this.show(fig, s.alive && !s.risen && (s.id === this.meId || (this.near(s.x, s.y) && seen(s.x, s.y, STANCES[s.stance].head, torchLit(world, s)))));
      if (!s.alive) continue;
      this.place(fig, s.x, s.y, s.aim);
      if (!fig.visible) continue;
      const moving = s.input.mx !== 0 || s.input.my !== 0;
      if (this.models && modelRig(fig)) {
        // What they could swing or throw next loads ahead, so the first swing already has its blade.
        this.models.settle(fig, dt);
        if (this.forms.wear(s, fig, this.models, dt, () => this.pace(fig, dt))) continue;
        if (s.inv) this.models.loaded([equipped(s.inv, 'melee')?.id, equipped(s.inv, 'throwable')?.id].filter(i => i !== undefined));
        const gun = gunRecord(world.armory, s.guns[s.active].serial);
        this.models.holdGun(fig, s.guns[s.active].id, skinDef(gun?.skin), this.light && s.id !== this.meId ? outlineOf(gun?.attachments) : gun?.attachments);
        const glow = this.models.glowing(fig);
        if (glow) this.combat.gleam(glow.style, glow.from, glow.to, dt);
        const pace = this.pace(fig, dt), turn = Math.atan2(s.input.my, s.input.mx) - s.aim;
        // Dust off the boots, twice a stride.
        if (moving && s.stance === 'stand' && (fig.userData['dust'] = (fig.userData['dust'] as number ?? 0) + pace * dt) > 1.1) { fig.userData['dust'] = 0; this.combat.step(fig.position.x, fig.position.z); }
        animateSoldierModel(fig, moving ? { speed: pace, turn: Math.atan2(Math.sin(turn), Math.cos(turn)) } : null, s.stance, t < s.reloadUntil, dt, this.models.acting(fig, dt));
        continue;
      }
      animateSoldier(fig, t, moving, s.stance, dt);
      fig.getObjectByName('rifle')!.visible = s.guns[s.active].id === 'ridgeback';
      fig.getObjectByName('pistol')!.visible = s.guns[s.active].id === 'warden';
    }
  }

  private async addKeepers(models: WarModels): Promise<void> {
    await Promise.all(HAVEN_KEEPERS.map(async k => {
      const fig = await models.person(KEEPER_MODEL[k.id]);
      if (!fig) return;
      // They face the middle of the camp, where you come from.
      this.place(fig, MAP_PX / 2 + k.dx * TILE, MAP_PX / 2 + k.dy * TILE, Math.atan2(-k.dy, -k.dx));
      this.keepers.push(fig);
    }));
  }

  /** Keepers idle, and turn to talk when you stand with them. */
  private syncKeepers(me: Soldier | undefined, dt: number): void {
    for (const fig of this.keepers) {
      const dx = me ? me.x / TILE - fig.position.x : 99, dy = me ? me.y / TILE - fig.position.z : 99;
      const near = !!me?.alive && Math.hypot(dx, dy) * TILE < KEEPER_REACH;
      this.show(fig, this.near(fig.position.x * TILE, fig.position.z * TILE));
      if (!fig.visible) continue;
      if (near) {
        const turn = Math.atan2(Math.sin(-Math.atan2(dy, dx) - fig.rotation.y), Math.cos(-Math.atan2(dy, dx) - fig.rotation.y));
        fig.rotation.y += turn * (1 - Math.exp(-dt * 6));
      }
      playLegs(fig, near ? 'talk' : 'idle', 0.3);
      modelRig(fig)!.mixer.update(dt);
    }
  }

  /** What the goggles do to the picture: green tube glass, or a cold grey world for thermal (heat is drawn by game.ts). */
  private goggles(on: Goggles): void {
    if (on === this.eyes) return;
    this.eyes = on;
    this.renderer.domElement.style.filter = on === 'night' ? 'grayscale(1) brightness(2.6) contrast(1.05) sepia(1) hue-rotate(62deg) saturate(3)'
      : on === 'thermal' ? 'grayscale(1) brightness(1.7) contrast(0.8) sepia(0.6) hue-rotate(185deg) saturate(1.4)' : '';
  }

  private syncWalkers(world: World, t: number, seen: (x: number, y: number, head?: number, lit?: boolean) => boolean, dt: number): void {
    const alive = new Set<number>();
    let crowned: Zombie | null = null, foreman: Zombie | null = null, tender: Group | null = null;
    for (const z of world.zombies) {
      if (isMachine(z)) continue; // drawn by client/machines3d.ts
      alive.add(z.id);
      let fig = this.walkers.get(z.id);
      const kind = kindOf(z), king = kind === 'king', boss = king || kind === 'foreman' ? kind : null;
      // Their own models arrive late: swap one in for the stand-in.
      if (boss && this.models?.wake(boss) && fig && !modelRig(fig)) { this.scene.remove(fig); fig = undefined; }
      if (!fig) { fig = this.walkerFigure(kindOf(z)); this.walkers.set(z.id, fig); }
      this.show(fig, this.near(z.x, z.y) && seen(z.x, z.y));
      const last = fig.userData['last'] as { x: number; y: number } | undefined;
      const moving = !last || Math.hypot(z.x - last.x, z.y - last.y) > 0.05;
      const facing = this.walkerFacing(world, z, fig);
      this.place(fig, z.x, z.y, facing);
      const shove = fig.userData['shove'] as number | undefined;
      if (shove) {
        fig.position.x += shove * (fig.userData['shoveX'] as number); fig.position.z += shove * (fig.userData['shoveY'] as number);
        fig.userData['shove'] = shove > 0.01 ? shove * Math.exp(-dt * 11) : 0;
      }
      if (modelRig(fig)) {
        const bit = fig.userData['biteAt'] !== undefined && fig.userData['biteAt'] !== z.biteAt;
        fig.userData['biteAt'] = z.biteAt;
        if (king) crowned = fig.visible ? z : null;
        else if (boss) foreman = fig.visible ? z : null;
        this.models?.settle(fig, dt);
        if (!fig.visible) continue;
        if (kind === 'lamplighter') tender = fig;
        if (king) this.kingMoves(fig, t, moving, !!z.targetId, bit, dt);
        else if (boss && this.melt.vent && t < this.melt.vent.lands + 0.3) { playLegs(fig, 'hit', 0.15, 0.4); modelRig(fig)!.mixer.update(dt); }
        else animateUndeadModel(fig, moving, kindOf(z) === 'runner', bit, dt, this.pace(fig, dt));
      } else animateZombie(fig, t + z.id * 0.37, true);
    }
    this.king.update(crowned, t, dt);
    this.melt.update(foreman, t, this.day);
    this.siege?.lamplighter(tender);
    if (world.king.king) this.models?.wake('king');
    this.zombieKills = this.zombieKills.filter(k => Math.abs(t - k.at) < 0.6);
    for (const [id, fig] of this.walkers) {
      if (alive.has(id)) continue;
      this.walkers.delete(id);
      // Gone because it was killed, or only out of sight? A kill was reported where it stood.
      const x = fig.position.x * TILE, y = fig.position.z * TILE;
      const kill = this.zombieKills.findIndex(k => Math.hypot(k.x - x, k.y - y) < TILE);
      if (kill < 0 || !modelRig(fig)) { this.scene.remove(fig); continue; }
      this.models?.dimEyes(fig);
      this.fall(world, `z:${id}`, fig, x, y, -fig.rotation.y, 'stand', this.zombieKills.splice(kill, 1)[0].by);
    }
  }

  /** The King's body follows his attack: arms up and down on the slam's own time, a run down the lane, a stagger after a wall. */
  private kingMoves(fig: Group, t: number, moving: boolean, hunting: boolean, bit: boolean, dt: number): void {
    const act = this.king.act;
    if (act && t < act.lands + 0.3) {
      if (act.move === 'slam') playLegs(fig, 'attack', 0.12, KING_BLOW_S / (act.lands - act.at));
      else if (act.move === 'roar') playLegs(fig, 'hit', 0.15, 0.4);
      else playLegs(fig, t < act.lands ? 'idle' : 'run', 0.15, t < act.lands ? 3 : 2.2);
      modelRig(fig)!.mixer.update(dt);
    } else if (this.king.dazed) { playLegs(fig, 'hit', 0.1, 0.25); modelRig(fig)!.mixer.update(dt); }
    else animateUndeadModel(fig, moving, act?.move === 'charge' && hunting, bit, dt, this.pace(fig, dt));
  }

  /** A figure from the zombie factory, or the scene's own Walker when it has none for that kind. */
  private zombieFigure(kind: Parameters<ZombieFigureFactory>[0]): Group {
    return this.models?.undead(kind) ?? this.zombieFactory(kind) ?? this.walkerFigure(kind);
  }

  /** Soldiers playing a zombie for their risen minute: the soldier figure hides, this one shows. */
  private syncRisen(world: World, t: number, seen: (x: number, y: number, head?: number, lit?: boolean) => boolean, dt: number): void {
    for (const s of world.soldiers.values()) {
      let fig = this.risen.get(s.id);
      if (!s.alive || !s.risen) { if (fig) { this.scene.remove(fig); this.risen.delete(s.id); } continue; }
      // The one they made; whoever made none (a bot) gets one of their own, the same every time.
      const look = s.look ??= lookOf(s.id), wears = lookKey(look);
      if (!fig || fig.userData['standIn'] || fig.userData['wears'] !== wears) {
        const own = this.models?.undead('risen', look, s.id === this.meId);
        if (own || !fig) {
          if (fig) this.scene.remove(fig);
          fig = own ?? this.zombieFigure('risen');
          fig.userData['wears'] = wears;
          fig.userData['standIn'] = !own && !!this.models;
          if (!own) void this.models?.ownParts(look);
          this.risen.set(s.id, fig);
        }
      }
      this.show(fig, s.id === this.meId || (this.near(s.x, s.y) && seen(s.x, s.y)));
      this.place(fig, s.x, s.y, s.aim);
      // Every swipe plays the claw, hit or miss, so the button always answers.
      const swings = s.risen.swings ?? 0;
      const bit = fig.userData['swings'] !== undefined && fig.userData['swings'] !== swings;
      fig.userData['swings'] = swings;
      if (modelRig(fig)) animateUndeadModel(fig, s.input.mx !== 0 || s.input.my !== 0, this.pace(fig, dt) > 2.6, bit, dt, this.pace(fig, 0));
    }
  }

  /**
   * The 40-minute day on the wall clock (sim/zombies.ts): a cold moonlit night, and by day a flat grey
   * light through the ash, still dim and dirty. Dusk and dawn blend between them.
   */
  private applyDaylight(t: number, alive: boolean): void {
    const day = clockAt(t).daylight;
    this.day = day;
    const mix = (night: number, dayHex: number, out: Color) => out.setHex(night).lerp(new Color(dayHex), day);
    // Day (owner's D2R refs): a warm, low sun through the ash, golden on stone and sand, with dark
    // contrasting shadow. Not the flat grey dusk it was, which read as night.
    mix(0x7ea2f2, 0xffe0b4, this.moon.color);
    this.moon.intensity = 3.4 + 3.8 * day;
    mix(0x34406a, 0x5a6680, this.ambient.color);
    this.ambient.intensity = 2.1 - 0.6 * day; // moonlight finds its way into every shadow: dark blue, never black
    mix(0x5a6688, 0xa9bcd6, this.hemi.color);
    mix(0x1a120c, 0x3a2a1a, this.hemi.groundColor);
    this.hemi.intensity = 1.6 + 0.55 * day;
    mix(0x050507, 0x2a2219, this.scene.background as Color);
    this.exposure = 1.2 + 0.3 * day;
    this.lantern.intensity *= 1 - 0.7 * day;
    // Out when you are dead, by brightness: hiding a light makes every material compile again.
    this.torch.intensity = alive ? 30 * (1 - 0.6 * day) : 0;
    this.bloom.strength = 0.6 - 0.2 * day;
    setZombieEyeGlow(1 - day);
    setEdgeLight(day);
    this.models?.setEyeGlow(1 - day);
  }

  /** The sky over the day: rain and fog take the sun and lend their own grey, and a bolt turns night to day for a moment. */
  private applyWeather(world: World): void {
    const l = skyLight(weatherNow(world)), flash = boltLight(world), grey = this.grey.setHex(l.tint);
    this.moon.intensity *= l.sun;
    this.hemi.intensity *= l.sky;
    this.ambient.intensity *= l.sky;
    for (const c of [this.moon.color, this.hemi.color, this.ambient.color]) c.lerp(this.dim.copy(grey).multiplyScalar(0.35 + 0.65 * (c === this.moon.color ? 1 : this.day)), l.lean);
    if (!flash) return;
    this.moon.color.lerp(grey.setHex(0xdfe8ff), flash);
    this.moon.intensity += 11 * flash;
    this.ambient.intensity += 3.5 * flash;
  }
  private readonly grey = new Color();
  private readonly dim = new Color();

  /** A Bloater's burst, or the Foreman's vent: `hot` for steam and fire. */
  addBlast(x: number, y: number, hot = false): void {
    if (hot) this.combat.blast(x / TILE, y / TILE, 3); else this.combat.bileBlast(x / TILE, y / TILE, 2.6);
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

  /** Stand a figure at sim (x, y), facing sim angle `a` (0 = +x). */
  private place(fig: Group, x: number, y: number, a: number): void {
    fig.position.set(x / TILE, 0, y / TILE);
    fig.rotation.y = -a;
  }

  /** How fast a figure is crossing the ground (tiles a second), evened out over a few frames. */
  private pace(fig: Group, dt: number): number {
    const u = fig.userData, x = fig.position.x, z = fig.position.z, was = u['trod'] as { x: number; z: number; v: number } | undefined;
    if (!was) { u['trod'] = { x, z, v: 0 }; return 0; }
    if (dt <= 0) return was.v;
    const v = Math.min(12, Math.hypot(x - was.x, z - was.z) / dt);
    was.v += (v - was.v) * (1 - Math.exp(-dt * 10));
    was.x = x; was.z = z;
    return was.v;
  }

  /** Where every drawn body stands on the screen (its middle, half its width and height), and the flash of the moment. */
  *lit(): Generator<{ x: number; y: number; w: number; h: number; k: number; from?: { x: number; y: number } }> {
    for (const figs of [this.soldiers, this.risen, this.walkers, this.machines.figs]) for (const fig of figs.values()) {
      if (!fig.visible) continue;
      const tall = ((modelRig(fig)?.leg ?? 0.93) / 0.93) * fig.scale.x, p = this.toScreen(fig.position.x * TILE, fig.position.z * TILE, 0.72 * tall);
      yield { x: p.x, y: p.y, w: this.ppu * 0.62 * tall, h: this.ppu * 0.92 * tall, k: 1 };
    }
    const hot = this.combat.flash;
    if (hot) { const p = this.toScreen(hot.x * TILE, hot.z * TILE, hot.y * 0.6); yield { x: p.x, y: p.y, w: this.ppu * hot.reach * 0.6, h: this.ppu * hot.reach * 0.42, k: hot.k, from: { x: hot.x * TILE, y: hot.z * TILE } }; }
  }

  // ── Screen ↔ world ────────────────────────────────────────────────────────

  /** CSS-pixel position on the canvas → sim world point on the ground. */
  groundPoint(cssX: number, cssY: number, height = 0): { x: number; y: number } | null {
    const ndc = new Vector2((cssX / this.w) * 2 - 1, -(cssY / this.h) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const hit = new Vector3();
    this.ground.constant = -height;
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

  /** The other way round, as long as it was. */
  worldToScreenDir(x: number, y: number): { x: number; y: number } { return { x: (x - y) * Math.SQRT1_2, y: (x + y) * Math.SQRT1_2 }; }

  /** Where a thumb points on the screen → sim world direction to what is drawn there: the slant of the camera squeezes the ground's height. */
  screenToGroundDir(sx: number, sy: number): { x: number; y: number } {
    return this.screenToWorldDir(sx, sy / CAM_DIR.y);
  }

  dispose(): void {
    this.disposed = true;
    this.closeCloset();
    this.look3d?.dispose();
    this.supply.dispose();
    this.territory.dispose();
    this.raid?.dispose();
    this.fame?.dispose();
    this.gates?.dispose();
    this.screen.dispose();
    this.king.dispose();
    this.forms.dispose();
    this.melt.dispose();
    this.machines.dispose();
    this.siege?.dispose();
    this.pitArt.dispose();
    this.arms.dispose();
    this.battle?.dispose();
    this.scene.traverse(o => {
      const mesh = o as Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as Material | Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(m => m.dispose()); else mat?.dispose();
    });
    this.composer.dispose();
    freeGpu();
    this.renderer.dispose();
    // Phones allow only a few live contexts: hand this one back now, not whenever it is collected.
    this.renderer.forceContextLoss();
  }
}

/** Smooth seeded 2D value noise in 0..1 (for painted tone variation across the map). */
function valueNoise(x: number, y: number, seed: number): number {
  const h = (i: number, j: number) => { const v = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return v - Math.floor(v); };
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export type { Soldier };
