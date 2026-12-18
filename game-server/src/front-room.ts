/**
 * FrontRoom — one Warfare front: up to 100 soldiers on Ashfall, run by the server.
 *
 * The server decides everything (design doc): clients send inputs only (move, aim, fire, reload,
 * swap, each with a sequence number); the room steps the shared sim (src/app/warfare/sim) at a fixed
 * 60 Hz and sends every client its own snapshot at 20 Hz, filtered by what that client's soldier can
 * see. The ledger is drained to a pluggable sink every few seconds.
 */
import { Room, type Client } from '@colyseus/core';
import { chatRecipients, cleanChat, createBucket, isChannel, maskProfanity, recordChat, takeToken, type ChatBucket } from '../../src/app/warfare/sim/chat';
import { drainLedger, type LedgerEntry } from '../../src/app/warfare/sim/ledger';
import { accept, decline, invite, INVITE_TTL_S, leave, partyOf } from '../../src/app/warfare/sim/party';
import {
  cleanName, FRONT_SEED, MAX_FRONT_PLAYERS, PROTOCOL_VERSION, sanitizeBagOp, sanitizeInput, SIM_HZ, SNAPSHOT_HZ,
  type BeatMsg, type ChatLineMsg, type InputMsg, type InviteMsg, type MeView, type RosterMsg, type SysMsg, type WelcomeMsg,
} from '../../src/app/warfare/sim/protocol';
import { openingState } from '../../src/app/warfare/sim/houses';
import { applyBagOp, bagState, heartbeat } from '../../src/app/warfare/sim/bag';
import { HEARTBEAT_PULSE_S } from '../../src/app/warfare/sim/items';
import { addSoldier, createWorld, drainEvents, setInput, step, type WarEvent, type World } from '../../src/app/warfare/sim/world';
import { MemorySink, type LedgerSink } from './ledger-sink';
import { MemoryModerationSink, type ModerationSink } from './moderation-sink';
import { snapshotFor } from './visibility';

const STEP = 1 / SIM_HZ;
const STEPS_PER_SNAPSHOT = Math.round(SIM_HZ / SNAPSHOT_HZ);
/** Most steps run in one tick after a stall (the sim never tries to "catch up" a long pause). */
const MAX_CATCHUP_STEPS = 6;
/** Inputs a client may queue; older ones are merged away so lag cannot build up. */
const INPUT_QUEUE_MAX = 8;
/** Token bucket per client: 60 inputs/s is normal; bursts up to 30 above that are tolerated. */
const INPUT_RATE = 75;
const INPUT_BURST = 30;
/** A client that sends this many over-limit messages in a row is dropped. */
const ABUSE_KICK = 600;

export interface FrontConfig {
  /** Where drained ledger rows go. */
  sink: LedgerSink;
  /** Stand-in bots on each new front. */
  bots: number;
  region: string;
  /** Milliseconds between ledger flushes. */
  ledgerFlushMs: number;
  /** Where chat words and player reports go (never the ledger). */
  moderation: ModerationSink;
}

/** Set once at boot (index.ts) or by tests before rooms are created. */
export const frontConfig: FrontConfig = { sink: new MemorySink(), bots: 0, region: 'local', ledgerFlushMs: 3000, moderation: new MemoryModerationSink() };
/** Lines per soldier kept for a report's context. */
const RECENT_LINES = 5;
/** Over-limit chat or party messages in a row before a client is dropped. */
const CHAT_ABUSE_KICK = 60;

interface Player {
  queue: InputMsg[];
  /** Highest seq received; older or repeated seqs are ignored. */
  lastSeq: number;
  /** Seq of the last input applied to the sim (acked in snapshots). */
  ack: number;
  last: InputMsg;
  tokens: number;
  refillAt: number;
  overLimit: number;
  /** Chat and party actions share one bucket (sim/chat.ts: 1 a second, bursts of 3). */
  chat: ChatBucket;
  chatOver: number;
  recent: string[];
  /** Your soldier as last sent: the next snapshot carries only what changed (sim/protocol.ts meDelta). */
  lastMe: MeView | null;
  /** Bag action tokens: refill at BAG_OPS_PER_S a second, up to that many (a drag is one or two). */
  bagTokens: number;
  bagRefillAt: number;
  /** The bag and nearby loot as last sent: a 'bag' message goes only when this changes. */
  bagSent: string;
  beatAt: number;
}

/** Bag actions a client may send per second; more are dropped (a drag is one or two). */
const BAG_OPS_PER_S = 10;

