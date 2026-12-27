/**
 * fame.ts — the board on Haven's wall: who killed the most soldiers today, wiped at midnight UTC with a gun skin for
 * the day's best that nobody can ever buy; and the Hall of Fame beside it, which never forgets.
 *
 * A daily board as they work (researched 2026-12-23: Nakama's leaderboard guide for the reset, the tie-break and paying
 * out when it closes; Yu-kai Chou on why most boards fail): it starts from nothing every day, so anybody can win today,
 * and you are shown the two people around you, not only the ten at the top.
 *
 * Both are read from the war ledger, so nothing else in the sim has to know about them. One `Fame` can be shared by all
 * the fronts of a server. Pure TypeScript, no DOM.
 */
import { dayOf } from './challenges';
import { GUN_TIERS, type GunRecord, gunRecord, SAME_VICTIM_COOLDOWN_S, VETERAN_TIER } from './guns';
import { type LedgerEntry, record, statsOf } from './ledger';
import { WEAPONS, type WeaponId } from './rules';
import { type Champion, SEASON, seasonOf, boardKeepsUp, seasonPoints, type SeasonRow, seasonTurns, type SeasonView, seasonView } from './season';
import type { Soldier, World } from './world';

export const FAME = {
  /** The day's prize goes to the top ten (design doc)… */
  places: 10,
  /** …but never to more than a third of those on the board, and never for fewer kills than this: alone with the bots you must still earn it. */
  share: 3, least: 5,
  /** Rows kept for the day: enough to tell everybody on a full front their place. */
  rows: 100,
  /** Nights a prize waits for somebody who has not been back. */
  keep: 30,
  /** Names kept in each part of the Hall; the screen shows the best few. */
  hall: 20,
} as const;

export interface DayRow { id: string; name: string; kills: number; dead: number; /** When the last soldier fell: first there wins a tie. */ at: number }
export interface DayPrize { day: number; winners: { id: string; name: string; kills: number }[] }
export interface FameKiller { id: string; name: string; kills: number }
export interface FameGun { key: string; weapon: WeaponId; name: string; kp: number; kills: number; /** Everyone who carried it, first owner first. */ owners: string[] }
export interface FameSlayer { id: string; name: string; at: number; weapon?: WeaponId; gun?: string }
export interface FameLegend { weapon: WeaponId; id: string; name: string; gun: string; at: number }

export interface Fame {
  day: number;
  rows: DayRow[];
  prizes: DayPrize[];
  killers: FameKiller[];
  guns: FameGun[];
  /** Everyone who brought down a Zombie King, newest first. */
  slayers: FameSlayer[];
  /** The first soldier to bring each gun to Legend. */
  legends: FameLegend[];
  /** The season under way, its board, and the best of every one before it (sim/season.ts). */
  season: number;
  ranks: SeasonRow[];
  champions: Champion[];
  /** Rises on every change. */
  rev: number;
}
export const createFame = (t: number): Fame => ({ day: dayOf(t), rows: [], prizes: [], killers: [], guns: [], slayers: [], legends: [], season: seasonOf(t), ranks: [], champions: [], rev: 0 });

/** This front's place in its own ledger, and who killed which player when: the same one counts once in ten minutes, as with Kill Points. */
export interface FameReader { seq: number; paid: Map<string, number>; granted: number }
export const createFameReader = (): FameReader => ({ seq: 0, paid: new Map(), granted: -1 });

const byDay = (a: DayRow, b: DayRow): number => b.kills - a.kills || b.dead - a.dead || a.at - b.at;
/** How many places win something tonight, by how many are on the board. */
export const prizePlaces = (rows: readonly DayRow[]): number =>
  Math.min(FAME.places, Math.ceil(rows.length / FAME.share), rows.filter(r => r.kills >= FAME.least).length);

/** Each step: close the day at midnight, fold in the new ledger rows, and hand prizes to winners who are here. */
export function fameTick(w: World): void {
  const f = w.fame, day = dayOf(w.time);
  if (day > f.day) {
    const winners = f.rows.slice(0, prizePlaces(f.rows)).map(({ id, name, kills }) => ({ id, name, kills }));
    if (winners.length) f.prizes = [{ day: f.day, winners }, ...f.prizes].slice(0, FAME.keep);
    f.day = day; f.rows = []; f.rev++;
  }
  read(w);
  const second = Math.floor(w.time);
  if (second === w.fameReader.granted) return;
  w.fameReader.granted = second;
  seasonTurns(f, w.time);
  for (const s of w.soldiers.values()) boardKeepsUp(f, s);
  for (const s of w.soldiers.values()) if (!s.bot) for (const p of f.prizes) {
    if (s.days?.includes(p.day) || !p.winners.some(q => q.id === s.id)) continue;
    s.days = [...(s.days ?? []), p.day].sort((a, b) => a - b);
    s.invRev = (s.invRev ?? 0) + 1;
    const place = p.winners.findIndex(q => q.id === s.id) + 1;
    w.events.push({ type: 'dayPrize', who: s.id, day: p.day, place });
    record(w.ledger, { t: w.time, kind: 'dayPrize', actor: s.id, name: `day-${p.day}`, n: place, x: s.x, y: s.y });
  }
}

