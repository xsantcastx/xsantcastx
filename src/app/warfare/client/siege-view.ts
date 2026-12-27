/**
 * siege-view.ts: what a round of Zombies vs Humans (sim/siege.ts) says on screen. Pure text and numbers; game.ts draws
 * the notice and the arrows, siege.component.ts the choice before dusk and the result.
 */
import { isHuman, type SiegeRow, type SiegeView } from '../sim/siege';
import type { Soldier } from '../sim/world';
import { siegePay, type TripPay } from '../sim/trip';
import type { ChipTone } from './hud-dom';
import type { WarEvent } from '../sim/world';
import type { ZombieKind } from '../sim/zombies';

/** The dead with a sign and a wide health bar. */
export const BOSSES: ReadonlySet<ZombieKind | undefined> = new Set<ZombieKind | undefined>(['king', 'foreman', 'lamplighter']);

type T = (key: string, vars?: Record<string, string | number>) => string;

/** For the page: the choice while everybody gets ready, or the result. */
export type SiegeScreen =
  | { phase: 'ready'; eager: boolean }
  | { phase: 'over'; win: 'humans' | 'dead'; won: boolean; rows: SiegeRow[]; place: number; next: number; alone: boolean; pay: TripPay };

/** Lines of the result a small screen has room for; your own always follows. */
const ROWS = 6;

export function siegeScreen(v: SiegeView | null, me: Soldier, now: number, alone: boolean): SiegeScreen | null {
  if (!v) return null;
  if (v.phase === 'ready') return { phase: 'ready', eager: !!v.eager };
  if (v.phase !== 'over' || !v.win || !v.board) return null;
  const place = v.board.findIndex(r => r[0] === me.id) + 1;
  return { phase: 'over', win: v.win, won: isHuman(me) === (v.win === 'humans'), rows: v.board.slice(0, ROWS), place, next: Math.max(0, Math.ceil(v.until - now)), alone, pay: siegePay(v.board[place - 1], v.win, isHuman(me) ? 'humans' : 'dead'), ...(place > ROWS ? { rows: [...v.board.slice(0, ROWS - 1), v.board[place - 1]] } : {}) };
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

/** What a step at the Anvil or of the secret says: with a `sub` it is big news, without one a line; null is left to the sound and the picture. */
export function secretNews(e: Extract<WarEvent, { type: 'secret' }>, me: string, t: T, gun: string): { text: string; sub?: string } | null {
  const mine = e.who === me, name = e.name ?? '?', n = e.n;
  switch (e.what) {
    case 'forged': return mine ? { text: t('warfare.anvil.done', { gun: t(`warfare.gun.${gun}`), n }), sub: t(`warfare.anvil.gain${n}`) } : null;
    case 'hint': return { text: t('warfare.secret.hint'), sub: t('warfare.secret.hintSub') };
    case 'lantern': return n > 2 ? null : { text: mine ? t('warfare.secret.youLit', { n }) : t('warfare.secret.lit', { name, n }) };
    case 'awake': return { text: t('warfare.secret.awake'), sub: t('warfare.secret.awakeSub', { n }) };
    case 'called': return { text: t('warfare.secret.called'), sub: t('warfare.secret.calledSub') };
    case 'came': return { text: t('warfare.secret.came'), sub: t('warfare.secret.cameSub') };
    case 'laid': return { text: t('warfare.secret.laid'), sub: t('warfare.secret.laidSub') };
    case 'drummer': return mine && n < 3 ? { text: t('warfare.secret.drummer', { n }) } : null;
    case 'march': return mine ? { text: t('warfare.secret.march'), sub: t('warfare.secret.marchSub', { n }) } : { text: t('warfare.secret.marchOf', { name }) };
    case 'gave': return mine ? { text: t('warfare.secret.gave') } : null;
    default: return null;
  }
}
