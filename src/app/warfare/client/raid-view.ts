/**
 * raid-view.ts: what a raid (sim/raid.ts) says on screen. Pure text and numbers; game.ts draws the notice, the arrows
 * and the big lines, raid.component.ts the choice before it and the result.
 */
import { itemDef } from '../sim/items';
import { rarityRank } from '../sim/loot';
import { type Find, RAID, type RaidView } from '../sim/raid';
import type { Soldier } from '../sim/world';
import type { ChipTone } from './hud-dom';
import type { Pointer } from './pointers';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** For the page: no line to the server yet, the choice at the gate, or the result. */
export type RaidScreen =
  | { phase: 'wait'; text: string }
  | { phase: 'ready'; /** Your own main gun. */ gun: string }
  | { phase: 'over'; out: boolean; own: boolean; late: boolean; /** Who got you, when it was somebody. */ by: string | null; scrap: number; /** Experience it brought. */ xp: number; finds: Find[]; /** Finds there was no room for on the page. */ more: number };

/** Finds a small screen has room for, the rarest first. */
const FINDS = 8;

export function raidScreen(v: RaidView | null, me: Soldier): RaidScreen | null {
  if (!v || v.phase === 'in') return null;
  if (v.phase === 'ready' || !v.result) return { phase: 'ready', gun: me.guns[0].id };
  const r = v.result, rank = (f: Find) => rarityRank(itemDef(f.id)?.rarity ?? 'common');
  const finds = [...r.finds].sort((a, b) => rank(b) - rank(a)), shown = finds.length > FINDS ? FINDS - 1 : FINDS;
  return { phase: 'over', out: v.phase === 'home', own: r.own, late: !!r.late, by: v.phase === 'lost' && !r.late ? me.killedBy : null, scrap: r.scrap, xp: r.xp ?? 0, finds: finds.slice(0, shown), more: Math.max(0, finds.length - shown) };
}

// ── One line in Haven about what you brought ───────────────────────────────

/** Milliseconds it stays, from when Haven is on the screen. */
const WORD_MS = 12_000;
/** Kept between two worlds: the page goes from one to the other without a reload (warfare.component.ts `travel`). */
let word: { key: string; n: number; until: number } | null = null;

/** A raid ended: Haven will say where the finds are. One you lost leaves the word of the one before it: those finds are still there. */
export function keepWord(v: RaidView | null): void {
  const r = v?.phase === 'home' ? v.result : null, has = (to: Find['to']) => !!r?.finds.some(f => f.to === to);
  const key = has('stash') ? has('bag') ? 'both' : 'stash' : has('bag') ? 'bag' : r?.scrap ? 'scrap' : null;
  if (key) word = { key, n: r!.scrap, until: 0 };
}

/** What Haven says now, `now` in milliseconds; null when there is nothing, or it was said. */
export function homeWord(now: number, t: T): { text: string; tone: ChipTone } | null {
  if (!word) return null;
  word.until ||= now + WORD_MS;
  if (now > word.until) { word = null; return null; }
  return { text: t(`warfare.place.finds.${word.key}`, { n: word.n.toLocaleString() }), tone: 'info' };
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The one line at the top. */
export function raidNotice(v: RaidView, now: number, t: T, touch = false): { text: string; tone: ChipTone } {
  const left = Math.max(0, v.until - now), vars = { time: mmss(Math.ceil(left)), n: v.finds, worth: v.worth.toLocaleString() };
  const key = v.finds ? v.finds === 1 ? 'clock1' : 'clock' : v.worth ? 'clockScrap' : touch ? 'clock0Touch' : 'clock0';
  return { text: t(`warfare.raid.${key}`, vars), tone: left < RAID.warnS ? 'alert' : 'info' };
}

/** Ways out this close in direction (radians) share one arrow: two would stand on top of each other. */
const SAME_WAY = 0.6;
/** An arrow to each of your two ways out, the nearer one first, brighter and by name. */
export function waysOut(v: RaidView, me: { x: number; y: number }, metres: (px: number) => number, t: T): Pointer[] {
  const far = ([x, y]: readonly [number, number]) => Math.hypot(x - me.x, y - me.y);
  const turn = ([x, y]: readonly [number, number]) => Math.atan2(y - me.y, x - me.x);
  const near = [...v.exits].sort((a, b) => far(a) - far(b));
  return near.filter((e, i) => !i || Math.cos(turn(e) - turn(near[0])) < Math.cos(SAME_WAY)).map((e, i) => (
    { x: e[0], y: e[1], color: i ? '128, 152, 112' : '140, 235, 100', label: t(i ? 'warfare.raid.wayFar' : 'warfare.raid.way', { m: metres(far(e)) }) }));
}
