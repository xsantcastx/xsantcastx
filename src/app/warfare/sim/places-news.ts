/**
 * places-news.ts: what Haven knows of the places beyond its gates (sim/places.ts): the line under a gate's prompt, and
 * now and then a notice.
 *
 * Online the server counts the players of its own rooms ('places', game-server/src/places.ts): numbers only, never who.
 * Offline there is only what this device knows for a fact, and bots are never called players.
 * Pure TypeScript, no DOM: `placeNow` runs on the server, the rest in the browser.
 */
import { BALANCE, BUILDINGS } from '../frontier/sim/kit';
import { BATTLE, SIDES, sideIn } from './battle';
import type { Side } from './battle-map';
import type { Trip } from './places';
import { SIEGE } from './siege';
import type { World } from './world';
import { clockAt, DAY_CYCLE_S, NIGHT_S } from './zombies';

// ── From the server ('places') ─────────────────────────────────────────────

/** 0 = getting ready, 1 = under way, 2 = the result is up. */
type Phase = 0 | 1 | 2;
/** A place with nobody in it is left out. `until` is on the reader's own world clock. */
export interface PlacesMsg {
  raid?: [players: number];
  siege?: [players: number, phase: Phase, until: number, round: number, wave: number];
  /** At the end the players on each side, in the order of SIDES. */
  battle?: [players: number, phase: Phase, until: number, round: number, humans: number, hive: number, robots: number];
}
const WIDTH = { raid: 1, siege: 5, battle: 7 } as const;
type Far = keyof typeof WIDTH;
const FAR = Object.keys(WIDTH) as Far[];

const PHASE: Readonly<Record<string, Phase>> = { ready: 0, night: 1, fight: 1, over: 2 };

/** One room as Haven may know it. `players`: everybody in rooms of this kind; `ids`: who of them is in this one; `at`: the time where the reader is. */
export function placeNow(w: World, players: number, ids: readonly string[], at: number): PlacesMsg {
  const { siege: g, battle: b } = w, end = (until: number) => Math.round(at + Math.max(0, until - w.time));
  if (g) return { siege: [players, PHASE[g.phase], end(g.until), g.round, g.wave] };
  if (b) { const on = (side: Side) => ids.filter(id => sideIn(w, id) === side).length; return { battle: [players, PHASE[b.phase], end(b.until), b.round, on('humans'), on('hive'), on('robots')] }; }
  return w.raid ? { raid: [players] } : {};
}

/** Nothing worth a message: the same but for a clock that is less than this off (s). */
const DRIFT_S = 3;
export function samePlaces(a: PlacesMsg, b: PlacesMsg): boolean {
  return FAR.every(k => {
    const p = a[k] as number[] | undefined, q = b[k] as number[] | undefined;
    return p === q || !!p && !!q && p.every((v, i) => (i === 2 ? Math.abs(v - q[i]) < DRIFT_S : v === q[i]));
  });
}

/** As it came over the wire: anything that is not what we know is left out. */
export function cleanPlaces(raw: unknown): PlacesMsg {
  const out: Record<string, number[]> = {}, r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  for (const k of FAR) {
    const v = r[k];
    if (!Array.isArray(v) || v.length < WIDTH[k]) continue;
    const row = v.slice(0, WIDTH[k]);
    if (row.every(n => Number.isFinite(n) && n >= 0) && row[0] >= 1 && (k === 'raid' || row[1] <= 2)) out[k] = row.map((n, i) => (i === 2 ? n : Math.floor(n)));
  }
  return out as PlacesMsg;
}

// ── From this device ───────────────────────────────────────────────────────

/** The best this device has seen its soldier do: the longest night (s), battles won, the most Scrap out of one raid. */
export interface Best { night: number; won: number; haul: number }
export const cleanBest = (raw: unknown): Best => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return { night: n(r['night']), won: n(r['won']), haul: n(r['haul']) };
};

export type BaseNews = { is: 'new' | 'cards' | 'due' | 'quiet' } | { is: 'soon'; s: number } | { is: 'mined'; n: number };
/** Your base from its save (frontier/sim/frontier.ts `save`), `now` in ms: what `away` and `step` there will do when you walk in. */
export function baseNews(raw: unknown, now: number): BaseNews {
  interface Saved { at: number; w: { time: number; wins: number; nextRaidAt: number; draft: unknown; bases: { id: string }[]; raids: { on: string }[]; buildings: { owner: string; kind: keyof typeof BUILDINGS; level: number }[] } }
  const d = raw as Saved | null, w = d?.w;
  if (!w || !Array.isArray(w.bases) || !w.bases.some(b => b?.id === 'me')) return { is: 'new' };
  const gone = Math.max(0, (now - d.at) / 1000), left = w.nextRaidAt - w.time - gone, back = gone < 300;
  if (w.wins > 0 && gone >= 3600 || back && w.raids?.some(r => r.on === 'me')) return { is: 'due' };
  if (w.draft) return { is: 'cards' };
  if (back) return !(w.wins > 0) || !Number.isFinite(left) ? { is: 'quiet' } : left <= BALANCE.raidWarning ? { is: 'due' } : { is: 'soon', s: left };
  const mines = (w.buildings ?? []).filter(b => b.owner === 'me' && BUILDINGS[b.kind]?.job === 'mine');
  const n = Math.round(mines.reduce((q, b) => q + 1 + (b.level - 1) * BALANCE.perLevel, 0) * BALANCE.awayPerHour * Math.min(BALANCE.awayHours, gone / 3600));
  return n > 0 ? { is: 'mined', n } : { is: 'quiet' };
}

