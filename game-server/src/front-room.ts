/**
 * FrontRoom — one Warfare front: up to 100 soldiers on Ashfall, run by the server.
 *
 * The server decides everything (design doc): clients send inputs only (move, aim, fire, reload,
 * swap, each with a sequence number); the room steps the shared sim (src/app/warfare/sim) at a fixed
 * 60 Hz and sends every client its own snapshot at 15 Hz, filtered by what that client's soldier can
 * see. The ledger is drained to a pluggable sink every few seconds.
 *
 * A player is known by a secret their device keeps (soldier-store.ts), so their soldier is saved between visits, waits
 * GRACE_S where it stands when the connection drops, and is picked up again by whoever comes back with the secret. An
 * empty front closes after EMPTY_S and an idle player is let go after IDLE_S: that is what lets the server sleep.
 */
import { CloseCode, Room, type Client } from '@colyseus/core';
import { arenaGone, arenaNow, arenaVoid, bodyOf, inArena } from '../../src/app/warfare/sim/arena';
import { heldByPayer } from '../../src/app/warfare/sim/bounty';
import { chatRecipients, cleanChat, createBucket, isChannel, maskProfanity, recordChat, takeToken, type ChatBucket } from '../../src/app/warfare/sim/chat';
import { createFame, type Fame, fameView, readFame } from '../../src/app/warfare/sim/fame';
import { barred, marketFor } from '../../src/app/warfare/sim/exchange';
import { drainLedger, type LedgerEntry } from '../../src/app/warfare/sim/ledger';
import { accept, decline, invite, INVITE_TTL_S, join, leave, type Party, PARTY_MAX, partyOf } from '../../src/app/warfare/sim/party';
import type { Mode } from '../../src/app/warfare/sim/places';
import {
  cleanName, FRONT_ROOM, FRONT_SEED, LEAVE, MAX_FRONT_PLAYERS, PARTY_CODE, PROTOCOL_VERSION, sanitizeBagOp, sanitizeFrom, sanitizeInput, sanitizePartyOp, sanitizeWatch, SIM_HZ, SNAPSHOT_HZ,
  type BeatMsg, type ChatLineMsg, type InputMsg, type InviteMsg, type MeView, type RosterMsg, type SysMsg, type WelcomeMsg,
} from '../../src/app/warfare/sim/protocol';
import { openingState } from '../../src/app/warfare/sim/houses';
import { applyBagOp, bagState, heartbeat } from '../../src/app/warfare/sim/bag';
import { HEARTBEAT_PULSE_S } from '../../src/app/warfare/sim/items';
import { canTrade } from '../../src/app/warfare/sim/shop';
import { battleNews, boardFor, boardKey, groundFor, isNews, lookOf, pointsNow, recordOf, kingNow, supplyNow, tracksInSight, type LookMsg, type RecordMsg } from '../../src/app/warfare/sim/online';
import { type PlacesMsg, samePlaces } from '../../src/app/warfare/sim/places-news';
import { siegeView } from '../../src/app/warfare/sim/siege';
import { raidView } from '../../src/app/warfare/sim/raid';
import { loadSoldier, saveSoldier } from '../../src/app/warfare/sim/save';
import { stashOf, stashState } from '../../src/app/warfare/sim/stash';
import { arriveAt, takeOff } from '../../src/app/warfare/sim/road';
import { leaveTerritory } from '../../src/app/warfare/sim/territory';
import { addSoldier, createWorld, drainEvents, setInput, step, type Soldier, type WarEvent, type World } from '../../src/app/warfare/sim/world';
import { recapView } from '../../src/app/warfare/sim/recap';
import { camFor, newViewer, SCREEN, type Viewer } from '../../src/app/warfare/sim/warscreen';
import { MemorySink, type LedgerSink } from './ledger-sink';
import { MemoryModerationSink, type ModerationSink } from './moderation-sink';
import { ExchangeKeeper } from './exchange-store';
import { BASE_MS, everybody, folk, GONE_MS, matesAway, ownerOf, owns, parties, playerBy } from './party-book';
import { placesNow, rooms } from './places';
import { MemorySoldiers, partyCode, soldierId, SoldierVault } from './soldier-store';
import { snapshotFor, throwsInSight } from './visibility';

const STEP = 1 / SIM_HZ;
const STEPS_PER_SNAPSHOT = Math.round(SIM_HZ / SNAPSHOT_HZ);
/** Most steps run in one tick after a stall (the sim never tries to "catch up" a long pause). */
const MAX_CATCHUP_STEPS = 6;
/** Inputs a client may queue; older ones are merged away so lag cannot build up. */
const INPUT_QUEUE_MAX = 8;
/** Steps over which the queue is watched: what never drains in that time is only delay, and is merged away. */
const LAG_STEPS = 30;
/** Token bucket per client: 60 inputs/s is normal; bursts up to 30 above that are tolerated. */
const INPUT_RATE = 75;
const INPUT_BURST = 30;
/** Steps without a word from a player before their soldier stops doing what it was last told (a quarter of a second). */
const SILENT_STEPS = 15;
/** Seconds a soldier stands where they were when the connection drops, before they are saved and taken off the front. */
const GRACE_S = 20;
const DAY_MS = 86_400_000;
/** Seconds without a key, a turn or a word before a player is let go (a forgotten tab must not keep the server awake). */
const IDLE_S = 10 * 60;
/** Seconds a front stays open with nobody on it. */
const EMPTY_S = 60;
/** Seconds between saves of each soldier while they play. */
const SAVE_S = 60;
/** The same after a trade, a pick-up or a death. */
const HURRY_S = 5;
/** Snapshots between looks at what changes slowly (prices, the supply drop, who is idle): twice a second. */
const SLOW_EVERY = Math.round(SNAPSHOT_HZ / 2);
/** Seconds between looks at the ground when nothing seems to have changed (a crate is full again). */
const GROUND_S = 5;
/** Seconds between looks at the day's board for each player, and between writing it and the Hall of Fame down. */
const RECAP_S = 5, FAME_S = 5, FAME_SAVE_S = 30;
/** Seconds between looks at the other places for whoever is in Haven (places.ts). */
const PLACES_S = 5;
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
  /** Where soldiers are kept between visits. */
  soldiers: SoldierVault;
  /** The Broker's book, one for all fronts (exchange-store.ts). */
  exchange: ExchangeKeeper;
}

