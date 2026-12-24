/**
 * form-bots.ts: the few soldiers of the bots who turn into a creature (sim/forms.ts), and how everybody else among them fights one.
 *
 * Meant to be a story to tell, not a wall to run into: only far out, only some, and never faster than the Heat they stand in
 * allows (sim/bots.ts BOT_SKILL): the same time to react, the same rests, the same number of them at one player at a time.
 * Pure TypeScript, only types from world.ts.
 */
import { FORM_IDS, FORMS, type BeastOn, type FormId } from './forms';
import { heatAt, TILE } from './rules';
import type { Soldier, World } from './world';

/** The gentlest Heat a bot turns in: by then a player has met creatures on the skill tree, and most have one of their own. */
export const BEAST_HEAT = 4;
/** One life in this many of the bots who live out there. */
export const BEAST_SHARE = 6;
/** They turn when their enemy is this near (px), or below this much health with somebody on them. */
const NEAR = 7 * TILE, LOW = 55;
/** Room a soldier keeps from a creature that bites: a leap is 6 tiles, so there is one step to spare. */
const ROOM = 7 * TILE;

/** A new life far out: now and then with a creature inside. */
export function dealBeast(w: World, s: Soldier, home: number): void {
  s.beast = home >= BEAST_HEAT && w.rand() * BEAST_SHARE < 1 ? { charge: 1, is: FORM_IDS[Math.floor(w.rand() * FORM_IDS.length)] } : undefined;
}

export const farOut = (s: { x: number; y: number }): boolean => heatAt(s.x, s.y) >= BEAST_HEAT;
/** Spits and shoots; all the others have to get there. */
export const shoots = (id: FormId): boolean => FORMS[id].hit.spread !== undefined;
/** Is now the time to turn? Only on somebody in sight, once they have had time to react, and both of them far out. */
export function wantsBeast(w: World, s: Soldier, foe: { x: number; y: number; seen: boolean; dead: boolean }, readyAt: number): boolean {
  if (!s.beast?.is || s.beast.on || s.beast.charge < 1 || !foe.seen || foe.dead || w.time < readyAt || !farOut(s) || !farOut(foe)) return false;
  return Math.hypot(foe.x - s.x, foe.y - s.y) < NEAR || s.hp < LOW;
}
/** The key goes down when there is nothing left to bite, or the chase has led to where beginners are. */
export const doneBeast = (w: World, s: Soldier, foe: { x: number; y: number; seenAt: number } | null): boolean => !farOut(s) || !foe || !farOut(foe) || w.time - foe.seenAt > 4;

/** How far off it wants to be, and whether its big move is worth it from here. */
export function beastPlan(on: BeastOn, d: number): { stay: number; big: boolean } {
  const { hit, move } = FORMS[on.id];
  switch (on.id) {
    case 'spider': return { stay: hit.reach * 0.65, big: d < move.reach };
    case 'machine': return { stay: hit.reach * 0.6, big: d < move.reach && d > move.radius };
    case 'brute': return { stay: 0, big: d < move.radius * 0.8 };
    case 'ghoul': return { stay: 0, big: d < move.reach };
    // A leap to close the distance, not at arm's length.
    default: return { stay: 0, big: d < move.reach && d > 2.5 * TILE };
  }
}
/** Somebody who has to be kept off: any creature that bites, this near. */
export const tooNear = (o: Soldier | undefined, d: number): boolean => !!o?.beast?.on && !shoots(o.beast.on.id) && d < ROOM;
