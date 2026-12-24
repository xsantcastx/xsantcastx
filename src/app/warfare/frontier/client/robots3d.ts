/**
 * robots3d.ts — the war's own robots (models from the Forge) on the Frontier. They have no clips: their feet stay where
 * they stand and step in turn, the turret looks where it shoots, and a broken one sinks on its legs.
 */
import { type Material, type MeshStandardMaterial, type Object3D, Group, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { Gait, type GaitLook, Rig } from '../../client/machine-rig';
import type { Figure } from './figures3d';
import { bodies } from './parts';

type Robot = 'drone' | 'sentinel' | 'colossus';
/** `size` turns the model's metres into the field's; `fall` is how far (model metres) the body drops when it breaks. */
interface Look { size: number; tall: number; fall: number; kick: number; legs: readonly (readonly [string, number])[]; gait?: GaitLook }
const LOOKS: Readonly<Record<Robot, Look>> = {
  drone: { size: 2.6, tall: 2.8, fall: 0, kick: 0.12, legs: [] },
  sentinel: { size: 1.65, tall: 2.5, fall: 0.5, kick: 0.2, legs: [['1', 0], ['2', 1], ['3', 1], ['4', 0]], gait: { drift: 0.75, quick: 0.12, slow: 0.26, lift: 0.4 } },
  colossus: { size: 1.45, tall: 6.2, fall: 1.1, kick: 0.4, legs: [['l', 0], ['r', 1]], gait: { drift: 1.3, quick: 0.2, slow: 0.5, lift: 0.75 } },
};
const NAMES = /^(root|body|eye|turret|barrel|core|(rotor|hip|knee|foot|cannon)_\w+)$/;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), LEVEL = new Quaternion();
/** Metres (the model's) a drone's belly flies over the ground. */
const HOVER = 0.62;

/** The war is darker than this land: lift the paint and the lamps, once a material. */
const lit = new Set<Material>();
export function lamps(m: Material, by = 2.7): void {
  if (lit.has(m)) return;
  lit.add(m);
  const s = m as MeshStandardMaterial;
  s.color.multiplyScalar(by);
  s.emissiveIntensity = 1.5;
  s.metalness = Math.min(s.metalness, 0.5);
}

export function robot(kind: Robot): Figure {
  const look = LOOKS[kind], o = new Group(), model: Object3D = cloneSkinned(bodies[`machine_${kind}`].scene), rig = new Rig(model, n => NAMES.test(n));
  model.traverse(m => {
    if (!(m instanceof SkinnedMesh)) return;
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    lamps(m.material as Material, { drone: 4.5, sentinel: 2.7, colossus: 1.7 }[kind]);
  });
  const inner = new Group().add(model);
  inner.scale.setScalar(look.size);
  o.add(inner);
  const homes = look.legs.map(([n, group]) => { const f = rig.made(`foot_${n}`)!; return { ahead: f.z * look.size, side: -f.x * look.size, group }; });
  const gait = look.gait && new Gait(homes, look.gait), phase = Math.random() * 6, to = new Vector3();
  let t = phase, dead = -1, spin = phase, px = NaN, pz = 0, vx = 0, vz = 0, aim = 0;
  return {
    o, tall: look.tall,
    pose(dt, p) {
      t += dt;
      const x = o.position.x, z = o.position.z, yaw = Math.PI / 2 - o.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw), size = look.size * o.scale.x, k = 1 - Math.exp(-dt * 12);
      if (dt > 0) { const go = p.moving > 0.05 && Number.isFinite(px); vx += ((go ? (x - px) / dt : 0) - vx) * k; vz += ((go ? (z - pz) / dt : 0) - vz) * k; }
      px = x; pz = z;
      if (dead >= 0) dead = Math.min(1, dead + dt * 1.8);
      const down = Math.max(0, dead) ** 2, kick = dead < 0 ? Math.max(0, 1 - p.shotAge * 5) : 0, ahead = vx * c + vz * s;
      aim += (p.aim - aim) * k;
      rig.rest();
      if (!gait) {
        rig.shift('root', 0, (HOVER + Math.sin(t * 2.1) * 0.06) * (1 - down), -kick * look.kick);
        rig.turn('body', X, Math.max(-0.5, Math.min(0.5, ahead * 0.06)) - kick * 0.25);
        rig.turn('body', Z, down * 0.6);
        spin += dt * 38 * (1 - down);
        for (let i = 1; i <= 4; i++) rig.turn(`rotor_${i}`, Y, spin * (i === 1 || i === 4 ? 1 : -1) + i);
        rig.solve();
        return;
      }
      if (dead < 0) gait.step(x, z, yaw, vx, vz, dt);
      const lean = gait.feet.length === 2 ? gait.feet[0].up - gait.feet[1].up : 0;
      rig.shift('body', 0, Math.sin(t * 1.7) * 0.015 - Math.abs(lean) * 0.05 - down * look.fall, -kick * look.kick * 0.3);
      rig.turn('body', X, Math.min(0.1, ahead * 0.015) - kick * 0.06 + down * 0.25);
      rig.turn('body', Z, -lean * 0.08 + down * 0.18);
      rig.turn('turret', Y, aim);
      rig.turn('turret', X, down * 0.3);
      for (const n of ['barrel', 'cannon_l', 'cannon_r']) rig.shift(n, 0, 0, -kick * kick * look.kick);
      rig.solve();
      gait.feet.forEach((f, i) => {
        // Where that foot stands on the land, as the model sees it.
        const n = look.legs[i][0], dx = (f.x - x) / size, dz = (f.z - z) / size;
        to.set(dx * s - dz * c, rig.made(`foot_${n}`)!.y + f.up / size, dx * c + dz * s);
        rig.reach(`hip_${n}`, `knee_${n}`, `foot_${n}`, to, LEVEL);
      });
    },
    die() { dead = 0; return true; },
  };
}