/** Set once at boot (index.ts) or by tests before rooms are created. */
const vault = new SoldierVault(new MemorySoldiers());
export const frontConfig: FrontConfig = { sink: new MemorySink(), bots: 0, region: 'local', ledgerFlushMs: 3000, moderation: new MemoryModerationSink(), soldiers: vault, exchange: new ExchangeKeeper(vault.store, vault) };
/** Lines per soldier kept for a report's context. */
const RECENT_LINES = 5;
/** Over-limit chat or party messages in a row before a client is dropped. */
const CHAT_ABUSE_KICK = 60;

/** Where the day's board and the Hall of Fame are kept, beside the soldiers: no soldier's id looks like this. */
const FAME_ID = 'front-fame';
/** One for every front on this server. A store that cannot answer opens no front: an empty Hall must never be written over the real one. */
const halls = new WeakMap<SoldierVault, Promise<Fame>>();
function hall(vault: SoldierVault): Promise<Fame> {
  let f = halls.get(vault);
  if (!f) {
    halls.set(vault, f = vault.load(FAME_ID).then(raw => readFame(raw) ?? createFame(Date.now() / 1000)));
    f.catch(() => halls.delete(vault));
  }
  return f;
}
/** Which front has each saved soldier, across the whole server. */
export const live = new Map<string, FrontRoom>();

export interface Player {
  /** Their soldier's id: a hash of their secret, or the session's for somebody without one (played unsaved). */
  id: string;
  /** Null while they are away (GRACE_S). */
  client: Client | null;
  goneAt: number;
  keep: boolean;
  /** What their invite links are made from: their secret, or the session's id without one. */
  secret: string;
  /** The code of the invite link they came by, until they leave the party or join another. */
  link: string;
  /** Went through the gate to their base, where no server is. */
  toBase: boolean;
  /** Wall clock (ms) of the last sign of life, and of the last save with what it said. */
  activeAt: number;
  savedAt: number;
  /** Something changed hands: save soon, or a crash would leave it with both. */
  hurry: boolean;
  saved: string;
  silent: number;
  queue: InputMsg[];
  /** The shortest the queue has been since `lagFrom` (a tick), and how many inputs are still to be merged away. */
  low: number;
  lagFrom: number;
  excess: number;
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
  /** Which change of their stash they know (sim/stash.ts). */
  stashSent: number;
  beatAt: number;
  /** What this client was last told, so only changes are sent (sim/online.ts). */
  looks: Map<string, string>;
  thrown: Set<number>;
  /** Footprints in the ash they have seen. */
  tracks: Set<number>;
  /** Loot on the ground they have seen. */
  piles: Set<number>;
  groundAt: number;
  groundKey: string;
  ground: string;
  board: string;
  supply: string;
  points: string;
  arena: string;
  siege: string;
  raid: string;
  /** Their party, as far as it is elsewhere (party-book.ts). */
  mates: string;
  /** The zone battle, part by part (sim/online.ts battleNews). */
  battle: Map<string, string>;
  fame: string;
  fameAt: number;
  king: string;
  news: LedgerEntry[];
  recordAt: number;
  market: string;
  /** What goes on in the other places, and when we last looked. */
  places: PlacesMsg;
  placesAt: number;
  /** At the war screen (sim/warscreen.ts): where their camera is; when pictures and the last hour last went out; and their presses' allowance. */
  watch: Viewer | null;
  camAt: number;
  recapAt: number;
  watchTokens: ChatBucket;
}

/** Everything a client has to be told again when it (re)connects. */
const untold = () => ({ lastMe: null, bagSent: '', stashSent: 0, looks: new Map<string, string>(), thrown: new Set<number>(), tracks: new Set<number>(), piles: new Set<number>(), groundAt: 0, groundKey: '', ground: '', board: '', supply: '', king: 'null', points: '', arena: '', siege: '', raid: '', mates: '', toBase: false, battle: new Map<string, string>(), fame: '', fameAt: 0, news: [] as LedgerEntry[], recordAt: 0, market: '', places: {} as PlacesMsg, placesAt: -Infinity, queue: [] as InputMsg[], low: Infinity, lagFrom: 0, excess: 0, lastSeq: 0, ack: 0, silent: 0, watch: null as Viewer | null, camAt: 0, recapAt: 0 });
const IDLE_INPUT: InputMsg = { seq: 0, mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null };

/** Bag actions a client may send per second; more are dropped (a drag is one or two). */
const BAG_OPS_PER_S = 10;

