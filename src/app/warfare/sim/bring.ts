/**
 * bring.ts — what you bring into the Long Night (sim/siege.ts) and the Front (sim/battle.ts): a copy of the gun you built in the war, and
 * the zombie you made. Your browser sends both when you come in (client/bring.ts) and each time you change the zombie.
 *
 * The gun is a copy, given again with every new life there and gone with the round: nothing is taken from the war or
 * carried back. So it asks for no proof that you own it. Pure TypeScript, no DOM.
 */
import { applyBuild, type GunBuild } from './gun-build';
import { WEAPONS } from './rules';
import type { Soldier, World } from './world';
import type { ZombieLook } from './zombie-look';

export type BringOp = { op: 'bring'; gun?: GunBuild; look?: ZombieLook };

/** The copy, in their hands: in a new life, before the place adds its rounds and its torch. */
export function bringGun(w: World, s: Soldier): boolean {
  return !!s.build && !!(w.siege || w.battle) && applyBuild(w, s, WEAPONS[s.build.weapon].slot, s.build);
}

/** `ready` fills up what the place gives with a gun (world.ts). The gun comes at once when you have just come in; after that, a new choice waits for your next life. */
export function bringOp(w: World, s: Soldier, op: BringOp, ready: (w: World, s: Soldier) => void): boolean {
  if (op.look) s.look = op.look;
  if (op.gun && (w.siege || w.battle)) {
    const first = !s.build;
    s.build = op.gun;
    if (first && bringGun(w, s)) ready(w, s);
  }
  return true;
}
