/**
 * fame3d.ts — Haven's wall with today's best on it, and beside it the Hall of Fame: a crowned statue on a plinth.
 *
 * The wall is the Forge's notice board with one great sheet in place of its six posters; the statue is a CC0 scan
 * (scripts/warfare-forge/imports). The sheet is redrawn only when what it says changes.
 */
import { Box3, BoxGeometry, CanvasTexture, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FameView } from '../sim/fame';
import { HAVEN_HALL, HAVEN_LEADERS, MAP_PX, TILE } from '../sim/rules';
import { MODEL_SCALE, type WarModels } from './models';
import { drawLeaders, drawPlate, SHEET_H, SHEET_W } from './war-art';

const C = MAP_PX / 2 / TILE;
/** The plinth (tiles): the statue's feet are at a soldier's chest, so it stands over the camp. */
const PLINTH = 0.62;

export class FameArt {
  private readonly cv = document.createElement('canvas');
  private readonly tex: CanvasTexture;
  private sig = '';
  private readonly plate = document.createElement('canvas');
  private readonly plateTex: CanvasTexture;
  private plateSig = '';

  private constructor(readonly group: Group, board: Group | null, statue: Group | null) {
    this.cv.width = SHEET_W; this.cv.height = SHEET_H; // its final size before the first upload
    this.tex = new CanvasTexture(this.cv);
    this.tex.colorSpace = SRGBColorSpace; this.tex.anisotropy = 4;
    if (board) {
      const posters = board.children.filter(o => o.name.startsWith('swap_poster_')), box = new Box3();
      for (const o of posters) { box.expandByObject(o); o.visible = false; }
      const w = box.max.x - box.min.x, h = Math.min(box.max.y - box.min.y, (w * SHEET_H) / SHEET_W);
      const sheet = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: this.tex, roughness: 0.9, color: 0x9c9484 }) /* the camp fire is close: full white paper glares */);
      sheet.position.set((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.max.z + 0.02);
      sheet.receiveShadow = true;
      board.add(sheet);
      board.scale.setScalar(MODEL_SCALE);
      board.position.set(C + HAVEN_LEADERS.dx, 0, C + HAVEN_LEADERS.dy);
      board.rotation.y = HAVEN_LEADERS.rot;
      group.add(board);
    }
    const base = new Mesh(
      mergeGeometries([new BoxGeometry(1.3, 0.16, 1.3).translate(0, 0.08, 0), new BoxGeometry(1.08, PLINTH - 0.28, 1.08).translate(0, PLINTH / 2, 0), new BoxGeometry(1.2, 0.12, 1.2).translate(0, PLINTH - 0.06, 0)]),
      new MeshStandardMaterial({ color: 0x35312b, roughness: 0.95 }));
    base.castShadow = base.receiveShadow = true;
    const hall = new Group();
    hall.position.set(C + HAVEN_HALL.dx, 0, C + HAVEN_HALL.dy);
    hall.rotation.y = HAVEN_HALL.rot;
    hall.add(base);
    // The champion's name, cut into the plinth's face.
    this.plate.width = 512; this.plate.height = 160;
    this.plateTex = new CanvasTexture(this.plate);
    this.plateTex.colorSpace = SRGBColorSpace; this.plateTex.anisotropy = 4;
    const plate = new Mesh(new PlaneGeometry(1.0, 0.3125), new MeshStandardMaterial({ map: this.plateTex, roughness: 0.6, transparent: true }));
    plate.position.set(0, 0.33, 0.546);
    hall.add(plate);
    if (statue) {
      const box = new Box3().setFromObject(statue), k = MODEL_SCALE * 1.1;
      statue.scale.setScalar(k);
      statue.position.set((-(box.min.x + box.max.x) / 2) * k, PLINTH - box.min.y * k, (-(box.min.z + box.max.z) / 2) * k);
      // Old bronze in firelight, not a mirror.
      statue.traverse(o => { const m = (o as Mesh).material as MeshStandardMaterial | undefined; if (m?.color) { m.color.setHex(0x7d766a); m.metalness = 0; } });
      hall.add(statue);
    }
    group.add(hall);
  }

  static async load(models: WarModels): Promise<FameArt> {
    const [board, statue] = await Promise.all([models.prop('env/bounty_board'), models.prop('env/hall_statue')]);
    return new FameArt(new Group(), board, statue);
  }

  show(v: FameView, t: (key: string, vars?: Record<string, string | number>) => string): void {
    const best = v.season.champions[0], cut = JSON.stringify(best ?? null);
    if (cut !== this.plateSig) { this.plateSig = cut; drawPlate(this.plate, best, t); this.plateTex.needsUpdate = true; }
    const sig = JSON.stringify([v.day, v.top.slice(0, 5)]);
    if (sig === this.sig) return;
    this.sig = sig;
    void drawLeaders(this.cv, v, t).then(() => { if (this.sig === sig) this.tex.needsUpdate = true; });
  }

  dispose(): void { this.tex.dispose(); this.plateTex.dispose(); }
}
