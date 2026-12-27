/**
 * battle-view.ts: what a zone battle (sim/battle.ts) says on screen. Pure text and numbers; game.ts draws the notice and
 * the arrow, battle.component.ts the score, the cards you press and the result.
 */
import { BATTLE, type BattleOp, type BattleRow, type BattleView, boostCostOf, type OrderKind, SIDES, socketNear, wanted, zoneDef } from '../sim/battle';
import type { Side } from '../sim/battle-map';
import { BUILDING, type BuildKind, BUILDS, kindsOf, upgradeCost } from '../sim/buildings';
import type { Soldier, World } from '../sim/world';
import { battlePay, type TripPay } from '../sim/trip';
import type { ChipTone } from './hud-dom';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** One thing you can press: a building for the spot at your feet, a better one, or yourself. */
export interface BattleCard { what: BuildKind | 'better' | 'boost'; /** Whose picture. */ pic: BuildKind | 'boost'; cost: number; can: boolean; /** The level it goes to. */ level: number; op: BattleOp }
type Who = 'us' | Side | null;
export interface Pip { id: string; /** 'us', or the side it is. */ own: Who; by: Who; /** How far, in tenths. */ part: number; here: boolean }

export type BattleScreen =
  | { phase: 'ready'; side: Side; left: string; counts: readonly (readonly [Side, number])[] }
  | { phase: 'fight'; side: Side; left: string; pips: Pip[]; us: number; /** The other sides and their zones. */ foes: readonly (readonly [Side, number])[]; power: number; cards: BattleCard[]; order: OrderKind | null; brood: number }
  | { phase: 'over'; side: Side; win: Side | null; won: boolean; rows: { place: number; row: BattleRow }[]; next: number; alone: boolean; pay: TripPay };

/** Lines of the result a small screen has room for; your own always follows. */
const ROWS = 6;
/** One colour for you, whoever you fight for, and one for each of the others: the score, the circles on the ground and the map all use them. */
const INK = { us: '#4accbc', hive: '#de4a3a', humans: '#f0a838', robots: '#a08cff' } as const;
export const inkOf = (side: Side, mine: Side): string => INK[side === mine ? 'us' : side];
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** What can be pressed where you stand: the spot at your feet first, else making yourself stronger once you can pay for it. */
export function cardsFor(w: World, v: BattleView, me: Soldier): BattleCard[] {
  if (!me.alive || v.phase !== 'fight') return [];
  const spot = socketNear(w, me, v.side);
  if (spot && !spot.building) return kindsOf(v.side).map(kind => ({ what: kind, pic: kind, cost: BUILDS[kind].cost, can: v.power >= BUILDS[kind].cost, level: 1, op: { op: 'battle', do: 'build', at: spot.at, kind } }));
  const cards: BattleCard[] = [], b = spot?.building;
  if (b && b.side === v.side && b.level < BUILDING.levels) cards.push({ what: 'better', pic: b.kind, cost: upgradeCost(b), can: v.power >= upgradeCost(b), level: b.level + 1, op: { op: 'battle', do: 'better', id: b.id } });
  const cost = boostCostOf(v.boost);
  if (v.boost < BATTLE.boosts && v.power >= cost) cards.push({ what: 'boost', pic: 'boost', cost, can: true, level: v.boost + 1, op: { op: 'battle', do: 'boost' } });
  return cards;
}

const inside = (w: World, me: Soldier, id: string): boolean => { const z = zoneDef(w, id); return !!z && me.alive && Math.hypot(z.x - me.x, z.y - me.y) < z.radius; };

export function battleScreen(w: World, v: BattleView | null, me: Soldier, alone: boolean): BattleScreen | null {
  if (!v) return null;
  const extra = v.phase === 'fight' && w.time > v.until ? BATTLE.extraS : 0, left = mmss(Math.max(0, Math.ceil(v.until + extra - w.time))), who = (s: Side | null): Who => (s === v.side ? 'us' : s);
  if (v.phase === 'ready') return { phase: 'ready', side: v.side, left, counts: SIDES.map(s => [s, [...w.soldiers.values()].filter(o => !o.bot && w.battle!.side.get(o.id) === s).length] as const) };
  if (v.phase === 'over') {
    if (!v.board) return null;
    const all = v.board.map((row, i) => ({ place: i + 1, row })), mine = all.find(r => r.row[0] === me.id);
    return { phase: 'over', side: v.side, win: v.win ?? null, won: v.win === v.side, rows: mine && mine.place > ROWS ? [...all.slice(0, ROWS - 1), mine] : all.slice(0, ROWS), next: Math.max(0, Math.ceil(v.until - w.time)), alone, pay: battlePay(mine?.row, v.win ?? null) };
  }
  const pips = v.zones.map((z): Pip => ({ id: z.id, own: who(z.owner), by: who(z.by), part: Math.round(z.t * 10), here: inside(w, me, z.id) }));
  return {
    phase: 'fight', side: v.side, left, pips, us: pips.filter(p => p.own === 'us').length, foes: SIDES.filter(s => s !== v.side).map(s => [s, pips.filter(p => p.own === s).length] as const), power: v.power, cards: cardsFor(w, v, me),
    order: v.side !== 'humans' && me.alive && v.buildings.some(b => b.owner === me.id && BUILDS[b.kind].does.as === 'hatch') ? v.order.do : null, brood: v.brood,
  };
}

/** The one line under the score, or null when the arrow says enough. */
export function battleNotice(w: World, v: BattleView, me: Soldier, t: T): { text: string; tone: ChipTone } | null {
  if (v.phase === 'ready') return { text: t(`warfare.battle.you.${v.side}`), tone: 'info' };
  if (v.phase === 'over') return null;
  const z = v.zones.find(q => inside(w, me, q.id));
  if (z) {
    const place = t(`warfare.zone.${z.id}`), mine = z.heads[SIDES.indexOf(v.side)], lead = mine - Math.max(...z.heads.filter((_, i) => SIDES[i] !== v.side)), theirs = !!z.owner && z.owner !== v.side, foe = !!z.by && z.by !== v.side;
    if (z.owner === v.side && !z.by) return null;
    if (lead > -1 && lead < 1) return { text: t('warfare.battle.even', { place }), tone: 'alert' };
    if (lead <= -1) return { text: t('warfare.battle.losing', { place }), tone: 'alert' };
    const k = z.by === v.side ? z.t : foe ? 1 - z.t : 0;
    return { text: t(theirs || foe ? 'warfare.battle.clearing' : 'warfare.battle.taking', { place, n: Math.round((z.by === null && z.owner === null ? 0 : theirs ? z.t : k) * 100) }), tone: 'warn' };
  }
  const lost = v.zones.find(q => q.owner === v.side && q.by && q.by !== v.side);
  if (lost) return { text: t('warfare.battle.attacked', { place: t(`warfare.zone.${lost.id}`) }), tone: 'alert' };
  // Until your side holds its first zone, what to do; from then on the arrow is enough.
  return me.inSafe || !v.zones.some(q => q.owner === v.side) ? { text: t('warfare.battle.go'), tone: 'info' } : null;
}

/** Where to go: the zone that needs you, unless you are standing in it. */
export function battleWay(w: World, v: BattleView, me: Soldier): { id: string; x: number; y: number; ours: boolean } | null {
  if (v.phase !== 'fight' || !me.alive) return null;
  const id = wanted(w, v.side, me), z = zoneDef(w, id), hold = v.zones.find(q => q.id === id);
  if (!z || inside(w, me, id) || (hold?.owner === v.side && !hold.by)) return null;
  return { id, x: z.x, y: z.y, ours: hold?.owner === v.side };
}
