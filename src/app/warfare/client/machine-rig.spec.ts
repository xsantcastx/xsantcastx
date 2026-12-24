/** A machine's limbs reach what they are told to, and its feet stay where they stand. */
import { Object3D, Vector3 } from 'three';
import { Gait, Rig } from './machine-rig';

/** A hip, a knee and a foot under a body, each bone turned its own way, as Blender leaves them. */
function leg(): Object3D {
  const model = new Object3D(), bone = (name: string, x: number, y: number, z: number, turn: number, up: Object3D) => { const b = new Object3D(); b.name = name; up.add(b); b.position.set(x, y, z); b.rotation.set(turn, turn / 2, 0); up.updateMatrixWorld(true); return b; };
  const body = bone('body', 0, 1, 0, 0.4, model), hip = bone('hip', 0.2, 0, 0.1, -0.7, body), knee = bone('knee', 0.1, -0.4, 0.25, 1.1, hip);
  bone('foot', 0, -0.5, -0.2, 0.3, knee);
  return model;
}

describe('machine-rig: a limb', () => {
  it('stands as it was made until told otherwise', () => {
    const model = leg(), rig = new Rig(model, n => n !== ''), foot = model.getObjectByName('foot')!, was = foot.getWorldPosition(new Vector3());
    rig.rest(); rig.solve(); model.updateMatrixWorld(true);
    expect(foot.getWorldPosition(new Vector3()).distanceTo(was)).toBeLessThan(1e-6);
  });

  it('puts its end where it is told, with the body moved and leaning', () => {
    const model = leg(), rig = new Rig(model, n => n !== ''), foot = model.getObjectByName('foot')!, knee = model.getObjectByName('knee')!;
    const thigh = rig.made('hip')!.distanceTo(rig.made('knee')!), to = rig.made('foot')!.clone().add(new Vector3(0.12, 0.1, 0.15));
    rig.rest(); rig.shift('body', 0.05, -0.1, 0.02); rig.turn('body', new Vector3(1, 0, 0), 0.2); rig.solve();
    rig.reach('hip', 'knee', 'foot', to);
    model.updateMatrixWorld(true);
    expect(foot.getWorldPosition(new Vector3()).distanceTo(to)).toBeLessThan(1e-4);
    expect(knee.getWorldPosition(new Vector3()).distanceTo(model.getObjectByName('hip')!.getWorldPosition(new Vector3()))).toBeCloseTo(thigh, 5); // no bone grew
  });

  it('stretches towards what is too far away and stays whole', () => {
    const model = leg(), rig = new Rig(model, n => n !== '');
    rig.rest(); rig.solve(); rig.reach('hip', 'knee', 'foot', new Vector3(0, -9, 0));
    const at = rig.now('foot')!;
    expect([at.x, at.y, at.z].every(Number.isFinite)).toBe(true);
    expect(at.y).toBeGreaterThan(-1);
  });
});

describe('machine-rig: feet', () => {
  const homes = [{ ahead: 0.6, side: -0.6, group: 0 }, { ahead: 0.6, side: 0.6, group: 1 }, { ahead: -0.6, side: -0.6, group: 1 }, { ahead: -0.6, side: 0.6, group: 0 }];
  const walk = (speed: number, s: number) => {
    const g = new Gait(homes, { drift: 0.42, quick: 0.13, slow: 0.26, lift: 0.26 }), dt = 1 / 60;
    let slid = 0, both = 0, far = 0;
    const steps = [0, 0, 0, 0];
    g.step(0, 0, 0, speed, 0, dt);
    for (let i = 1; i * dt < s; i++) {
      const was = g.feet.map(f => ({ ...f })), x = speed * i * dt;
      for (const f of g.step(x, 0, 0, speed, 0, dt)) steps[g.feet.indexOf(f)]++;
      g.feet.forEach((f, k) => { if (was[k].k >= 1 && f.k >= 1) slid = Math.max(slid, Math.hypot(f.x - was[k].x, f.z - was[k].z)); far = Math.max(far, Math.hypot(f.x - x - f.ahead, f.z - f.side)); });
      if (new Set(g.feet.filter(f => f.k < 1).map(f => f.group)).size > 1) both++;
    }
    return { slid, both, far, steps };
  };

  it('stand still on the ground while the body goes over them, one pair at a time', () => {
    for (const speed of [0.8, 1.6, 2.6]) {
      const w = walk(speed, 6);
      expect(w.slid).toBe(0);
      expect(w.both).toBe(0);
      expect(w.far).toBeLessThan(1.2);
      expect(Math.min(...w.steps)).toBeGreaterThan(3);
      expect(Math.max(...w.steps) - Math.min(...w.steps)).toBeLessThan(2);
    }
  });

  it('come to rest under the body when it stops', () => {
    const g = new Gait(homes, { drift: 0.42, quick: 0.13, slow: 0.26, lift: 0.26 });
    for (let i = 0; i < 60; i++) g.step(i * 0.03, 0, 0, 1.8, 0, 1 / 60);
    for (let i = 0; i < 180; i++) g.step(1.8, 0, 0, 0, 0, 1 / 60);
    for (const f of g.feet) expect(Math.hypot(f.x - 1.8 - f.ahead, f.z - f.side)).toBeLessThan(0.42 * 0.3 + 1e-6);
    expect(g.feet.every(f => f.up === 0)).toBe(true);
  });
});
