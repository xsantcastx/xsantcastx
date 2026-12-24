/**
 * figures3d.ts — one body on the field: Warfare's rigged soldiers and dead, or a machine built in code. A figure faces
 * +z and is posed from what the rules say about the unit: how fast it moves and when it last fired.
 */
import { AnimationMixer, type AnimationAction, LoopOnce, type Material, type MeshStandardMaterial, type Object3D, Skeleton, SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Side, UnitKind } from '../sim/kit';
import { type BodyName, bodies, clothes, rifle } from './parts';
import { colossus, drone, juggernaut, sentinel, tank } from './machines3d';
import { uTime } from './tools';

export interface Pose { moving: number; shotAge: number; /** Where its gun points, against where the body faces. */ aim: number }
export interface Figure {
  o: Object3D;
  /** Metres to the top of its head, for its health bar. */
  tall: number;
  pose(dt: number, p: Pose): void;
  /** Fall over; false when it has no fall of its own. */
  die(): boolean;
}

/** Lift the dark game textures to this brighter land once per material. */
const lit = new Set<Material>(), steel = new Map<Material, Material>();
function lift(m: Material, by: number, glow: number): void {
  if (lit.has(m)) return;
  lit.add(m);
  const s = m as MeshStandardMaterial;
  s.color.multiplyScalar(by);
  s.emissive.set(0xffffff);
  s.emissiveMap = s.map;
  s.emissiveIntensity = glow;
  s.metalness = Math.min(s.metalness, 0.5);
}
/** The same clothes, cast in blue steel: a machine that looks like a man. */
function cast(m: Material): Material {
  let c = steel.get(m) as MeshStandardMaterial | undefined;
  if (!c) {
    c = (m as MeshStandardMaterial).clone();
    c.color.set(0xb4d4e6).multiplyScalar(2);
    c.emissive.set(0x9fd8ff);
    c.emissiveIntensity = 0.45;
    c.metalness = 0.25;
    c.roughness = 0.38;
    c.metalnessMap = c.roughnessMap = null;
    steel.set(m, c);
  }
  return c;
}

function rigged(name: BodyName, size: number, tall: number, attack: string, still: string, android = false): Figure {
  const file = bodies[name], o = cloneSkinned(file.scene);
  o.scale.setScalar(size);
  o.traverse(m => {
    if (!(m instanceof SkinnedMesh)) return;
    m.frustumCulled = false; // the box of a rig is where it stood in the workshop
    m.castShadow = m.receiveShadow = true;
    lift(m.material as Material, 1.7, name === 'player' ? 0.2 : name === 'soldier_zombie' ? 0.8 : 0.38);
    if (android) m.material = cast(m.material as Material);
  });
  if (name === 'player') dress(o, android);
  const mixer = new AnimationMixer(o), acts = new Map<string, AnimationAction>();
  let now: AnimationAction | undefined, dead = false;
  const play = (clip: string, once = false): void => {
    let a = acts.get(clip);
    if (!a) { a = mixer.clipAction(file.animations.find(c => c.name === clip) ?? file.animations[0]); acts.set(clip, a); }
    if (a === now) return;
    if (once) { a.setLoop(LoopOnce, 1); a.clampWhenFinished = true; }
    a.reset().fadeIn(0.15).play();
    if (now) now.fadeOut(0.15); else a.time = Math.random() * a.getClip().duration;
    now = a;
  };
  return {
    o, tall,
    pose(dt, p) {
      if (!dead) play(p.shotAge < 0.5 && p.moving < 3 ? attack : p.moving > 2.2 ? 'run' : p.moving > 0.3 ? 'walk' : still);
      mixer.update(dt);
    },
    die() { dead = true; play('die', true); return true; },
  };
}

/** Clothes are skinned to the same skeleton: hang a copy on this body's own bones, by name. */
function dress(body: Object3D, android: boolean): void {
  let host: Object3D = body;
  body.traverse(o => { if (o instanceof SkinnedMesh) host = o.parent ?? body; });
  for (const item of clothes) item.traverse(m => {
    if (!(m instanceof SkinnedMesh)) return;
    lift(m.material as Material, 1.8, 0.24);
    const c = new SkinnedMesh(m.geometry, android ? cast(m.material as Material) : m.material);
    c.frustumCulled = false;
    c.castShadow = c.receiveShadow = true;
    host.add(c);
    c.position.copy(m.position);
    c.quaternion.copy(m.quaternion);
    c.scale.copy(m.scale);
    c.bind(new Skeleton(m.skeleton.bones.map(b => body.getObjectByName(b.name) as typeof b), m.skeleton.boneInverses), m.bindMatrix);
  });
  const gun = rifle.clone();
  gun.rotation.set(-Math.PI / 2, 0, Math.PI);
  body.getObjectByName('weapon')?.add(gun);
}

function machine(o: Object3D, tall: number, stride: number): Figure {
  const legs = [0, 1, 2, 3].map(i => o.getObjectByName(`leg${i}`)).filter(l => !!l), body = o.getObjectByName('body'), head = o.getObjectByName('head');
  const base = body?.position.y ?? 0, phase = Math.random() * 6;
  let gait = 0;
  return {
    o, tall,
    pose(dt, p) {
      gait += p.moving * dt * stride;
      const go = Math.min(1, p.moving);
      legs.forEach((l, i) => { l.rotation.x = Math.sin(gait + (i % 2) * Math.PI) * 0.32 * go; });
      const kick = Math.max(0, 1 - p.shotAge * 6);
      if (body) { body.position.y = base + 0.06 * Math.sin(uTime.value * (legs.length ? 1.5 : 3) + phase) * (legs.length ? 1 : 2.4); body.position.z = -0.12 * kick; }
      if (head) { head.rotation.y = p.aim; head.position.z = -0.16 * kick; }
    },
    die: () => false,
  };
}

export function figure(kind: UnitKind, side: Side, mini = false): Figure {
  switch (kind) {
    case 'rifle': return rigged('player', 1.35, 2.6, 'fire', 'aim');
    case 'runner': return mini ? rigged('crawler', 1.6, 1.2, 'attack', 'idle') : rigged('runner', 1.35, 2.5, 'attack', 'idle');
    case 'brute': return rigged('brute', 1.6, 3.4, 'attack', 'idle');
    case 'behemoth': return rigged('zombie_king', 2.5, 5.9, 'attack', 'idle');
    case 'drone': return machine(drone(), 2.2, 0);
    case 'sentinel': return machine(sentinel(), 2.3, 2.6);
    case 'colossus': return machine(colossus(), 6, 1.2);
    case 'tank': return machine(tank(), 1.9, 0);
    case 'juggernaut': return machine(juggernaut(), 3.9, 1.7);
    case 'hero': return side === 'hive' ? rigged('soldier_zombie', 1.55, 3, 'attack', 'idle') : rigged('player', 1.5, 2.9, 'fire', 'aim', side === 'machine');
  }
}
