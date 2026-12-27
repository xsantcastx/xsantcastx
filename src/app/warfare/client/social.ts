/**
 * social.ts — chat and parties on the client, offline or online behind one interface.
 *
 *  - LocalSocial (offline, the default today): the sim's own party and chat rules (sim/party.ts,
 *    sim/chat.ts) run in the browser against the stand-in bots. Bots post a short canned line in Front
 *    now and then, and one of them (Rook) takes party invites so the whole flow can be played.
 *  - NetSocial (a front server is set, net.ts): everything goes to the server, which decides; this
 *    side only shows what comes back.
 * Mute is the player's own: a list of names kept in this browser, filtered before a line is shown.
 */
import { CHAT_MAX, cleanChat, createBucket, maskProfanity, recordChat, takeToken, type ChatBucket, type ChatChannel } from '../sim/chat';
import { accept, decline, invite as sendInvite, inviteFor, leave, partyOf, type InviteResult } from '../sim/party';
import type { Mode } from '../sim/places';
import type { ChatLineMsg, InviteMsg, MateView, PartyView, SysMsg } from '../sim/protocol';
import type { WarEvent, World } from '../sim/world';
import { type Mate, type MateCall, Mates } from './mates';
import type { FrontNet } from './net';

export type Translate = (key: string, vars?: Record<string, string | number>) => string;

export interface ChatLine {
  n: number;
  ch: ChatChannel | 'sys';
  name: string;
  text: string;
  /** System lines about your party are drawn in the party colour. */
  party?: boolean;
}

export interface PartyMember { id: string; name: string; x: number; y: number; alive: boolean; me: boolean }
/** `away`: those who are not beside you, in another place of the one world. */
export interface PartyInfo { members: PartyMember[]; away: Mate[]; kills: number; zombieKills: number }
export interface PendingInvite { from: string; name: string; until: number }
export interface FrontSoldier { id: string; name: string }

const LOG_KEEP = 80;
const MUTE_KEY = 'xw.mute';
/** Canned bot lines in Front (warfare.chat.bot.N). */
const BOT_LINES = 10;
/** The stand-in bot that takes party invites offline. */
const FRIENDLY_BOT = 'Rook';

export abstract class Social {
  lines: ChatLine[] = [];
  /** Rises on every change the chat panel or the Locker must redraw for. */
  version = 0;
  pending: PendingInvite | null = null;
  /** Who came into your party, or you into theirs: also said out loud under the notice (game.ts). */
  onNews: ((line: string) => void) | null = null;
  private count = 0;
  private readonly muted: Set<string>;

  constructor(protected readonly t: Translate, protected readonly meId: string) {
    let saved: string[] = [];
    try { saved = JSON.parse(localStorage.getItem(MUTE_KEY) || '[]'); } catch { /* storage blocked or junk */ }
    this.muted = new Set(Array.isArray(saved) ? saved.filter(s => typeof s === 'string') : []);
  }

  abstract chat(ch: ChatChannel, text: string): void;
  abstract invite(id: string): void;
  abstract answer(yes: boolean): void;
  abstract leaveParty(): void;
  abstract report(id: string): void;
  abstract party(): PartyInfo | null;
  /** Everyone else on this front, for the Locker's list. */
  abstract soldiers(): FrontSoldier[];
  /** How many you are, wherever they stand; 1 on your own. */
  size(): number { const p = this.party(); return p ? p.members.length + p.away.length : 1; }
  /** Somebody of your party went through a gate: the offer to go too, while you stand `safe`. */
  mateCall(_now: number, _safe: boolean): MateCall | null { return null; }
  /** You go to your base, where the server cannot see you. */
  toBase(): void { /* offline nobody waits for word */ }

  /** Once a frame. `now` is the world clock in seconds. */
  abstract update(now: number): void;

  isMuted(name: string): boolean { return this.muted.has(name); }

  mute(name: string, on: boolean): void {
    if (on) this.muted.add(name); else this.muted.delete(name);
    try { localStorage.setItem(MUTE_KEY, JSON.stringify([...this.muted])); } catch { /* storage blocked */ }
    this.sys(on ? 'warfare.chat.muted' : 'warfare.chat.unmuted', { name });
  }

  inParty(id: string): boolean {
    return !!this.party()?.members.some(m => m.id === id);
  }

  sys(key: string, vars?: Record<string, string | number>, party = false): void {
    this.push({ ch: 'sys', name: '', text: this.t(key, vars), party });
  }

  protected push(line: Omit<ChatLine, 'n'>): void {
    if (line.ch !== 'sys' && this.isMuted(line.name)) return;
    this.lines.push({ ...line, n: ++this.count });
    if (this.lines.length > LOG_KEEP) this.lines.splice(0, this.lines.length - LOG_KEEP);
    this.version++;
  }

