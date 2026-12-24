/**
 * world-art.ts: the look of Ashfall in one place: ground, walls, baked light, district moods. The scene (scene3d.ts)
 * makes one, asks it to dress each material it loads, and updates it once a frame.
 */
import { type Camera, Color, type Material, type MeshStandardMaterial, type Scene } from 'three';
import type { WarMap } from '../../sim/map';
import { DISTRICTS, districtAt, districtMix } from './districts';
import { buildGround, type Ground } from './ground3d';
import { bakeLight, type Glow } from './light-map';
import { LIGHT, lit } from './lit';
import { buildRoofs, type Roofs } from './roofs3d';
import { buildPaint } from './street-paint';
import { skinWall } from './skin';
import { loadSurfaces, type Surface, type Surfaces } from './surfaces';

/** Kit pieces painted with the scans: the kit id begins with it, what its wall is, and whether it has stone trim. */
const SKINS: readonly (readonly [string, Surface, boolean])[] = [
  ['wall_brick', 'brick', true], ['wall_plaster', 'plaster', true], ['wall_concrete', 'wall_concrete', false],
  ['house_wall', 'brick', true],
];

export class WorldArt {
  /** How much each district counts where the camera looks. */
  readonly mix = new Float32Array(DISTRICTS.length);
  /** The mist's colour here, and how thick. */
  readonly mist = new Color();
  mistK = 0;
  private constructor(private readonly surfaces: Surfaces, private readonly ground: Ground, private readonly roofs: Roofs) {}

  static async load(scene: Scene, map: WarMap, glows: readonly Glow[], lite: boolean): Promise<WorldArt> {
    const surfaces = await loadSurfaces(lite);
    const roofs = buildRoofs(map, surfaces);
    const baked = bakeLight(map, [...glows, ...roofs.glows]);
    LIGHT.wlColor.value = baked.color;
    LIGHT.wlDir.value = baked.dir;
    LIGHT.wlK.value.z = map.size;
    const ground = buildGround(map, surfaces);
    scene.add(ground.mesh, roofs.mesh, buildPaint(map, surfaces));
    return new WorldArt(surfaces, ground, roofs);
  }

  /** Light a material by the baked lamps; a wall of the city kit (`id`) gets its scanned brick or plaster too. */
  dress(mat: Material, id = '', x = 0, z = 0): void {
    const m = mat as MeshStandardMaterial;
    if (!m.isMeshStandardMaterial) return;
    const skin = SKINS.find(([p]) => id.startsWith(p));
    if (id.startsWith('roof:') && m.map) { const d = districtAt(x, z); skinWall(m, this.surfaces, d.wall === 'concrete' ? 'wall_concrete' : d.wall, true, d.roof); }
    else if (skin && m.map) skinWall(m, this.surfaces, skin[1], skin[2]);
    else lit(m);
  }

  /** You, and everyone you can see, as x, y pairs in tiles: roofs over them go see-through. */
  uncover(x: number, y: number, others: readonly number[], dt: number): void { this.roofs.update(x, y, others, dt); }

  /** `x, z`: what the camera looks at (tiles). */
  update(t: number, x: number, z: number, day: number, camera: Camera, wet: number, ash: number): void {
    districtMix(x, z, this.mix);
    LIGHT.wlCam.value.copy(camera.matrixWorld);
    LIGHT.wlK.value.x = (1 - 0.55 * day) * (1 + Math.sin(t * 9) * 0.05 + Math.sin(t * 23 + 1) * 0.04);
    LIGHT.wlK.value.y = 1 - 0.93 * day;
    this.ground.ash.value = ash;
    this.ground.rain.value = wet;
    let r = 0, g = 0, b = 0;
    this.mistK = 0;
    DISTRICTS.forEach((d, i) => { const c = tint.setHex(d.mist); r += c.r * this.mix[i]; g += c.g * this.mix[i]; b += c.b * this.mix[i]; this.mistK += d.mistK * this.mix[i]; });
    this.mist.setRGB(r, g, b);
    LIGHT.wlSky.value.set(0.05 + 0.5 * day, 0.075 + 0.42 * day, 0.13 + 0.3 * day).multiplyScalar(0.3);
  }

  dispose(): void {
    for (const t of [this.surfaces.color, this.surfaces.form, this.surfaces.noise, LIGHT.wlColor, LIGHT.wlDir]) t.value?.dispose();
    LIGHT.wlColor.value = LIGHT.wlDir.value = null;
  }
}
const tint = new Color();

/** The lamp colour of a street, taken in turn from its district's. */
export function lampColor(x: number, z: number): number {
  const { lamps } = districtAt(x, z);
  return lamps[Math.abs(Math.floor(x / 12) * 7 + Math.floor(z / 12) * 3) % lamps.length];
}
