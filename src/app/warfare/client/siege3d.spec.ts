/** What stands in the street follows what the player is told: it comes, it moves with the night, it goes. */
import { type InstancedMesh, Matrix4, Scene, Vector3 } from 'three';
import { TILE } from '../sim/rules';
import type { SecretThing } from '../sim/secret';
import type { SiegeView } from '../sim/siege';
import { SiegeArt } from './siege3d';

const told = (near: SecretThing[]): SiegeView => ({ phase: 'night', until: 0, wave: 1, humans: 1, dead: 0, anvil: [50 * TILE, 70 * TILE], secret: { stage: 0, lit: 0, fed: 0, need: 0, near } });

describe('SiegeArt', () => {
  it('draws each thing told of once, where it is, and nothing when it is gone', () => {
    const scene = new Scene(), art = new SiegeArt(scene), m = new Matrix4();
    const standing = () => {
      const out: string[] = [];
      scene.traverse(o => {
        const mesh = o as InstancedMesh;
        if (!mesh.isInstancedMesh || !mesh.visible) return;
        for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); const p = new Vector3().setFromMatrixPosition(m); if (m.determinant() > 0.5) out.push(`${Math.round(p.x)},${Math.round(p.z)}`); }
      });
      return out.sort();
    };
    const show = (v: SiegeView | null) => { art.update(v, 1000, 1 / 60, () => true); return standing(); };
    expect(show(null)).toEqual([]);
    expect(show(told([['lantern', 48 * TILE, 70 * TILE, 0], ['lantern', 52 * TILE, 72 * TILE, 1]]))).toEqual(['48,70', '50,70', '52,72']);
    // One walks out of reach, another comes into it: its place is taken, the one that stayed stays.
    expect(show(told([['lantern', 52 * TILE, 72 * TILE, 1], ['lantern', 60 * TILE, 72 * TILE, 0], ['drummer', 55 * TILE, 71 * TILE, 0]]))).toEqual(['50,70', '52,72', '55,71', '60,72']);
    expect(show(null)).toEqual([]);
    art.dispose();
  });
});
