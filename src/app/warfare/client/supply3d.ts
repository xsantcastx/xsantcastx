/**
 * supply3d.ts — a supply drop you can see (sim/supply.ts): red flare smoke on the spot, the plane coming over from
 * the middle of the city, the crate swinging down under its canopy, and the smoke that clings to whoever opened it.
 *
 * Everything is worked out from the drop's own times, so joining late or a slow frame never leaves it out of step.
 * The plane is a CC0 An-2 (scripts/warfare-forge/imports), the crate the Forge's; both load when the first plane
 * is called, a minute before they are needed. No light is added: an extra lamp costs every frame of the game.
 */
import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial,
  type Object3D, type Scene, SphereGeometry, Sprite, SpriteMaterial, AdditiveBlending, type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { MAP_PX, TILE } from '../sim/rules';
import type { SupplyDrop } from '../sim/supply';
import type { World } from '../sim/world';
import { flakeTexture, glowTexture } from './textures';

const ROOT = '/assets/warfare/models/loot/';
/** Seconds the crate hangs under its canopy: the plane is overhead this long before it lands. */
export const FALL_S = 6;
/** How high it leaves the plane (tiles: low enough that plane and place fit one screen), and the plane's speed (tiles/s). */
const DROP_H = 4, PLANE_SPEED = 9;
/** Seconds before and after the release that the plane is in the air. */
const PLANE_IN_S = 9, PLANE_OUT_S = 7;
/** The An-2 is 18 m across; at a third of that it fills the screen without hiding it. */
const PLANE_SCALE = 6 / 18.2;
/** The Forge crate, a little over a tile long, to match its collision (sim/supply.ts SUPPLY.radius). */
const CRATE_SCALE = 0.75;
const PUFFS = 16, PUFF_S = 4.5;

export class SupplyArt {
  private readonly plane = new Group();
  private readonly crate = new Group();
  private readonly canopy = canopy();
  private prop: Object3D | null = null;
  private readonly flare = new Group();
  private readonly puffs: Sprite[] = [];
  private readonly spark: Sprite;
  private loading = false;
  private readonly textures: Texture[] = [flakeTexture(), glowTexture()];

  constructor(scene: Scene) {
    for (let i = 0; i < PUFFS; i++) {
      const p = new Sprite(new SpriteMaterial({ map: this.textures[0], color: 0xb02318, transparent: true, depthWrite: false }));
      this.puffs.push(p);
      this.flare.add(p);
    }
    this.spark = new Sprite(new SpriteMaterial({ map: this.textures[1], color: 0xff3a20, blending: AdditiveBlending, transparent: true, depthWrite: false }));
    this.spark.position.y = 0.12;
    this.flare.add(this.spark);
    for (const o of [this.plane, this.crate, this.canopy, this.flare]) { o.visible = false; scene.add(o); }
  }

  update(world: World): void {
    const { drop, mark } = world.supply, t = world.time;
    if (drop && !this.loading) void this.load();
    this.fly(drop, t);
    this.fall(drop, t);
    // The flare burns on the spot; once the crate is open its dye is on whoever took it.
    const carrier = mark ? world.soldiers.get(mark.id) : undefined;
    const at = drop ?? (carrier?.alive ? carrier : null);
    this.flare.visible = !!at;
    if (at) this.smoke(at.x / TILE, at.y / TILE, t, !drop);
  }

  private fly(d: SupplyDrop | null, t: number): void {
    const k = d ? t - (d.lands - FALL_S) : Infinity;
    this.plane.visible = k > -PLANE_IN_S && k < PLANE_OUT_S;
    if (!d || !this.plane.visible) return;
    const x = d.x / TILE, z = d.y / TILE, c = MAP_PX / 2 / TILE;
    // Out from the middle of the city, so whoever is in Haven sees which way it goes.
    const a = Math.atan2(z - c, x - c);
    this.plane.position.set(x + Math.cos(a) * PLANE_SPEED * k, DROP_H + 0.8, z + Math.sin(a) * PLANE_SPEED * k);
    this.plane.rotation.set(Math.sin(t * 1.3) * 0.05, Math.PI - a, 0);
    if (this.prop) this.prop.rotation.x = t * 31;
  }

