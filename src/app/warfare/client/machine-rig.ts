/**
 * machine-rig.ts — the bones of a machine moved by code: a two-bone reach for legs and arms, and feet that stay where
 * they were put until the body has gone too far, then step in turn. No scene and no clock of its own, so it is tested alone.
 *
 * The method is the usual one for walking robots and spiders (alternating leg groups, a step aimed ahead of the resting
 * place by how fast the body goes: PhilS94/Unity-Procedural-IK-Wall-Walking-Spider), and the law of cosines for the knee.
 *
 * Everything is worked out in the model's own space (metres, +z ahead, y up), whichever way Blender turned each bone: a
 * bone is told how far to turn from how it was made (`turn`), never its raw angles.
 */
import { Matrix4, type Object3D, Quaternion, Vector3 } from 'three';

interface Joint {
  bone: Object3D;
  parent: Joint | null;
  /** Where it was made: place and turn in the model. */
  at0: Vector3; q0: Quaternion;
  /** Now: place, and the turn away from how it was made. */
  at: Vector3; turn: Quaternion;
  /** Asked for this frame: a turn on top of its parent's (model axes), a shift, or a turn of its own whatever the parent does. */
  own: Quaternion; shift: Vector3; fixed: Quaternion | null;
  /** The part of the file above the first bone, undone. */
  baseQ: Quaternion; baseAt: Vector3;
}

const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), v4 = new Vector3(), q1 = new Quaternion(), m1 = new Matrix4(), m2 = new Matrix4();

export class Rig {
  private readonly order: Joint[] = [];
  private readonly named = new Map<string, Joint>();

  /** `model` as it comes from its file, not yet moved. Bones are found by name, so plain groups will do as well. */
  constructor(model: Object3D, names: (name: string) => boolean) {
    model.updateMatrixWorld(true);
    const undo = new Matrix4().copy(model.matrixWorld).invert();
    const walk = (o: Object3D, parent: Joint | null) => {
      let j = parent;
      if (names(o.name) && !this.named.has(o.name)) {
        const at0 = new Vector3(), q0 = new Quaternion(), s = new Vector3();
        m1.multiplyMatrices(undo, o.matrixWorld).decompose(at0, q0, s);
        const baseQ = new Quaternion(), baseAt = new Vector3();
        if (!parent && o.parent) m1.multiplyMatrices(undo, o.parent.matrixWorld).decompose(baseAt, baseQ, s);
        j = { bone: o, parent, at0, q0, at: at0.clone(), turn: new Quaternion(), own: new Quaternion(), shift: new Vector3(), fixed: null, baseQ, baseAt };
        this.order.push(j);
        this.named.set(o.name, j);
      }
      for (const c of o.children) walk(c, j);
    };
    walk(model, null);
  }

  has(name: string): boolean { return this.named.has(name); }
  /** Where a bone was made. */
  made(name: string): Vector3 | null { return this.named.get(name)?.at0 ?? null; }
  /** Where a bone is now (after `solve`). */
  now(name: string): Vector3 | null { return this.named.get(name)?.at ?? null; }

  /** Forget the last frame's wishes. */
  rest(): void { for (const j of this.order) { j.own.identity(); j.shift.set(0, 0, 0); j.fixed = null; } }
  /** Turn a bone round a model axis, on top of what its parent does. */
  turn(name: string, axis: Vector3, a: number): void { this.named.get(name)?.own.premultiply(q1.setFromAxisAngle(axis, a)); }
  shift(name: string, x: number, y: number, z: number): void { this.named.get(name)?.shift.set(x, y, z); }

  /** Work every bone's place out from its parent's, down the tree, and write it to the model. */
  solve(): void { for (const j of this.order) this.place(j); }

