/**
 * bounty.ts — prices on heads: who is wanted, what for, the head you bring in, and who gets paid.
 *
 * Built from games that proved it: Hunt: Showdown (whoever carries the bounty shows on everyone's map until they
 * hand it in), RuneScape's Bounty Hunter (a marked target, a skull over the dangerous) and Assassin's Creed
 * Odyssey's mercenaries (your own deeds put hunters on you). The owner's calls (2026-12-18): pay to mark whoever
 * just killed you; the pot goes to whoever brings the head to Haven, not to whoever fires the shot.
 *
 * A price is a stack of lines, each with its own reason:
 *  - 'judge'   the Judge's own contract on a bot, so a soldier alone on the front always has work;
 *  - 'soldier' a wanted poster: a soldier paid for it, and it stays up until someone is paid;
 *  - 'streak'  kills in this life, growing with every one; it ends with the life;
 *  - 'gun'     Most Wanted: holding an Elite gun or better; it goes where the gun goes.
 *
 * Killed by a soldier, a wanted one leaves a head on the body with the whole price on it. Stand over it and hold
 * the use key HEAD_S to take it, carry it (marked on the map) to the Judge, get paid. A head nobody has any more
 * goes back to nothing: the Judge's and the posters' lines go up again. The dead pay no bounties.
 *
 * Randomness from w.rand, time from w.time, every step a ledger row. Pure TypeScript, no DOM: the server runs it too.
 */
import { ELITE_TIER, GUN_TIERS, gunRecord, tierFor } from './guns';
import { findSpot, type ItemInst, placeInBag, release } from './inventory';
import { record } from './ledger';
import { sizer } from './loot';
import { sameParty } from './party';
import { heatAt, TILE } from './rules';
import { canTrade } from './shop';
import type { Soldier, World } from './world';

// ── Numbers, with their reasons ────────────────────────────────────────────
/** Kills in one life that put a price on you, what that pays, and what every further kill adds. */
export const STREAK_KILLS = 3, STREAK_PAY = 75, STREAK_STEP = 25, STREAK_MAX = 1000;
/** Most Wanted: a base for any Elite gun plus 1 Scrap per 50 Kill Points on it ("more points, bigger payout"). */
export const GUN_PAY = 150, GUN_KP_PER_SCRAP = 50, GUN_PAY_MAX = 1500;
/**
 * The Judge keeps this many contracts up, a new one this long after one is paid. About what the same ten minutes of looting earns, plus the
 * hunted one's own loot: more, and a veteran affords a gun finish in under an hour (economy gate).
 */
export const JUDGE_CONTRACTS = 2, JUDGE_PAY: readonly [number, number] = [40, 160], JUDGE_EVERY_S = 4 * 60;
/**
 * Wanted posters: the owner's range is 1,000 to 10 million Scrap. Alone against bots a trip pays 150-250, so the floor
 * is 100 while there are no other players; the fee leaves the game (economy model `posterFee`).
 */
export const POSTER_MIN = 100, POSTER_MAX = 10_000_000, POSTER_FEE = 0.1;
/** A bot you keep killing pays to see you dead: this much, every GRUDGE_KILLS times you kill it. */
export const GRUDGE_KILLS = 2, GRUDGE_PAY = 150;
/** Seconds over the body to take the head, how near, and how long the body keeps it. */
export const HEAD_S = 2, HEAD_REACH = 1.4 * TILE, BODY_S = 3 * 60;
/** How often the map learns where someone is: posters and streaks 10 s, Most Wanted and head carriers 5 s (design doc). */
export const MARK_S = 10, MARK_HOT_S = 5;
/** Alone on the front somebody has to be Most Wanted: one bot gets a gun with a past, again this long after it is lost. */
export const VETERAN_EVERY_S = 20 * 60, VETERAN_KP: readonly [number, number] = [5_000, 9_000];
const VETERAN_NAMES = ['Nine Graves', 'Old Debt', 'Cold Mercy', 'Ash Verdict', 'Last Rites'];
/** Bots go for a head this close, and pick such a soldier's last mark as their next stop this often. */
const BOT_HEAD_RANGE = 10 * TILE, BOT_HUNTS = 0.3;
const SWEEP_S = 0.5;

