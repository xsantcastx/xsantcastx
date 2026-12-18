/**
 * zombie-figures.ts — placeholder 3D figures for each kind of zombie, behind a factory the scene calls,
 * so the real models (pending the owner's decision) replace these by swapping one function.
 *
 * Design doc: each type reads from its silhouette alone. Walkers shamble with arms out (the scene's
 * own figure), Runners are thin, tall and pitched forward, Bloaters are wide and covered in yellow
 * pustules, and a soldier who rose keeps his helmet and uniform under the rot. All have red eyes
 * that glow brighter at night.
 *
 * A figure is a Group, not yet added to the scene, with parts named legL / legR (walk swing) and
 * armL / armR (reach), which the scene animates. Return null to let the scene draw its own.
 */
import { BoxGeometry, CapsuleGeometry, CircleGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, type BufferGeometry, type Material } from 'three';
import type { UndeadKind } from '../sim/zombies';

export type ZombieFigureFactory = (kind: UndeadKind) => Group | null;

let geos: Record<string, BufferGeometry> | null = null;
let mats: Record<string, MeshStandardMaterial> | null = null;
let shadowMat: Material | null = null;

function kit() {
  geos ??= {
    torso: new CapsuleGeometry(0.2, 0.32, 4, 10),
    belly: new SphereGeometry(0.4, 16, 12),
    head: new SphereGeometry(0.15, 14, 10),
    helmet: new SphereGeometry(0.17, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    leg: new BoxGeometry(0.12, 0.45, 0.14),
    arm: new BoxGeometry(0.34, 0.1, 0.1),
    pustule: new SphereGeometry(0.07, 8, 6),
    eye: new BoxGeometry(0.05, 0.05, 0.05),
    shadow: new CircleGeometry(0.32, 16),
  };
  mats ??= {
    pale: new MeshStandardMaterial({ color: 0x8f948c, roughness: 0.9 }),
    tatters: new MeshStandardMaterial({ color: 0x2a2628, roughness: 1 }),
    bloat: new MeshStandardMaterial({ color: 0x7b7444, roughness: 0.7 }),
    pustule: new MeshStandardMaterial({ color: 0xc9a92c, emissive: 0x6a5208, emissiveIntensity: 0.6, roughness: 0.4 }),
    rot: new MeshStandardMaterial({ color: 0x5a7446, roughness: 0.95 }),
    uniform: new MeshStandardMaterial({ color: 0x3a4436, roughness: 0.95 }),
    helmet: new MeshStandardMaterial({ color: 0x3c4038, roughness: 0.7, metalness: 0.15 }),
    eyes: new MeshStandardMaterial({ color: 0x000000, emissive: 0xff2a14, emissiveIntensity: 2.4 }),
  };
  shadowMat ??= new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false });
  return { g: geos, m: mats };
}

/** Eyes glow brighter as the light goes: `night` 0 (day) to 1 (full night). */
export function setZombieEyeGlow(night: number): void {
  kit().m['eyes'].emissiveIntensity = 1.2 + 2.6 * night;
}

function part(geo: BufferGeometry, mat: Material, x: number, y: number, z: number, name = ''): Mesh {
  const p = new Mesh(geo, mat);
  p.position.set(x, y, z);
  p.name = name;
  p.castShadow = true;
  return p;
}

function base(): Group {
  const { g } = kit();
  const fig = new Group();
  const shadow = new Mesh(g['shadow'], shadowMat!);
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.01;
  fig.add(shadow);
  return fig;
}

