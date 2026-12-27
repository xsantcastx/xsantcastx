/**
 * figures3d.ts — one body on the field: Warfare's rigged soldiers and dead, or a machine built in code. A figure faces
 * +z and is posed from what the rules say about the unit: how fast it moves and when it last fired.
 */
import { AnimationMixer, type AnimationAction, type AnimationClip, LoopOnce, type Material, type MeshStandardMaterial, type Object3D, Skeleton, SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Side, UnitKind } from '../sim/kit';
import { type BodyName, bodies, clothes, rifle } from './parts';
import { behemoth, brute } from './beasts3d';
import { juggernaut, tank } from './machines3d';
import { lamps, robot } from './robots3d';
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
const lit = new Set<Material>();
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
function rigged(name: BodyName, size: number, tall: number, attack: string, still: string): Figure {
  const file = bodies[name], o = cloneSkinned(file.scene);
  o.scale.setScalar(size);
  o.traverse(m => {
    if (!(m instanceof SkinnedMesh)) return;
    m.frustumCulled = false; // the box of a rig is where it stood in the workshop
    m.castShadow = m.receiveShadow = true;
    if (name === 'machine_android') lamps(m.material as Material);
    else lift(m.material as Material, 1.7, name === 'player' ? 0.2 : name === 'soldier_zombie' ? 0.8 : 0.38);
  });
  if (name === 'player') dress(o);
  if (name === 'player' || name === 'machine_android') arm(o);
  return { o, tall, ...moves(o, file.animations, attack, still) };
}

/** Play whole-body clips on a body by what it does. */
export function moves(o: Object3D, clips: readonly AnimationClip[], attack: string, still: string): Pick<Figure, 'pose' | 'die'> {
  const mixer = new AnimationMixer(o), acts = new Map<string, AnimationAction>();
  let now: AnimationAction | undefined, dead = false;
  const play = (clip: string, once = false): void => {
    let a = acts.get(clip);
    if (!a) { a = mixer.clipAction(clips.find(c => c.name === clip) ?? clips[0]); acts.set(clip, a); }
    if (a === now) return;
    if (once) { a.setLoop(LoopOnce, 1); a.clampWhenFinished = true; }
    a.reset().fadeIn(0.15).play();
    if (now) now.fadeOut(0.15); else a.time = Math.random() * a.getClip().duration;
    now = a;
  };
  return {
    pose(dt, p) {
      if (!dead) play(p.shotAge < 0.5 && p.moving < 3 ? attack : p.moving > 2.2 ? 'run' : p.moving > 0.3 ? 'walk' : still);
      mixer.update(dt);
    },
    die() { dead = true; play('die', true); return true; },
  };
}

/** Clothes are skinned to the same skeleton: hang a copy on this body's own bones, by name. */
function dress(body: Object3D): void {
  let host: Object3D = body;
  body.traverse(o => { if (o instanceof SkinnedMesh) host = o.parent ?? body; });
  for (const item of clothes) item.traverse(m => {
    if (!(m instanceof SkinnedMesh)) return;
    lift(m.material as Material, 1.8, 0.24);
    const c = new SkinnedMesh(m.geometry, m.material);
    c.frustumCulled = false;
    c.castShadow = c.receiveShadow = true;
    host.add(c);
    c.position.copy(m.position);
    c.quaternion.copy(m.quaternion);
    c.scale.copy(m.scale);
    c.bind(new Skeleton(m.skeleton.bones.map(b => body.getObjectByName(b.name) as typeof b), m.skeleton.boneInverses), m.bindMatrix);
  });
}
function arm(body: Object3D): void {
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
    case 'brute': return brute();
    case 'behemoth': return behemoth();
    case 'drone': return robot('drone');
    case 'sentinel': return robot('sentinel');
    case 'colossus': return robot('colossus');
    case 'tank': return machine(tank(), 1.9, 0);
    case 'juggernaut': return machine(juggernaut(), 3.9, 1.7);
    case 'hero': return side === 'hive' ? rigged('soldier_zombie', 1.55, 3, 'attack', 'idle') : side === 'machine' ? rigged('machine_android', 1.65, 3, 'fire', 'aim') : rigged('player', 1.5, 2.9, 'fire', 'aim');
  }
}