  private place(j: Joint): void {
    const p = j.parent;
    if (p) j.at.copy(j.at0).sub(p.at0).add(j.shift).applyQuaternion(p.turn).add(p.at);
    else j.at.copy(j.at0).add(j.shift);
    if (j.fixed) j.turn.copy(j.fixed);
    else if (p) j.turn.copy(p.turn).multiply(j.own);
    else j.turn.copy(j.own);
    // Back to what the bone itself is told: its place and turn as its parent sees them.
    const pq = p ? q1.copy(p.turn).multiply(p.q0) : q1.copy(j.baseQ);
    pq.invert();
    j.bone.position.copy(j.at).sub(p ? p.at : j.baseAt).applyQuaternion(pq);
    j.bone.quaternion.copy(pq).multiply(j.turn).multiply(j.q0);
  }

  /**
   * Bend a limb (`a` hip or shoulder, `b` knee or elbow, `c` foot or hand) so its end reaches `to` (model space), the middle
   * joint out to the side it was made on. Call after `solve`; `foot` = how the end itself is turned (left out: with the limb).
   */
  reach(a: string, b: string, c: string, to: Vector3, foot?: Quaternion): void {
    const A = this.named.get(a), B = this.named.get(b), C = this.named.get(c);
    if (!A || !B || !C) return;
    const la = v1.copy(B.at0).sub(A.at0).length(), lb = v1.copy(C.at0).sub(B.at0).length();
    // The side the knee is on: made that way, and turned with the body.
    const line0 = v1.copy(C.at0).sub(A.at0).normalize();
    const pole0 = v2.copy(B.at0).sub(A.at0).addScaledVector(line0, -v3.copy(B.at0).sub(A.at0).dot(line0));
    if (pole0.lengthSq() < 1e-6) pole0.set(0, 0, 1).addScaledVector(line0, -line0.z);
    pole0.normalize();
    const pole = v3.copy(pole0).applyQuaternion(A.parent ? A.parent.turn : A.turn);
    const line = v4.copy(to).sub(A.at), d = Math.max(Math.abs(la - lb) + 1e-4, Math.min((la + lb) * 0.999, line.length()));
    line.normalize();
    pole.addScaledVector(line, -pole.dot(line)).normalize();
    const along = (la * la - lb * lb + d * d) / (2 * d), out = Math.sqrt(Math.max(0, la * la - along * along));
    const knee = new Vector3().copy(A.at).addScaledVector(line, along).addScaledVector(pole, out);
    const end = new Vector3().copy(A.at).addScaledVector(line, d);
    A.fixed = turned(v1.copy(B.at0).sub(A.at0), pole0, new Vector3().copy(knee).sub(A.at), pole);
    B.fixed = turned(v1.copy(C.at0).sub(B.at0), pole0, new Vector3().copy(end).sub(knee), pole);
    if (foot) C.fixed = foot;
    this.place(A); this.place(B); this.place(C);
    this.under(C);
  }

  /** Redo whatever hangs from a bone that was just moved. */
  private under(j: Joint): void { for (const k of this.order) if (k.parent === j) { this.place(k); this.under(k); } }
}

/** The turn that takes direction `d0` with side `s0` to direction `d` with side `s`. */
function turned(d0: Vector3, s0: Vector3, d: Vector3, s: Vector3): Quaternion {
  const basis = (m: Matrix4, dir: Vector3, side: Vector3) => {
    const x = dir.clone().normalize(), z = new Vector3().crossVectors(x, side).normalize(), y = new Vector3().crossVectors(z, x);
    return m.makeBasis(x, y, z);
  };
  return new Quaternion().setFromRotationMatrix(basis(m1, d, s).multiply(basis(m2, d0, s0).transpose()));
}

// ── Feet ─────────────────────────────────────────────────────────────────────

export interface Foot {
  /** Resting place under the body, ahead and to the side (tiles), and which feet it moves with. */
  ahead: number; side: number; group: number;
  /** Where it stands or is on its way over (tiles), how high, and the way it points. */
  x: number; z: number; up: number; yaw: number;
  /** The step under way: from, to, and how far along (1 = standing). */
  fx: number; fz: number; tx: number; tz: number; k: number;
}