export class FrontRoom extends Room {
  maxClients = MAX_FRONT_PLAYERS;
  /** Hard cap enforced by Colyseus itself (disconnects); the soft limit below drops first. */
  maxMessagesPerSecond = 240;

  world!: World;
  readonly players = new Map<string, Player>();
  private acc = 0;
  private lastTick = 0;
  private ticks = 0;
  private events: WarEvent[] = [];
  /** Rows drained from the sim but not yet stored (a failed write keeps them here). */
  private unsaved: LedgerEntry[] = [];
  private flushing: Promise<void> | null = null;

  onCreate(): void {
    this.autoDispose = true;
    this.patchRate = null; // no Schema state: every client gets its own snapshot message
    this.world = createWorld(FRONT_SEED, frontConfig.bots, Date.now() / 1000);
    this.onMessage('input', (client: Client, raw: unknown) => this.onInput(client, raw));
    this.onMessage('chat', (client: Client, raw: unknown) => this.onChat(client, raw));
    this.onMessage('party', (client: Client, raw: unknown) => this.onParty(client, raw));
    this.onMessage('report', (client: Client, raw: unknown) => this.onReport(client, raw));
    this.onMessage('bag', (client: Client, raw: unknown) => this.onBag(client, raw));
    this.onMessage('*', () => { /* unknown types are ignored */ });
    this.setSimulationInterval(() => this.update(), 1000 / SIM_HZ);
    this.clock.setInterval(() => void this.flushLedger(), frontConfig.ledgerFlushMs);
  }

  onJoin(client: Client, options?: { name?: unknown }): void {
    const name = cleanName(options?.name) ?? `Guest ${1000 + Math.floor(Math.random() * 9000)}`;
    addSoldier(this.world, client.sessionId, name, false);
    const idle: InputMsg = { seq: 0, mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null };
    this.players.set(client.sessionId, { queue: [], lastSeq: 0, ack: 0, last: idle, tokens: INPUT_BURST, refillAt: Date.now(), overLimit: 0, chat: createBucket(Date.now() / 1000), chatOver: 0, recent: [], lastMe: null, bagTokens: BAG_OPS_PER_S, bagRefillAt: Date.now(), bagSent: '', beatAt: 0 });
    const welcome: WelcomeMsg = { v: PROTOCOL_VERSION, id: client.sessionId, seed: FRONT_SEED, time: this.world.time, front: this.roomId, region: frontConfig.region,
      doors: [...(this.world.map.openings?.values() ?? [])].map(o => [o.i, openingState(o)] as [number, number]) };
    client.send('welcome', welcome);
    this.broadcastRoster();
  }

  onLeave(client: Client): void {
    this.leaveParty(client.sessionId);
    this.world.soldiers.delete(client.sessionId);
    this.players.delete(client.sessionId);
    this.broadcastRoster();
  }

  async onDispose(): Promise<void> {
    await this.flushLedger();
    if (this.unsaved.length) console.error(`[front ${this.roomId}] ${this.unsaved.length} ledger rows could not be stored at shutdown`);
  }

  onUncaughtException(err: Error, method: string): void {
    console.error(`[front ${this.roomId}] ${method} threw`, err);
  }

  // ── Input ────────────────────────────────────────────────────────────────

  private onInput(client: Client, raw: unknown): void {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    // Rate limit: refill, spend one token, drop the message when empty.
    const now = Date.now();
    p.tokens = Math.min(INPUT_BURST, p.tokens + ((now - p.refillAt) / 1000) * INPUT_RATE);
    p.refillAt = now;
    if (p.tokens < 1) {
      if (++p.overLimit >= ABUSE_KICK) client.leave(4002, 'input flood');
      return;
    }
    p.tokens -= 1;
    p.overLimit = 0;
    const input = sanitizeInput(raw);
    if (!input || input.seq <= p.lastSeq) return;
    p.lastSeq = input.seq;
    p.queue.push(input);
    // Too far behind: fold the oldest into the next one, keeping one-shot presses (reload, swap).
    while (p.queue.length > INPUT_QUEUE_MAX) {
      const old = p.queue.shift()!;
      const next = p.queue[0];
      next.reload ||= old.reload;
      if (next.swap === null) next.swap = old.swap;
      if (!next.stance) next.stance = old.stance;
    }
  }

  // ── Items ────────────────────────────────────────────────────────────────