export interface PriceLine { from: 'judge' | 'soldier' | 'streak' | 'gun'; pay: number; /** Who posted it ('soldier' lines). */ by?: string; byName?: string }
/** A head with its price: on a body, in a bag or in a pile. */
export interface Head { id: number; target: string; name: string; lines: PriceLine[] }
export interface HeadOnBody { head: number; x: number; y: number; until: number }
/** Where a wanted soldier was last reported. */
export interface Mark { x: number; y: number; at: number; /** Carries a head. */ head: boolean; /** Most Wanted. */ gun: boolean }

export interface BountyState {
  /** Lines that stay up until paid ('judge' and 'soldier'), by target id. */
  posted: Map<string, PriceLine[]>;
  heads: Map<number, Head>;
  bodies: HeadOnBody[];
  marks: Map<string, Mark>;
  nextHead: number;
  judgeAt: number;
  /** Serial of the veteran bot's gun while a bot holds it, and when the next one may turn up. */
  veteran: string | null;
  veteranAt: number;
  sweepAt: number;
  /** Who is known to be on a streak (so it is news once). */
  streaks: Set<string>;
  /** `bot|killer` → kills since that bot last paid for a poster. */
  grudges: Map<string, number>;
}
export const createBounties = (): BountyState => ({
  posted: new Map(), heads: new Map(), bodies: [], marks: new Map(), nextHead: 1, judgeAt: 0, veteran: null, veteranAt: 0, sweepAt: 0, streaks: new Set(), grudges: new Map(),
});

// ── What a head is worth ───────────────────────────────────────────────────

export const streakPay = (kills: number): number => (kills < STREAK_KILLS ? 0 : Math.min(STREAK_MAX, STREAK_PAY + STREAK_STEP * (kills - STREAK_KILLS)));
export const gunPay = (kp: number): number => (tierFor(kp) < ELITE_TIER ? 0 : Math.min(GUN_PAY_MAX, GUN_PAY + Math.floor(kp / GUN_KP_PER_SCRAP)));
export const posterFee = (pay: number): number => Math.ceil(pay * POSTER_FEE);
export const total = (lines: readonly PriceLine[]): number => lines.reduce((n, l) => n + l.pay, 0);

/** The most Kill Points on a gun in this soldier's hands. */
export function gunKp(w: World, s: Soldier): number {
  return Math.max(...s.guns.map(g => gunRecord(w.armory, g.serial)?.kp ?? 0));
}

/** Everything on a soldier's head right now, posted lines first. Empty while they are down or a zombie, except what is posted. */
export function linesOn(w: World, s: Soldier): PriceLine[] {
  const lines = [...(w.bounties.posted.get(s.id) ?? [])];
  if (!s.alive || s.risen) return lines;
  const streak = streakPay(s.kills), gun = gunPay(gunKp(w, s));
  if (streak) lines.push({ from: 'streak', pay: streak });
  if (gun) lines.push({ from: 'gun', pay: gun });
  return lines;
}

const headsIn = (w: World, s: Soldier): { inst: ItemInst; head: Head }[] => {
  const out: { inst: ItemInst; head: Head }[] = [];
  for (const inst of s.inv.items.values()) {
    const head = inst.head === undefined ? undefined : w.bounties.heads.get(inst.head);
    if (head) out.push({ inst, head });
  }
  return out;
};
/** The heads a soldier carries. */
export const carried = (w: World, s: Soldier): Head[] => headsIn(w, s).map(h => h.head);

/** What the Judge pays this soldier for this head: never for a poster of their own or their party's, or for a party member. */
export function payFor(w: World, s: Soldier, h: Head): number {
  if (h.target === s.id || sameParty(w, s.id, h.target)) return 0;
  return total(h.lines.filter(l => !ours(w, s, l)));
}
const ours = (w: World, s: Soldier, l: PriceLine) => l.by === s.id || (l.by !== undefined && sameParty(w, s.id, l.by));

// ── Posting ────────────────────────────────────────────────────────────────

/** A poster paid by a player who is on this front: it is theirs to keep (sim/save.ts), whoever it hangs on. */
export const heldByPayer = (w: World, l: PriceLine): boolean => l.from === 'soldier' && l.by !== undefined && w.soldiers.get(l.by)?.bot === false;

/** A poster whose payer has left the front (their head was in somebody's bag then): it is kept with the soldier it hangs on. */
export const payerGone = (w: World, l: PriceLine): boolean => l.from === 'soldier' && l.by !== undefined && !w.soldiers.has(l.by);

