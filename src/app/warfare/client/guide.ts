/**
 * guide.ts — first steps: seven short lines that walk a new soldier once round the loop (leave Haven, shoot,
 * search, carry it home, trade), shown in the notice chip with an arrow to the place each one means.
 *
 * Taught by doing, one thing at a time, in the real war (the Left 4 Dead and Zelda way, no tutorial level): a
 * step is done when you have done it, in any order you like, and the guide never blocks anything. Kept on this device; the
 * Locker can skip it or start it again.
 *
 * Then `Next`: once the loop is known, the rest of the one world: each gate in Haven (sim/places.ts) you have never been
 * through, then the three things nobody finds alone (Lucky's Arena, the Judge's heads, a territory), each where you
 * already are and gone once done or once it has been up long enough. And for friends: as long as somebody you could
 * team up with stands in Haven beside you, how to.
 */
import { GATES, type Trip } from '../sim/places';
import { HAVEN_KEEPERS, type KeeperId, MAP_PX, TILE } from '../sim/rules';
import { TERRITORIES } from '../sim/territory';
import { PAY } from '../sim/trip';
import type { Soldier, World } from '../sim/world';
import { nearestKind } from './guide-targets';
import { placesSeen } from './travel';

export const GUIDE_STEPS = ['move', 'leave', 'kill', 'search', 'home', 'trade', 'done'] as const;
export type GuideStep = (typeof GUIDE_STEPS)[number];

const KEY = 'xw.guide';
/** Walk this far and you know how to walk. */
const MOVED = 3 * TILE;
/** The last line says goodbye and goes. */
const DONE_S = 9;

/** What happened since the last frame that a step may be waiting for. */
export interface GuideNews { killed: boolean; looted: boolean; traded: boolean }

/** A place the arrow leads to, and the words on it (a key that takes `m`, the metres). */
export interface Spot { x: number; y: number; name: string }

const keeper = (id: KeeperId): Spot => {
  const k = HAVEN_KEEPERS.find(q => q.id === id)!;
  return { x: MAP_PX / 2 + k.dx * TILE, y: MAP_PX / 2 + k.dy * TILE, name: `warfare.spot.${id}` };
};

export class Guide {
  private at: number;
  private from: { x: number; y: number } | null = null;
  private doneAt = 0;
  private readonly did = new Set<GuideStep>();
  readonly next = new Next();

  constructor() {
    let n = 0;
    try { n = Number(localStorage.getItem(KEY) ?? 0); } catch { /* storage blocked: start over each visit */ }
    this.at = Number.isInteger(n) && n >= 0 ? Math.min(n, GUIDE_STEPS.length) : 0;
    if (!this.step) this.next.beginGates();
    this.lost(); // a new visit starts in Haven with nothing to carry home
  }

  /** The step on screen now, or null once the guide is over. */
  get step(): GuideStep | null { return GUIDE_STEPS[this.at] ?? null; }

  /** From the Locker: skip what is left, or start again. */
  set(on: boolean): void {
    this.did.clear();
    this.from = null;
    this.next.stop(!on);
    this.go(on ? 0 : GUIDE_STEPS.length);
  }

  update(w: World, me: Soldier, news: GuideNews): void {
    if (!this.step) return;
    if (news.killed) this.did.add('kill');
    if (news.looted) this.did.add('search');
    if (news.traded) this.did.add('trade');
    if (!me.alive || me.risen) { this.lost(); return; }
    this.from ??= { x: me.x, y: me.y };
    if (Math.hypot(me.x - this.from.x, me.y - this.from.y) > MOVED) this.did.add('move');
    if (!me.inSafe) this.did.add('move').add('leave'); // whoever is out here can walk
    // Home counts only as a return trip: with something found in this life (`lost`), back behind the sandbags.
    if (this.step === 'home' && me.inSafe) this.did.add('home');
    if (this.step === 'done') {
      this.doneAt ||= w.time;
      if (w.time - this.doneAt > DONE_S) this.go(this.at + 1);
      return;
    }
    while (this.step && this.did.has(this.step)) this.go(this.at + 1);
  }

  /** What you found is gone with the life that found it: search again before anything is carried home. */
  private lost(): void {
    this.did.delete('search');
    if (this.step === 'home') this.at = GUIDE_STEPS.indexOf('search');
  }

  /** Where the arrow points for this step and what stands there, or null when the line says it all. */
  target(w: World, me: Soldier): Spot | null {
    const to = (kind: 'street' | 'dead' | 'loot'): Spot | null => { const p = nearestKind(w, me, kind); return p && { ...p, name: `warfare.spot.${kind}` }; };
    switch (this.step) {
      case 'leave': return to('street');
      case 'kill': return to(me.inSafe ? 'street' : 'dead');
      case 'search': return to(me.inSafe ? 'street' : 'loot');
      case 'home': return { x: MAP_PX / 2, y: MAP_PX / 2, name: 'warfare.spot.haven' };
      case 'trade': return keeper('mags');
      default: return null;
    }
  }

  private go(n: number): void {
    // Walked to the end, not skipped: on to what else there is.
    if (n === GUIDE_STEPS.length && this.step === 'done') this.next.begin();
    this.at = n;
    this.doneAt = 0;
    try { localStorage.setItem(KEY, String(n)); } catch { /* this session only */ }
  }
}