  /** One Bag screen action: sanitized, rate limited, then the sim decides (sim/bag.ts applyBagOp). */
  private onBag(client: Client, raw: unknown): void {
    const p = this.players.get(client.sessionId);
    const me = this.world.soldiers.get(client.sessionId);
    if (!p || !me) return;
    const now = Date.now();
    const tokens = Math.min(BAG_OPS_PER_S, p.bagTokens + ((now - p.bagRefillAt) / 1000) * BAG_OPS_PER_S);
    p.bagRefillAt = now;
    p.bagTokens = tokens < 1 ? tokens : tokens - 1;
    if (tokens < 1) return;
    const op = sanitizeBagOp(raw);
    if (op) applyBagOp(this.world, me, op);
  }

  /** With the snapshots: the bag to its owner when it changed, and each heartbeat-sensor pulse. */
  private sendBags(): void {
    const t = this.world.time;
    for (const client of this.clients) {
      const me = this.world.soldiers.get(client.sessionId);
      const p = this.players.get(client.sessionId);
      if (!me || !p) continue;
      const key = `${me.invRev ?? 0}:${this.world.loot.rev}:${Math.round(me.x / 32)}:${Math.round(me.y / 32)}:${me.scrap ?? 0}`;
      if (key !== p.bagSent) { p.bagSent = key; client.send('bag', bagState(this.world, me)); }
      if (t - p.beatAt >= HEARTBEAT_PULSE_S) {
        p.beatAt = t;
        const blips = heartbeat(this.world, me);
        if (blips.length) { const beat: BeatMsg = { b: blips.map(b => [Math.round(b.x), Math.round(b.y), b.dead ? 1 : 0]) }; client.send('beat', beat); }
      }
    }
  }

  // ── Chat and parties ─────────────────────────────────────────────────────

  /** One shared bucket for chat lines and party actions; false (with a "slow down" line) when empty. */
  private allow(client: Client, p: Player): boolean {
    if (takeToken(p.chat, Date.now() / 1000)) { p.chatOver = 0; return true; }
    if (++p.chatOver >= CHAT_ABUSE_KICK) client.leave(4003, 'chat flood');
    else if (p.chatOver === 1) this.sys(client.sessionId, 'warfare.chat.slow');
    return false;
  }

  private sys(id: string, key: string, vars?: SysMsg['vars']): void {
    const msg: SysMsg = vars ? { key, vars } : { key };
    this.clientOf(id)?.send('sys', msg);
  }

  private clientOf(id: string): Client | undefined {
    return this.clients.find(c => c.sessionId === id);
  }

  private nameOf(id: string): string {
    return this.world.soldiers.get(id)?.name ?? '?';
  }

  private onChat(client: Client, raw: unknown): void {
    const p = this.players.get(client.sessionId);
    const me = this.world.soldiers.get(client.sessionId);
    if (!p || !me || !raw || typeof raw !== 'object') return;
    const r = raw as Record<string, unknown>;
    const ch = r['ch'];
    const text = cleanChat(r['text']);
    if (!isChannel(ch) || !text || !this.allow(client, p)) return;
    if (ch === 'party' && !partyOf(this.world, me.id)) { this.sys(me.id, 'warfare.party.none'); return; }
    const shown = maskProfanity(text);
    const line: ChatLineMsg = { ch, from: me.id, name: me.name, text: shown };
    for (const id of chatRecipients(this.world, me.id, ch)) this.clientOf(id)?.send('chat', line);
    recordChat(this.world, me.id, ch, Array.from(text).length);
    p.recent.push(text);
    if (p.recent.length > RECENT_LINES) p.recent.shift();
    frontConfig.moderation.chat({ at: Date.now(), front: this.roomId, region: frontConfig.region, from: me.id, name: me.name, ch, text, masked: shown !== text })
      .catch(err => console.error(`[front ${this.roomId}] chat log write failed`, err));
  }

  private onParty(client: Client, raw: unknown): void {
    const p = this.players.get(client.sessionId);
    const id = client.sessionId;
    if (!p || !this.world.soldiers.has(id) || !raw || typeof raw !== 'object') return;
    const r = raw as Record<string, unknown>;
    const op = r['op'];
    if (op !== 'invite' && op !== 'accept' && op !== 'decline' && op !== 'leave') return;
    if (!this.allow(client, p)) return;
    const w = this.world;
    if (op === 'invite') {
      const to = typeof r['to'] === 'string' ? r['to'] : '';
      const res = invite(w, id, to);
      const name = this.nameOf(to);
      if (res === 'sent') {
        const msg: InviteMsg = { from: id, name: this.nameOf(id), ttl: INVITE_TTL_S };
        this.clientOf(to)?.send('invite', msg);
        this.sys(id, 'warfare.party.inviteSent', { name });
      } else if (res !== 'self' && res !== 'missing') {
        this.sys(id, `warfare.party.${res}`, { name });
      }
    } else if (op === 'accept') {
      const party = accept(w, id);
      if (!party) { this.sys(id, 'warfare.party.expired'); return; }
      for (const m of party.members) this.sys(m, m === id ? 'warfare.party.youJoined' : 'warfare.party.joined', { name: m === id ? this.nameOf(party.leader) : this.nameOf(id) });
    } else if (op === 'decline') {
      const from = decline(w, id);
      if (from) this.sys(from, 'warfare.party.declined', { name: this.nameOf(id) });
    } else {
      this.leaveParty(id);
    }
  }