  /** Kill-feed events: a line when someone in your party goes down. */
  onEvent(e: WarEvent): void {
    if (e.type === 'kill' && e.victim !== this.meId && this.inParty(e.victim)) {
      this.sys('warfare.party.memberKilled', { name: e.victimName, by: e.killer === this.meId ? this.t('warfare.you') : e.killerName }, true);
    } else if (e.type === 'death' && e.by === 'zombie' && e.victim !== this.meId && this.inParty(e.victim)) {
      const m = this.party()?.members.find(p => p.id === e.victim);
      if (m) this.sys('warfare.party.memberDown', { name: m.name }, true);
    }
  }

  protected inviteResult(res: InviteResult, name: string): void {
    if (res === 'sent') this.sys('warfare.party.inviteSent', { name }, true);
    else if (res !== 'self' && res !== 'missing') this.sys(`warfare.party.${res}`, { name });
  }
}

// ── Offline ────────────────────────────────────────────────────────────────

export class LocalSocial extends Social {
  private readonly bucket: ChatBucket = createBucket(0);
  private timers: { at: number; run: () => void }[] = [];
  private botLineAt: number;
  private seen = '';

  constructor(private readonly world: World, t: Translate, meId: string) {
    super(t, meId);
    this.botLineAt = world.time + 25 + Math.random() * 20;
    this.sys(world.battle ? 'warfare.battle.hello' : world.siege ? 'warfare.siege.hello' : world.raid ? 'warfare.raid.hello' : 'warfare.chat.hello');
  }

  chat(ch: ChatChannel, raw: string): void {
    const text = cleanChat(raw);
    if (!text) return;
    if (!takeToken(this.bucket, performance.now() / 1000)) { this.sys('warfare.chat.slow'); return; }
    if (ch === 'party' && !partyOf(this.world, this.meId)) { this.sys('warfare.party.none'); return; }
    recordChat(this.world, this.meId, ch, Array.from(text).length);
    const me = this.world.soldiers.get(this.meId);
    this.push({ ch, name: me?.name ?? '', text: maskProfanity(text) });
  }

  invite(id: string): void {
    const w = this.world;
    const them = w.soldiers.get(id);
    if (!them) return;
    const res = sendInvite(w, this.meId, id);
    this.inviteResult(res, them.name);
    if (res !== 'sent' || !them.bot) return;
    // Stand-in bots answer after a moment: Rook says yes, the rest are busy.
    if (them.name === FRIENDLY_BOT) {
      this.later(1.5, () => {
        if (!accept(w, id)) return;
        this.sys('warfare.party.joined', { name: them.name }, true);
        this.later(1.2, () => { if (partyOf(w, id)) this.push({ ch: 'party', name: them.name, text: this.t('warfare.chat.botJoin') }); });
      });
    } else {
      this.later(2, () => { if (decline(w, id)) this.sys('warfare.party.declined', { name: them.name }); });
    }
  }

  answer(yes: boolean): void {
    const inv = this.pending;
    this.pending = null;
    this.version++;
    if (!inv) return;
    if (!yes) { decline(this.world, this.meId); return; }
    const p = accept(this.world, this.meId);
    if (p) this.sys('warfare.party.youJoined', { name: this.world.soldiers.get(p.leader)?.name ?? inv.name }, true);
    else this.sys('warfare.party.expired');
  }

  leaveParty(): void {
    if (leave(this.world, this.meId)) this.sys('warfare.party.youLeft', undefined, true);
  }

  report(id: string): void {
    const s = this.world.soldiers.get(id);
    if (s) this.sys('warfare.chat.reported', { name: s.name });
  }

  party(): PartyInfo | null {
    const p = partyOf(this.world, this.meId);
    if (!p) return null;
    const members = p.members.map(id => {
      const s = this.world.soldiers.get(id);
      return { id, name: s?.name ?? '?', x: s?.x ?? 0, y: s?.y ?? 0, alive: !!s?.alive, me: id === this.meId };
    });
    return { members, away: [], kills: p.kills, zombieKills: p.zombieKills };
  }

  soldiers(): FrontSoldier[] {
    return [...this.world.soldiers.values()].filter(s => s.id !== this.meId).map(s => ({ id: s.id, name: s.name }));
  }

  /** A bot invites you (playtests and screenshots: the Accept / Decline chip). */
  botInvite(): void {
    const bot = [...this.world.soldiers.values()].find(s => s.bot && !partyOf(this.world, s.id));
    if (bot && sendInvite(this.world, bot.id, this.meId) === 'sent') {
      const inv = inviteFor(this.world, this.meId)!;
      this.pending = { from: bot.id, name: bot.name, until: inv.until };
      this.version++;
    }
  }

