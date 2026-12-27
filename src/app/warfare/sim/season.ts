/**
 * season.ts — two months at a time: points for whatever you are good at, a rank that starts from nothing each season,
 * a banner for getting far enough, and a champion whose name stays on the statue in Haven for good.
 *
 * Seasons as they work (researched 2026-12-23: Fortnite's ranked seasons, Diablo's and Path of Exile's leagues): a fixed
 * calendar anybody can read, everybody back to the start together, points only ever go up, the way to the next rank is
 * always on screen, and what you made of yourself (guns and their names, skins, Scrap, the Hall) is never taken away.
 *
 * Points are read from the war ledger with the Hall's own reader (sim/fame.ts), so nothing else has to know about them.
 * Pure TypeScript, no DOM.
 */
import type { Fame } from './fame';
import { type LedgerEntry, record } from './ledger';
import type { Soldier, World } from './world';

export const SEASON = {
  /** Season 1 opened with December 2026; a new one every two months, at midnight UTC on the first. */
  year: 2026, month: 11, months: 2,
  /** Rows kept on the season's board. Your own points are kept with your soldier, so nobody below it loses any. */
  rows: 100,
  /** Shown at the top of the board, and names carved for a finished season. */
  top: 5, carved: 3,
  /** Finished seasons kept in the Hall: ten years. */
  keep: 60,
} as const;

/**
 * Points: about what each thing takes to do. An evening of an hour is roughly 150 for a regular player (scripts'
 * economy model: 35 of the dead, 2 soldiers, 2 points, half a head, challenges), so nothing here is the one way to climb.
 */
export const SEASON_POINTS = {
  dead: 1, soldier: 10, point: 15, duel: 15, head: 25, crate: 20, challenge: 20, foreman: 50, king: 100,
  /**
   * Through the gates. A raid's kills already count like the war's. The Long Night and the Front pay for these alone (you
   * kill five times as fast there), so an evening of them comes to a little under one in the war: half the soldiers see a
   * dawn (20 points in 11 minutes); a battle is three zones and a win in three (25 in 13). Measured on bots.
   */
  raid: 15, dawn: 40, zone: 5, win: 30,
} as const;
export type SeasonDeed = keyof typeof SEASON_POINTS;

/**
 * Ranks by points. The second comes in the first hour, the third (and the season's banner) within a casual player's
 * month at half an hour a day, the last wants a regular's whole season or a veteran's first month.
 */
export const SEASON_RANKS = [
  { id: 'drifter', pts: 0 }, { id: 'scrapper', pts: 100 }, { id: 'raider', pts: 1000 },
  { id: 'marauder', pts: 3000 }, { id: 'warlord', pts: 7000 }, { id: 'ashlord', pts: 14_000 },
] as const;
/** The rank that wins the season's banner, and the least a champion must have made: nobody is one by turning up alone. */
export const BANNER_RANK = 2;

export interface SeasonBook { n: number; pts: number; /** Soldiers killed this season. */ kills: number; /** Seasons whose banner was won. */ won: number[] }
export interface SeasonRow { id: string; name: string; pts: number; kills: number }
export interface Champion { n: number; top: { id: string; name: string; pts: number }[]; /** Most soldiers killed that season. */ killer: { name: string; kills: number } | null }

const start = (n: number): number => Date.UTC(SEASON.year, SEASON.month + (n - 1) * SEASON.months, 1) / 1000;
/** Which season it is at time `t` (seconds): 1 from December 2026, 0 before there were any. */
export function seasonOf(t: number): number {
  // A first guess from the average length of a season, put right by the calendar (months differ by up to three days).
  let n = Math.max(0, Math.floor((t - start(1)) / (SEASON.months * 30.44 * 86_400)) + 1);
  while (t >= start(n + 1)) n++;
  while (n > 0 && t < start(n)) n--;
  return n;
}
/** When the season after season `n` opens. */
export const seasonEnds = (n: number): number => start(n + 1);

export const rankOf = (pts: number): number => SEASON_RANKS.reduce((r, k, i) => (pts >= k.pts ? i : r), 0);
/** A soldier's season as it stands: nothing yet when their last points are from an older one. */
export const bookOf = (s: Soldier, n: number): SeasonBook => (s.season?.n === n ? s.season : { n, pts: 0, kills: 0, won: s.season?.won ?? [] });

