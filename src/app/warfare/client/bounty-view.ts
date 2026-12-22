/**
 * bounty-view.ts — what a player may know about the bounties (sim/bounty.ts), read once for the Locker's tab, Haven's
 * board, the map and the arrow, so they never disagree. Positions are the last report, never where someone really is.
 */
import { bodyInReach, carried, type Head, linesOn, payFor, posterFee, POSTER_MIN, type PriceLine, total } from '../sim/bounty';
import { GUN_TIERS, gunRecord } from '../sim/guns';
import { sameParty } from '../sim/party';
import { HAVEN_KEEPERS, MAP_PX, TILE } from '../sim/rules';
import { statsOf } from '../sim/ledger';
import { canTrade } from '../sim/shop';
import type { Soldier, World } from '../sim/world';
import type { MapMark } from './bounty-art';

export const JUDGE = (() => { const k = HAVEN_KEEPERS.find(q => q.id === 'judge')!; return { x: MAP_PX / 2 + k.dx * TILE, y: MAP_PX / 2 + k.dy * TILE }; })();

/** One poster on the board. */
export interface Wanted {
  id: string;
  name: string;
  /** What you would be paid. */
  pay: number;
  /** Holds an Elite gun or better: its name, weapon and tier. */
  gun: { name: string | null; weapon: string; tier: string } | null;
  why: PriceLine[];
  /** Whose head they carry, if any: kill them and it is yours. */
  sack: string | null;
  /** Their own head lies on a body out there. */
  body: { x: number; y: number; left: number } | null;
  /** Last report. */
  seen: { x: number; y: number; ago: number } | null;
}

export interface BountyView {
  wanted: Wanted[];
  /** Heads in your bag, and what the Judge owes you for them. */
  heads: { name: string; pay: number }[];
  due: number;
  /** What is on your own head. */
  onMe: { pay: number; why: PriceLine[] };
  /** Who you can put a price on: whoever killed you most first. */
  targets: { id: string; name: string; killedYou: number }[];
  open: boolean;
  scrap: number;
  min: number;
  hunting: string | null;
  /** Your totals. */
  paid: { heads: number; scrap: number };
}

const mine = (w: World, me: Soldier, lines: PriceLine[]) => lines.filter(l => l.by !== me.id && !(l.by && sameParty(w, me.id, l.by)));

/** Everybody with a price or a head on them, dearest first. */
export function wantedList(w: World, me: Soldier): Wanted[] {
  const out: Wanted[] = [];
  const b = w.bounties;
  for (const s of w.soldiers.values()) {
    if (s === me || sameParty(w, me.id, s.id)) continue;
    const q = b.bodies.find(x => b.heads.get(x.head)?.target === s.id);
    const head = q && b.heads.get(q.head)!;
    const sacks: Head[] = s.alive && !s.risen ? carried(w, s) : [];
    const why = [...linesOn(w, s), ...(head?.lines ?? [])];
    const pay = total(mine(w, me, why)) + sacks.reduce((n, h) => n + payFor(w, me, h), 0);
    if (!pay && !why.length) continue;
    const g = s.guns.map(x => gunRecord(w.armory, x.serial)).find(x => x && why.some(l => l.from === 'gun') && s.alive && x.tier >= 3);
    const m = b.marks.get(s.id);
    out.push({
      id: s.id, name: s.name, pay, why, sack: sacks[0]?.name ?? null,
      gun: g ? { name: g.name, weapon: g.weapon, tier: GUN_TIERS[g.tier].id } : null,
      body: q ? { x: q.x, y: q.y, left: q.until - w.time } : null,
      seen: m ? { x: m.x, y: m.y, ago: Math.max(0, w.time - m.at) } : null,
    });
  }
  return out.sort((x, y) => y.pay - x.pay || x.name.localeCompare(y.name));
}

export function bountyView(w: World, me: Soldier, hunting: string | null): BountyView {
  const heads = carried(w, me).map(h => ({ name: h.name, pay: payFor(w, me, h) }));
  const st = statsOf(w.ledger, me.id), why = linesOn(w, me);
  return {
    wanted: wantedList(w, me), heads, due: heads.reduce((n, h) => n + h.pay, 0), onMe: { pay: total(why), why },
    targets: [...w.soldiers.values()].filter(s => s !== me && !sameParty(w, me.id, s.id))
      .map(s => ({ id: s.id, name: s.name, killedYou: st.deathsByKiller[s.id] ?? 0 })).sort((a, b) => b.killedYou - a.killedYou || a.name.localeCompare(b.name)),
    open: canTrade(me), scrap: me.scrap ?? 0, min: POSTER_MIN, hunting, paid: { heads: st.headsPaid, scrap: st.bountyScrap },
  };
}

/** Amounts offered for a poster: what you can pay with the fee, up to four round ones, never fewer than the smallest. */
export function posterAmounts(scrap: number): number[] {
  const can = [100, 250, 500, 1000, 2500, 5000, 10_000, 50_000, 100_000, 1_000_000, 10_000_000].filter(n => n + posterFee(n) <= scrap);
  return can.length ? can.slice(-4) : [POSTER_MIN];
}

/** What goes on the map. */
export function mapMarks(w: World, me: Soldier, hunting: string | null): MapMark[] {
  return wantedList(w, me).flatMap(p => {
    const at = p.body ?? p.seen;
    return at ? [{ x: at.x, y: at.y, kind: p.body || p.sack ? 'head' as const : p.gun ? 'gun' as const : 'poster' as const, pay: p.pay, on: p.id === hunting }] : [];
  });
}

/** The head within reach, and what it pays you (null pay: it is your own). */
export function headHere(w: World, me: Soldier): { name: string; pay: number; own: boolean } | null {
  const q = bodyInReach(w, me), h = q && w.bounties.heads.get(q.head);
  return h ? { name: h.name, pay: payFor(w, me, h), own: h.target === me.id } : null;
}
