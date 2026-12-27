/**
 * home.ts: the Locker's look back at Haven. In the Raid, the Long Night and at the Front it is still the book of your one
 * soldier, so it shows them as they are at home: Scrap, level, skins, pets and record, to look at and not to change.
 *
 * Against the bots that is this device's own save (profile.ts), which nothing out there touches until a trip is over. A
 * server keeps the soldier otherwise and tells the other places nothing of them: then it is what the Locker last knew
 * in Haven, kept for this visit. When neither knows, there are no numbers.
 *
 * And what you did in each place, counted on this device: the save has no field for it.
 */
import { emptyStats, type SoldierStats } from '../sim/ledger';
import type { Trip } from '../sim/places';
import { readDays } from '../sim/fame';
import type { GunRecord } from '../sim/guns';
import { readPets } from '../sim/pets';
import { WEAPONS, type WeaponId } from '../sim/rules';
import { SAVE_VERSION, type SoldierSave } from '../sim/save';
import { levelAt, readSkills } from '../sim/skills';
import { readSkins, type SkinView, skinView } from '../sim/skins';
import { type Soldier, START_KIT, type World } from '../sim/world';
import { type PetView, petsView } from './market-view';

export interface GunTotals { id: WeaponId; shots: number; hits: number; kills: number; zombieKills: number }
export interface Rivals { victims: { name: string; n: number }[]; nemesis: { name: string; n: number } | null }

export interface HomeView extends Rivals {
  scrap: number;
  level: number;
  guns: GunTotals[];
  skins: [SkinView, SkinView];
  pets: PetView[];
  stats: SoldierStats;
  /** What was so when you left Haven, not what is so now: a server has the soldier. */
  left?: boolean;
}

/** What a gun model did in your hands. */
export const gunTotals = (st: SoldierStats, id: WeaponId): GunTotals => ({ ...(st.byWeapon[id] ?? { shots: 0, hits: 0, kills: 0, zombieKills: 0 }), id });

/** Whom you killed most, and who killed you most. Whoever `nameOf` does not know (null) is left out. */
export function rivalsOf(st: SoldierStats, nameOf: (id: string) => string | null): Rivals {
  const top = (rec: Record<string, number>) => Object.entries(rec).sort((a, b) => b[1] - a[1]).flatMap(([id, n]) => { const name = nameOf(id); return name === null ? [] : [{ name, n }]; });
  // Deaths to the dead are folded into one line, whichever zombie did it.
  const killers: Record<string, number> = {};
  for (const [id, n] of Object.entries(st.deathsByKiller)) {
    const k = id.startsWith('z:') ? 'zombie' : id;
    killers[k] = (killers[k] ?? 0) + n;
  }
  return { victims: top(st.killsByVictim).slice(0, 3), nemesis: top(killers)[0] ?? null };
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** A save as it lies on this device (untrusted), read and not touched. Null when there is none, or none we can read. */
export function homeOf(raw: unknown, today: number, nameOf: (id: string) => string | null): HomeView | null {
  const m = raw as (Partial<SoldierSave> & { growth?: unknown }) | null;
  if (!m || typeof m !== 'object' || m.v !== SAVE_VERSION) return null;
  const records = new Map((Array.isArray(m.records) ? m.records : []).filter(g => g && typeof g === 'object').map((g): [string, GunRecord] => [g.serial, g]));
  const guns = START_KIT.map((kit, k) => { const g = Array.isArray(m.guns) ? m.guns[k] : undefined; return g && WEAPONS[g.id] ? { id: g.id, serial: g.serial, ammo: 0 } : { id: kit, serial: '', ammo: 0 }; });
  const skins = readSkins(m.skins, readDays(m.days, today)), stats: SoldierStats = { ...emptyStats(), ...(m.stats && typeof m.stats === 'object' ? m.stats : {}) };
  // skinView and petsView read these few fields of a world and a soldier, and nothing else.
  const w = { armory: { guns: records, nextSerial: 1 } } as unknown as World, s = { guns, skins, pets: readPets(m.pets) } as unknown as Soldier;
  // Down, there is no gun with a coat on it: the one it will wear when you are up again.
  const skin = (k: 0 | 1): SkinView => { const v = skinView(w, s, k); return { ...v, on: records.get(guns[k].serial)?.skin ?? skins[guns[k].id]?.on ?? 'factory' }; };
  return { scrap: count(m.scrap), level: levelAt(readSkills(m.skills, m.growth)?.xp ?? 0), guns: guns.map(g => gunTotals(stats, g.id)), skins: [skin(0), skin(1)], pets: petsView(s), stats, ...rivalsOf(stats, nameOf) };
}

/** Online: what the Locker last knew of your soldier at home, for as long as this visit lasts. */
const LEFT = 'xw.home';
export function keepHome(v: HomeView): void {
  try { sessionStorage.setItem(LEFT, JSON.stringify({ ...v, left: true })); } catch { /* storage blocked: the other places then say to go home and look */ }
}
export function keptHome(): HomeView | null {
  try { return JSON.parse(sessionStorage.getItem(LEFT) || 'null') as HomeView | null; } catch { return null; }
}

/** What you did in each place: raids got out of, nights survived, battles won, bases beaten. */
export type Done = Record<Trip, number>;
const DONE = 'xw.places';
const read = (key: string): Record<string, unknown> => { try { const v = JSON.parse(localStorage.getItem(key) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

/** Your base has its own count, in its own save (frontier/client/game.ts). */
export function readDone(): Done {
  const d = read(DONE), base = read('xw.frontier')['w'] as { wins?: unknown } | undefined;
  return { raid: count(d['raid']), siege: count(d['siege']), battle: count(d['battle']), base: count(base?.wins) };
}
export function countDone(place: Exclude<Trip, 'base'>): void {
  const d = read(DONE);
  try { localStorage.setItem(DONE, JSON.stringify({ ...d, [place]: count(d[place]) + 1 })); } catch { /* storage blocked */ }
}