/** A soldier leaves this front: what they paid for goes with them, and on their own head only what others here paid stays up. */
export function leaveBoard(w: World, id: string): void {
  for (const [target, lines] of w.bounties.posted) {
    const left = lines.filter(l => l.by !== id && (target !== id || heldByPayer(w, l)));
    if (left.length) w.bounties.posted.set(target, left); else w.bounties.posted.delete(target);
  }
  // Their price on a head nobody has claimed goes too; a head worth nothing any more is gone.
  for (const h of unclaimed(w)) {
    const left = h.lines.filter(l => l.by !== id && !(h.target === id && payerGone(w, l)));
    if (left.length === h.lines.length) continue;
    h.lines = left;
    if (h.lines.length) continue;
    w.bounties.heads.delete(h.id);
    w.bounties.bodies = w.bounties.bodies.filter(q => q.head !== h.id);
    for (const p of w.loot.piles) p.items = p.items.filter(i => i.head !== h.id);
    for (const s of w.soldiers.values()) for (const i of [...s.inv.items.values()]) if (i.head === h.id) release(s.inv, i.uid);
    w.loot.rev++;
  }
}

/** Heads on a body, on the ground or with a bot: until a player bags one, its price is still the payer's. */
export function unclaimed(w: World): Head[] {
  const bagged = new Set([...w.soldiers.values()].filter(o => !o.bot && (o.raid || (o.alive && !o.risen))).flatMap(o => carried(w, o.raid?.away ? { ...o, inv: o.raid.away.inv } : o))); // at the raid's gate, or with their own things at home (sim/raid.ts), it is still theirs
  return [...w.bounties.heads.values()].filter(h => !bagged.has(h));
}

export function putUp(w: World, target: string, line: PriceLine): void {
  const lines = w.bounties.posted.get(target) ?? [];
  const same = lines.find(l => l.from === line.from && l.by === line.by);
  if (same) same.pay += line.pay; else lines.push({ ...line });
  w.bounties.posted.set(target, lines);
}

/** Pay to have someone hunted: any amount from POSTER_MIN of banked Scrap plus the fee, in Haven. False, and nothing changed, when it can't be. */
export function postBounty(w: World, s: Soldier, target: string, pay: number): boolean {
  const t = w.soldiers.get(target);
  if (!t || t === s || !canTrade(s) || sameParty(w, s.id, target) || !Number.isInteger(pay) || pay < POSTER_MIN || pay > POSTER_MAX) return false;
  const fee = posterFee(pay);
  if ((s.scrap ?? 0) < pay + fee) return false;
  s.scrap = s.scrap! - pay - fee;
  putUp(w, target, { from: 'soldier', pay, by: s.id, byName: s.name });
  record(w.ledger, { t: w.time, kind: 'bountyPost', actor: s.id, target, n: pay, x: s.x, y: s.y });
  record(w.ledger, { t: w.time, kind: 'bountyFee', actor: s.id, target, n: fee, x: s.x, y: s.y });
  w.events.push({ type: 'bounty', what: 'posted', target, name: t.name, by: s.id, byName: s.name, pay });
  return true;
}

// ── The kill, the head, the way home ───────────────────────────────────────

/** A soldier killed a soldier (call before the guns change hands). True when the victim had a price on them: the head now carries it. */
export function bountyDeath(w: World, victim: Soldier, killer: Soldier): boolean {
  const b = w.bounties;
  // linesOn reads a living soldier; the victim has just gone down, with this life's kills and guns still on them.
  const lines = linesOn(w, { ...victim, alive: true, risen: null });
  if (victim.bot && !killer.bot) {
    const key = `${victim.id}|${killer.id}`, n = (b.grudges.get(key) ?? 0) + 1;
    b.grudges.set(key, n % GRUDGE_KILLS);
    if (n >= GRUDGE_KILLS) {
      putUp(w, killer.id, { from: 'soldier', pay: GRUDGE_PAY, by: victim.id, byName: victim.name });
      record(w.ledger, { t: w.time, kind: 'bountyPost', actor: victim.id, target: killer.id, n: GRUDGE_PAY, x: victim.x, y: victim.y });
      w.events.push({ type: 'bounty', what: 'posted', target: killer.id, name: killer.name, by: victim.id, byName: victim.name, pay: GRUDGE_PAY });
    }
  }
  if (!lines.length) return false;
  // Bots work for posters only. The Judge's contracts and the Most Wanted are left for players: a bot shooting one
  // takes no head, and what was posted simply stays up for the target's next life.
  if (killer.bot && !paidFor(lines)) return true;
  const head: Head = { id: b.nextHead++, target: victim.id, name: victim.name, lines };
  b.heads.set(head.id, head);
  b.posted.delete(victim.id);
  b.bodies.push({ head: head.id, x: victim.x, y: victim.y, until: w.time + BODY_S });
  w.events.push({ type: 'bounty', what: 'down', target: head.target, name: head.name, by: killer.id, byName: killer.name, pay: total(lines) });
  return true;
}