  /** Take a soldier out of their party and tell everyone who was in it. */
  private leaveParty(id: string): void {
    const name = this.nameOf(id);
    const before = partyOf(this.world, id)?.members.slice() ?? [];
    if (!leave(this.world, id)) return;
    for (const m of before) this.sys(m, m === id ? 'warfare.party.youLeft' : 'warfare.party.left', { name });
  }

  private onReport(client: Client, raw: unknown): void {
    const p = this.players.get(client.sessionId);
    if (!p || !raw || typeof raw !== 'object') return;
    const target = (raw as Record<string, unknown>)['id'];
    if (typeof target !== 'string' || target === client.sessionId || !this.world.soldiers.has(target)) return;
    if (!this.allow(client, p)) return;
    frontConfig.moderation.report({
      at: Date.now(), front: this.roomId, region: frontConfig.region,
      reporter: client.sessionId, reporterName: this.nameOf(client.sessionId),
      target, targetName: this.nameOf(target), recent: this.players.get(target)?.recent.slice() ?? [],
    }).catch(err => console.error(`[front ${this.roomId}] report write failed`, err));
    this.sys(client.sessionId, 'warfare.chat.reported', { name: this.nameOf(target) });
  }

  // ── Loop ─────────────────────────────────────────────────────────────────

  /** Own wall clock (not the room clock's delta), so a bad delta can never stall the front. */
  private update(): void {
    const now = performance.now();
    const dt = this.lastTick ? (now - this.lastTick) / 1000 : STEP;
    this.lastTick = now;
    this.acc = Math.min(this.acc + Math.max(0, dt), STEP * MAX_CATCHUP_STEPS);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.stepOnce();
    }
  }

  /** One fixed step: apply one queued input per soldier, step the sim, send snapshots every third step. */
  stepOnce(): void {
    for (const [id, p] of this.players) {
      const next = p.queue.shift();
      if (next) { p.last = next; p.ack = next.seq; }
      const inp = next ?? { ...p.last, reload: false, swap: null, stance: null };
      setInput(this.world, id, { mx: inp.mx, my: inp.my, aim: inp.aim, fire: inp.fire, reload: inp.reload, swap: inp.swap, stance: inp.stance ?? null, use: !!inp.use, barricade: !!inp.barricade });
    }
    step(this.world, STEP);
    for (const e of drainEvents(this.world)) this.events.push(e);
    if (++this.ticks % STEPS_PER_SNAPSHOT === 0) this.sendSnapshots();
  }

  private sendSnapshots(): void {
    const events = this.events;
    this.events = [];
    for (const client of this.clients) {
      const me = this.world.soldiers.get(client.sessionId);
      const p = this.players.get(client.sessionId);
      if (!me || !p) continue;
      const { msg, full } = snapshotFor(this.world, me, p.ack, events, p.lastMe);
      p.lastMe = full;
      client.send('snap', msg);
    }
    this.sendBags();
  }

  private broadcastRoster(): void {
    const roster: RosterMsg = {};
    for (const s of this.world.soldiers.values()) roster[s.id] = s.name;
    this.broadcast('roster', roster);
  }

  // ── Ledger ───────────────────────────────────────────────────────────────

  /** Drain the sim's ledger and store it. Rows stay in `unsaved` until a write succeeds. */
  flushLedger(): Promise<void> {
    if (this.flushing) return this.flushing;
    const rows = drainLedger(this.world.ledger);
    if (rows.length) this.unsaved.push(...rows);
    if (!this.unsaved.length) return Promise.resolve();
    const batch = this.unsaved;
    this.unsaved = [];
    this.flushing = frontConfig.sink.write(batch, { front: this.roomId, region: frontConfig.region })
      .catch(err => {
        console.error(`[front ${this.roomId}] ledger write failed, will retry`, err);
        this.unsaved = batch.concat(this.unsaved);
      })
      .finally(() => { this.flushing = null; });
    return this.flushing;
  }
}
