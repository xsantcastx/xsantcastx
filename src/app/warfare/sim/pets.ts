/**
 * pets.ts — a small companion that walks with you: a stray (a little dead one), a crow or a drone.
 *
 * Looks only, like the skins (owner, 2026-12-18: pets "follow you, react to your kills, never change damage, speed
 * or armour"). Each comes from one thing you already do, at odds the Pets screen shows, and the first of each is
 * sure to come after a set number of tries (the loot tables' pity rule). A pet is yours for good: it is not in the
 * bag, death does not take it, and a second one of a kind is there to sell on the Exchange.
 *
 * Finds are read from the war ledger, as the daily challenges are, so nothing else in the sim knows about pets.
 * Where a pet walks is drawn by each screen (client/pets3d.ts): the war never collides with one, shoots one or
 * sends its place. Pure TypeScript, no DOM: the server runs it too.
 */
import { type LedgerEntry, record } from './ledger';
import type { Soldier, World } from './world';

export type PetId = 'stray' | 'crow' | 'drone';

export interface PetDef {
  id: PetId;
  /** The rows that give you a try at it. */
  tries: (r: LedgerEntry) => boolean;
  /** One in this many tries, until your first; never more than `sure` tries for it. */
  first: number;
  sure: number;
  /** One in this many tries once you have had one. */
  again: number;
}

/**
 * Sized in play: thirty minutes holds about 40 of the dead, 3 to 6 soldiers and one supply crate worth the run.
 * So the stray comes on the first evening, the crow on the second, and the drone is a week's prize. Spares are ten times
 * rarer than the first, so what the Exchange sells stays rare.
 */
export const PETS: readonly PetDef[] = [
  { id: 'stray', tries: r => r.kind === 'zombieKill', first: 40, sure: 60, again: 400 },
  { id: 'crow', tries: r => r.kind === 'kill' && !r.asZombie, first: 8, sure: 12, again: 80 },
  { id: 'drone', tries: r => r.kind === 'supplyDrop' && r.name === 'opened', first: 4, sure: 6, again: 40 },
];
export const petDef = (id: unknown): PetDef | undefined => PETS.find(p => p.id === id);

/** One soldier's pets: how many of each, the one that is out, tries since the last find, and which they ever found. */
export interface PetBook { own: Partial<Record<PetId, number>>; on: PetId | null; tries: Partial<Record<PetId, number>>; met: PetId[] }
export const noPets = (): PetBook => ({ own: {}, on: null, tries: {}, met: [] });

/** Some bots have one, so you see a crow over a rooftop before you own one. */
export function botPets(id: string): PetBook | undefined {
  const n = Number(id.split('-')[1]), pet = PETS[(n - 1) / 2]?.id;
  return pet && { ...noPets(), own: { [pet]: 1 }, on: pet, met: [pet] };
}

const change = (s: Soldier, b: PetBook): void => {
  s.pets = b;
  s.invRev = (s.invRev ?? 0) + 1; // it goes to its owner with the bag
};

export const petCount = (s: Soldier, id: PetId): number => s.pets?.own[id] ?? 0;

/** A pet becomes theirs. The first one ever comes out by itself: nobody should have to look for it. */
export function givePet(w: World, s: Soldier, id: PetId, how: 'found' | 'traded' = 'found'): void {
  const b = s.pets ?? noPets(), first = !b.met.includes(id);
  change(s, { own: { ...b.own, [id]: petCount(s, id) + 1 }, on: b.met.length ? b.on : id, tries: { ...b.tries, [id]: 0 }, met: first ? [...b.met, id] : b.met });
  if (how === 'traded') return; // the Exchange writes its own row
  record(w.ledger, { t: w.time, kind: 'pet', actor: s.id, name: id, x: s.x, y: s.y });
  w.events.push({ type: 'pet', who: s.id, id, first });
}

/** Take one away (listed on the Exchange). False when they have none. */
export function takePet(s: Soldier, id: PetId): boolean {
  const n = petCount(s, id);
  if (!n) return false;
  const b = s.pets!;
  change(s, { ...b, own: { ...b.own, [id]: n - 1 }, on: b.on === id && n === 1 ? null : b.on });
  return true;
}

/** Call a pet out, or send the one that is out home (null). */
export function callPet(s: Soldier, id: PetId | null): boolean {
  const b = s.pets;
  if (!b || b.on === id || (id && !petCount(s, id))) return false;
  change(s, { ...b, on: id });
  return true;
}

/** Each step: every new row that earns a try gets its roll. */
export function petsTick(w: World): void {
  const rows = w.ledger.pending;
  let i = rows.length;
  while (i > 0 && rows[i - 1].seq > w.petSeq) i--;
  if (i === rows.length) return;
  const news = rows.slice(i);
  w.petSeq = news[news.length - 1].seq;
  for (const r of news) {
    const s = w.soldiers.get(r.actor), p = PETS.find(q => q.tries(r));
    if (!p || !s || s.bot) continue;
    const b = s.pets ?? noPets(), n = (b.tries[p.id] ?? 0) + 1, had = b.met.includes(p.id);
    if (w.rand() < 1 / (had ? p.again : p.first) || (!had && n >= p.sure)) givePet(w, s, p.id);
    else change(s, { ...b, tries: { ...b.tries, [p.id]: n } });
  }
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** A saved book (untrusted): known pets, whole counts, and only a pet they own is out. */
export function readPets(raw: unknown): PetBook | undefined {
  const m = raw as Partial<PetBook> | undefined;
  if (!m || typeof m !== 'object') return undefined;
  const b = noPets();
  for (const { id } of PETS) {
    const n = count(m.own?.[id]), t = m.tries?.[id];
    if (n) b.own[id] = n;
    if (t !== undefined) b.tries[id] = count(t);
    if (n || (Array.isArray(m.met) && m.met.includes(id))) b.met.push(id);
  }
  if (petDef(m.on) && b.own[m.on!]) b.on = m.on!;
  return b;
}
