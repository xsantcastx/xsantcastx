/**
 * skins.ts — gun skins, bought with kills: every kill with a gun is one to spend on that gun's next skin.
 *
 * (Owner, 2026-12-23: "skins needs to be purchased by gun kills to upgrade the skin of the gun".) Each gun model has
 * its own ladder and its own count, as Call of Duty's camos do, because the gun in your hands is lost when you die:
 * the kills and the skins are yours for good, and every such gun you pick up unpainted wears the skin you chose.
 * A painted gun keeps its paint, so whoever takes it off your body carries your colours. Looks only: a skin never
 * changes a number in a fight. Pure TypeScript, no DOM: the server runs it too.
 */
import { type GunRecord, gunRecord } from './guns';
import type { Rarity } from './items';
import { record } from './ledger';
import { WEAPONS, type WeaponId } from './rules';
import type { Soldier, World } from './world';

/** What is painted over the plain colour (client/fx/gun-finish.ts). */
export type Pattern = 'woodland' | 'digital' | 'tiger' | 'contour' | 'hazard' | 'carbon' | 'damascus' | 'cinder';
/**
 * `rarity`: a plain skin glows, sparkles and colours its shots from rare up (client/fx/gun-skins.ts). A patterned one has
 * a second colour instead.
 */
export interface Skin { id: string; color: string; kills: number; rarity: Rarity; pattern?: Pattern; color2?: string }

/**
 * In the order you buy them; saves count how many you bought, so new ones only ever go at the end. The first comes on
 * the first evening; the seven plain ones on one gun take 3,075 kills.
 */
export const SKINS: readonly Skin[] = [
  { id: 'factory', color: '#5b544a', kills: 0, rarity: 'common' },
  { id: 'ash', color: '#8d877c', kills: 25, rarity: 'common' },
  { id: 'moss', color: '#4e5a32', kills: 50, rarity: 'uncommon' },
  { id: 'rust', color: '#8a3f1e', kills: 100, rarity: 'rare' },
  { id: 'bone', color: '#d9ccb0', kills: 200, rarity: 'rare' },
  { id: 'night', color: '#2a1648', kills: 400, rarity: 'epic' },
  { id: 'ember', color: '#c4541f', kills: 800, rarity: 'legendary' },
  { id: 'blood', color: '#6e1717', kills: 1500, rarity: 'legendary' },
  // The patterned ones, for a gun you stay with. Each must cost more than the last, but only just: doubling on would
  // ask 384,000 kills for the eighth. This way each is about as far off as Blood was, and never further.
  { id: 'woodland', color: '#47502f', color2: '#3a2c1f', kills: 1525, pattern: 'woodland', rarity: 'epic' },
  { id: 'digital', color: '#737a76', color2: '#3c4549', kills: 1550, pattern: 'digital', rarity: 'epic' },
  { id: 'tiger', color: '#857047', color2: '#15120e', kills: 1575, pattern: 'tiger', rarity: 'epic' },
  { id: 'contour', color: '#33403d', color2: '#c2ac78', kills: 1600, pattern: 'contour', rarity: 'epic' },
  { id: 'hazard', color: '#b87f14', color2: '#161310', kills: 1625, pattern: 'hazard', rarity: 'epic' },
  { id: 'carbon', color: '#5a616c', color2: '#22252b', kills: 1650, pattern: 'carbon', rarity: 'epic' },
  { id: 'damascus', color: '#979da6', color2: '#53565c', kills: 1675, pattern: 'damascus', rarity: 'epic' },
  { id: 'cinder', color: '#2a211d', color2: '#ff5a14', kills: 1700, pattern: 'cinder', rarity: 'epic' },
];

/** One soldier's skins for one gun model: kills left to spend, how many skins are bought, and the one they wear. */
export interface GunSkins { kills: number; bought: number; on: string }
export type SkinBook = Partial<Record<WeaponId, GunSkins>>;

/**
 * The skin of one day on the leaderboard (sim/fame.ts): 'day-20445'. Won, never bought, and it fits every gun. Each day
 * has its own colour: the golden angle keeps any two days near each other far apart on the wheel.
 */
export const daySkin = (day: number): string => `day-${day}`;
const dayOfSkin = (id: string | undefined): number | null => { const m = /^day-(\d{1,6})$/.exec(id ?? ''); return m ? Number(m[1]) : null; };
const wonSkin = (s: Soldier, id: string): boolean => { const d = dayOfSkin(id); return d !== null && !!s.days?.includes(d); };
function dayColour(day: number): string {
  const h = (day * 137.508) % 360, a = 0.62 * 0.44;
  // hsl(h, 62%, 44%): bright enough to be known across a street, dark enough for Ashfall.
  return `#${[0, 8, 4].map(n => { const k = (n + h / 30) % 12; return Math.round(255 * (0.44 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join('')}`;
}

export function skinDef(id: string | undefined): Skin | undefined {
  const day = dayOfSkin(id);
  return day === null ? SKINS.find(s => s.id === id) : { id: daySkin(day), color: dayColour(day), kills: 0, rarity: 'epic' };
}