function read(w: World): void {
  const rows = w.ledger.pending, r = w.fameReader;
  let i = rows.length;
  while (i > 0 && rows[i - 1].seq > r.seq) i--;
  if (i === rows.length) return;
  r.seq = rows[rows.length - 1].seq;
  for (const row of rows.slice(i)) {
    const s = w.soldiers.get(row.actor);
    if (!s) continue;
    if (row.kind === 'kill') { if (!row.asZombie && row.target !== s.id && soldierKill(w, s, row)) seasonPoints(w, s, row); continue; }
    seasonPoints(w, s, row);
    if (row.kind === 'zombieKill') { const d = w.fame.rows.find(q => q.id === s.id); if (d) { d.dead++; w.fame.rows.sort(byDay); w.fame.rev++; } gun(w, row); }
    else if (row.kind === 'kingSlain') {
      w.fame.slayers = [{ id: s.id, name: s.name, at: row.t, ...(row.weapon ? { weapon: row.weapon } : {}), ...gunName(w, row.serial) }, ...w.fame.slayers].slice(0, FAME.hall);
      w.fame.rev++;
    } else if (row.kind === 'gunNamed') gun(w, row);
    else if (row.kind === 'gunTier' && row.tier === GUN_TIERS.length - 1 && row.weapon && !w.fame.legends.some(l => l.weapon === row.weapon)) {
      w.fame.legends.push({ weapon: row.weapon, id: s.id, name: s.name, gun: gunName(w, row.serial).gun ?? '', at: row.t });
      w.fame.rev++;
    }
  }
}

/** False when it does not count: the same player again too soon. */
export function killCounts(w: World, s: Soldier, row: LedgerEntry): boolean {
  const victim = w.soldiers.get(row.target!);
  if (victim && !victim.bot && !s.bot) {
    const key = `${s.id}>${victim.id}`, last = w.fameReader.paid.get(key);
    if (last !== undefined && row.t - last < SAME_VICTIM_COOLDOWN_S) return false;
    w.fameReader.paid.set(key, row.t);
  }
  return true;
}

/** False when it does not count. */
function soldierKill(w: World, s: Soldier, row: LedgerEntry): boolean {
  if (!killCounts(w, s, row)) return false;
  const f = w.fame;
  let d = f.rows.find(q => q.id === s.id);
  if (!d) f.rows.push(d = { id: s.id, name: s.name, kills: 0, dead: 0, at: 0 });
  d.kills++; d.name = s.name; d.at = row.t;
  f.rows = f.rows.sort(byDay).slice(0, FAME.rows);
  // A lifetime: whoever comes onto the list brings every kill they ever made.
  let k = f.killers.find(q => q.id === s.id);
  if (k) { k.kills++; k.name = s.name; } else f.killers.push(k = { id: s.id, name: s.name, kills: Math.max(1, statsOf(w.ledger, s.id).kills) });
  f.killers = f.killers.sort((a, b) => b.kills - a.kills).slice(0, FAME.hall);
  gun(w, row);
  f.rev++;
  return true;
}

/** A gun with a name to it (Veteran and up) and what it has done since it was made. */
function gun(w: World, row: LedgerEntry): void {
  const g = row.serial ? gunRecord(w.armory, row.serial) : undefined, f = w.fame;
  if (!g || g.tier < VETERAN_TIER) return;
  const now: FameGun = { key: gunKey(g), weapon: g.weapon, name: g.name ?? '', kp: g.kp, kills: Object.values(g.victims).reduce((n, v) => n + v, 0), owners: [...new Set(g.owners.map(o => o.name))].slice(-8) };
  f.guns = [...f.guns.filter(q => q.key !== now.key), now].sort((a, b) => b.kp - a.kp).slice(0, FAME.hall);
  f.rev++;
}
/** The same gun after a save gives it a new serial: when it was made, and for whom. */
const gunKey = (g: GunRecord): string => `${g.weapon}:${Math.round(g.createdAt)}:${g.owners[0]?.id ?? ''}`;
const gunName = (w: World, serial?: string): { gun?: string } => { const n = serial && gunRecord(w.armory, serial)?.name; return n ? { gun: n } : {}; };

// ── What a player is shown ─────────────────────────────────────────────────

type Placed = [place: number, id: string, name: string, kills: number];
export interface FameView {
  day: number;
  /** The ten at the top, then you with whoever is just above and below when you are further down. */
  top: Placed[];
  near: Placed[];
  /** Your place today, 0 when you have killed nobody yet. */
  place: number;
  /** Places that win tonight's skin. */
  prizes: number;
  /** Last night's best, or none. */
  last: { day: number; name: string; kills: number } | null;
  killers: FameKiller[]; guns: FameGun[]; slayers: FameSlayer[]; legends: FameLegend[];
  season: SeasonView;
}
/** Names in each part of the Hall on the screen. */
const SHOWN = 5;