  private fall(d: SupplyDrop | null, t: number): void {
    const left = d ? d.lands - t : 0;
    this.crate.visible = !!d && left < FALL_S;
    if (!d || !this.crate.visible) { this.canopy.visible = false; return; }
    const air = Math.max(0, left / FALL_S), sway = Math.min(1, left) * (left > 0 ? 0.16 : 0);
    this.crate.position.set(d.x / TILE, air * DROP_H, d.y / TILE);
    this.crate.rotation.set(Math.sin(t * 1.9) * sway, 0.6, Math.cos(t * 1.6) * sway);
    // The canopy opens as it leaves the plane, and folds to nothing in a moment on the ground.
    const open = Math.min(1, (FALL_S - left) / 0.8), folded = Math.max(0, -left / 1.4);
    this.canopy.visible = folded < 1;
    this.canopy.position.copy(this.crate.position);
    this.canopy.position.y += 0.6;
    this.canopy.rotation.copy(this.crate.rotation);
    this.canopy.scale.set(open * (1 + folded * 0.5), open * Math.max(0.02, 1 - folded * 1.4), open * (1 + folded * 0.5));
  }

  private smoke(x: number, z: number, t: number, carried: boolean): void {
    this.flare.position.set(x, carried ? 0.9 : 0, z);
    const tall = carried ? 1.6 : 4.2, wide = carried ? 0.5 : 1;
    this.puffs.forEach((p, i) => {
      const k = (t / PUFF_S + i / PUFFS) % 1;
      const drift = Math.sin(i * 2.4) * 0.25 + k * k * 1.1;
      p.position.set(drift * wide, k * tall, (Math.cos(i * 3.7) * 0.25 - k * k * 0.5) * wide);
      p.scale.setScalar((0.35 + k * 1.5) * wide);
      (p.material as SpriteMaterial).opacity = 0.55 * Math.min(1, k * 8) * (1 - k);
    });
    this.spark.scale.setScalar((0.9 + Math.sin(t * 31) * 0.15 + Math.sin(t * 47) * 0.1) * wide);
  }

  private async load(): Promise<void> {
    this.loading = true;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const [plane, crate] = await Promise.all(['an2', 'supply_crate'].map(id => loader.loadAsync(`${ROOT}${id}.glb`).then(g => g.scene, err => { console.warn(`Warfare ${id} did not load.`, err); return null; })));
    if (plane) {
      plane.scale.setScalar(PLANE_SCALE);
      this.prop = plane.getObjectByName('prop') ?? null;
      this.plane.add(plane);
    }
    if (crate) { crate.scale.setScalar(CRATE_SCALE); this.crate.add(crate); }
    for (const g of [this.plane, this.crate]) g.traverse(o => { o.castShadow = true; o.receiveShadow = g === this.crate; });
  }

  /** The scene disposes what is in it (scene3d.ts); only the painted textures are ours to let go. */
  dispose(): void {
    for (const t of this.textures) t.dispose();
  }
}

/** A round cargo canopy in worn olive and bone panels, with its lines down to the crate. */
function canopy(): Group {
  const g = new Group(), R = 1.5, RISE = 1.9, GORES = 16;
  const dome = new SphereGeometry(R, GORES * 2, 6, 0, Math.PI * 2, 0, Math.PI * 0.42).toNonIndexed();
  const pos = dome.getAttribute('position') as BufferAttribute, col = new Float32Array(pos.count * 3);
  const olive = new Color(0x4b4a33), bone = new Color(0x9a8f74);
  for (let i = 0; i < pos.count; i += 3) {
    const mx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3, mz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const gore = Math.floor(((Math.atan2(mz, mx) + Math.PI) / (Math.PI * 2)) * GORES);
    const c = gore % 4 === 0 ? bone : olive;
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  dome.setAttribute('color', new BufferAttribute(col, 3));
  dome.computeVertexNormals();
  const cloth = new Mesh(dome, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: DoubleSide }));
  const rim = Math.sin(Math.PI * 0.42) * R, low = Math.cos(Math.PI * 0.42) * R;
  cloth.position.y = RISE - low;
  cloth.castShadow = true;
  const lines: number[] = [];
  for (let i = 0; i < GORES; i++) {
    const a = (i / GORES) * Math.PI * 2;
    lines.push(0, 0, 0, Math.cos(a) * rim, RISE, Math.sin(a) * rim);
  }
  const cords = new BufferGeometry();
  cords.setAttribute('position', new BufferAttribute(new Float32Array(lines), 3));
  g.add(cloth, new LineSegments(cords, new LineBasicMaterial({ color: 0x8a8068, transparent: true, opacity: 0.7 })));
  return g;
}
