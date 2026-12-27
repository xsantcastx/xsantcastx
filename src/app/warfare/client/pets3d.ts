/**
 * pets3d.ts — the pets on screen (sim/pets.ts): a stray that shuffles after you, a crow that flies when you walk and
 * lands when you stop, a drone that hovers. Each screen walks them by itself; the war knows nothing of where they are.
 *
 * A pet keeps to its owner's own footsteps, a little way back. So it never cuts through a wall, never needs a path
 * found, and never trembles from chasing a point that moves with every small step (the usual follower's fault).
 * It is drawn only while its owner is, so it gives nobody away, and it cheers when its owner kills.
 */
import { Group, Mesh, MeshStandardMaterial, type Object3D, SphereGeometry, TorusGeometry } from 'three';
import { circleFree, type WarMap } from '../sim/map';
import type { PetId } from '../sim/pets';
import { TILE } from '../sim/rules';
import type { Soldier } from '../sim/world';
import { animateUndeadModel, modelRig, type WarModels } from './models';

/** Tiles behind its owner along their footsteps, and how far apart the footsteps are kept. */
const BEHIND = 0.85, STEP = 0.2;
/** Further than this in one frame is not walking (a respawn, a door online): the pet starts anew beside them. */
const JUMP = 3;
/** The stray against a grown Walker: knee-high, so nobody takes it for one of them. */
const STRAY_SIZE = 0.52;
const CHEER_S = 1.1;

/** What of an owner a pet goes by, and where they are: the war, or your base, which has no map of walls. */
export type Owner = Pick<Soldier, 'id' | 'x' | 'y' | 'aim' | 'alive' | 'risen' | 'pets'>;
export interface Land { soldiers: ReadonlyMap<string, Owner>; map: WarMap | null }

interface Pet {
  id: PetId;
  fig: Group;
  /** Parts that move by themselves. */
  wings: Object3D[];
  rotors: Object3D[];
  body: Object3D;
  /** The owner's footsteps in tiles, each with its distance along the way, and how far along the pet is. */
  steps: { x: number; y: number; at: number }[];
  along: number;
  speed: number;
  yaw: number;
  /** Height off the ground, and 0 (wings folded) to 1 (flying). */
  up: number;
  air: number;
  cheer: number;
  /** Seconds since it was last off beat with the others. */
  t: number;
}

const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

export class PetArt {
  private readonly pets = new Map<string, Pet>();
  private readonly loading = new Set<string>();

  constructor(private readonly scene: Object3D) {}

  /** Their owner killed something. */
  cheer(owner: string): void {
    const p = this.pets.get(owner);
    if (p) p.cheer = CHEER_S;
  }

  /** `drawn(id)`: is this soldier on the screen now? */
  update(world: Land, models: WarModels | null, dt: number, drawn: (id: string) => boolean): void {
    if (!models) return;
    for (const [owner, p] of this.pets) {
      const s = world.soldiers.get(owner);
      if (s?.alive && !s.risen && s.pets?.on === p.id) continue;
      this.scene.remove(p.fig);
      this.pets.delete(owner);
    }
    for (const s of world.soldiers.values()) {
      const id = s.pets?.on;
      if (!id || !s.alive || s.risen) continue;
      const p = this.pets.get(s.id);
      if (!p) { if (drawn(s.id)) void this.fetch(world, models, s, id); continue; }
      this.follow(world.map, p, s, dt);
      p.fig.visible = drawn(s.id);
      if (p.fig.visible) this.move(p, dt);
    }
  }

  private async fetch(world: Land, models: WarModels, s: Owner, id: PetId): Promise<void> {
    if (this.loading.has(s.id)) return;
    this.loading.add(s.id);
    const made = await build(models, id);
    this.loading.delete(s.id);
    if (!made || s.pets?.on !== id || !s.alive || this.pets.has(s.id)) return;
    const p: Pet = { id, ...made, steps: [], along: 0, speed: 0, yaw: -s.aim, up: 0, air: 0, cheer: 0, t: Math.random() * 9 };
    beside(world.map, p, s);
    this.pets.set(s.id, p);
    this.scene.add(p.fig);
  }

  /** Lay down the owner's footsteps and go along them. */
  private follow(map: WarMap | null, p: Pet, s: Owner, dt: number): void {
    const x = s.x / TILE, y = s.y / TILE, last = p.steps[p.steps.length - 1], far = Math.hypot(x - last.x, y - last.y);
    if (far > JUMP) beside(map, p, s);
    else if (far > STEP) p.steps.push({ x, y, at: last.at + far });
    const want = Math.max(p.along, p.steps[p.steps.length - 1].at - BEHIND);
    const next = ease(p.along, want, 9, dt);
    p.speed = dt > 0 ? ease(p.speed, (next - p.along) / dt, 10, dt) : 0;
    p.along = next;
    while (p.steps.length > 2 && p.steps[1].at <= p.along) p.steps.shift();
    const [a, b] = p.steps, k = b ? Math.min(1, (p.along - a.at) / Math.max(1e-6, b.at - a.at)) : 0;
    p.fig.position.x = b ? a.x + (b.x - a.x) * k : a.x;
    p.fig.position.z = b ? a.y + (b.y - a.y) * k : a.y;
    // Along the way while it moves; back at its owner while it waits.
    const to = p.speed > 0.25 && b ? Math.atan2(b.y - a.y, b.x - a.x) : Math.atan2(y - p.fig.position.z, x - p.fig.position.x);
    p.yaw += Math.atan2(Math.sin(-to - p.yaw), Math.cos(-to - p.yaw)) * (1 - Math.exp(-7 * dt));
  }