// ── The line at a gate ─────────────────────────────────────────────────────

/** Words to look up (warfare-news.i18n.ts); `s` is a number of seconds to write as a clock. */
export interface Say { key: string; n?: number; s?: number; r?: number }
const K = 'warfare.news.';

/** Parts of one line. `far`: what the server said, empty offline. */
export function gateNews(to: Trip, far: PlacesMsg, now: number, best: Best, base: () => BaseNews): Say[] {
  if (to === 'base') {
    const b = base();
    return [{ key: `${K}base.${b.is}`, ...(b.is === 'mined' ? { n: b.n } : b.is === 'soon' ? { s: b.s } : {}) }];
  }
  const row = far[to];
  if (row) {
    const who: Say = { key: K + (row[0] === 1 ? 'player' : 'players'), n: row[0] };
    if (to === 'raid' || row.length === 1) return [who];
    const [, phase, until, r] = row, s = Math.max(0, until - now), wave = to === 'siege' ? row[4] : 0;
    if (phase === 2) return [who, { key: `${K}${to}.next`, s: s + (to === 'siege' ? SIEGE.readyS : BATTLE.readyS) }];
    if (phase === 0) return [who, { key: `${K}${to}.ready`, s, r }];
    return s > 0 ? [who, { key: `${K}${to}.${wave ? 'wave' : 'on'}`, s, n: wave }] : [who];
  }
  if (to === 'siege' && best.night) return [best.night >= NIGHT_HELD ? { key: `${K}best.dawn` } : { key: `${K}best.siege`, s: best.night }];
  if (to === 'battle' && best.won) return [{ key: K + (best.won === 1 ? 'best.battle1' : 'best.battle'), n: best.won }];
  if (to === 'raid' && best.haul) return [{ key: `${K}best.raid`, n: best.haul }];
  return [{ key: `warfare.place.${to}.does` }];
}
/** A night lived to the end, give or take a step. */
const NIGHT_HELD = NIGHT_S - 2;

// ── The notice, now and then ───────────────────────────────────────────────

export const NOTICE = {
  /** Seconds between two, after you arrive before the first, and one stays up. */
  gap: 300, first: 20, up: 8,
  /** A night is worth running to while there is this much left before it, a battle while this much of it is. */
  soon: 8, worth: 180,
  /** Dusk is called this long before it. */
  dusk: 60,
  /** From this many players on it is a gathering. */
  crowd: 2,
} as const;

/** `id`: said once. */
export interface Notice { id: string; say: Say }

/** What is worth hearing about right now, the best first. */
export function noticesOf(far: PlacesMsg, now: number): Notice[] {
  const { siege: g, battle: b } = far, out: Notice[] = [];
  if (g && g[0] >= NOTICE.crowd && g[1] !== 1) {
    const s = g[2] - now + (g[1] === 2 ? SIEGE.readyS : 0);
    if (s >= NOTICE.soon) out.push({ id: `siege${g[3] + (g[1] === 2 ? 1 : 0)}`, say: { key: `${K}call.siege`, s } });
  }
  if (b && b[0] >= NOTICE.crowd && (b[1] === 0 || b[1] === 1 && b[2] - now >= NOTICE.worth)) {
    const bare = SIDES.find((_, i) => b[4 + i] === 0); // the side the server would seat you on (sim/battle.ts battleSeat)
    if (bare) out.push({ id: `battle${b[3]}`, say: { key: `${K}call.${bare}` } });
  }
  const day = clockAt(now);
  if (!day.night && day.untilChange <= NOTICE.dusk) out.push({ id: `dusk${Math.floor(now / DAY_CYCLE_S)}`, say: { key: `${K}call.dusk`, s: day.untilChange } });
  return out;
}

/** Keeps them rare. `t` is a clock of its own in seconds that never jumps. */
export class Notices {
  private last = -Infinity;
  private quietFrom: number | null = null;
  private up: { id: string; until: number } | null = null;
  private readonly said = new Set<string>();

  /** You came (back) to Haven: a moment's peace first. */
  arrive(): void { this.up = null; this.quietFrom = null; }

  /** `quiet`: in Haven, no fight, no other line up. Anything else takes the place at once. */
  next(t: number, quiet: boolean, find: () => Notice[]): Say | null {
    this.quietFrom ??= t;
    if (this.up && (!quiet || t >= this.up.until)) this.up = null;
    if (!quiet || !this.up && (t - this.last < NOTICE.gap || t - this.quietFrom < NOTICE.first)) return null;
    const { up } = this, now = find().find(q => (up ? q.id === up.id : !this.said.has(q.id)));
    if (!now) { this.up = null; return null; } // nothing new, or it began without you
    if (up) return now.say;
    this.said.add(now.id);
    this.last = t;
    this.up = { id: now.id, until: t + NOTICE.up };
    return now.say;
  }
}