/** What a ledger row is worth, if anything. */
export function deedOf(r: LedgerEntry): SeasonDeed | null {
  switch (r.kind) {
    case 'zombieKill': return 'dead';
    case 'kill': return 'soldier'; // the Hall's reader has already left out what does not count
    case 'territory': return r.name?.startsWith('taken:') ? 'point' : null;
    case 'arenaWin': return r.n ? 'duel' : null; // only the day's paid wins
    case 'bountyPaid': return 'head';
    case 'supplyDrop': return r.name === 'opened' ? 'crate' : null;
    case 'challenge': return 'challenge';
    case 'foremanSlain': return 'foreman';
    case 'kingSlain': return 'king';
    case 'raid': return r.name === 'home' ? 'raid' : null;
    default: return null;
  }
}

/** A book with these points and kills on it, and the banner once they are enough. */
export function scored(was: SeasonBook, pts: number, kills = 0): SeasonBook {
  const b = { ...was, pts: was.pts + pts, kills: was.kills + kills };
  return rankOf(b.pts) >= BANNER_RANK && !b.won.includes(b.n) ? { ...b, won: [...b.won, b.n] } : b;
}

/** Points for a player's row. The bots play no seasons: they are here every hour of the day. */
export function seasonPoints(w: World, s: Soldier, r: LedgerEntry): void {
  const f = w.fame, n = f.season, deed = s.bot || !n ? null : deedOf(r);
  if (!deed) return;
  const was = bookOf(s, n), before = rankOf(was.pts), b = scored(was, SEASON_POINTS[deed], deed === 'soldier' ? 1 : 0);
  s.season = b;
  const now = rankOf(b.pts);
  if (now > before) {
    w.events.push({ type: 'season', who: s.id, rank: now });
    record(w.ledger, { t: w.time, kind: 'seasonRank', actor: s.id, name: SEASON_RANKS[now].id, n, x: s.x, y: s.y });
  }
  onBoard(f, s, b);
}

/** Their row on the season's board, as their points now are. */
export function onBoard(f: Fame, s: Soldier, b: SeasonBook): void {
  const row = { id: s.id, name: s.name, pts: b.pts, kills: b.kills };
  // Level on points: whoever got there first stays ahead.
  const rest = f.ranks.filter(q => q.id !== s.id), at = rest.findIndex(q => q.pts < row.pts);
  f.ranks = at < 0 ? [...rest, row] : [...rest.slice(0, at), row, ...rest.slice(at)];
  f.ranks.length = Math.min(f.ranks.length, SEASON.rows);
  f.rev++;
}

/** Whoever made points where there is no board, in the Long Night or at the Front, is put on it when they are back. */
export function boardKeepsUp(f: Fame, s: Soldier): void {
  const b = s.season;
  if (s.bot || !b?.pts || b.n !== f.season) return;
  const row = f.ranks.find(r => r.id === s.id), full = f.ranks.length >= SEASON.rows && b.pts <= f.ranks[f.ranks.length - 1].pts;
  if (row ? row.pts < b.pts : !full) onBoard(f, s, b);
}

/** A new season: carve the best of the last one and wipe the board. */
export function seasonTurns(f: Fame, t: number): void {
  const n = seasonOf(t);
  if (n <= f.season) return;
  const top = f.ranks.filter(r => rankOf(r.pts) >= BANNER_RANK).slice(0, SEASON.carved).map(({ id, name, pts }) => ({ id, name, pts }));
  if (top.length) {
    const k = f.ranks.reduce((a, b) => (b.kills > a.kills ? b : a));
    f.champions = [{ n: f.season, top, killer: k.kills ? { name: k.name, kills: k.kills } : null }, ...f.champions].slice(0, SEASON.keep);
  }
  f.season = n; f.ranks = []; f.rev++;
}

// ── What a player is shown ─────────────────────────────────────────────────

export interface SeasonView {
  n: number;
  mine: SeasonBook;
  /** Your place on the board, 0 when you are not on it. */
  place: number;
  top: [place: number, id: string, name: string, pts: number][];
  champions: Champion[];
}
export function seasonView(w: World, id: string): SeasonView {
  const f = w.fame, s = w.soldiers.get(id);
  return {
    n: f.season, mine: s ? bookOf(s, f.season) : { n: f.season, pts: 0, kills: 0, won: [] }, place: f.ranks.findIndex(r => r.id === id) + 1,
    top: f.ranks.slice(0, SEASON.top).map((r, i) => [i + 1, r.id, r.name, r.pts]), champions: f.champions.slice(0, SEASON.carved),
  };
}

// ── Kept between visits (untrusted JSON) ───────────────────────────────────

const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
export function readSeason(raw: unknown): SeasonBook | undefined {
  const b = raw as Partial<SeasonBook> | null | undefined, n = whole(b?.n);
  if (!b || !n) return undefined;
  return { n, pts: whole(b.pts), kills: whole(b.kills), won: Array.isArray(b.won) ? [...new Set(b.won.map(whole).filter(k => k && k <= n))] : [] };
}
