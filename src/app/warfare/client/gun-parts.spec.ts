import { BoxGeometry, type BufferGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Mount } from '../sim/items';
import { buildGun, cutShells, jointOf, outlineOf } from './gun-parts';

/** One closed box from corner to corner. Like a file, it has its corners split: 24 for 8 places. */
const shell = ([x0, y0, z0, x1, y1, z1]: number[]): BufferGeometry =>
  new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const HOLE = [-1, -1, -1, 1, 1, 1], SMALL = [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5], FAR = [4, 0, 0, 5, 1, 1];
const tris = (g: BufferGeometry) => g.getIndex()!.count / 3;
/** Where the triangles left stand, along x. */
const spanX = (g: BufferGeometry) => { const i = g.getIndex()!, xs = Array.from({ length: i.count }, (_, k) => g.getAttribute('position').getX(i.getX(k))); return [Math.min(...xs), Math.max(...xs)]; };

describe('Warfare gun parts', () => {
  describe('cutting shells', () => {
    it('takes the shells inside a box and leaves the rest', () => {
      const out = cutShells(mergeGeometries([shell(SMALL), shell(FAR)]), new Matrix4(), [HOLE]);
      expect(tris(out)).toBe(12);
      expect(spanX(out)).toEqual([4, 5]);
    });

    it('leaves a shell that sticks out of the box whole, though some of its faces lie inside', () => {
      // Six faces that share places but no corners: taken one by one, the one at x = -0.5 would go.
      const out = cutShells(shell([-0.5, -0.5, -0.5, 3, 0.5, 0.5]), new Matrix4(), [HOLE]);
      expect(tris(out)).toBe(12);
    });

    it('measures in metres, whatever numbers the file is written in', () => {
      const geo = mergeGeometries([shell(SMALL), shell(FAR)]);
      expect(tris(cutShells(geo, new Matrix4().makeScale(0.1, 0.1, 0.1), [HOLE]))).toBe(0);
      expect(spanX(cutShells(geo, new Matrix4().makeTranslation(-4.5, 0, 0), [HOLE]))).toEqual([-0.5, 0.5]);
    });

    it('forgives a rounded corner, not a finger\'s width', () => {
      expect(tris(cutShells(shell([-1.003, -1, -1, 1, 1, 1]), new Matrix4(), [HOLE]))).toBe(0);
      expect(tris(cutShells(shell([-1.02, -1, -1, 1, 1, 1]), new Matrix4(), [HOLE]))).toBe(12);
    });

    it('does not touch the geometry it was given', () => {
      const geo = mergeGeometries([shell(SMALL), shell(FAR)]), was = Array.from(geo.getIndex()!.array);
      cutShells(geo, new Matrix4(), [HOLE]);
      expect(Array.from(geo.getIndex()!.array)).toEqual(was);
    });
  });

  describe('building a gun', () => {
    const barrel = jointOf('ridgeback', 'barrel')!, BODY = [-0.05, -2, -2, 0.05, 2, 2];
    const file = mergeGeometries([shell(barrel.boxes[0]), shell(BODY)]);
    const gun = (): Group => {
      const g = new Group();
      g.add(new Mesh(file, new MeshBasicMaterial()));
      for (const [name, z] of [['socket_muzzle', barrel.at[2] + 0.4], ['socket_optic', 0]] as const) { const s = new Object3D(); s.name = name; s.position.z = z; g.add(s); }
      return g;
    };
    const mesh = (g: Group) => g.children[0] as Mesh;
    const part = (mount: Mount, id: string): [Mount, string, Object3D] => { const o = new Object3D(); o.name = id; return [mount, id, o]; };

    it('hangs what clips on from its socket and cuts nothing', () => {
      const g = gun();
      buildGun(g, 'ridgeback', [part('optic', 'red_dot')]);
      expect(g.getObjectByName('red_dot')!.parent!.name).toBe('socket_optic');
      expect(mesh(g).geometry).toBe(file);
    });

    it('puts a barrel in the factory one\'s place, and the muzzle at its end', () => {
      const long = gun(), short = gun(), was = tris(file);
      buildGun(long, 'ridgeback', [part('barrel', 'barrel_long'), part('muzzle', 'suppressor')]);
      buildGun(short, 'ridgeback', [part('barrel', 'barrel_short')]);
      expect(tris(mesh(long).geometry)).toBe(12);
      expect(long.getObjectByName('barrel_long')!.parent!.position.toArray()).toEqual(barrel.at);
      expect(long.getObjectByName('socket_muzzle')!.position.z).toBeCloseTo(barrel.at[2] + 0.4 * 1.3, 5);
      expect(short.getObjectByName('socket_muzzle')!.position.z).toBeCloseTo(barrel.at[2] + 0.4 * 0.55, 5);
      expect(long.getObjectByName('suppressor')!.parent!.name).toBe('socket_muzzle');
      // Every gun of this model in the street shares the file, and those with the same parts off share one cut.
      expect(tris(file)).toBe(was);
      expect(mesh(gun()).geometry).toBe(file);
      expect(mesh(short).geometry).toBe(mesh(long).geometry);
    });
  });

  it('draws at most four parts of a stranger\'s gun on a phone, and none it does not know', () => {
    const all = ['red_dot', 'suppressor', 'foregrip', 'torch', 'drum_rifle', 'barrel_long', 'stock_heavy', 'grip_quick', 'from_tomorrow'];
    expect(outlineOf(all.map(id => ({ id }))).map(a => a.id)).toEqual(['red_dot', 'suppressor', 'barrel_long', 'stock_heavy']);
    expect(outlineOf(undefined)).toEqual([]);
  });
});