export function fameView(w: World, id: string): FameView {
  const f = w.fame, at = f.rows.findIndex(r => r.id === id);
  const row = (r: DayRow, i: number): Placed => [i + 1, r.id, r.name, r.kills];
  const all = f.rows.map(row), last = f.prizes[0];
  return {
    day: f.day, top: all.slice(0, FAME.places), near: at >= FAME.places ? all.slice(at - 1, at + 2) : [], place: at + 1, prizes: prizePlaces(f.rows),
    last: last?.day === f.day - 1 ? { day: last.day, name: last.winners[0].name, kills: last.winners[0].kills } : null,
    killers: f.killers.slice(0, SHOWN), guns: f.guns.slice(0, SHOWN), slayers: f.slayers.slice(0, SHOWN), legends: f.legends, season: seasonView(w, id),
  };
}

// ── Kept between visits ────────────────────────────────────────────────────

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const text = (v: unknown, max = 64): string => (typeof v === 'string' ? v.slice(0, max) : '');
const rowsOf = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
const known = (v: unknown): v is WeaponId => typeof v === 'string' && Object.hasOwn(WEAPONS, v);

/** A saved Fame (untrusted JSON): what makes sense is kept. Null when it is not one at all. */
export function readFame(raw: unknown): Fame | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || !Number.isInteger(m['day'])) return null;
  const who = (r: Record<string, unknown>) => ({ id: text(r['id']), name: text(r['name'], 24), kills: Math.floor(num(r['kills'])) });
  const at = (r: Record<string, unknown>) => num(r['at']);
  return {
    day: m['day'] as number, rev: 1,
    rows: rowsOf(m['rows']).map(r => ({ ...who(r), dead: Math.floor(num(r['dead'])), at: at(r) })).filter(r => r.id && r.kills).sort(byDay).slice(0, FAME.rows),
    prizes: rowsOf(m['prizes']).filter(p => Number.isInteger(p['day'])).map(p => ({ day: p['day'] as number, winners: rowsOf(p['winners']).map(who).filter(q => q.id) })).filter(p => p.winners.length).slice(0, FAME.keep),
    killers: rowsOf(m['killers']).map(who).filter(k => k.id).sort((a, b) => b.kills - a.kills).slice(0, FAME.hall),
    guns: rowsOf(m['guns']).flatMap(g => (known(g['weapon']) ? [{ key: text(g['key'], 160), weapon: g['weapon'], name: text(g['name'], 24), kp: num(g['kp']), kills: Math.floor(num(g['kills'])), owners: (Array.isArray(g['owners']) ? g['owners'] : []).map(o => text(o, 24)).filter(Boolean).slice(-8) }] : [])).sort((a, b) => b.kp - a.kp).slice(0, FAME.hall),
    slayers: rowsOf(m['slayers']).map(s => ({ id: text(s['id']), name: text(s['name'], 24), at: at(s), ...(known(s['weapon']) ? { weapon: s['weapon'] } : {}), ...(text(s['gun'], 24) ? { gun: text(s['gun'], 24) } : {}) })).filter(s => s.id).slice(0, FAME.hall),
    legends: rowsOf(m['legends']).flatMap(l => (known(l['weapon']) ? [{ weapon: l['weapon'], id: text(l['id']), name: text(l['name'], 24), gun: text(l['gun'], 24), at: at(l) }] : [])).slice(0, Object.keys(WEAPONS).length),
    // A Hall written down before there were seasons starts with the first.
    season: Number.isInteger(m['season']) ? m['season'] as number : seasonOf((m['day'] as number) * 86400),
    ranks: rowsOf(m['ranks']).map(r => ({ id: text(r['id']), name: text(r['name'], 24), pts: Math.floor(num(r['pts'])), kills: Math.floor(num(r['kills'])) })).filter(r => r.id && r.pts).sort((a, b) => b.pts - a.pts).slice(0, SEASON.rows),
    champions: rowsOf(m['champions']).filter(c => Number.isInteger(c['n'])).map(c => {
      const k = c['killer'] as Record<string, unknown> | null;
      return { n: c['n'] as number, top: rowsOf(c['top']).map(q => ({ id: text(q['id']), name: text(q['name'], 24), pts: Math.floor(num(q['pts'])) })).filter(q => q.id).slice(0, SEASON.carved), killer: k && typeof k === 'object' && num(k['kills']) ? { name: text(k['name'], 24), kills: Math.floor(num(k['kills'])) } : null };
    }).filter(c => c.top.length).slice(0, SEASON.keep),
  };
}

/** Days won (untrusted): whole, in the past, each once. */
export function readDays(raw: unknown, today: number): number[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((d): d is number => Number.isInteger(d) && d >= 0 && d < today))].sort((a, b) => a - b) : [];
}