/** Did somebody pay a poster for this? */
const paidFor = (lines: readonly PriceLine[]): boolean => lines.some(l => l.from === 'soldier');

/** The body with a head on it that this soldier stands over. */
export function bodyInReach(w: World, s: Soldier): HeadOnBody | null {
  let best: HeadOnBody | null = null, bd = HEAD_REACH;
  for (const q of w.bounties.bodies) {
    const d = Math.hypot(q.x - s.x, q.y - s.y);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

/** Is there room in the bag for a head (2 x 2)? */
export const headFits = (w: World, s: Soldier): boolean => !!findSpot(s.inv, sizer(w), { uid: -1, id: 'bounty_sack', qty: 1 });

/** Each step: holding the use key over a body takes the head after HEAD_S. Firing or stepping away starts it over. */
export function headStep(w: World, s: Soldier, dt: number): void {
  const body = s.input.use && !s.input.fire ? bodyInReach(w, s) : null;
  if (!body) { s.cutting = 0; return; }
  s.usePressed = true; // the door beside the body sees no press
  if (s.id !== w.bounties.heads.get(body.head)?.target && !headFits(w, s)) { s.cutting = 0; return; }
  s.cutting = (s.cutting ?? 0) + dt;
  if (s.cutting < HEAD_S) return;
  s.cutting = 0;
  const head = w.bounties.heads.get(body.head)!;
  w.bounties.bodies.splice(w.bounties.bodies.indexOf(body), 1);
  if (head.target === s.id) { goesBack(w, head, s); return; }
  placeInBag(s.inv, sizer(w), { uid: w.loot.uids.n++, id: 'bounty_sack', qty: 1, head: head.id });
  s.invRev = (s.invRev ?? 0) + 1;
  record(w.ledger, { t: w.time, kind: 'headTaken', actor: s.id, target: head.target, n: total(head.lines), x: s.x, y: s.y });
  w.events.push({ type: 'bounty', what: 'taken', target: head.target, name: head.name, by: s.id, byName: s.name, pay: total(head.lines) });
}

/** A head is gone without being paid for: what was posted goes up again; the streak and the gun's price ended with that life. `by` is a target who got their own head back. */
function goesBack(w: World, h: Head, by?: Soldier): void {
  w.bounties.heads.delete(h.id);
  const kept = h.lines.filter(l => l.from === 'judge' || l.from === 'soldier');
  for (const l of kept) putUp(w, h.target, l);
  const t = w.soldiers.get(h.target);
  record(w.ledger, { t: w.time, kind: 'bountyBack', actor: h.target, n: total(kept), x: by?.x ?? t?.x ?? 0, y: by?.y ?? t?.y ?? 0 });
  w.events.push({ type: 'bounty', what: by ? 'escaped' : 'back', target: h.target, name: h.name, pay: total(kept) });
}

/** Hand in every head you are owed for, in Haven. Returns the Scrap paid (0: nothing to hand in, or only your own posters). */
export function turnIn(w: World, s: Soldier): number {
  if (!canTrade(s)) return 0;
  let sum = 0;
  for (const { inst, head } of headsIn(w, s)) {
    const pay = payFor(w, s, head);
    if (!pay) continue;
    release(s.inv, inst.uid);
    w.bounties.heads.delete(head.id);
    for (const l of head.lines) if (ours(w, s, l)) putUp(w, head.target, l); // your own poster stays up for somebody else
    sum += pay;
    s.scrap = (s.scrap ?? 0) + pay;
    record(w.ledger, { t: w.time, kind: 'bountyPaid', actor: s.id, target: head.target, n: pay, x: s.x, y: s.y });
    w.events.push({ type: 'bounty', what: 'paid', target: head.target, name: head.name, by: s.id, byName: s.name, pay, posters: head.lines.filter(l => l.by && !ours(w, s, l)).map(l => l.by!) });
  }
  if (sum) s.invRev = (s.invRev ?? 0) + 1;
  return sum;
}

// ── The clock ──────────────────────────────────────────────────────────────

/** Each step (it does its work twice a second): new contracts, marks, heads nobody has any more, bots cashing in. */
export function bountyTick(w: World): void {
  const b = w.bounties;
  if (w.time < b.sweepAt) return;
  b.sweepAt = w.time + SWEEP_S;
  judge(w);
  veteran(w);

  // Every head must still be somewhere: on a body, in a living bag, or on the ground.
  b.bodies = b.bodies.filter(q => q.until > w.time);
  const found = new Set(b.bodies.map(q => q.head));
  for (const p of w.loot.piles) for (const i of p.items) if (i.head !== undefined) found.add(i.head);
  for (const s of w.soldiers.values()) {
    if (!s.alive || s.risen) continue;
    const mine = headsIn(w, s);
    for (const { inst, head } of mine) {
      if (head.target === s.id) { release(s.inv, inst.uid); s.invRev = (s.invRev ?? 0) + 1; goesBack(w, head, s); } // your own head: you got away
      else found.add(head.id);
    }
    if (s.bot && mine.length && canTrade(s) && !turnIn(w, s)) for (const { inst } of mine) release(s.inv, inst.uid); // no pay in it for them: it goes back up
  }
  for (const h of [...b.heads.values()]) if (!found.has(h.id)) goesBack(w, h);

  for (const [id, s] of w.soldiers) {
    if (s.alive && !s.risen && s.kills >= STREAK_KILLS) {
      if (!b.streaks.has(id)) { b.streaks.add(id); w.events.push({ type: 'bounty', what: 'streak', target: id, name: s.name, pay: streakPay(s.kills) }); }
    } else b.streaks.delete(id);
    mark(w, s);
  }
  for (const id of b.marks.keys()) if (!w.soldiers.has(id)) b.marks.delete(id);
  // Somebody away: what soldiers paid waits for them, the rest ends.
  for (const [id, lines] of b.posted) if (!w.soldiers.has(id)) {
    const waits = lines.filter(l => l.from === 'soldier');
    if (waits.length) b.posted.set(id, waits); else b.posted.delete(id);
  }
}

function mark(w: World, s: Soldier): void {
  const b = w.bounties;
  const head = s.alive && !s.risen && carried(w, s).length > 0, gun = s.alive && !s.risen && gunPay(gunKp(w, s)) > 0;
  if (!s.alive || s.risen || (!head && !gun && !linesOn(w, s).length)) { b.marks.delete(s.id); return; }
  const m = b.marks.get(s.id);
  if (m && m.head === head && m.gun === gun && w.time - m.at < (head || gun ? MARK_HOT_S : MARK_S)) return;
  b.marks.set(s.id, { x: s.x, y: s.y, at: w.time, head, gun });
}

/** The Judge's own contracts: always on bots, so nobody is paid to hunt a player who did nothing. */
function judge(w: World): void {
  const b = w.bounties;
  const isJudge = (l: PriceLine) => l.from === 'judge';
  let up = 0;
  for (const lines of b.posted.values()) if (lines.some(isJudge)) up++;
  for (const h of b.heads.values()) if (h.lines.some(isJudge)) up++;
  const first = b.judgeAt === 0;
  while (up < JUDGE_CONTRACTS && (first || w.time >= b.judgeAt)) {
    const free = [...w.soldiers.values()].filter(s => s.bot && s.alive && !b.posted.get(s.id)?.some(isJudge));
    if (!free.length) return;
    const s = free[Math.floor(w.rand() * free.length)];
    const pay = JUDGE_PAY[0] + 10 * Math.floor(w.rand() * ((JUDGE_PAY[1] - JUDGE_PAY[0]) / 10 + 1));
    putUp(w, s.id, { from: 'judge', pay });
    record(w.ledger, { t: w.time, kind: 'bountyPost', actor: 'judge', target: s.id, n: pay, x: s.x, y: s.y });
    if (!first) w.events.push({ type: 'bounty', what: 'posted', target: s.id, name: s.name, pay });
    b.judgeAt = w.time + JUDGE_EVERY_S;
    up++;
  }
  // Both up: the wait starts when one is paid.
  if (up >= JUDGE_CONTRACTS) b.judgeAt = w.time + JUDGE_EVERY_S;
}

/** One bot comes back with a gun that has a past: Elite, with a full record behind it, theirs to lose and yours to take. */
function veteran(w: World): void {
  const b = w.bounties;
  if (b.veteran) {
    const holder = gunRecord(w.armory, b.veteran)?.holder;
    if (holder && w.soldiers.get(holder)?.bot) return;
    b.veteran = null;
    b.veteranAt = w.time + VETERAN_EVERY_S;
  }
  if (w.time < b.veteranAt) return;
  const bots = [...w.soldiers.values()].filter(s => s.bot && s.alive && !s.risen);
  if (bots.length < 2) return;
  // Out on the hard rings when it can be: worth a journey, and never the first soldier a newcomer meets.
  const far = bots.filter(o => heatAt(o.x, o.y) >= 3), from = far.length ? far : bots;
  const s = from[Math.floor(w.rand() * from.length)];
  const g = gunRecord(w.armory, s.guns[0].serial);
  if (!g) return;
  const kp = VETERAN_KP[0] + Math.floor(w.rand() * (VETERAN_KP[1] - VETERAN_KP[0]));
  // The record adds up: 10 a soldier, 2 a Runner, 1 a Walker (KILL_KP).
  const player = Math.floor(kp * 0.05), runner = Math.floor(kp * 0.1), walker = kp - player * 10 - runner * 2;
  const others = bots.filter(o => o !== s);
  g.kp = kp; g.tier = tierFor(kp);
  const name = g.name = VETERAN_NAMES[Math.floor(w.rand() * VETERAN_NAMES.length)];
  g.kills = { player, runner, walker };
  g.hits = (player + runner + walker) * 5; g.shots = g.hits * 3; g.longestKill = 30 * TILE;
  others.slice(0, 3).forEach((o, i) => { g.victims[o.id] = Math.floor(player / (6 + i * 3)); });
  Object.assign(g.owners[g.owners.length - 1], { named: name, kills: player + runner + walker, kp });
  b.veteran = g.serial;
  record(w.ledger, { t: w.time, kind: 'gunTier', actor: s.id, weapon: g.weapon, serial: g.serial, tier: g.tier, kp, name: GUN_TIERS[g.tier].id, x: s.x, y: s.y });
}

// ── Bots ───────────────────────────────────────────────────────────────────

/** Where a head takes a bot: home with the one it carries, or to a body close by. Null when there is none for it. */
export function botErrand(w: World, s: Soldier): { x: number; y: number; take: boolean } | null {
  const b = w.bounties;
  if (!b.heads.size) return null;
  if (carried(w, s).length) return { x: w.map.size * TILE / 2, y: w.map.size * TILE / 2, take: false };
  let best: HeadOnBody | null = null, bd = BOT_HEAD_RANGE;
  for (const q of b.bodies) {
    const d = Math.hypot(q.x - s.x, q.y - s.y), h = b.heads.get(q.head)!;
    if (d < bd && (h.target === s.id || (paidFor(h.lines) && payFor(w, s, h) > 0))) { bd = d; best = q; }
  }
  return best && headFits(w, s) ? { x: best.x, y: best.y, take: bd < HEAD_REACH * 0.7 } : null;
}

/** Someone a bot would go after: a player with any price or head on them, or anybody there is a poster for. */
export function botWants(w: World, id: string): boolean {
  if (!w.bounties.marks.has(id)) return false;
  return !w.soldiers.get(id)?.bot || paidFor(w.bounties.posted.get(id) ?? []) || carried(w, w.soldiers.get(id)!).length > 0;
}

/** A bot choosing where to go next: now and then, the last place somebody like that was seen. */
export function botHunt(w: World, s: Soldier): Mark | null {
  const marks = [...w.bounties.marks].filter(([id]) => id !== s.id && !sameParty(w, id, s.id) && botWants(w, id));
  if (!marks.length || w.rand() >= BOT_HUNTS) return null;
  return marks[Math.floor(w.rand() * marks.length)][1];
}

/** Used by a save: every head item in a list that still has a price. */
export const headsAmong = (w: World, items: readonly ItemInst[]): Head[] => items.flatMap(i => (i.head === undefined ? [] : w.bounties.heads.get(i.head) ?? []));
