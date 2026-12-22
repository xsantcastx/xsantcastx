/**
 * guide.ts — first steps: seven short lines that walk a new soldier once round the loop (leave Haven, shoot,
 * search, carry it home, trade), shown in the notice chip with an arrow to the place each one means.
 *
 * Taught by doing, one thing at a time, in the real war (the Left 4 Dead and Zelda way, no tutorial level): a
 * step is done when you have done it, in any order you like, and the guide never blocks anything. Kept on this device; the
 * Locker can skip it or start it again.
 */
import { HAVEN_KEEPERS, MAP_PX, TILE } from '../sim/rules';
import { nearestKind } from './guide-targets';
import type { Soldier, World } from '../sim/world';

export const GUIDE_STEPS = ['move', 'leave', 'kill', 'search', 'home', 'trade', 'done'] as const;
export type GuideStep = (typeof GUIDE_STEPS)[number];

const KEY = 'xw.guide';
/** Walk this far and you know how to walk. */
const MOVED = 3 * TILE;
/** The last line says goodbye and goes. */
const DONE_S = 9;

/** What happened since the last frame that a step may be waiting for. */
export interface GuideNews { killed: boolean; looted: boolean; traded: boolean }

export class Guide {
  private at: number;
  private from: { x: number; y: number } | null = null;
  private doneAt = 0;
  private readonly did = new Set<GuideStep>();

  constructor() {
    let n = 0;
    try { n = Number(localStorage.getItem(KEY) ?? 0); } catch { /* storage blocked: start over each visit */ }
    this.at = Number.isInteger(n) && n >= 0 ? Math.min(n, GUIDE_STEPS.length) : 0;
  }

  /** The step on screen now, or null once the guide is over. */
  get step(): GuideStep | null { return GUIDE_STEPS[this.at] ?? null; }

  /** From the Locker: skip what is left, or start again. */
  set(on: boolean): void {
    this.did.clear();
    this.from = null;
    this.go(on ? 0 : GUIDE_STEPS.length);
  }

  update(w: World, me: Soldier, news: GuideNews): void {
    if (!this.step) return;
    if (news.killed) this.did.add('kill');
    if (news.looted) this.did.add('search');
    if (news.traded) this.did.add('trade');
    if (!me.alive || me.risen) return;
    this.from ??= { x: me.x, y: me.y };
    if (Math.hypot(me.x - this.from.x, me.y - this.from.y) > MOVED) this.did.add('move');
    if (!me.inSafe) this.did.add('leave');
    // Home counts only as a return trip: with something found, back behind the sandbags.
    if (this.step === 'home' && me.inSafe) this.did.add('home');
    if (this.step === 'done') {
      this.doneAt ||= w.time;
      if (w.time - this.doneAt > DONE_S) this.go(this.at + 1);
      return;
    }
    while (this.step && this.did.has(this.step)) this.go(this.at + 1);
  }

  /** Where the arrow points for this step, or null when the line says it all. */
  target(w: World, me: Soldier): { x: number; y: number } | null {
    switch (this.step) {
      case 'leave': return nearestKind(w, me, 'gate');
      case 'kill': return me.inSafe ? nearestKind(w, me, 'gate') : nearestKind(w, me, 'dead');
      case 'search': return me.inSafe ? nearestKind(w, me, 'gate') : nearestKind(w, me, 'loot');
      case 'home': return { x: MAP_PX / 2, y: MAP_PX / 2 };
      case 'trade': return { x: MAP_PX / 2 + HAVEN_KEEPERS[0].dx * TILE, y: MAP_PX / 2 + HAVEN_KEEPERS[0].dy * TILE };
      default: return null;
    }
  }

  private go(n: number): void {
    this.at = n;
    this.doneAt = 0;
    try { localStorage.setItem(KEY, String(n)); } catch { /* this session only */ }
  }
}