/** A message that is not played out itself hands its one-shot presses to one that is. */
function keepPresses(from: InputMsg, to: InputMsg): void {
  to.reload ||= from.reload;
  to.swap ??= from.swap;
  to.stance ??= from.stance;
  to.toss ||= from.toss;
  to.strike ||= from.strike;
  to.morph ||= from.morph;
  to.use ||= from.use;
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
  /** Which place of the one world this is (sim/places.ts). */
  readonly place: Mode = 'war';
  /** Soldiers here are the ones saved between visits (trip-room.ts: theirs waits outside, and is only paid). */
  protected readonly keeps: boolean = true;
  /** Rows drained from the sim but not yet stored (a failed write keeps them here). */
  private unsaved: LedgerEntry[] = [];
  private flushing: Promise<void> | null = null;
  /** Last ledger row looked at for the players' own news. */
  private newsSeq = 0;
  /** The board and the Hall as last written down, and when. */
  private fameRev = 0;
  private fameSavedAt = 0;
  private emptySince = Date.now();
  closing = false;
  /** Everyone who has been on this front, for the names in old records. */
  private readonly names = new Map<string, string>();

  async onCreate(): Promise<void> {
    const fame = this.keeps ? await hall(frontConfig.soldiers) : null;
    this.seatReservationTimeout = 60; // a slow phone is still loading the city
    this.autoDispose = false; // closed by hand, EMPTY_S after the last player
    this.patchRate = null; // no Schema state: every client gets its own snapshot message
    this.world = this.open();
    this.world.parties = parties;
    if (fame) {
      this.world.fame = fame;
      this.world.exchange = frontConfig.exchange.book;
    }
    rooms.add(this);
    this.fameRev = this.world.fame.rev;
    this.onMessage('input', (client: Client, raw: unknown) => this.onInput(client, raw));
    this.onMessage('chat', (client: Client, raw: unknown) => this.onChat(client, raw));
    this.onMessage('party', (client: Client, raw: unknown) => this.onParty(client, raw));
    this.onMessage('report', (client: Client, raw: unknown) => this.onReport(client, raw));
    this.onMessage('bag', (client: Client, raw: unknown) => this.onBag(client, raw));
    this.onMessage('name', (client: Client, raw: unknown) => this.onName(client, raw));
    this.onMessage('watch', (client: Client, raw: unknown) => this.onWatch(client, raw));
    this.onMessage('record', (client: Client, raw: unknown) => this.onRecord(client, raw));
    this.onMessage('*', () => { /* unknown types are ignored */ });
    this.setSimulationInterval(() => this.update(), 1000 / SIM_HZ);
    this.clock.setInterval(() => void this.flushLedger(), frontConfig.ledgerFlushMs);
  }

  protected open(): World { return createWorld(FRONT_SEED, frontConfig.bots, Date.now() / 1000); }

  /** A new player's soldier. */
  protected enter(id: string, name: string): Soldier { return addSoldier(this.world, id, name, false); }

  /** Throwing here refuses the join and the client tries again: better than a stranger's blank soldier over a saved one. */
  async onJoin(client: Client, options?: { name?: unknown; token?: unknown; party?: unknown; from?: unknown }): Promise<void> {
    const name = maskProfanity(cleanName(options?.name) ?? '') || `Guest ${1000 + Math.floor(Math.random() * 9000)}`;
    const known = soldierId(options?.token), id = known ?? client.sessionId;
    // One soldier, one place: another front that still has them writes them down and lets go first.
    const other = live.get(id), link = other?.players.get(id)?.link ?? '';
    if (other && other !== this) {
      // No gate, reload or second page is a way out of a fight: they are let in here once it is over (the client asks again by itself).
      if (other.holds(id)) throw new Error('still in a fight');
      other.release(id);
    }
    if (known) live.set(id, this);
    let saved: unknown = null;
    try { if (known && !this.players.has(id)) saved = frontConfig.exchange.waiting(id) ?? await frontConfig.soldiers.load(id); } catch (err) {
      if (live.get(id) === this && !this.players.has(id)) live.delete(id);
      throw err;
    }
    if (known && live.get(id) !== this) throw new Error('joined another front meanwhile');
    if (saved) saved = frontConfig.exchange.waiting(id) ?? saved; // a deal made elsewhere while we read
    if (!this.clients.includes(client)) { if (known && !this.players.has(id)) live.delete(id); return; } // gone while we looked

    const now = Date.now();
    let p = this.players.get(id);
    if (p) {
      // Back within the grace, or the same player in a second tab: the newest connection has the soldier.
      const old = p.client;
      p.client = null;
      old?.leave(LEAVE.elsewhere, 'opened elsewhere');
      Object.assign(p, untold(), { client, last: IDLE_INPUT, activeAt: now });
      this.world.soldiers.get(id)!.name = name;
    } else {
      let s: Soldier;
      try { s = this.enter(id, name); } catch (err) { if (live.get(id) === this) live.delete(id); throw err; }
      s.guest = !known;
      if (saved !== null) this.restore(s, saved);
      arriveAt(this.world, s, sanitizeFrom(options?.from)); // only whoever was not standing here already
      for (const b of this.world.exchange.box) if (b.to === id) b.told = false; // what waits at the Broker is news again
      p = {
        ...untold(), id, client, goneAt: 0, keep: !!known, secret: known ? String(options?.token) : client.sessionId, link, activeAt: now, savedAt: now, hurry: false, saved: '', last: IDLE_INPUT, tokens: INPUT_BURST, refillAt: now, overLimit: 0,
        chat: createBucket(now / 1000), chatOver: 0, recent: [], bagTokens: BAG_OPS_PER_S, bagRefillAt: now, beatAt: 0, watchTokens: createBucket(now / 1000),
      };
      this.players.set(id, p);
    }
    folk.set(id, { name, room: this, base: false, until: 0 });
    const welcome: WelcomeMsg = { v: PROTOCOL_VERSION, id, code: partyCode(p.secret, Math.floor(now / DAY_MS)), seed: FRONT_SEED, time: this.world.time, front: this.roomId, region: frontConfig.region,
      doors: [...(this.world.map.openings?.values() ?? [])].map(o => [o.i, openingState(o)] as [number, number]) };
    client.send('welcome', welcome);
    this.broadcastRoster();
    if (typeof options?.party === 'string' && PARTY_CODE.test(options.party)) { p.link = options.party; this.followLink(p, true); }
    // Friends who opened this player's link before they were here.
    for (const [room, o] of everybody()) if (o !== p && o.link && owns(p, o.link)) room.followLink(o, false);
  }

  onLeave(client: Client): void {
    const p = this.playerOf(client);
    if (!p) return;
    p.client = null;
    p.goneAt = Date.now();
    p.queue = [];
    p.last = { ...IDLE_INPUT, aim: p.last.aim };
    // Without a secret nobody can come back for this soldier.
    if (this.closing) return; // already written, and the last word
    if (!p.keep) { this.remove(p); return; }
    // Written down now: once the last player is gone the machine may be put to sleep at any moment.
    this.save(p);
  }

  /** The server is going to sleep or a newer one takes over: the war stops, everything is written, and only then do players
   * leave. They come back within a second, to a server that must find the last word. */
  onBeforeShutdown(): void {
    this.closing = true;
    arenaVoid(this.world); // bets back, and everybody's own guns in their hands
    for (const p of this.players.values()) this.save(p, true);
    this.saveFame();
    void Promise.all([this.flushLedger(), frontConfig.exchange.run(), frontConfig.soldiers.flush()]).finally(() => void this.disconnect(CloseCode.SERVER_SHUTDOWN));
  }

  async onDispose(): Promise<void> {
    rooms.delete(this);
    if (!this.closing) { arenaVoid(this.world); for (const p of this.players.values()) this.save(p, true); }
    this.saveFame();
    this.closing = true;
    for (const p of this.players.values()) { this.partWays(p); if (live.get(p.id) === this) live.delete(p.id); }
    await Promise.all([this.flushLedger(), frontConfig.exchange.run(), frontConfig.soldiers.flush()]);
    if (this.unsaved.length) console.error(`[front ${this.roomId}] ${this.unsaved.length} ledger rows could not be stored at shutdown`);
  }

  // ── Who is who ───────────────────────────────────────────────────────────

  private playerOf(client: Client): Player | undefined {
    for (const p of this.players.values()) if (p.client === client) return p;
    return undefined;
  }

  protected restore(s: Soldier, raw: unknown): void {
    if (!loadSoldier(this.world, s, raw)) {
      // Never written over: whoever looks into it finds the old one beside the new.
      console.error(`[front ${this.roomId}] the saved soldier ${s.id} could not be read`);
      void frontConfig.soldiers.save(`${s.id}-unreadable`, s.name, JSON.stringify(raw));
      return;
    }
    const names = (raw as { names?: unknown }).names;
    if (names && typeof names === 'object') for (const [id, n] of Object.entries(names)) { const ok = cleanName(n); if (ok && !this.names.has(id)) this.names.set(id, ok); }
  }

  /** Not to be written down now: their raid is not over (raid-room.ts). */
  protected withheld(_s: Soldier): boolean { return false; }

  /** Write the soldier down when something changed. `leaving`: they or the front go, so what they paid for heads nobody has claimed is written too. `deal`: with the Broker's book. */
  protected save(p: Player, leaving = false, deal = false): void {
    p.savedAt = Date.now();
    p.hurry = false;
    const s = p.keep && this.keeps && this.world.soldiers.get(p.id);
    if (!s || this.withheld(s)) return;
    const save = saveSoldier(this.world, s);
    // While the front lives, a poster on a head stays with the head, wherever it lies: written down as well, it would be paid twice.
    if (!leaving && save.bounties) {
      save.bounties = { ...save.bounties, onMe: (this.world.bounties.posted.get(s.id) ?? []).filter(l => !heldByPayer(this.world, l)), mine: [...this.world.bounties.posted].flatMap(([target, lines]) => { const pay = lines.reduce((n, l) => n + (l.by === s.id ? l.pay : 0), 0); return pay ? [{ target, pay }] : []; }) };
    }
    const json = JSON.stringify({ ...save, names: recordOf(this.world, s, this.names).names });
    if (json === p.saved && !deal) return;
    p.saved = json;
    if (deal) frontConfig.exchange.deal(p.id, s.name, json);
    else if (!frontConfig.exchange.takes(p.id, s.name, json)) void frontConfig.soldiers.save(p.id, s.name, json);
  }

  /** Another front takes this soldier over. */
  private release(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    const old = p.client;
    p.client = null;
    old?.leave(LEAVE.elsewhere, 'opened elsewhere');
    this.remove(p);
  }

  /** Take a soldier off the front, with everything that is theirs: it comes back with them, so none of it may stay behind. */
  protected remove(p: Player): void {
    const w = this.world, s = w.soldiers.get(p.id);
    leaveTerritory(w, p.id);
    arenaGone(w, p.id);
    this.partWays(p);
    this.save(p, true);
    this.players.delete(p.id);
    for (const o of this.players.values()) o.looks.delete(p.id); // their browsers forget them too
    if (live.get(p.id) === this) live.delete(p.id);
    if (s) takeOff(w, s, p.keep);
    this.broadcastRoster();
  }

  /** Off this front. They may only be on their way through a gate, so their party keeps their place for a while. */
  private partWays(p: Player): void {
    if (folk.get(p.id)?.room !== this) return;
    if (p.keep && partyOf(this.world, p.id)) folk.set(p.id, { name: this.nameOf(p.id), room: null, base: p.toBase, until: Date.now() + (p.toBase ? BASE_MS : GONE_MS) });
    else { this.leaveParty(p.id); folk.delete(p.id); }
  }

  private saveFame(): void {
    const f = this.keeps ? this.world?.fame : undefined;
    this.fameSavedAt = Date.now();
    if (!f || f.rev === this.fameRev) return;
    this.fameRev = f.rev;
    void frontConfig.soldiers.save(FAME_ID, 'Hall of Fame', JSON.stringify(f));
  }

  /** Twice a second: soldiers whose player did not come back, idle players, and saves that are due. */
  private housekeeping(now: number): void {
    if (now - this.fameSavedAt > FAME_SAVE_S * 1000) this.saveFame();
    void frontConfig.exchange.run(); // the bot traders' own dealings
    for (const [id, f] of folk) if (!f.room && now > f.until) { this.leaveParty(id); folk.delete(id); }
    for (const p of [...this.players.values()]) {
      if (!p.client) { if ((p.toBase || now - p.goneAt > GRACE_S * 1000) && !this.fighting(p) && !inArena(this.world, p.id)) this.remove(p); continue; }
      if (now - p.activeAt > IDLE_S * 1000) p.client.leave(LEAVE.idle, 'idle');
      else if (now - p.savedAt > (p.hurry ? HURRY_S : SAVE_S) * 1000) this.save(p);
    }
  }

  /** Closing the page does not get anybody out of a fight. */
  private fighting(p: Player): boolean {
    const s = this.world.soldiers.get(p.id);
    return !!s?.alive && this.world.time < s.combatUntil;
  }

  /** Nobody may take them from here now: they are in a fight, and it counts. */
  holds(id: string): boolean {
    const p = this.players.get(id);
    return !!p && this.keeps && !this.closing && this.fighting(p);
  }

  /** They are standing here, their player connected or not. */
  inside(id: string): boolean { return !this.closing && this.players.has(id); }

  onUncaughtException(err: Error, method: string): void {
    console.error(`[front ${this.roomId}] ${method} threw`, err.cause ?? err); // around a refused join there is their secret, which no log may hold
  }

  // ── Input ────────────────────────────────────────────────────────────────

  private onInput(client: Client, raw: unknown): void {
    const p = this.playerOf(client);
    if (!p) return;
    // Rate limit: refill, spend one token, drop the message when empty.
    const now = Date.now();
    p.tokens = Math.min(INPUT_BURST, p.tokens + ((now - p.refillAt) / 1000) * INPUT_RATE);
    p.refillAt = now;
    const over = p.tokens < 1;
    if (over && ++p.overLimit >= ABUSE_KICK) { client.leave(LEAVE.inputFlood, 'input flood'); return; }
    if (!over) { p.tokens -= 1; p.overLimit = 0; }
    const input = sanitizeInput(raw);
    if (!input || input.seq <= p.lastSeq) return;
    // Over the limit it moves nobody, but a press still counts: a stalled line delivers everything at once.
    const tail = p.queue[p.queue.length - 1];
    if (over) { if (tail) keepPresses(input, tail); return; }
    const was = p.queue[p.queue.length - 1] ?? p.last;
    if (input.mx || input.my || input.fire || input.use || Math.abs(input.aim - was.aim) > 0.01) p.activeAt = now;
    p.lastSeq = input.seq;
    p.queue.push(input);
    while (p.queue.length > INPUT_QUEUE_MAX) this.fold(p);
  }

  /** Merge the oldest input into the next one, keeping a tap on the trigger and one-shot presses (reload, swap, throw, hit, use). */
  private fold(p: Player): void {
    const old = p.queue.shift(), next = p.queue[0];
    if (old && next) { next.fire ||= old.fire; keepPresses(old, next); }
  }

  // ── Items ────────────────────────────────────────────────────────────────

  /** One Bag screen action: sanitized, rate limited, then the sim decides (sim/bag.ts applyBagOp). */
  private onBag(client: Client, raw: unknown): void {
    const p = this.playerOf(client);
    const me = p && this.world.soldiers.get(p.id);
    if (!p || !me) return;
    const now = Date.now();
    const tokens = Math.min(BAG_OPS_PER_S, p.bagTokens + ((now - p.bagRefillAt) / 1000) * BAG_OPS_PER_S);
    p.bagRefillAt = now;
    p.bagTokens = tokens < 1 ? tokens : tokens - 1;
    if (tokens < 1) return;
    const op = sanitizeBagOp(raw);
    if (!op) return;
    p.activeAt = now;
    const rev = this.world.exchange.rev;
    if (!applyBagOp(this.world, me, op)) return;
    p.hurry = true;
    if (this.world.exchange.rev !== rev) this.save(p, false, true); // a gun or Scrap crossed the counter
  }

  /** The Locker is open: your totals and your guns' papers. At most twice a second. */
  private onRecord(client: Client, raw: unknown): void {
    const p = this.playerOf(client);
    const me = p && this.world.soldiers.get(p.id);
    if (!p || !me || (raw !== undefined && raw !== null && typeof raw !== 'object')) return;
    const now = Date.now(), tokens = now - p.recordAt;
    if (tokens < 500) return;
    p.recordAt = now;
    const msg: RecordMsg = recordOf(this.world, me, this.names);
    client.send('record', msg);
  }

  /** Sat down at Haven's war screen, got up, or wants to see somebody else. */
  private onWatch(client: Client, raw: unknown): void {
    const p = this.playerOf(client), msg = sanitizeWatch(raw);
    if (!p || !msg) return;
    if (!msg.on) { p.watch = null; return; } // getting up is always heard
    if (!takeToken(p.watchTokens, Date.now() / 1000)) return;
    p.activeAt = Date.now();
    if (!p.watch) { p.watch = newViewer(); p.camAt = p.recapAt = 0; }
    if (msg.next) p.watch.next = true;
  }

  /** The war of a minute ago, cut for this viewer: only while they are safe in Haven, so it helps nobody in a fight. */
  private sendScreen(p: Player, me: Soldier, client: Client): void {
    const t = this.world.time;
    if (!p.watch || !canTrade(me)) return;
    if (t - p.recapAt >= RECAP_S) { p.recapAt = t; client.send('recap', recapView(this.world, me.id)); }
    if (t - p.camAt < SCREEN.every) return;
    p.camAt = t;
    const cam = camFor(this.world, me, p.watch), news: LookMsg = {};
    // How they are dressed and armed goes ahead of the first picture they are in.
    for (const [id] of cam.pics.flatMap(q => q.s)) this.tellLook(p, id, news);
    if (Object.keys(news).length) client.send('look', news);
    client.send('cam', cam);
  }

  private tellLook(p: Player, id: string, news: LookMsg): void {
    const s = this.world.soldiers.get(id);
    if (!s || id in news) return;
    const look = lookOf(this.world, s), key = JSON.stringify(look);
    if (p.looks.get(id) !== key) { p.looks.set(id, key); news[id] = look; }
  }

  /** With the snapshots: the bag to its owner when it changed, and each heartbeat-sensor pulse. */
  private sendBags(): void {
    const t = this.world.time;
    const slow = this.ticks % (STEPS_PER_SNAPSHOT * SLOW_EVERY) === 0;
    const supply = slow ? supplyNow(this.world) : null, supplyKey = JSON.stringify(supply), king = kingNow(this.world), kingKey = JSON.stringify(king);
    const points = slow ? pointsNow(this.world) : null, pointsKey = JSON.stringify(points);
    for (const p of this.players.values()) {
      const me = this.world.soldiers.get(p.id), client = p.client;
      if (!me || !client) continue;
      const key = `${me.invRev ?? 0}:${me.scrap ?? 0}:${me.guns[0].serial}:${me.guns[1].serial}`;
      if (key !== p.bagSent) { p.bagSent = key; client.send('bag', bagState(this.world, me)); }
      const stash = stashOf(this.world, me).rev;
      if (stash !== p.stashSent) { p.stashSent = stash; client.send('stash', stashState(this.world, me)); }
      const groundKey = `${this.world.loot.rev}:${me.invRev ?? 0}:${Math.round(me.x / 64)}:${Math.round(me.y / 64)}:${Math.round(me.aim * 3)}`;
      const out = !!this.world.raid && !me.alive; // between raids nobody looks round in there
      if (!out && (groundKey !== p.groundKey || t - p.groundAt > GROUND_S)) {
        p.groundKey = groundKey; p.groundAt = t;
        const ground = groundFor(this.world, me, this.names, p.piles), said = JSON.stringify(ground);
        if (said !== p.ground) { p.ground = said; client.send('ground', ground); }
      }
      // The fight and the odds, while you are with Lucky or in it; at most five times a second.
      if (this.world.arena.watching.has(p.id) || me.pit) {
        const now = this.ticks % (STEPS_PER_SNAPSHOT * 3) ? null : arenaNow(this.world, me), said = now ? JSON.stringify(now) : p.arena;
        if (now && said !== p.arena) { p.arena = said; client.send('arena', now); }
      } else p.arena = '';
      this.sendScreen(p, me, client);
      if (this.world.siege && (slow || !p.siege)) { const v = siegeView(this.world, p.id), said = JSON.stringify(v); if (said !== p.siege) { p.siege = said; client.send('siege', v); } }
      if (this.world.raid && (slow || !p.raid)) { const v = raidView(this.world, p.id), said = JSON.stringify(v); if (said !== p.raid) { p.raid = said; client.send('raid', v); } }
      if (slow || !p.mates) { const v = matesAway(this, p.id), said = JSON.stringify(v); if (said !== p.mates) { p.mates = said; client.send('mates', v); } }
      if (this.world.battle && (slow || !p.battle.size)) { const v = battleNews(this.world, p.id, p.battle); if (v) client.send('battle', v); }
      if (p.news.length) { client.send('news', p.news); p.news = []; }
      if (slow && !out) { const tracks = tracksInSight(this.world, me, p.tracks); if (tracks.length) client.send('tracks', tracks); }
      if (slow || !p.supply) {
        if (supplyKey !== p.supply && supply) { p.supply = supplyKey; client.send('supply', supply); }
        if (pointsKey !== p.points && points) { p.points = pointsKey; client.send('points', points); }
        if (kingKey !== p.king) { p.king = kingKey; client.send('king', king); }
        const board = boardFor(this.world, me), said = boardKey(board);
        if (said !== p.board) { p.board = said; client.send('board', board); }
      }
      if (t - p.fameAt >= FAME_S) {
        p.fameAt = t;
        const fame = fameView(this.world, me.id), said = JSON.stringify(fame);
        if (said !== p.fame) { p.fame = said; client.send('fame', fame); }
      }
      // The Broker's book, to whoever is in Haven to read it: at once when it changed.
      if (canTrade(me)) {
        const key = `${this.world.exchange.rev}:${barred(this.world, me)}`;
        if (key !== p.market) { p.market = key; client.send('market', marketFor(this.world, me)); }
        if (this.roomName === FRONT_ROOM && t - p.placesAt >= PLACES_S) {
          p.placesAt = t;
          const places = placesNow(t);
          if (!samePlaces(places, p.places)) { p.places = places; client.send('places', places); }
        }
      }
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
    if (++p.chatOver >= CHAT_ABUSE_KICK) client.leave(LEAVE.chatFlood, 'chat flood');
    else if (p.chatOver === 1) this.sys(p.id, 'warfare.chat.slow');
    return false;
  }

  private sys(id: string, key: string, vars?: SysMsg['vars']): void {
    const msg: SysMsg = vars ? { key, vars } : { key };
    this.clientOf(id)?.send('sys', msg);
  }

  /** Wherever they are: a party talks across the gates. */
  private clientOf(id: string): Client | undefined {
    return playerBy(id)?.client ?? undefined;
  }

  private nameOf(id: string): string {
    return this.world.soldiers.get(id)?.name ?? folk.get(id)?.name ?? '?';
  }

  private onChat(client: Client, raw: unknown): void {
    const p = this.playerOf(client);
    const me = p && this.world.soldiers.get(p.id);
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
    p.activeAt = Date.now();
    p.recent.push(text);
    if (p.recent.length > RECENT_LINES) p.recent.shift();
    frontConfig.moderation.chat({ at: Date.now(), front: this.roomId, region: frontConfig.region, from: me.id, name: me.name, ch, text, masked: shown !== text })
      .catch(err => console.error(`[front ${this.roomId}] chat log write failed`, err));
  }

  private onParty(client: Client, raw: unknown): void {
    const p = this.playerOf(client);
    const id = p?.id ?? '';
    const msg = sanitizePartyOp(raw), me = this.world.soldiers.get(id);
    if (!p || !me || !msg || !this.allow(client, p)) return;
    const w = this.world, { op } = msg;
    if (op === 'invite') {
      const to = msg.to ?? '';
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
      p.link = '';
      this.welcomeMate(party, id, party.leader);
    } else if (op === 'decline') {
      const from = decline(w, id);
      if (from) this.sys(from, 'warfare.party.declined', { name: this.nameOf(id) });
    } else if (op === 'base') {
      p.toBase = this.place === 'war' && canTrade(me); // only from Haven, where the gate stands
    } else {
      this.leaveParty(id);
      // It is over between them: nobody is put back in the party when the other one reconnects.
      p.link = '';
      for (const [, o] of everybody()) if (o.link && owns(p, o.link)) o.link = '';
    }
  }

  private welcomeMate(party: Party, id: string, host: string): void {
    for (const m of party.members) this.sys(m, m === id ? 'warfare.party.youJoined' : 'warfare.party.joined', { name: this.nameOf(m === id ? host : id) });
  }

  /** Into the party of whoever sent the link. `opened`: just now, so it also takes them out of another party. Whoever sent it may still be on their way: then it waits for them. */
  private followLink(p: Player, opened: boolean): void {
    const w = this.world, host = ownerOf(p.link);
    if (!host) { this.sys(p.id, 'warfare.party.linkWait'); return; }
    if (host === p) { p.link = ''; this.sys(p.id, 'warfare.party.linkSelf'); return; }
    const theirs = partyOf(w, host.id), mine = partyOf(w, p.id), name = this.nameOf(host.id);
    if (mine && (mine === theirs || !opened)) { if (opened) this.sys(p.id, 'warfare.party.youJoined', { name }); return; }
    if (theirs && theirs.members.length >= PARTY_MAX) { p.link = ''; this.sys(p.id, 'warfare.party.linkFull', { name }); return; }
    if (mine) this.leaveParty(p.id);
    const party = join(w, p.id, host.id, true);
    if (party) this.welcomeMate(party, p.id, host.id);
  }

  /** Take a soldier out of their party and tell everyone who was in it. */
  private leaveParty(id: string): void {
    const name = this.nameOf(id);
    const before = partyOf(this.world, id)?.members.slice() ?? [];
    if (!leave(this.world, id)) return;
    for (const m of before) this.sys(m, m === id ? 'warfare.party.youLeft' : 'warfare.party.left', { name });
  }

  /** A new name from the Locker. It shares the chat's allowance, so nobody can blink through names. */
  private onName(client: Client, raw: unknown): void {
    const p = this.playerOf(client), name = cleanName(raw), s = p && this.world.soldiers.get(p.id);
    if (!p || !s || !name || !this.allow(client, p)) return;
    s.name = maskProfanity(name);
    const f = folk.get(p.id);
    if (f) f.name = s.name;
    this.broadcastRoster();
  }

  private onReport(client: Client, raw: unknown): void {
    const p = this.playerOf(client);
    if (!p || !raw || typeof raw !== 'object') return;
    const target = (raw as Record<string, unknown>)['id'];
    if (typeof target !== 'string' || target === p.id || !this.world.soldiers.has(target)) return;
    if (!this.allow(client, p)) return;
    frontConfig.moderation.report({
      at: Date.now(), front: this.roomId, region: frontConfig.region,
      reporter: p.id, reporterName: this.nameOf(p.id),
      target, targetName: this.nameOf(target), recent: this.players.get(target)?.recent.slice() ?? [],
    }).catch(err => console.error(`[front ${this.roomId}] report write failed`, err));
    this.sys(p.id, 'warfare.chat.reported', { name: this.nameOf(target) });
  }

  // ── Loop ─────────────────────────────────────────────────────────────────

  /** Own wall clock (not the room clock's delta), so a bad delta can never stall the front. */
  private update(): void {
    const now = performance.now();
    const dt = this.lastTick ? (now - this.lastTick) / 1000 : STEP;
    this.lastTick = now;
    if (this.closing) return;
    // Nobody here: the war stands still, and closes if it stays that way.
    if (!this.players.size) {
      if (Date.now() - this.emptySince > EMPTY_S * 1000) void this.disconnect();
      return;
    }
    this.emptySince = Date.now();
    this.acc = Math.min(this.acc + Math.max(0, dt), STEP * MAX_CATCHUP_STEPS);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.stepOnce();
    }
  }

  /** One fixed step: apply one queued input per soldier, step the sim, send snapshots every STEPS_PER_SNAPSHOT. */
  stepOnce(): void {
    for (const [id, p] of this.players) {
      if (p.excess > 0 && p.queue.length > 1) { p.excess--; this.fold(p); }
      const next = p.queue.shift();
      p.low = Math.min(p.low, p.queue.length);
      if (this.ticks - p.lagFrom >= LAG_STEPS) { p.excess = p.low; p.low = Infinity; p.lagFrom = this.ticks; }
      if (next) { p.last = next; p.ack = next.seq; p.silent = 0; }
      // Not a word for a while (a hidden tab, a bad line): the soldier stops instead of running on.
      else if (++p.silent === SILENT_STEPS) p.last = { ...IDLE_INPUT, aim: p.last.aim };
      const inp = next ?? { ...p.last, reload: false, swap: null, stance: null, toss: 0, strike: false };
      setInput(this.world, id, { mx: inp.mx, my: inp.my, aim: inp.aim, fire: inp.fire, reload: inp.reload, swap: inp.swap, stance: inp.stance ?? null, use: !!inp.use, barricade: !!inp.barricade, toss: inp.toss ?? 0, strike: !!inp.strike, morph: !!inp.morph });
    }
    step(this.world, STEP);
    for (const e of drainEvents(this.world)) this.events.push(e);
    if (++this.ticks % STEPS_PER_SNAPSHOT === 0) this.sendSnapshots();
  }

  private sendSnapshots(): void {
    const events = this.events;
    this.events = [];
    this.readNews();
    const looks = new Map<string, { look: LookMsg[string]; key: string }>();
    for (const p of this.players.values()) {
      const me = this.world.soldiers.get(p.id), client = p.client;
      if (!me || !client) continue;
      const { msg, full } = snapshotFor(this.world, me, p.ack, events, p.lastMe);
      p.lastMe = full;
      msg.e.push(...throwsInSight(this.world, me, p.thrown));
      // How the soldiers in sight are dressed and armed goes ahead of the snapshot that shows them.
      const news: LookMsg = {};
      for (const [id] of msg.s) {
        let l = looks.get(id);
        if (!l) { const look = lookOf(this.world, bodyOf(this.world, id)!); looks.set(id, l = { look, key: JSON.stringify(look) }); }
        if (p.looks.get(id) !== l.key) { p.looks.set(id, l.key); news[id] = l.look; }
      }
      if (Object.keys(news).length) client.send('look', news);
      client.send('snap', msg);
    }
    this.sendBags();
    if (this.ticks % (STEPS_PER_SNAPSHOT * SLOW_EVERY) === 0) this.housekeeping(Date.now());
  }

  /** New ledger rows that are a player's own story go to that player (sim/online.ts isNews). Runs before the ledger is drained. */
  private readNews(): void {
    const rows = this.world.ledger.pending;
    let i = rows.length;
    while (i > 0 && rows[i - 1].seq > this.newsSeq) i--;
    for (; i < rows.length; i++) {
      const r = rows[i];
      this.newsSeq = r.seq;
      const p = this.players.get(r.actor);
      if (p && (r.kind === 'death' || r.kind === 'pickup' || r.kind === 'pet')) p.hurry = true;
      // A price changes hands between whoever paid, whoever carries the head and whoever it hung on.
      if (r.kind === 'headTaken' || r.kind === 'bountyPaid') for (const o of this.players.values()) o.hurry = true;
      if (!p?.client || !isNews(r)) continue;
      // How far off your killer stood: the browser may never have seen them.
      const by = r.kind === 'death' && r.target ? this.world.soldiers.get(r.target) : undefined;
      p.news.push(by ? { ...r, dist: Math.round(Math.hypot(by.x - r.x, by.y - r.y)) } : r);
    }
  }

  protected broadcastRoster(): void {
    const roster: RosterMsg = {};
    for (const s of this.world.soldiers.values()) { roster[s.id] = s.name; this.names.set(s.id, s.name); }
    this.broadcast('roster', roster);
  }

  // ── Ledger ───────────────────────────────────────────────────────────────

  /** Drain the sim's ledger and store it. Rows stay in `unsaved` until a write succeeds. */
  flushLedger(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.readNews();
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
