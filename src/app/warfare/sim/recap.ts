/**
 * recap.ts: the last hour of the war, told from the ledger: who led it, the longest shot, the gun that did most of the
 * work, what the dead cost, and the stories worth telling (a King down, a head paid for, a drop brought home).
 *
 * It keeps its own short notes because the server hands the ledger's rows to storage every few seconds.
 * Pure TypeScript, no DOM: the same on the server and in the browser.
 */
import { ELITE_TIER, gunRecord } from './guns';
import { type LedgerEntry, rowsAfter } from './ledger';
import type { WeaponId } from './rules';
import type { World } from './world';

export const RECAP = {
  /** Seconds it looks back: longer than anybody's visit so far, short enough that tonight's names are on it. */
  span: 3600,
  /** Names and stories on the page. */
  top: 5, stories: 5,
  /** Notes kept; a full front makes about 1,500 kills an hour. */
  keep: 4000, keepStories: 40,
  /** Of the stories shown, at most this many are about a point changing hands: they do so all day. */
  points: 2,
} as const;

export type StoryKind = 'king' | 'bounty' | 'supply' | 'gun' | 'point';
/** `what`: the point taken, or the gun's name; `n`: Scrap, or the gun's tier. */
export interface Story { t: number; kind: StoryKind; id: string; who: string; of?: string; what?: string; weapon?: WeaponId; n?: number }
interface Kill { t: number; id: string; name: string; of: string; ofName: string; m: number; weapon?: WeaponId }
export interface Recap { seq: number; since: number; kills: Kill[]; falls: { t: number; id: string }[]; /** The dead put down, by minute. */ dead: Map<number, number>; stories: Story[] }
export const createRecap = (t: number): Recap => ({ seq: 0, since: t, kills: [], falls: [], dead: new Map(), stories: [] });

function story(w: World, row: LedgerEntry): Story | null {
  const s = w.soldiers.get(row.actor);
  if (!s) return null;
  const by = { t: row.t, id: s.id, who: s.name }, of = row.target ? w.soldiers.get(row.target)?.name : undefined;
  switch (row.kind) {
    case 'kingSlain': return { ...by, kind: 'king', ...(row.weapon ? { weapon: row.weapon } : {}) };
    case 'bountyPaid': return of ? { ...by, kind: 'bounty', of, n: row.n ?? 0 } : null;
    case 'supplyDrop': return row.name === 'kept' ? { ...by, kind: 'supply' } : null;
    case 'gunTier': return (row.tier ?? 0) >= ELITE_TIER && row.weapon ? { ...by, kind: 'gun', weapon: row.weapon, n: row.tier, what: gunRecord(w.armory, row.serial ?? '')?.name ?? '' } : null;
    case 'territory': return row.name?.startsWith('taken:') ? { ...by, kind: 'point', what: row.name.slice(6) } : null;
    default: return null;
  }
}

/** Each step: fold in the new ledger rows. */
export function recapTick(w: World): void {
  const r = w.recap;
  for (const row of rowsAfter(w.ledger, r.seq)) {
    r.seq = row.seq;
    if (row.kind === 'kill' && row.actor !== row.target) {
      const s = w.soldiers.get(row.actor), v = w.soldiers.get(row.target!);
      if (s && v) r.kills.push({ t: row.t, id: s.id, name: s.name, of: v.id, ofName: v.name, m: row.dist ?? 0, ...(row.weapon ? { weapon: row.weapon } : {}) });
      if (r.kills.length > RECAP.keep) r.kills.shift();
    } else if (row.kind === 'death') { r.falls.push({ t: row.t, id: row.actor }); if (r.falls.length > RECAP.keep) r.falls.shift(); }
    else if (row.kind === 'zombieKill') { const m = Math.floor(row.t / 60); r.dead.set(m, (r.dead.get(m) ?? 0) + 1); }
    else {
      const told = story(w, row);
      if (told) { r.stories.push(told); if (r.stories.length > RECAP.keepStories) r.stories.shift(); }
    }
  }
  for (const m of r.dead.keys()) if (m * 60 >= w.time - RECAP.span && m * 60 <= w.time) break; else r.dead.delete(m);
}

export interface RecapView {
  /** Minutes it covers. */
  mins: number;
  /** Soldiers who fell, and dead put down. */
  fallen: number;
  dead: number;
  top: [id: string, name: string, kills: number][];
  me: { place: number; kills: number; deaths: number };
  far: { id: string; name: string; of: string; m: number; weapon: WeaponId } | null;
  gun: { weapon: WeaponId; kills: number } | null;
  /** Newest first, with how many seconds ago. */
  stories: (Omit<Story, 't'> & { ago: number })[];
}

export function recapView(w: World, id: string): RecapView {
  const r = w.recap, from = w.time - RECAP.span, now = <T extends { t: number }>(list: T[]) => list.filter(x => x.t >= from && x.t <= w.time);
  const kills = now(r.kills), falls = now(r.falls), by = new Map<string, [string, string, number]>(), guns = new Map<WeaponId, number>();
  let far: Kill | null = null;
  for (const k of kills) {
    const row = by.get(k.id) ?? [k.id, k.name, 0];
    row[1] = k.name; row[2]++;
    by.set(k.id, row);
    if (!k.weapon) continue;
    guns.set(k.weapon, (guns.get(k.weapon) ?? 0) + 1);
    if (k.m > (far?.m ?? 0)) far = k;
  }
  const all = [...by.values()].sort((a, b) => b[2] - a[2]), gun = [...guns].sort((a, b) => b[1] - a[1])[0];
  let points = 0;
  const stories = now(r.stories).reverse().filter(s => s.kind !== 'point' || ++points <= RECAP.points).slice(0, RECAP.stories);
  return {
    mins: Math.max(1, Math.round(Math.min(RECAP.span, Math.max(0, w.time - r.since)) / 60)),
    fallen: falls.length, dead: [...r.dead].reduce((n, [m, c]) => (m * 60 > from - 60 && m * 60 <= w.time ? n + c : n), 0),
    top: all.slice(0, RECAP.top),
    me: { place: all.findIndex(k => k[0] === id) + 1, kills: by.get(id)?.[2] ?? 0, deaths: falls.filter(f => f.id === id).length },
    far: far?.weapon ? { id: far.id, name: far.name, of: far.ofName, m: Math.round(far.m), weapon: far.weapon } : null,
    gun: gun ? { weapon: gun[0], kills: gun[1] } : null,
    stories: stories.map(({ t, ...s }) => ({ ...s, ago: Math.round(w.time - t) })),
  };
}
