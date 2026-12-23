/**
 * warscreen.ts: Haven's war screen. It follows whoever has a price on their head, the chase after them, whoever carries
 * off a supply drop and the Zombie King, one minute late, for soldiers who are safe in Haven.
 *
 * How spectators are kept from helping a side (the broadcast delay of Counter-Strike's GOTV, `tv_delay`, and the same
 * habit against stream sniping in battle royales): what they see is old, and here they are never shown
 * the ground their own party is on or crossed in that minute. The server cuts the picture for each viewer, so a changed
 * browser has nothing more to show.
 *
 * The sim keeps a tape of the last minute (`screenTick`); `camFor` plays it to one viewer. Pure TypeScript, no DOM.
 */
import { linesOn, total } from './bounty';
import { type LedgerEntry, rowsAfter } from './ledger';
import { kingBody } from './king';
import { partyOf } from './party';
import { STANCES, type Stance, TILE } from './rules';
import type { Soldier, World } from './world';
import { kindOf, type ZombieKind } from './zombies';

export const SCREEN = {
  /** Seconds late (owner, 2026-12-18). */
  delay: 60,
  /** Seconds between pictures on the tape; the browser draws the steps between. */
  every: 0.25,
  /** How far round its subject the camera shows (a wide screen's corner), px. */
  reach: 14 * TILE,
  /** No picture whose subject is this near a party member: what the camera shows would touch what they can see (15 tiles)… */
  clear: 30 * TILE,
  /** …and round one who is safe inside a zone, who sees just the zone (7.5 tiles at most). */
  clearSafe: 22 * TILE,
  /** Seconds the camera stays before something better may take it, before a quiet subject makes room, and after you chose yourself. */
  hold: 10, turn: 25, chosen: 40,
  /** Most shots kept in one picture. */
  shots: 40,
} as const;

/** What the camera is after, best first when several are on. */
export type SubjectKind = 'king' | 'chase' | 'supply' | 'wanted';
const WORTH: Readonly<Record<SubjectKind, number>> = { king: 100, chase: 80, supply: 70, wanted: 30 };
export interface Subject { kind: SubjectKind; id: string; name: string; /** The price on their head. */ pay: number; x: number; y: number }

const STANCE_IDS = Object.keys(STANCES) as Stance[];
/** What a soldier is doing, added up. */
export const DOING = { walks: 1, reloads: 2, risen: 4, down: 8, safe: 16 } as const;
/** [id, x, y, aim, hp, hand, stance, DOING] */
export type TapeSoldier = [string, number, number, number, number, 0 | 1, number, number];
/** [id, x, y, kind, health left 0..1] */
export type TapeDead = [number, number, number, ZombieKind, number];
export type TapeEvent =
  | ['shot', x: number, y: number, x2: number, y2: number]
  | ['kill', by: string, who: string, byName: string, whoName: string, how: string, x: number, y: number]
  | ['dead', by: string, x: number, y: number]
  | ['burst', item: string, x: number, y: number];
export const stanceOf = (i: number): Stance => STANCE_IDS[i] ?? 'stand';

interface Picture { t: number; on: Subject[]; s: TapeSoldier[]; z: TapeDead[]; e: TapeEvent[] }
export interface Tape { pics: Picture[]; at: number; seq: number; e: TapeEvent[] }
export const createTape = (): Tape => ({ pics: [], at: 0, seq: 0, e: [] });

const r1 = (n: number): number => Math.round(n * 10) / 10;
const near = (a: { x: number; y: number }, x: number, y: number, d: number): boolean => Math.hypot(a.x - x, a.y - y) <= d;

/** Everyone worth filming right now. Nobody without a price is ever followed. */
function subjects(w: World): Subject[] {
  const out: Subject[] = [], k = kingBody(w);
  if (k) out.push({ kind: 'king', id: `z:${k.id}`, name: '', pay: 0, x: Math.round(k.x), y: Math.round(k.y) });
  for (const s of w.soldiers.values()) {
    if (!s.alive || s.risen || s.inSafe || s.pit) continue; // the Arena is Lucky's to show
    const pay = total(linesOn(w, s)), runs = w.supply.mark?.id === s.id;
    if (!pay && !runs) continue;
    out.push({ kind: pay && w.time < s.combatUntil ? 'chase' : runs ? 'supply' : 'wanted', id: s.id, name: s.name, pay, x: Math.round(s.x), y: Math.round(s.y) });
  }
  return out;
}

function told(w: World, row: LedgerEntry): TapeEvent | null {
  const at: [number, number] = [Math.round(row.x), Math.round(row.y)], s = w.soldiers.get(row.actor);
  if (row.kind === 'shot' && s) return ['shot', ...at, Math.round(row.x + Math.cos(s.aim) * (row.dist ?? 0)), Math.round(row.y + Math.sin(s.aim) * (row.dist ?? 0))];
  if (row.kind === 'kill' && s) return ['kill', row.actor, row.target!, s.name, w.soldiers.get(row.target!)?.name ?? '?', row.name ?? row.weapon ?? '', ...at];
  if (row.kind === 'zombieKill') return ['dead', row.actor, ...at];
  if (row.kind === 'burst') return ['burst', row.name!, ...at];
  return null;
}

