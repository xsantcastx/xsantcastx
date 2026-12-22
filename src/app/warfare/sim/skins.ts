/**
 * skins.ts — gun finishes: bought from Mags with banked Scrap, yours for good, put on any gun you hold.
 *
 * Looks only: a finish never changes a number in a fight. You own the finish, not one painted gun, so dying costs
 * you the gun and never the thing you saved up for; the gun itself keeps its paint, so whoever takes it off your
 * body carries your colours. Prices follow the economy model (scripts/warfare-studio/economy/model.json).
 * Pure TypeScript, no DOM: the server runs it too.
 */
import { gunRecord } from './guns';
import { record } from './ledger';
import { canTrade } from './shop';
import type { Soldier, World } from './world';

export interface Skin { id: string; color: string; price: number }

/** Factory is everyone's. Two cheap ones for the first evening, two for a week, two to show off. */
export const SKINS: readonly Skin[] = [
  { id: 'factory', color: '#5b544a', price: 0 },
  { id: 'ash', color: '#8d877c', price: 600 },
  { id: 'moss', color: '#4e5a32', price: 600 },
  { id: 'rust', color: '#8a3f1e', price: 1200 },
  { id: 'bone', color: '#d9ccb0', price: 2500 },
  { id: 'night', color: '#1f2633', price: 2500 },
  { id: 'ember', color: '#c4541f', price: 6000 },
  { id: 'blood', color: '#6e1717', price: 15000 },
];

export const skinDef = (id: string | undefined): Skin | undefined => SKINS.find(s => s.id === id);
export const ownsSkin = (s: Soldier, id: string): boolean => id === 'factory' || !!s.skins?.includes(id);

/** Buy a finish. False, with nothing changed, when it is owned, too dear, or you are not in Haven. */
export function buySkin(w: World, s: Soldier, id: string): boolean {
  const k = skinDef(id);
  if (!k || ownsSkin(s, id) || !canTrade(s) || (s.scrap ?? 0) < k.price) return false;
  s.scrap = (s.scrap ?? 0) - k.price;
  s.skins = [...(s.skins ?? []), id];
  record(w.ledger, { t: w.time, kind: 'buySkin', actor: s.id, name: id, n: k.price, x: s.x, y: s.y });
  return true;
}

/** Paint the gun in a hand (0 main, 1 sidearm) with a finish you own. */
export function paintGun(w: World, s: Soldier, hand: 0 | 1, id: string): boolean {
  const g = gunRecord(w.armory, s.guns[hand].serial);
  if (!g || !s.alive || s.risen || !skinDef(id) || !ownsSkin(s, id) || (g.skin ?? 'factory') === id) return false;
  if (id === 'factory') delete g.skin; else g.skin = id;
  record(w.ledger, { t: w.time, kind: 'paint', actor: s.id, name: id, serial: g.serial, weapon: g.weapon, x: s.x, y: s.y });
  return true;
}
