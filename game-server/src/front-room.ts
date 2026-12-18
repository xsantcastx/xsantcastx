/**
 * FrontRoom — one Warfare front: up to 100 soldiers on Ashfall, run by the server.
 *
 * The server decides everything (design doc): clients send inputs only (move, aim, fire, reload,
 * swap, each with a sequence number); the room steps the shared sim (src/app/warfare/sim) at a fixed
 * 60 Hz and sends every client its own snapshot at 20 Hz, filtered by what that client's soldier can
 * see. The ledger is drained to a pluggable sink every few seconds.
 */
import { Room, type Client } from '@colyseus/core';
import { drainLedger, type LedgerEntry } from '../../src/app/warfare/sim/ledger';
import {
  cleanName, FRONT_SEED, MAX_FRONT_PLAYERS, PROTOCOL_VERSION, sanitizeInput, SIM_HZ, SNAPSHOT_HZ,
  type InputMsg, type RosterMsg, type WelcomeMsg,
} from '../../src/app/warfare/sim/protocol';
import { addSoldier, createWorld, drainEvents, setInput, step, type WarEvent, type World } from '../../src/app/warfare/sim/world';
import { MemorySink, type LedgerSink } from './ledger-sink';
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
}

/** Set once at boot (index.ts) or by tests before rooms are created. */
export const frontConfig: FrontConfig = { sink: new MemorySink(), bots: 0, region: 'local', ledgerFlushMs: 3000 };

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
}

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
    this.onMessage('*', () => { /* unknown types are ignored */ });
    this.setSimulationInterval(() => this.update(), 1000 / SIM_HZ);
    this.clock.setInterval(() => void this.flushLedger(), frontConfig.ledgerFlushMs);
  }

  onJoin(client: Client, options?: { name?: unknown }): void {
    const name = cleanName(options?.name) ?? `Guest ${1000 + Math.floor(Math.random() * 9000)}`;
    addSoldier(this.world, client.sessionId, name, false);
    const idle: InputMsg = { seq: 0, mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null };
    this.players.set(client.sessionId, { queue: [], lastSeq: 0, ack: 0, last: idle, tokens: INPUT_BURST, refillAt: Date.now(), overLimit: 0 });
    const welcome: WelcomeMsg = { v: PROTOCOL_VERSION, id: client.sessionId, seed: FRONT_SEED, time: this.world.time, front: this.roomId, region: frontConfig.region };
    client.send('welcome', welcome);
    this.broadcastRoster();
  }

  onLeave(client: Client): void {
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
    }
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
      const inp = next ?? { ...p.last, reload: false, swap: null };
      setInput(this.world, id, { mx: inp.mx, my: inp.my, aim: inp.aim, fire: inp.fire, reload: inp.reload, swap: inp.swap });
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
      client.send('snap', snapshotFor(this.world, me, p.ack, events));
    }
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