const bookOf = (s: Soldier, weapon: WeaponId): GunSkins => s.skins?.[weapon] ?? { kills: 0, bought: 0, on: 'factory' };

/** What the Skins screen shows for the gun in a hand. */
export interface SkinView { kills: number; owned: readonly string[]; on: string; next: Skin | null }
export function skinView(w: World, s: Soldier, hand: 0 | 1): SkinView {
  const b = bookOf(s, s.guns[hand].id);
  return { kills: b.kills, owned: SKINS.slice(0, b.bought + 1).map(k => k.id), on: gunRecord(w.armory, s.guns[hand].serial)?.skin ?? 'factory', next: SKINS[b.bought + 1] ?? null };
}

/** A kill with this gun that counted: one more to spend. Says so once, when the next skin comes within reach. */
export function skinKill(w: World, s: Soldier, serial: string): void {
  const g = gunRecord(w.armory, serial);
  if (!g || s.bot) return;
  const b = bookOf(s, g.weapon), next = SKINS[b.bought + 1];
  s.skins = { ...s.skins, [g.weapon]: { ...b, kills: b.kills + 1 } };
  s.invRev = (s.invRev ?? 0) + 1; // the count goes to its owner with the bag
  if (next && b.kills + 1 === next.kills) w.events.push({ type: 'skinReady', victim: s.id, weapon: g.weapon, name: next.id });
}

/** Buy the next skin for the gun in a hand, and put it on. False, with nothing changed, for any other or too few kills. */
export function buySkin(w: World, s: Soldier, hand: 0 | 1, id: string): boolean {
  const { id: weapon, serial } = s.guns[hand], b = bookOf(s, weapon), next = SKINS[b.bought + 1];
  if (!s.alive || s.risen || !next || next.id !== id || b.kills < next.kills) return false;
  s.skins = { ...s.skins, [weapon]: { ...b, kills: b.kills - next.kills, bought: b.bought + 1 } };
  record(w.ledger, { t: w.time, kind: 'buySkin', actor: s.id, name: id, n: next.kills, weapon, serial, x: s.x, y: s.y });
  return paintGun(w, s, hand, id);
}

/** Paint the gun in a hand (0 main, 1 sidearm) with a skin you own for it; the next one you pick up wears it too. */
export function paintGun(w: World, s: Soldier, hand: 0 | 1, id: string): boolean {
  const g = gunRecord(w.armory, s.guns[hand].serial);
  if (!g || !s.alive || s.risen || (g.skin ?? 'factory') === id) return false;
  const b = bookOf(s, g.weapon), at = SKINS.findIndex(k => k.id === id);
  if (!wonSkin(s, id) && (at < 0 || at > b.bought)) return false;
  s.skins = { ...s.skins, [g.weapon]: { ...b, on: id } };
  if (id === 'factory') delete g.skin; else g.skin = id;
  record(w.ledger, { t: w.time, kind: 'paint', actor: s.id, name: id, serial: g.serial, weapon: g.weapon, x: s.x, y: s.y });
  return true;
}

/** An unpainted gun that comes into your hands wears the skin you chose for that model. */
export function wearSkins(w: World, s: Soldier): void {
  for (const { id, serial } of s.guns) {
    const g = gunRecord(w.armory, serial), on = bookOf(s, id).on;
    if (g && !g.skin && on !== 'factory') g.skin = on;
  }
}

/**
 * One bot in seven carries a gun that glows: beat them and it is yours until you die, so the best skins are seen, and
 * held, long before they are earned. Out of a hundred: 5 Rust, 4 Bone, 3 Night, 1 Ember, 1 Blood.
 */
const CARRIED: readonly (readonly [string, number])[] = [['rust', 5], ['bone', 4], ['night', 3], ['ember', 1], ['blood', 1]];
export function paintBotGun(g: GunRecord): void {
  // From the gun's serial, not the front's dice: the fights that follow stay as they were.
  let h = 7;
  for (let i = 0; i < g.serial.length; i++) h = Math.imul(h ^ g.serial.charCodeAt(i), 0x01000193) >>> 0;
  let roll = ((h ^ (h >>> 15)) >>> 0) % 100;
  for (const [id, n] of CARRIED) { if (roll < n) { g.skin = id; return; } roll -= n; }
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** A saved book (untrusted): known guns, whole counts, and never a skin that was not bought or won (`days`). */
export function readSkins(raw: unknown, days: readonly number[] = []): SkinBook {
  const out: SkinBook = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const weapon of Object.keys(WEAPONS) as WeaponId[]) {
    const b = (raw as Record<string, Partial<GunSkins> | undefined>)[weapon];
    if (!b || typeof b !== 'object') continue;
    const bought = Math.min(count(b.bought), SKINS.length - 1), at = SKINS.findIndex(k => k.id === b.on);
    out[weapon] = { kills: count(b.kills), bought, on: (at > 0 && at <= bought) || days.includes(dayOfSkin(b.on) ?? -1) ? b.on! : 'factory' };
  }
  return out;
}
