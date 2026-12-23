import { BoxGeometry, Group, Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import { InstanceFields } from './instance-field';

describe('Warfare instance fields', () => {
  const at = (x: number, z: number) => new Matrix4().makeTranslation(x, 0, z);
  const drawn = (f: ReturnType<InstanceFields['add']>) => Array.from({ length: f.mesh.count }, (_, i) => {
    const m = new Matrix4(); f.mesh.getMatrixAt(i, m); const p = new Vector3().setFromMatrixPosition(m); return `${p.x},${p.z}`;
  });

  it('draws the pieces round the camera, and follows it', () => {
    const fields = new InstanceFields(new Group());
    const f = fields.add(new BoxGeometry(), new MeshBasicMaterial(), [at(0, 0), at(50, 50), at(52, 48)]);
    fields.update(0, 0, 5, 10);
    expect(drawn(f)).toEqual(['0,0']);
    fields.update(50, 50, 5, 10);
    expect(drawn(f)).toEqual(['50,50', '52,48']);
    fields.update(25, 25, 5, 10);
    expect(f.mesh.count).toBe(0);
    expect(f.mesh.visible).toBe(false);
  });

  it('shows a changed piece without the camera moving, and stays hidden while off', () => {
    const fields = new InstanceFields(new Group());
    const f = fields.add(new BoxGeometry(), new MeshBasicMaterial(), [at(0, 0)], { on: false });
    fields.update(0, 0, 5, 10);
    expect(f.mesh.visible).toBe(false);
    fields.show(f, true);
    expect(f.mesh.visible).toBe(true);
    fields.set(f, 0, at(1, 1));
    fields.update(0, 0, 5, 10);
    expect(drawn(f)).toEqual(['1,1']);
  });
});
