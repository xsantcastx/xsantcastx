/**
 * war-view.ts — the war for the city as this player may know it: who holds each point and what it pays, their banners,
 * today's board, tonight's skin and the Hall of Fame. The Locker's War tab, the map and the poles all read from here.
 */
import { type FameView, fameView } from '../sim/fame';
import { daySkin, skinDef } from '../sim/skins';
import { nextDayIn } from '../sim/challenges';
import { BANNERS, bannerOf, hasBanner, holdsIt, incomeOf, payOf, TERRITORIES } from '../sim/territory';
import type { Soldier, World } from '../sim/world';

export const ownsPoint = (w: World, i: number, id: string): boolean => holdsIt(w, w.territory.holds[i], id);
/** The board and the Hall: worked out here when the war runs in this browser, the server's word otherwise. */
export const fameFor = (w: World, id: string): FameView => w.fameTold ?? fameView(w, id);

export interface PointRow { id: string; side: 'mine' | 'foe' | 'none'; name: string; pay: number; on: boolean }
export interface BannerRow { id: string; have: boolean; on: boolean; need: number; day: boolean }
export interface DaySkinRow { id: string; color: string; day: number; on: boolean }
export interface WarView {
  points: PointRow[];
  income: number;
  caps: number;
  banners: BannerRow[];
  fame: FameView;
  tonight: string;
  /** Seconds until the board is wiped. */
  left: number;
  days: DaySkinRow[];
}

/** Newest day skins shown. */
const SHOWN_DAYS = 6;

export function warView(w: World, me: Soldier, going: string | null, wearing: string | undefined): WarView {
  const fame = fameFor(w, me.id), flag = bannerOf(me);
  const colour = (day: number) => skinDef(daySkin(day))!.color;
  return {
    points: TERRITORIES.map((d, i) => {
      const h = w.territory.holds[i];
      return { id: d.id, side: !h.by ? 'none' : ownsPoint(w, i, me.id) ? 'mine' : 'foe', name: h.by ? h.name : '', pay: payOf(d), on: going === d.id };
    }),
    income: incomeOf(w, me.id), caps: flag.caps,
    banners: BANNERS.map(b => ({ id: b.id, have: hasBanner(me, b), on: flag.on === b.id, need: b.caps, day: !!b.day })),
    fame, tonight: colour(fame.day), left: nextDayIn(w.time),
    days: [...(me.days ?? [])].reverse().slice(0, SHOWN_DAYS).map(day => ({ id: daySkin(day), color: colour(day), day, on: wearing === daySkin(day) })),
  };
}
