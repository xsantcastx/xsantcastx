/**
 * wanted.ts: everybody with a price or a head on them, as one player may know it. Read by the board, the map and the
 * arrow (client/bounty-view.ts), and worked out by the server for each player online (sim/online.ts).
 */
import { carried, type Head, linesOn, payFor, type PriceLine, total } from './bounty';
import { GUN_TIERS, gunRecord } from './guns';
import { sameParty } from './party';
import type { Soldier, World } from './world';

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

const mine = (w: World, me: Soldier, lines: PriceLine[]) => lines.filter(l => l.by !== me.id && !(l.by && sameParty(w, me.id, l.by)));

/** Everybody with a price or a head on them, dearest first. */
export function wantedList(w: World, me: Soldier): Wanted[] {
  if (w.told) { // online: the server's list, a little older
    const age = Math.max(0, w.time - w.told.at);
    return w.told.wanted.map(p => ({ ...p, body: p.body && { ...p.body, left: p.body.left - age }, seen: p.seen && { ...p.seen, ago: p.seen.ago + age } }));
  }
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
