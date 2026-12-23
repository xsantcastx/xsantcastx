/**
 * watch.ts: plays the war screen's pictures (sim/warscreen.ts), the same alone and online. They come four times a second
 * and a minute old; this keeps the last few, draws the steps between them, and hands the scene a small world of its own
 * holding only what was in the picture.
 */
import type { RecapView } from '../sim/recap';
import { idleInput, type Soldier, type World, type Zombie } from '../sim/world';
import { type CamMsg, type CamPicture, DOING, SCREEN, stanceOf, type Subject, type SubjectKind, type TapeEvent } from '../sim/warscreen';

/** Played this much later still (s), so the next picture is always in when it is needed. */
const LAG_S = 0.6;
/** Kill lines on the screen, and how long each stays (s). */
const LINES = 3, LINE_S = 6;

/** What the war screen's page says (watch.component.ts). */
export interface WatchView {
  /** Seconds until there is a minute of tape; 0 = playing. */
  wait: number;
  on: { kind: SubjectKind; name: string; pay: number; hp: number | null } | null;
  /** How many there are to switch between. */
  of: number;
  /** Something is on, but too near your own party. */
  yours: boolean;
  lines: { by: string; who: string; how: string }[];
  recap: RecapView | null;
}

/** One frame of it: the world as it was, who the camera is on, whether it just jumped, and what happened since the last. */
export interface Shown { world: World; lead: Soldier; on: Subject; cut: boolean; events: TapeEvent[] }

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const turn = (a: number, b: number, k: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

export class WarTape {
  recap: RecapView | null = null;
  private wait: number = SCREEN.delay;
  private pics: CamPicture[] = [];
  private playedTo = -Infinity;
  private was: string | null = null;
  private now: CamPicture | null = null;
  private lines: { t: number; by: string; who: string; how: string }[] = [];
  /** Where everybody was last seen, so whoever goes down falls there. */
  private readonly last = new Map<string, { x: number; y: number; aim: number }>();

  take(m: CamMsg): void {
    this.wait = m.wait;
    if (m.pics.length && this.pics.length && m.pics[0].t < this.pics[this.pics.length - 1].t) this.pics = []; // the clock was moved
    this.pics.push(...m.pics);
  }

  /** The picture for this moment, or null when there is nothing on. */
  play(live: World, me: Soldier): Shown | null {
    const t = live.time - SCREEN.delay - LAG_S;
    let i = this.pics.length - 1;
    while (i > 0 && this.pics[i].t > t) i--;
    this.pics.splice(0, Math.max(0, i));
    const a = this.pics[0], b = this.pics[1];
    this.lines = this.lines.filter(l => t - l.t < LINE_S && l.t <= t);
    this.now = a && a.t <= t && t - a.t < 2 ? a : null;
    if (!this.now?.on) { this.was = null; return null; }
    const events = a.t > this.playedTo ? a.e : [];
    this.playedTo = a.t;
    for (const e of events) if (e[0] === 'kill') this.lines = [...this.lines, { t, by: e[3], who: e[4], how: e[5] }].slice(-LINES);

    const on = this.now.on, same = b?.on?.id === on.id, k = same ? Math.max(0, Math.min(1, (t - a.t) / Math.max(0.01, b.t - a.t))) : 0;
    const next = new Map(same ? b.s.map(s => [s[0], s]) : []), nextDead = new Map(same ? b.z.map(z => [z[0], z]) : []);
    // Everybody else is out of the picture: kept, so their figures need not be built again, but not drawn.
    const soldiers = new Map<string, Soldier>();
    for (const s of live.soldiers.values()) soldiers.set(s.id, { ...s, ...this.last.get(s.id), alive: false, input: idleInput() });
    for (const s of a.s) {
      const body = live.soldiers.get(s[0]), n = next.get(s[0]) ?? s, does = s[7];
      if (!body) continue;
      const at = { x: mix(s[1], n[1], k), y: mix(s[2], n[2], k), aim: turn(s[3], n[3], k) };
      this.last.set(s[0], at);
      soldiers.set(s[0], {
        ...body, ...at, hp: s[4], active: s[5], stance: stanceOf(s[6]), alive: true, inSafe: !!(does & DOING.safe), infection: null, shieldUntil: 0,
        risen: does & DOING.risen ? { until: Infinity, kills: 0, ...body.risen } as Soldier['risen'] : null,
        reloadUntil: does & DOING.reloads ? Infinity : 0, input: { ...idleInput(), mx: does & DOING.walks ? 1 : 0, aim: at.aim },
      });
    }
    const zombies = a.z.map((z): Zombie => {
      const n = nextDead.get(z[0]) ?? z;
      return { id: z[0], x: mix(z[1], n[1], k), y: mix(z[2], n[2], k), kind: z[3], hp: z[4], maxHp: 1, heat: 3, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 };
    });
    const king = on.id.startsWith('z:') ? zombies.find(z => `z:${z.id}` === on.id) : undefined;
    const at = king ?? soldiers.get(on.id) ?? on;
    const lead = soldiers.get(on.id) ?? { ...me, risen: null, alive: true, inSafe: true };
    const world: World = {
      ...live, time: t, soldiers, zombies, loot: { ...live.loot, piles: [] }, weather: { ...live.weather, tracks: [] },
      supply: { ...live.supply, mark: on.kind === 'supply' ? { id: on.id, until: Infinity, hunters: [] } : null },
    };
    const cut = this.was !== on.id;
    this.was = on.id;
    return { world, lead: { ...lead, x: at.x, y: at.y, aim: lead.aim }, on, cut, events };
  }

  view(): WatchView {
    const p = this.now, on = p?.on, id = on?.id;
    return {
      wait: this.now ? 0 : this.wait, of: p?.of ?? 0, yours: !!p?.yours,
      on: on ? { kind: on.kind, name: on.name, pay: on.pay, hp: p.s.find(s => s[0] === id)?.[4] ?? null } : null,
      lines: this.lines.map(({ by, who, how }) => ({ by, who, how })), recap: this.recap,
    };
  }
}
