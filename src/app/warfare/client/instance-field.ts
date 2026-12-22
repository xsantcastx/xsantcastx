/**
 * instance-field.ts — the city's thousands of walls, props and decals, drawn as one instanced mesh per
 * kind that holds only the pieces round the camera. One mesh per kind for the whole map draws every wall
 * in Ashfall; one per kind per block of the map costs a draw call for every kind in every block on screen,
 * three times over (picture, moon shadow, torch shadow), and draw calls are what a phone runs out of first.
 *
 * As the camera moves, the pieces in view are packed to the front of each mesh (a few hundred matrices,
 * every couple of tiles). Units are tiles; the camera's window is turned 45° like the view.
 */
import { type BufferGeometry, InstancedMesh, type Material, type Matrix4, type Object3D } from 'three';

/** Tiles past the edge of the screen that are kept: the longest shadow a low sun throws in, and the step below. */
const MARGIN = 6;
/** The camera moves this far (tiles) before the pieces are packed again. */
const STEP = 1.5;

export interface Field {
  readonly mesh: InstancedMesh;
  /** Every piece's matrix, 16 numbers each; the mesh holds the packed ones. */
  readonly all: Float32Array;
  on: boolean;
  dirty: boolean;
}

export class InstanceFields {
  readonly fields: Field[] = [];
  private x = NaN;
  private z = NaN;
  private halfX = 0;
  private halfZ = 0;

  constructor(private readonly parent: Object3D) {}

  /** `on: false` keeps the pieces hidden until `show`. */
  add(geo: BufferGeometry, mat: Material, pieces: readonly Matrix4[], opts: { name?: string; cast?: boolean; on?: boolean } = {}): Field {
    const mesh = new InstancedMesh(geo, mat, Math.max(1, pieces.length));
    mesh.name = opts.name ?? '';
    mesh.castShadow = opts.cast ?? true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // packed to the camera's window already
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    const all = new Float32Array(pieces.length * 16);
    pieces.forEach((m, i) => m.toArray(all, i * 16));
    const f: Field = { mesh, all, on: opts.on ?? true, dirty: true };
    this.fields.push(f);
    this.parent.add(mesh);
    return f;
  }

  /** Move or reshape piece `i` (a wall cut down to a stump). */
  set(f: Field, i: number, m: Matrix4): void {
    m.toArray(f.all, i * 16);
    f.dirty = true;
  }

  show(f: Field, on: boolean): void {
    f.on = on;
    f.mesh.visible = on && f.mesh.count > 0;
  }

  /** The camera looks at (x, z) and sees `halfX` tiles to each side and `halfZ` in depth. */
  update(x: number, z: number, halfX: number, halfZ: number): void {
    const moved = !(Math.hypot(x - this.x, z - this.z) < STEP) || halfX !== this.halfX || halfZ !== this.halfZ;
    if (moved) { this.x = x; this.z = z; this.halfX = halfX; this.halfZ = halfZ; }
    for (const f of this.fields) if (moved || f.dirty) this.pack(f);
  }

  private pack(f: Field): void {
    const { all, mesh } = f, out = mesh.instanceMatrix.array as Float32Array;
    const wx = this.halfX + MARGIN, wz = this.halfZ + MARGIN;
    let n = 0;
    for (let k = 0; k < all.length; k += 16) {
      const dx = all[k + 12] - this.x, dz = all[k + 14] - this.z;
      if (Math.abs(dx - dz) * Math.SQRT1_2 > wx || Math.abs(dx + dz) * Math.SQRT1_2 > wz) continue;
      for (let j = 0; j < 16; j++) out[n * 16 + j] = all[k + j];
      n++;
    }
    f.dirty = false;
    mesh.count = n;
    mesh.visible = f.on && n > 0;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, n * 16);
    mesh.instanceMatrix.needsUpdate = true;
  }
}