  private move(p: Pet, dt: number): void {
    p.t += dt;
    const glad = p.cheer > 0, k = glad ? 1 - p.cheer / CHEER_S : 0, arc = Math.sin(Math.PI * k), starts = p.cheer === CHEER_S;
    p.cheer = Math.max(0, p.cheer - dt);
    p.fig.rotation.y = p.yaw;
    const going = p.speed > 0.35;
    if (p.id === 'stray') {
      // Short legs: the same walk, quicker.
      animateUndeadModel(p.body as Group, going, p.speed > 2.2, starts, dt * (going ? 1 + p.speed * 0.35 : 1));
      p.fig.position.y = arc * 0.16;
      return;
    }
    if (p.id === 'crow') {
      p.air = ease(p.air, going || glad ? 1 : 0, going || glad ? 7 : 3.5, dt);
      p.up = ease(p.up, going ? 1.25 : 0, going ? 3 : 2.4, dt);
      p.fig.position.y = p.up + arc * 0.7 + p.air * Math.sin(p.t * 2.3) * 0.05;
      if (glad) p.fig.rotation.y += k * Math.PI * 2;
      const beat = Math.sin(p.t * (glad ? 24 : 15)) * 0.75 + 0.15, fold = 1 - p.air;
      // Standing, now and then it dips to look at something on the ground.
      const peck = fold * Math.max(0, Math.sin(p.t * 1.7) - 0.8) * 2.6;
      p.body.rotation.z = -peck + p.air * 0.28;
      p.wings.forEach((w, i) => {
        const side = i ? -1 : 1;
        // Folded, the span is drawn in against the body and hangs down the flank.
        w.scale.set(1, 1, side * (1 - fold * 0.72));
        w.rotation.x = side * (-beat * p.air + fold * 1.05);
      });
      return;
    }
    p.up = ease(p.up, 1.05, 2.5, dt);
    p.air = ease(p.air, Math.min(1, p.speed / 4), 6, dt);
    p.fig.position.y = p.up + Math.sin(p.t * 1.9) * 0.05 + arc * 0.35;
    p.body.rotation.z = -p.air * 0.32; // nose down when it hurries
    p.body.rotation.x = Math.sin(p.t * 1.3) * 0.05 + (glad ? k * Math.PI * 2 : 0); // a barrel roll for a kill
    p.rotors.forEach((r, i) => { r.rotation.y += (i % 2 ? -1 : 1) * dt * 38; });
  }
}

/** Put it down next to its owner, on the first side with room. */
function beside(map: WarMap | null, p: Pet, s: Owner): void {
  let x = s.x, y = s.y;
  for (let i = 0; i < 8; i++) {
    const a = s.aim + Math.PI * (0.75 + i / 4), tx = s.x + Math.cos(a) * TILE, ty = s.y + Math.sin(a) * TILE;
    if (!map || circleFree(map, tx, ty, TILE * 0.2)) { x = tx; y = ty; break; }
  }
  const gap = Math.hypot(s.x - x, s.y - y) / TILE;
  p.steps = [{ x: x / TILE, y: y / TILE, at: 0 }, { x: s.x / TILE, y: s.y / TILE, at: Math.max(gap, 1e-3) }];
  p.along = 0;
  p.speed = 0;
}

async function build(models: WarModels, id: PetId): Promise<Pick<Pet, 'fig' | 'body' | 'wings' | 'rotors'> | null> {
  const fig = new Group(), body = new Group(), wings: Object3D[] = [], rotors: Object3D[] = [];
  if (id === 'stray') {
    const small = models.undead('walker');
    if (!small) return null;
    small.scale.setScalar(STRAY_SIZE);
    // A red collar with a brass tag: somebody's, not one of theirs.
    const neck = modelRig(small)?.bones.get('neck');
    if (neck) {
      const collar = new Mesh(new TorusGeometry(0.085, 0.024, 6, 14), new MeshStandardMaterial({ color: 0xc2281c, emissive: 0x7a120a, emissiveIntensity: 0.8, roughness: 0.6 }));
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.03;
      const tag = new Mesh(new TorusGeometry(0.012, 0.012, 5, 8), new MeshStandardMaterial({ color: 0xe0a840, emissive: 0x6a4a10, metalness: 0.6, roughness: 0.35 }));
      tag.position.set(0, 0.0, 0.1);
      neck.add(collar, tag);
    }
    fig.add(small);
    return { fig, body: small, wings, rotors };
  }
  const main = await models.prop(`loot/pet_${id}`);
  if (!main) return null;
  body.add(main);
  if (id === 'crow') {
    for (const side of [1, -1]) {
      const w = await models.prop('loot/pet_crow_wing');
      if (!w) return null;
      w.position.set(0.05, 0.215, side * 0.055); // the Forge's shoulder
      w.scale.z = side;
      body.add(w);
      wings.push(w);
    }
    body.scale.setScalar(1.6);
  } else body.scale.setScalar(1.3);
  if (id === 'drone') for (const x of [0.17, -0.17]) for (const z of [0.17, -0.17]) {
    const r = await models.prop('loot/pet_drone_rotor');
    if (!r) return null;
    r.position.set(x, 0.15, z);
    body.add(r);
    rotors.push(r);
  }
  if (id === 'drone') {
    // Its running light: olive on ash cannot be seen, a small green glow can.
    const lamp = new Mesh(new SphereGeometry(0.028, 8, 6), new MeshStandardMaterial({ color: 0x9dffc0, emissive: 0x3dff8a, emissiveIntensity: 3 }));
    lamp.position.set(-0.06, 0.2, 0);
    body.add(lamp);
  }
  fig.add(body);
  return { fig, body, wings, rotors };
}
