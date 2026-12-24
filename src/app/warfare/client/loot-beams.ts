/**
 * loot-beams.ts — a soft shaft of light over loot worth crossing the street for, in its rarity colour (Fortnite's and
 * Diablo III's answer to "is there anything good here?"). Common loot gets none, so a beam always means something.
 * One instanced mesh for all of them: one draw call, no lights, no shadows.
 */
import { AdditiveBlending, CanvasTexture, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, type Scene, SRGBColorSpace } from 'three';
import { itemDef, type Rarity, RARITIES } from '../sim/items';
import type { Pile } from '../sim/loot';
import { TILE } from '../sim/rules';
import { gunRecord } from '../sim/guns';
import { skinDef } from '../sim/skins';
import type { World } from '../sim/world';

const MAX = 40;
/** Tiles tall and how bright, by rarity. The better it is, the further it calls. */
const BEAM: Readonly<Record<Rarity, { h: number; w: number; color: number; a: number } | null>> = {
  common: null,
  uncommon: { h: 1.3, w: 0.42, color: 0x7fbf6a, a: 0.32 },
  rare: { h: 2.2, w: 0.5, color: 0x5f9cff, a: 0.5 },
  epic: { h: 3, w: 0.58, color: 0xa866ff, a: 0.68 },
  legendary: { h: 3.8, w: 0.66, color: 0xffa62b, a: 0.85 },
};

/** A gun counts for its skin too: a purple gun calls like any other purple thing. */
export function bestRarity(w: World, p: Pile): Rarity {
  let best = 0;
  for (const i of p.items) best = Math.max(best, RARITIES.indexOf(itemDef(i.id)?.rarity ?? 'common'), RARITIES.indexOf(skinDef(i.serial && gunRecord(w.armory, i.serial)?.skin)?.rarity ?? 'common'));
  return RARITIES[best];
}

/** Bright at the foot, gone at the top, soft at both sides. */
function shaft(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 128;
  const g = c.getContext('2d')!, im = g.createImageData(32, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 32; x++) {
    const side = 1 - Math.abs((x - 15.5) / 16), up = y / 127;
    const v = 255 * side * side * (0.25 + 0.75 * side ** 4) * up ** 1.4;
    im.data.set([v, v, v, 255], (y * 32 + x) * 4);
  }
  g.putImageData(im, 0, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export class LootBeams {
  private readonly mesh: InstancedMesh;
  private readonly m = new Matrix4();
  private readonly c = new Color();

  constructor(scene: Scene) {
    // Stands on its foot and faces the camera, which never turns (45°).
    const geo = new PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY(Math.PI / 4);
    this.mesh = new InstancedMesh(geo, new MeshBasicMaterial({ map: shaft(), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }), MAX);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, this.c); // allocate the colours before the material compiles
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** `near`: on screen. `seen`: in your sight. */
  update(world: World, near: (x: number, y: number) => boolean, seen: (x: number, y: number, head?: number) => boolean): void {
    let n = 0;
    for (const p of world.loot.piles) {
      if (n >= MAX) break;
      if (!near(p.x, p.y)) continue;
      const b = BEAM[bestRarity(world, p)];
      if (!b || !seen(p.x, p.y, 0.2)) continue;
      this.m.makeScale(b.w, b.h, b.w).setPosition(p.x / TILE, 0.02, p.y / TILE);
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, this.c.setHex(b.color).multiplyScalar(b.a * (0.88 + 0.12 * Math.sin(world.time * 2.4 + p.id))));
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