/** The two lines about a creature (sim/forms.ts), each said once: how to turn, the first time it is ready, and its keys, the first time you are one. */
export type FormHint = 'ready' | 'on';
const FORM_KEY = 'xw.form';
/** Seconds each stays up. */
const FORM_S: Readonly<Record<FormHint, number>> = { ready: 20, on: 10 };

export class FormHints {
  private said: FormHint[] = [];
  private up = 0;
  now: FormHint | null = null;

  constructor() {
    try { const v: unknown = JSON.parse(localStorage.getItem(FORM_KEY) ?? '[]'); if (Array.isArray(v)) this.said = v.filter((k): k is FormHint => k === 'ready' || k === 'on'); } catch { /* unreadable: say them again */ }
  }

  /** `seen`: nothing covers the line right now, so its time runs. */
  update(dt: number, ready: boolean, on: boolean, seen: boolean): void {
    if (on) this.tick('ready'); // you found the key
    const now = on ? 'on' : ready ? 'ready' : null, next = now && !this.said.includes(now) ? now : null;
    if (next !== this.now) { this.now = next; this.up = 0; }
    if (next && seen && (this.up += dt) > FORM_S[next]) this.tick(next);
  }

  again(): void { this.said = []; this.save(); }
  private tick(k: FormHint): void { if (!this.said.includes(k)) { this.said.push(k); this.save(); } }
  private save(): void { try { localStorage.setItem(FORM_KEY, JSON.stringify(this.said)); } catch { /* this session only */ } }
}

/** The gates, best first: the Raid with the free kit costs nothing, your base is quiet, the other two are a fight. */
export const GATE_STEPS = ['raid', 'base', 'siege', 'battle'] as const satisfies readonly Trip[];
const FINDS = ['arena', 'judge', 'claim'] as const;
/** What is left to find after the first steps. All in Haven but the last, which is out in the streets. */
export const NEXT_STEPS = [...GATE_STEPS, ...FINDS] as const;
export type NextStep = (typeof NEXT_STEPS)[number];
const NEXT_KEY = 'xw.next';
/** Seconds a line stays up before it counts as read: nobody has to do any of it. */
const NEXT_S = 75;
/** A gate's line rests after this long and is back on your next visit: only going there ends it for good. */
const GATE_S = 40;
/** And the one about a friend, each visit. */
const TEAM_S = 40;

/** What game.ts knows that says a step is done, and who is here to team up with. */
export interface NextNews { arena: boolean; judge: boolean; claim: boolean; /** A real player beside you in Haven, while you are in no party. */ friend: { id: string; name: string } | null }

const isGate = (k: NextStep): boolean => (GATE_STEPS as readonly NextStep[]).includes(k);

export class Next {
  /** Null: not begun. Skipped: everything in it. */
  private done: Set<NextStep> | null = null;
  /** The gates that need no line on this visit: been through once, or said long enough. */
  private readonly quiet = new Set<NextStep>(placesSeen());
  private up = 0;
  private teamed = 0;
  friend: NextNews['friend'] = null;
  step: NextStep | null = null;

  constructor() {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(NEXT_KEY) ?? 'null');
      if (Array.isArray(v)) this.done = new Set(NEXT_STEPS.filter(k => v.includes(k)));
    } catch { /* unreadable: not begun */ }
  }

  begin(): void { this.done ??= new Set(); this.save(); }

  /** The first steps were over before there were gates: hear about the gates, and nothing else over again. */
  beginGates(): void { if (!this.done) { this.done = new Set(FINDS); this.save(); } }

  /** Starting the first steps again, or `skip`ping all there is. */
  stop(skip = false): void {
    this.step = null;
    this.done = skip ? new Set(NEXT_STEPS) : null;
    if (skip) { this.save(); return; }
    try { localStorage.removeItem(NEXT_KEY); } catch { /* this session only */ }
  }

  update(dt: number, inSafe: boolean, news: NextNews): void {
    this.friend = news.friend && this.teamed < TEAM_S ? news.friend : null;
    if (this.friend) this.teamed += dt;
    if (!this.done) return;
    for (const k of FINDS) if (news[k] && !this.done.has(k)) this.tick(k);
    // Out in the streets, only what is in the streets.
    const step = NEXT_STEPS.find(k => !this.done!.has(k) && !this.quiet.has(k) && (inSafe || k === 'claim')) ?? null;
    if (step !== this.step) { this.step = step; this.up = 0; }
    if (!step || this.friend) return;
    this.up += dt;
    if (isGate(step)) { if (this.up > GATE_S) this.quiet.add(step); }
    else if (this.up > NEXT_S) this.tick(step);
  }

  /** The most a trip pays, for the line about it. */
  get pay(): number { return this.step === 'siege' || this.step === 'battle' ? PAY[this.step].most : 0; }

  target(me: Soldier): Spot | null {
    const gate = GATES.find(g => g.id === this.step);
    if (gate) return { x: gate.x, y: gate.y, name: `warfare.place.${gate.id}` };
    if (this.step === 'arena') return keeper('lucky');
    if (this.step === 'judge') return keeper('judge');
    if (this.step !== 'claim') return null;
    const far = (p: { x: number; y: number }) => Math.hypot(p.x - me.x, p.y - me.y);
    const { x, y, id } = [...TERRITORIES].sort((a, b) => far(a) - far(b))[0];
    return { x, y, name: `warfare.point.${id}` };
  }

  private tick(k: NextStep): void { this.done!.add(k); this.save(); }
  private save(): void { try { localStorage.setItem(NEXT_KEY, JSON.stringify([...this.done!])); } catch { /* this session only */ } }
}