/** Thin, tall, pitched forward, arms swept back: built to sprint. */
function runner(): Group {
  const { g, m } = kit();
  const fig = base();
  const torso = part(g['torso'], m['tatters'], 0.14, 0.78, 0); torso.rotation.z = -0.75; torso.scale.set(0.7, 1.05, 0.7);
  const head = part(g['head'], m['pale'], 0.42, 1.02, 0); head.scale.setScalar(0.9);
  const legL = part(g['leg'], m['tatters'], 0, 0.27, -0.07, 'legL'); legL.scale.set(0.8, 1.2, 0.8);
  const legR = part(g['leg'], m['tatters'], 0, 0.27, 0.07, 'legR'); legR.scale.set(0.8, 1.2, 0.8);
  const armL = part(g['arm'], m['pale'], 0.38, 0.8, -0.16, 'armL'); armL.rotation.y = 0.5; armL.scale.set(1, 0.7, 0.7);
  const armR = part(g['arm'], m['pale'], 0.38, 0.8, 0.16, 'armR'); armR.rotation.y = -0.5; armR.scale.set(1, 0.7, 0.7);
  fig.add(torso, head, legL, legR, armL, armR, part(g['eye'], m['eyes'], 0.55, 1.04, -0.045), part(g['eye'], m['eyes'], 0.55, 1.04, 0.045));
  return fig;
}

/** Wide, low and swollen, studded with yellow pustules: shoot it from range. */
function bloater(): Group {
  const { g, m } = kit();
  const fig = base();
  fig.scale.setScalar(1.15);
  const belly = part(g['belly'], m['bloat'], 0.04, 0.68, 0); belly.scale.set(1, 0.95, 1.15);
  const head = part(g['head'], m['bloat'], 0.22, 1.12, 0); head.scale.setScalar(0.85);
  const legL = part(g['leg'], m['tatters'], 0, 0.2, -0.17, 'legL'); legL.scale.set(1.3, 0.85, 1.3);
  const legR = part(g['leg'], m['tatters'], 0, 0.2, 0.17, 'legR'); legR.scale.set(1.3, 0.85, 1.3);
  const armL = part(g['arm'], m['bloat'], 0.38, 0.78, -0.42, 'armL'); armL.scale.set(0.9, 1.3, 1.3);
  const armR = part(g['arm'], m['bloat'], 0.38, 0.78, 0.42, 'armR'); armR.scale.set(0.9, 1.3, 1.3);
  fig.add(belly, head, legL, legR, armL, armR, part(g['eye'], m['eyes'], 0.34, 1.15, -0.04), part(g['eye'], m['eyes'], 0.34, 1.15, 0.04));
  // Pustules scattered over the belly (fixed spots so every Bloater reads the same).
  for (let i = 0; i < 11; i++) {
    const a = i * 2.39996, h = 0.42 + ((i * 37) % 10) / 22;
    const p = part(g['pustule'], m['pustule'], 0.04 + Math.cos(a) * 0.4, h, Math.sin(a) * 0.46);
    p.scale.setScalar(0.7 + ((i * 13) % 5) * 0.15);
    fig.add(p);
  }
  return fig;
}

/** A soldier who rose: helmet and uniform still on, rotted skin, arms out like a Walker. */
function risen(): Group {
  const { g, m } = kit();
  const fig = base();
  const torso = part(g['torso'], m['uniform'], 0.08, 0.7, 0); torso.rotation.z = -0.4;
  const head = part(g['head'], m['rot'], 0.28, 1.04, 0);
  const helmet = part(g['helmet'], m['helmet'], 0.27, 1.07, 0); helmet.rotation.z = -0.35;
  const legL = part(g['leg'], m['uniform'], 0, 0.23, -0.09, 'legL');
  const legR = part(g['leg'], m['uniform'], 0, 0.23, 0.09, 'legR');
  const armL = part(g['arm'], m['rot'], 0.38, 0.88, -0.15, 'armL');
  const armR = part(g['arm'], m['rot'], 0.38, 0.88, 0.15, 'armR');
  fig.add(torso, head, helmet, legL, legR, armL, armR, part(g['eye'], m['eyes'], 0.42, 1.06, -0.05), part(g['eye'], m['eyes'], 0.42, 1.06, 0.05));
  return fig;
}

/** The placeholder set. Walkers return null: the scene keeps its own Walker figure. */
export const placeholderZombieFigure: ZombieFigureFactory = kind =>
  kind === 'runner' ? runner() : kind === 'bloater' ? bloater() : kind === 'risen' ? risen() : null;