  update(now: number): void {
    const due = this.timers.filter(x => now >= x.at);
    if (due.length) {
      this.timers = this.timers.filter(x => now < x.at);
      for (const x of due) x.run();
    }
    if (this.pending && now > this.pending.until) { this.pending = null; this.version++; }
    // Now and then a bot says something on the Front channel.
    if (now >= this.botLineAt) {
      this.botLineAt = now + 70 + Math.random() * 90;
      const bots = [...this.world.soldiers.values()].filter(s => s.bot && s.alive);
      const bot = bots[Math.floor(Math.random() * bots.length)];
      if (bot) this.push({ ch: 'front', name: bot.name, text: this.t(`warfare.chat.bot.${Math.floor(Math.random() * BOT_LINES)}`) });
    }
    // The party table changes under us (a bot joined, a member left, a kill): redraw.
    const p = partyOf(this.world, this.meId);
    const sig = p ? `${p.members.join()}|${p.kills}|${p.zombieKills}` : '';
    if (sig !== this.seen) { this.seen = sig; this.version++; }
  }

  private later(s: number, run: () => void): void {
    this.timers.push({ at: this.world.time + s, run });
  }
}

// ── Online ─────────────────────────────────────────────────────────────────

/** What the server says once a friend's invite link has done all it can. */
const LINK_OVER: ReadonlySet<string> = new Set(['youJoined', 'linkFull', 'linkSelf'].map(k => `warfare.party.${k}`));

export class NetSocial extends Social {
  private lastParty: PartyView | null = null;
  private readonly mates: Mates;

  constructor(private readonly net: FrontNet, t: Translate, meId: string, here: Mode) {
    super(t, meId);
    this.mates = new Mates(here, net.byLink);
    net.social = {
      chat: (m: ChatLineMsg) => this.push({ ch: m.ch, name: m.name, text: String(m.text).slice(0, CHAT_MAX * 2) }),
      sys: (m: SysMsg) => {
        this.sys(m.key, m.vars, m.key.startsWith('warfare.party.'));
        if (LINK_OVER.has(m.key)) this.net.linkUsed();
        if (LINK_OVER.has(m.key) || m.key === 'warfare.party.linkWait' || m.key === 'warfare.party.joined') this.onNews?.(this.t(m.key, m.vars));
      },
      invite: (m: InviteMsg) => { this.pending = { from: m.from, name: m.name, until: this.net.now() + m.ttl }; this.version++; },
      mates: (m: MateView[]) => { for (const q of this.mates.take(m)) this.sys(`warfare.mate.${q.place}`, { name: q.name }, true); this.version++; },
    };
    this.sys('warfare.chat.hello');
  }

  chat(ch: ChatChannel, text: string): void {
    const clean = cleanChat(text);
    if (clean) this.net.send('chat', { ch, text: clean });
  }

  invite(id: string): void { this.net.send('party', { op: 'invite', to: id }); }

  answer(yes: boolean): void {
    if (this.pending) this.net.send('party', { op: yes ? 'accept' : 'decline' });
    this.pending = null;
    this.version++;
  }

  leaveParty(): void { this.net.send('party', { op: 'leave' }); }
  override toBase(): void { if (this.party()) this.net.send('party', { op: 'base' }); }
  override mateCall(now: number, safe: boolean): MateCall | null { return this.mates.chip(now, safe); }

  report(id: string): void { this.net.send('report', { id }); }

  party(): PartyInfo | null {
    const p = this.net.partyView;
    if (!p) return null;
    const me = this.net.myServerId;
    return {
      members: p.m.map(([id, name, x, y, alive]) => ({ id: id === me ? this.meId : id, name, x, y, alive: alive === 1, me: id === me })),
      away: this.mates.list,
      kills: p.k,
      zombieKills: p.z,
    };
  }

  soldiers(): FrontSoldier[] {
    return this.net.rosterList();
  }

  update(now: number): void {
    if (this.pending && now > this.pending.until) { this.pending = null; this.version++; }
    if (this.net.partyView !== this.lastParty) {
      // Snapshots replace the view 20 times a second; redraw only when it really changed.
      const a = JSON.stringify(this.lastParty?.m.map(m => m[0]) ?? null) + this.lastParty?.k + this.lastParty?.z;
      const b = JSON.stringify(this.net.partyView?.m.map(m => m[0]) ?? null) + this.net.partyView?.k + this.net.partyView?.z;
      this.lastParty = this.net.partyView;
      if (a !== b) this.version++;
    }
  }
}
