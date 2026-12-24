/**
 * siege-view.ts: what a round of Zombies vs Humans (sim/siege.ts) says on screen. Pure text and numbers; game.ts draws
 * the notice and the arrows, siege.component.ts the choice before dusk and the result.
 */
import { isHuman, type SiegeRow, type SiegeView } from '../sim/siege';
import type { Soldier } from '../sim/world';
import type { ChipTone } from './hud-dom';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** For the page: the choice while everybody gets ready, or the result. */
export type SiegeScreen =
  | { phase: 'ready'; eager: boolean }
  | { phase: 'over'; win: 'humans' | 'dead'; won: boolean; rows: SiegeRow[]; place: number; next: number; alone: boolean };

/** Lines of the result a small screen has room for; your own always follows. */
const ROWS = 6;

export function siegeScreen(v: SiegeView | null, me: Soldier, now: number, alone: boolean): SiegeScreen | null {
  if (!v) return null;
  if (v.phase === 'ready') return { phase: 'ready', eager: !!v.eager };
  if (v.phase !== 'over' || !v.win || !v.board) return null;
  const place = v.board.findIndex(r => r[0] === me.id) + 1;
  return { phase: 'over', win: v.win, won: isHuman(me) === (v.win === 'humans'), rows: v.board.slice(0, ROWS), place, next: Math.max(0, Math.ceil(v.until - now)), alone, ...(place > ROWS ? { rows: [...v.board.slice(0, ROWS - 1), v.board[place - 1]] } : {}) };
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The one line at the top. */
export function siegeNotice(v: SiegeView, me: Soldier, now: number, t: T): { text: string; tone: ChipTone } {
  const time = mmss(Math.max(0, v.until - now));
  if (v.phase === 'ready') return { text: t(v.eager ? 'warfare.siege.readyEager' : 'warfare.siege.ready', { time }), tone: 'warn' };
  if (v.phase === 'over') return { text: t(v.win === 'humans' ? 'warfare.siege.humansWin' : 'warfare.siege.deadWin'), tone: 'info' };
  if (me.risen || !me.alive) return { text: t(v.humans === 1 ? 'warfare.siege.hunt1' : 'warfare.siege.hunt', { n: v.humans, time }), tone: 'alert' };
  if (v.humans === 1) return { text: t('warfare.siege.alone', { time }), tone: 'alert' };
  return { text: t(v.wave ? 'warfare.siege.night' : 'warfare.siege.dusk', { wave: v.wave, n: v.humans, time }), tone: v.humans <= 3 ? 'alert' : 'warn' };
}
