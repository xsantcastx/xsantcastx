/**
 * party.ts — parties of up to four soldiers on one front (owner, 2026-12-18: "easy to party up and
 * play as a team if they want").
 *
 * Pure TypeScript, no DOM: the server runs these rules, so a client can never claim a party it is not
 * in. One click invites; the invitee accepts or declines; anyone can leave. A friend
 * who comes by your invite link is in at once: the link was the invite, and opening it the yes. Party members cannot hurt
 * each other (world.ts asks `sameParty` before a shot lands), see each other on the minimap even out of
 * sight (position only), and share one party kill count. Every create, invite, join and leave is a
 * ledger row.
 *
 * On a server all rooms share one `Parties`, so a member may be in another place than this world (game-server/src/party-book.ts).
 */
import { record } from './ledger';
import type { World } from './world';

export const PARTY_MAX = 4;
/** An invite lapses after this many seconds. */
export const INVITE_TTL_S = 30;

export interface Party {
  id: string;
  /** The soldier who made it; passes to the next member when the leader leaves. */
  leader: string;
  /** In join order, leader first. */
  members: string[];
  /** Kills made by any member while in the party. */
  kills: number;
  zombieKills: number;
}

export interface Invite {
  from: string;
  until: number;
}

export interface Parties {
  byId: Map<string, Party>;
  /** Soldier id → party id. */
  of: Map<string, string>;
  /** Invitee id → the one live invite they hold. */
  invites: Map<string, Invite>;
  next: number;
}

export type InviteResult = 'sent' | 'self' | 'missing' | 'already' | 'inParty' | 'full' | 'busy';

export const createParties = (): Parties => ({ byId: new Map(), of: new Map(), invites: new Map(), next: 1 });

export function partyOf(w: World, id: string): Party | null {
  const pid = w.parties.of.get(id);
  return pid ? w.parties.byId.get(pid) ?? null : null;
}

/** True when both are in the same party (never for a soldier and themself). */
export function sameParty(w: World, a: string, b: string): boolean {
  if (a === b) return false;
  // Zombies vs Humans: the living are one side, the dead the other (sim/siege.ts).
  if (w.siege) return !!w.soldiers.get(a)?.risen === !!w.soldiers.get(b)?.risen;
  if (w.battle) return w.battle.side.get(a) === w.battle.side.get(b);
  const pa = w.parties.of.get(a);
  return !!pa && pa === w.parties.of.get(b);
}

/** The live invite this soldier holds, if any. */
export function inviteFor(w: World, id: string): Invite | null {
  const inv = w.parties.invites.get(id);
  if (!inv) return null;
  if (w.time > inv.until || !w.soldiers.has(inv.from)) { w.parties.invites.delete(id); return null; }
  return inv;
}

/** `from` invites `to` into their party (a new one is made on accept when `from` has none). */
export function invite(w: World, from: string, to: string): InviteResult {
  if (from === to) return 'self';
  const a = w.soldiers.get(from), b = w.soldiers.get(to);
  if (!a || !b) return 'missing';
  const mine = partyOf(w, from);
  if (mine && mine === partyOf(w, to)) return 'already';
  if (w.parties.of.has(to)) return 'inParty';
  if (mine && mine.members.length >= PARTY_MAX) return 'full';
  const held = inviteFor(w, to);
  if (held && held.from !== from) return 'busy';
  w.parties.invites.set(to, { from, until: w.time + INVITE_TTL_S });
  record(w.ledger, { t: w.time, kind: 'partyInvite', actor: from, target: to, x: a.x, y: a.y, ...(mine ? { party: mine.id } : {}) });
  return 'sent';
}

/** `to` takes the invite they hold. Returns the party joined, or null (no invite, lapsed, full, taken). */
export function accept(w: World, to: string): Party | null {
  const inv = inviteFor(w, to);
  w.parties.invites.delete(to);
  return inv ? join(w, to, inv.from) : null;
}

/** `to` joins the party of `from`, which is made now when there is none. Null when either is gone, `to` is in a party, or it is full. `afar`: `from` is in another place of the same server. */
export function join(w: World, to: string, from: string, afar = false): Party | null {
  const me = w.soldiers.get(to), host = w.soldiers.get(from);
  if (to === from || !me || (!host && !afar) || w.parties.of.has(to)) return null;
  let p = partyOf(w, from);
  if (p && p.members.length >= PARTY_MAX) return null;
  if (!p) {
    p = { id: `p${w.parties.next++}`, leader: from, members: [from], kills: 0, zombieKills: 0 };
    w.parties.byId.set(p.id, p);
    w.parties.of.set(from, p.id);
    record(w.ledger, { t: w.time, kind: 'partyCreate', actor: from, party: p.id, x: host?.x ?? 0, y: host?.y ?? 0 });
  }
  p.members.push(to);
  w.parties.invites.delete(to);
  w.parties.of.set(to, p.id);
  record(w.ledger, { t: w.time, kind: 'partyJoin', actor: to, target: from, party: p.id, x: me.x, y: me.y });
  return p;
}

/** `to` turns the invite down. Returns who sent it, or null when there was none. */
export function decline(w: World, to: string): string | null {
  const inv = inviteFor(w, to);
  w.parties.invites.delete(to);
  return inv ? inv.from : null;
}

/**
 * `id` leaves their party (or is gone from the front). A party left with one soldier disbands.
 * Returns the party as it was left (empty members when disbanded), or null when they were in none.
 */
export function leave(w: World, id: string): Party | null {
  for (const [to, inv] of w.parties.invites) if (inv.from === id || to === id) w.parties.invites.delete(to);
  const p = partyOf(w, id);
  if (!p) return null;
  const out = (who: string) => {
    const s = w.soldiers.get(who);
    p.members = p.members.filter(m => m !== who);
    w.parties.of.delete(who);
    record(w.ledger, { t: w.time, kind: 'partyLeave', actor: who, party: p.id, x: s?.x ?? 0, y: s?.y ?? 0 });
  };
  out(id);
  if (p.leader === id && p.members.length) p.leader = p.members[0];
  if (p.members.length === 1) out(p.members[0]);
  if (!p.members.length) w.parties.byId.delete(p.id);
  return p;
}

/** A member made a kill: the whole party's count goes up. */
export function partyKill(w: World, killer: string, zombie: boolean): void {
  const p = partyOf(w, killer);
  if (!p) return;
  if (zombie) p.zombieKills++; else p.kills++;
}