export interface GaitLook {
  /** How far (tiles) a foot is left behind before it steps, the quickest and slowest step (s), and how high it is lifted. */
  drift: number; quick: number; slow: number; lift: number;
}

/** Feet that stay put: the body moves over them, and one group at a time catches up. */
export class Gait {
  readonly feet: Foot[];
  private still = 0;
  /** The group that went last: one that has just come down ahead of its place is not the one left behind. */
  private last = -1;
  private lost = true;

  constructor(homes: readonly { ahead: number; side: number; group: number }[], private readonly look: GaitLook) {
    this.feet = homes.map(h => ({ ...h, x: 0, z: 0, up: 0, yaw: 0, fx: 0, fz: 0, tx: 0, tz: 0, k: 1 }));
  }

  /** Not drawn for a while: next time they stand under the body at once. */
  forget(): void { this.lost = true; }

  /** The body is at (x, z) facing `yaw` (0 = +x), going (vx, vz) tiles a second. Returns the feet that came down. */
  step(x: number, z: number, yaw: number, vx: number, vz: number, dt: number): Foot[] {
    const c = Math.cos(yaw), s = Math.sin(yaw), look = this.look, speed = Math.hypot(vx, vz), down: Foot[] = [];
    const home = (f: Foot) => ({ x: x + c * f.ahead - s * f.side, z: z + s * f.ahead + c * f.side });
    if (this.lost || this.feet.some(f => { const h = home(f); return Math.hypot(h.x - f.x, h.z - f.z) > look.drift * 5; })) {
      this.lost = false;
      for (const f of this.feet) { const h = home(f); Object.assign(f, { x: h.x, z: h.z, up: 0, yaw, k: 1 }); }
      return down;
    }
    this.still = speed < 0.12 ? this.still + dt : 0;
    // A step may take no longer than the other feet can wait: while one group is in the air the other is left behind.
    const time = Math.max(look.quick, Math.min(look.slow, speed ? (look.drift * 1.5) / speed : look.slow));
    const lead = Math.min(look.drift * 0.85, speed * time * 0.5 + look.drift * Math.min(1, speed / 0.6) * 0.6);
    for (const f of this.feet) {
      if (f.k >= 1) continue;
      f.k = Math.min(1, f.k + dt / time);
      // The spot moves on with the body while the foot is in the air, less and less as it comes down.
      const h = home(f), free = 1 - f.k;
      f.tx += (h.x + (speed ? vx / speed : 0) * lead + vx * time * free - f.tx) * free;
      f.tz += (h.z + (speed ? vz / speed : 0) * lead + vz * time * free - f.tz) * free;
      const e = f.k * f.k * (3 - 2 * f.k);
      f.x = f.fx + (f.tx - f.fx) * e; f.z = f.fz + (f.tz - f.fz) * e;
      f.up = Math.sin(Math.PI * Math.min(1, f.k * 1.06)) * look.lift; // it comes down a little sharper than it went up
      if (f.up < 0) f.up = 0;
      f.yaw += Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw)) * e;
      if (f.k >= 1) { f.up = 0; down.push(f); }
    }
    if (this.feet.some(f => f.k < 1)) return down;
    // Everyone stands: the group left furthest behind goes. Standing still, they tidy themselves up under the body.
    const behind = new Map<number, number>();
    for (const f of this.feet) { const h = home(f), off = Math.hypot(h.x - f.x, h.z - f.z); behind.set(f.group, Math.max(behind.get(f.group) ?? 0, f.group === this.last && speed ? off * 0.6 : off)); }
    const [group, off] = [...behind].reduce((a, b) => (b[1] > a[1] ? b : a));
    if (off < (this.still > 0.2 ? look.drift * 0.3 : look.drift * 0.8)) return down;
    this.last = group;
    for (const f of this.feet) if (f.group === group) { const h = home(f); Object.assign(f, { fx: f.x, fz: f.z, tx: h.x, tz: h.z, k: 0 }); }
    return down;
  }
}