/** Each step: note what happened, and four times a second take the picture. */
export function screenTick(w: World): void {
  const tape = w.tape;
  // The clock was moved (a test, a machine that slept): what is on the tape belongs to another time.
  if (w.time < tape.at - 1 || w.time > tape.at + 5) { tape.pics = []; tape.e = []; tape.at = w.time; }
  for (const row of rowsAfter(w.ledger, tape.seq)) {
    tape.seq = row.seq;
    const e = told(w, row);
    if (e && (e[0] !== 'shot' || tape.e.length < SCREEN.shots)) tape.e.push(e);
  }
  if (w.time < tape.at) return;
  tape.at = w.time + SCREEN.every;
  const on = subjects(w);
  tape.pics.push({
    t: w.time, on, e: tape.e,
    s: [...w.soldiers.values()].filter(s => !s.pit).map((s): TapeSoldier => [s.id, r1(s.x), r1(s.y), Math.round(s.aim * 100) / 100, Math.round(s.hp), s.active, STANCE_IDS.indexOf(s.stance),
      (s.input.mx || s.input.my ? DOING.walks : 0) + (w.time < s.reloadUntil ? DOING.reloads : 0) + (s.risen ? DOING.risen : 0) + (s.alive ? 0 : DOING.down) + (s.inSafe ? DOING.safe : 0)]),
    z: w.zombies.filter(z => on.some(o => near(o, z.x, z.y, SCREEN.reach))).map((z): TapeDead => [z.id, r1(z.x), r1(z.y), kindOf(z), Math.round((z.hp / z.maxHp) * 100) / 100]),
  });
  tape.e = [];
  while (tape.pics.length && tape.pics[0].t < w.time - SCREEN.delay - 2) tape.pics.shift();
}

// ── What one viewer is shown ───────────────────────────────────────────────

/** Where a viewer's camera is, and since when. */
export interface Viewer { last: number; on: string | null; since: number; chosen: number; next: boolean }
export const newViewer = (): Viewer => ({ last: -1, on: null, since: 0, chosen: 0, next: false });

export interface CamPicture {
  /** When it happened. */
  t: number;
  on: Subject | null;
  /** How many this viewer can switch between. */
  of: number;
  /** Something is on, but too near your own party. */
  yours?: 1;
  s: TapeSoldier[];
  z: TapeDead[];
  e: TapeEvent[];
}
/** `wait`: seconds until the tape is a minute long. */
export interface CamMsg { wait: number; pics: CamPicture[] }

/** The ground a viewer's party holds, and crossed since picture `from`: [x, y, how far to stay away]. */
function ownGround(w: World, me: Soldier, from: number): [number, number, number][] {
  const ids = new Set(partyOf(w, me.id)?.members ?? [me.id]), out: [number, number, number][] = [];
  ids.add(me.id);
  const add = (x: number, y: number, safe: boolean) => out.push([x, y, safe ? SCREEN.clearSafe : SCREEN.clear]);
  for (const id of ids) { const s = w.soldiers.get(id); if (s) add(s.x, s.y, s.inSafe); }
  for (let i = from; i < w.tape.pics.length; i += 4) for (const s of w.tape.pics[i].s) if (ids.has(s[0])) add(s[1], s[2], !!(s[7] & DOING.safe));
  return out;
}

function direct(v: Viewer, on: Subject[], t: number): Subject | null {
  const held = on.find(o => o.id === v.on), best = (list: Subject[]) => [...list].sort((a, b) => WORTH[b.kind] - WORTH[a.kind] || b.pay - a.pay || (a.id < b.id ? -1 : 1))[0] ?? null;
  let pick: Subject | null;
  if (v.next && on.length) {
    // The same order every time, so pressing on goes round them all.
    const round = [...on].sort((a, b) => (a.id < b.id ? -1 : 1));
    pick = round[(round.findIndex(o => o.id === v.on) + 1) % round.length];
    v.chosen = t + SCREEN.chosen;
  } else if (held && (t < v.chosen || t - v.since < SCREEN.hold)) pick = held;
  else {
    pick = best(on);
    const others = on.filter(o => o.id !== v.on);
    if (held && pick) {
      if (WORTH[pick.kind] === WORTH[held.kind]) pick = held;
      if (pick === held && held.kind === 'wanted' && t - v.since > SCREEN.turn && others.length) pick = best(others);
    }
  }
  v.next = false;
  if (pick?.id !== v.on) { v.on = pick?.id ?? null; v.since = t; }
  return pick;
}

/** The pictures this viewer has not had yet, a minute old. For soldiers safe in Haven only: whoever asks checks that. */
export function camFor(w: World, me: Soldier, v: Viewer): CamMsg {
  const { pics } = w.tape, late = w.time - SCREEN.delay;
  if (!pics.length || pics[0].t > late) return { wait: Math.max(1, Math.ceil(pics.length ? pics[0].t - late : SCREEN.delay)), pics: [] };
  if (v.last > late || late - v.last > 2) v.last = late - 1; // just sat down, or the clock moved
  const out: CamPicture[] = [];
  let own: [number, number, number][] | null = null;
  for (let i = 0; i < pics.length && pics[i].t <= late; i++) {
    const p = pics[i];
    if (p.t <= v.last) continue;
    own ??= ownGround(w, me, i);
    const free = p.on.filter(o => !own!.some(([x, y, d]) => near(o, x, y, d))), on = direct(v, free, p.t);
    const there = (x: number, y: number) => !!on && near(on, x, y, SCREEN.reach);
    out.push({
      t: p.t, on, of: free.length, ...(!on && p.on.length ? { yours: 1 as const } : {}),
      s: p.s.filter(s => !(s[7] & DOING.down) && there(s[1], s[2])), z: p.z.filter(z => there(z[1], z[2])),
      e: p.e.filter(e => (e[0] === 'shot' ? there(e[1], e[2]) : e[0] === 'kill' ? there(e[6], e[7]) : there(e[2], e[3]))),
    });
    v.last = p.t;
  }
  return { wait: 0, pics: out };
}

