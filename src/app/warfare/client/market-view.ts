/**
 * market-view.ts — the Broker's screen and the Pets page as plain lists (market.component, warfare.component): what
 * is for sale, what of yours he would take and at which prices, your offers, and how near your next pet is.
 * Offline it reads the book itself; online the server's last 'market' message (sim/exchange.ts marketFor).
 */
import { band, EXCHANGE, goodsOf, type Goods, guideOf, type MarketMsg, marketFor, type MarketOffer, taxOn, tradeables, worthOf } from '../sim/exchange';
import { GUN_TIERS } from '../sim/guns';
import { itemDef } from '../sim/items';
import { petDef, type PetId, PETS } from '../sim/pets';
import type { Soldier, World } from '../sim/world';
import { RARITY_COLOR } from './bag-ui';

export type GoodsKind = 'guns' | 'parts' | 'gear' | 'pets';
export const GOODS_KINDS: readonly GoodsKind[] = ['guns', 'parts', 'gear', 'pets'];

/** One square on the Broker's page. */
export interface MarketCell {
  key: string;
  id: string;
  kind: GoodsKind;
  /** i18n key of its name, its picture and its rarity's colour. */
  name: string;
  pic: string;
  color: string;
  /** What one like it usually goes for, and the prices the Broker writes down. */
  guide: number;
  low: number;
  high: number;
  /** An offer on the book: its number, side, price and who put it up. */
  offer?: MarketOffer;
  /** Yours to sell: which thing. */
  mine?: { uid: number } | { pet: PetId };
  /** Its tier's id, once a gun has one worth saying. */
  tier?: string;
  kills?: number;
  skin?: string;
  called?: string;
  atts: readonly string[];
}

export interface MarketView {
  scrap: number;
  closed: MarketMsg['closed'];
  /** Cheapest first; then what nobody sells now, to place an order for. */
  stall: MarketCell[];
  goods: MarketCell[];
  mine: MarketCell[];
  most: number;
  box: { n: number; why: 'sold' | 'bought' | 'back'; name: string; pic: string; scrap?: number }[];
  /** The last prices paid for a thing, oldest first. */
  paid: Record<string, number[]>;
}

export const goodsName = (id: string): string => petDef(id) ? `warfare.pet.${id}` : `warfare.item.${id}`;
export const goodsPic = (id: string): string => `/assets/warfare/icons/${petDef(id) ? 'pet_' : ''}${id}.webp`;
const kindOf = (id: string): GoodsKind => { const d = itemDef(id); return petDef(id) ? 'pets' : d?.gun ? 'guns' : d?.attachment ? 'parts' : 'gear'; };
const colorOf = (id: string): string => RARITY_COLOR[itemDef(id)?.rarity ?? 'epic'];

const cell = (key: string, id: string, guide: number, more: Partial<MarketCell> = {}): MarketCell => {
  const [low, high] = band(guide);
  return { key, id, kind: kindOf(id), name: goodsName(id), pic: goodsPic(id), color: colorOf(id), guide, low, high, atts: [], ...more };
};
const tierName = (tier?: number) => tier ? GUN_TIERS[tier].id : undefined;
const offerCell = (o: MarketOffer) => cell(`o${o.n}`, o.id, o.guide, { offer: o, tier: tierName(o.tier), kills: o.kills, skin: o.skin, called: o.called, atts: o.atts ?? [] });

/** `null` until the server has sent the book. */
export function marketView(w: World, me: Soldier, online: boolean): MarketView | null {
  const m = online ? w.market : marketFor(w, me);
  if (!m) return null;
  const guide = (g: Goods) => online ? Math.round(worthOf(g) * (m.trend[g.id] ?? 1)) : guideOf(w.exchange, g, w.time);
  const asks = m.offers.filter(o => o.side === 'sell' && !o.mine), there = new Set(asks.map(o => o.id));
  const goods: MarketCell[] = [];
  for (const p of me.inv.bag) {
    const g = goodsOf(w, me, { uid: p.uid });
    if (g) goods.push(cell(`u${p.uid}`, g.id, guide(g), {
      mine: { uid: p.uid }, atts: g.gun?.attachments.map(a => a.id) ?? [],
      ...(g.gun ? { tier: tierName(g.gun.tier), kills: Object.values(g.gun.kills).reduce((n, k) => n + (k ?? 0), 0), skin: g.gun.skin, called: g.gun.name ?? undefined } : {}),
    }));
  }
  for (const p of PETS) if (me.pets?.own[p.id]) goods.push(cell(`p${p.id}`, p.id, guide({ id: p.id }), { mine: { pet: p.id } }));
  return {
    scrap: me.scrap ?? 0, closed: m.closed, most: EXCHANGE.slots, paid: m.sold, goods,
    stall: [...asks.map(offerCell), ...tradeables().filter(id => !there.has(id)).map(id => cell(`w${id}`, id, guide({ id }))).sort((a, b) => a.guide - b.guide)],
    mine: m.offers.filter(o => o.mine).map(offerCell),
    box: m.box.map(b => ({ n: b.n, why: b.why, name: goodsName(b.id), pic: b.scrap ? goodsPic('scrap') : goodsPic(b.id), scrap: b.scrap })),
  };
}

/** The next price up or down: a tenth of the usual price at a time, never past what the Broker takes. */
export const stepPrice = (c: Pick<MarketCell, 'guide' | 'low' | 'high'>, price: number, dir: 1 | -1): number =>
  Math.max(c.low, Math.min(c.high, price + dir * Math.max(1, Math.round(c.guide / 10))));
export const youGet = (price: number): number => price - taxOn(price);

export interface PetView { id: PetId; n: number; on: boolean; met: boolean; pic: string; odds: number; sure: number; tries: number }

export const petsView = (me: Soldier): PetView[] => PETS.map(p => {
  const b = me.pets, met = !!b?.met.includes(p.id);
  return { id: p.id, n: b?.own[p.id] ?? 0, on: b?.on === p.id, met, pic: goodsPic(p.id), odds: met ? p.again : p.first, sure: p.sure, tries: b?.tries[p.id] ?? 0 };
});
