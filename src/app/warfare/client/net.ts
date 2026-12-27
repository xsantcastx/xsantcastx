/**
 * net.ts — online play against a front server (game-server/), behind a config.
 *
 * Offline with stand-in bots stays the default: with no server URL set, game.ts runs the sim locally
 * exactly as before and this file is never loaded past `frontServerUrl()`. Online:
 *  - Your soldier is predicted: each input is applied locally at once (`moveSoldier`, the same code the
 *    server runs) and kept until the server acks it; every snapshot resets you to the server's word
 *    and replays the inputs it has not applied yet.
 *  - Everyone else is interpolated about 100 ms behind the newest snapshot, so they move smoothly
 *    between the 15 Hz snapshots.
 *  - The server only sends what your soldier can see; soldiers it stops sending are hidden.
 *  - Everything slower than a snapshot (bags, loot, prices, the supply drop) comes as its own message and is put
 *    into the local world by sim/online.ts, so the screens never know where the war runs.
 *  - The server sleeps when nobody plays: the first to come waits while it wakes, and a dropped line is picked up
 *    again by itself. A secret kept on this device tells the server whose soldier it is.
 * The Colyseus SDK is loaded with a dynamic import, so the offline game does not download it.
 */
import type { FrontRoomConnection } from './colyseus-sdk';
import { itemDef } from '../sim/items';
import { drainLedger, type LedgerEntry } from '../sim/ledger';
import { applyArena, type ArenaMsg } from '../sim/arena';
import { applyStash } from '../sim/stash';
import type { FameView } from '../sim/fame';
import { applyOpeningState } from '../sim/houses';
import {
  applyMeDelta, FRONT_ROOM, type JoinOptions, LEAVE, PARTY_CODE, PROTOCOL_VERSION, SIM_HZ, SNAPSHOT_HZ,
  type ChatLineMsg, type InputMsg, type InviteMsg, type MateView, type MeView, type PartyView, type RosterMsg, type SnapshotMsg, type SoldierView, type SysMsg,
  type WelcomeMsg, type ZombieView, type BagStateMsg, type BeatMsg, type StashMsg, type WatchMsg,
} from '../sim/protocol';
import { applyBagState, type Blip, handStats } from '../sim/bag';
import type { SiegeView } from '../sim/siege';
import type { RaidView } from '../sim/raid';
import type { MarketMsg } from '../sim/exchange';
import type { RecapView } from '../sim/recap';
import type { CamMsg } from '../sim/warscreen';
import { gunRecord } from '../sim/guns';
import {
  applyBattle, type BattleMsg, applyBoard, applyGround, applyLook, applyPoints, applyRecord, applySupply, applyKing, applyTracks, type BoardMsg, type GroundMsg, type LookMsg, type PointsMsg, type RecordMsg, type SupplyMsg, type KingMsg, type TracksMsg,
} from '../sim/online';
import type { Trip } from '../sim/places';
import { cleanPlaces, type PlacesMsg } from '../sim/places-news';
import { TILE } from '../sim/rules';
import { read, write } from './keep';
import { applyBeast, applyOther, beastAhead, bigKey } from '../sim/forms';
import { isBuild } from '../sim/builds';
import { risenWalk } from '../sim/zombies';
import { addSoldier, idleInput, moveSoldier, safeGround, type Soldier, type SoldierInput, type WarEvent, type World, type Zombie } from '../sim/world';

/**
 * Where the live site finds its front server; empty = offline with bots. Everywhere else (your own machine, tests,
 * previews) the game plays the bots, so nothing but a player wakes the paid server. An https address is the starter
 * (game-server/api/front.ts): it wakes the server and answers where it is. A ws or wss address is a server itself:
 * a tester can point one browser at one with localStorage `xw.server` = `ws://localhost:2567`.
 */
export const WARFARE_SERVER_URL = 'https://warfare-front.vercel.app/api/front';

const SOLO = 'xw.solo';
let wentSolo = false;
/** This visit plays the bots because the server could not be reached (true once, for the line in the chat). */
export const playingSolo = (): boolean => { const was = wentSolo; wentSolo = false; return was; };
/** Give up on the server and start again against the bots. */
export function goSolo(): void {
  try { sessionStorage.setItem(SOLO, '1'); } catch { return; } // without it the page would only try the same server again
  location.reload();
}

/** This device's secret: whoever has it has the soldier. Made once, sent only to the game server. */
function soldierToken(): string {
  const KEY = 'xw.soldier';
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
  const kept = read(KEY);
  if (kept) return kept;
  write(KEY, fresh); // storage blocked: known until the page closes
  return fresh;
}

/** The code of a friend's invite link this page was opened with (`/play/warfare?party=…`). It stays in the address until it is used. */
function openedLink(): string | null {
  const code = new URLSearchParams(location.search).get('party');
  return code && PARTY_CODE.test(code) ? code : null;
}

export function frontServerUrl(): string | null {
  let url = /^(www\.)?xsantcastx\.com$/.test(location.hostname) ? WARFARE_SERVER_URL : '';
  // The last visit could not reach the server: this one plays the bots, the next one tries again.
  try { if (sessionStorage.getItem(SOLO)) { sessionStorage.removeItem(SOLO); wentSolo = true; return null; } } catch { /* storage blocked */ }
  try { url = localStorage.getItem('xw.server') || url; } catch { /* storage blocked */ }
  return /^(wss?|https):\/\/[^\s]+$/.test(url) ? url : null;
}

/** The server's own address. The starter answers once the server is up; 503 is its monthly limit: no server today. */
async function serverAddress(url: string): Promise<string | null> {
  if (!url.startsWith('https:')) return url;
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 503) return null;
  if (!res.ok) throw new Error(`the starter answered ${res.status}`);
  return (await res.json() as { url: string }).url;
}

/** How far behind the newest snapshot others are drawn (two snapshot gaps, rides out one lost packet). */
const INTERP_DELAY_S = 2 / SNAPSHOT_HZ;
const STEP = 1 / SIM_HZ;
/** Snapshots kept for interpolation. */
const SNAP_KEEP = 30;

interface Frame { t: number; s: Map<string, SoldierView>; z: Map<number, ZombieView> }

/** 'connecting' the first time (the server may be waking up), 'back' after a dropped line, 'lost' until you ask to return. */
export type NetStatus = 'connecting' | 'online' | 'back' | 'lost';
/** Why it is lost: away too long, playing in another tab, thrown out, or the server does not answer (or is another version). */
export type NetLoss = 'idle' | 'elsewhere' | 'kicked' | 'unreachable';
/** Seconds between tries, and how long to go on trying before the server counts as unreachable. */
const RETRY_S = [0.3, 1, 2, 3, 5] as const, GIVE_UP_S = 60;
/** The server is older than this place and has no such room (Colyseus MATCHMAKE_NO_HANDLER): play the bots until it is updated. */
const NO_ROOM = 520;
/** Seconds one try may take, from the call to the welcome, before the next. */
const TRY_S = 20;
const LOSS: Readonly<Record<number, NetLoss>> = { [LEAVE.idle]: 'idle', [LEAVE.elsewhere]: 'elsewhere', [LEAVE.inputFlood]: 'kicked', [LEAVE.chatFlood]: 'kicked' };
/** Snapshots waiting after the tab slept: only this many still make noise. */
const FRESH_SNAPS = 10;
/** Seconds without a snapshot before we stop talking (what piles up in a stalled line arrives as a flood), and before we call again. */
const QUIET_S = 0.5, DEAD_S = 8;
/** A throw or a blow pressed longer ago than this is forgotten. */
const STALE_S = 1;
/** A server clock this far from ours has jumped. */
const JUMP_S = 120;
/** Lines kept while the line is quiet: what the server takes in one burst (sim/chat.ts). */
const UNSAID = 3;

export class FrontNet {
  status: NetStatus = 'connecting';
  loss: NetLoss | null = null;
  private readonly token = soldierToken();
  private opened = openedLink();
  /** A friend's invite link brought you here. */
  readonly byLink = !!this.opened;
  /** What your own invite link carries; null until the front has told you. */
  code: string | null = null;
  private closed = false;
  private tries = 0;
  /** performance.now()/1000 when the line was last good (or we began). */
  private goodAt = performance.now() / 1000;
  private retry = 0;
  /** Counts tries, so an answer to one we gave up on is turned away; and the clock on the current one. */
  private attempt = 0;
  private patience = 0;
  /** performance.now()/1000 of the last snapshot (or the welcome). */
  private heardAt = 0;
  private room: FrontRoomConnection | null = null;
  private serverId: string | null = null;
  private seq = 0;
  private pending: InputMsg[] = [];
  /** The last input the server has applied: which keys were down already. And its clock when it said so. */
  private acked: InputMsg | null = null;
  private toldAt = 0;
  private readonly unsaid: [type: string, msg: object][] = [];
  /** Presses made while the line was quiet, for the first message after it. */
  private held: Pick<SoldierInput, 'reload' | 'swap' | 'toss' | 'strike' | 'morph'> = { reload: false, swap: null };
  /** When the held throw or blow was pressed: a grenade nobody expects any more stays in the hand. */
  private heldAt = 0;
  private inbox: SnapshotMsg[] = [];
  /** The slower messages, newest only, put into the world on the next step; and the last heartbeat pulse. */
  private bagIn: BagStateMsg | null = null;
  private stashIn: StashMsg | null = null;
  private groundIn: GroundMsg | null = null;
  private boardIn: BoardMsg | null = null;
  private supplyIn: SupplyMsg | null = null;
  private pointsIn: PointsMsg | null = null;
  private fameIn: FameView | null = null;
  private marketIn: MarketMsg | null = null;
  private arenaIn: ArenaMsg | null = null;
  private siegeIn: SiegeView | null = null;
  private raidIn: RaidView | null = null;
  /** Each holds only what changed, so none may be skipped. */
  private battleIn: BattleMsg[] = [];
  /** Undefined = no news; null = he is not about. */
  private kingIn: KingMsg | undefined;
  private readonly tracksIn: TracksMsg = [];
  private recordIn: RecordMsg | null = null;
  /** The server has told us your record. */
  recorded = false;
  private lookIn: LookMsg = {};
  private rosterIn = false;
  /** A fresh connection: gun papers this browser numbered itself must not meet the server's. */
  private fresh = false;
  /** Your own ledger rows, for game.ts to read as if the war ran here. */
  private news: LedgerEntry[] = [];
  /** Names your record speaks of, some long gone from this front. */
  private names: Record<string, string> = {};
  beat: Blip[] = [];
  /** At the war screen: pictures not played yet, and the last hour. */
  private cam: CamMsg[] = [];
  recap: RecapView | null = null;
  /** How many players are in the other places, while you are in Haven. */
  places: PlacesMsg = {};
  /** Your soldier as the server last described it, rebuilt from the snapshot deltas. */
  private meView: MeView | null = null;
  private frames: Frame[] = [];
  private roster: RosterMsg = {};
  /** Server time = local performance.now()/1000 + offset (smoothed). */
  private offset: number | null = null;
  private readonly zombies = new Map<number, Zombie>();
  /** Your party as the server last sent it (positions even out of sight); null when in none. */
  partyView: PartyView | null = null;
  /** Chat, system lines and invites go here (client/social.ts NetSocial). */
  social: { chat(m: ChatLineMsg): void; sys(m: SysMsg): void; invite(m: InviteMsg): void; mates(m: MateView[]): void } | null = null;

  /** Door and window states from the welcome, folded into the map on the next step. */
  private doors: [number, number][] | null = null;

  /** `meId` is the local id game.ts uses for you; the server's id for you is mapped onto it. */
  constructor(private readonly url: string, private name: string, private readonly meId: string, private readonly roomName = FRONT_ROOM, private from: Trip | null = null) {
    void this.connect();
  }

  /** In, for the first time or again: what the server has to hear from you first. */
  onWelcome?: () => void;

  private async connect(): Promise<void> {
    const attempt = ++this.attempt;
    clearTimeout(this.patience);
    this.patience = window.setTimeout(() => {
      if (attempt !== this.attempt || this.status === 'lost') return;
      this.attempt++;
      const room = this.room;
      this.room = null;
      void room?.leave();
      this.again();
    }, TRY_S * 1000);
    try {
      const [address, { Client }] = await Promise.all([serverAddress(this.url), import('./colyseus-sdk')]);
      if (this.closed || attempt !== this.attempt) return;
      if (!address) { this.lose('unreachable'); return; }
      const opts = { name: this.name, token: this.token, ...(this.opened ? { party: this.opened } : {}), ...(this.from ? { from: this.from } : {}) } satisfies JoinOptions;
      const room = await new Client(address).joinOrCreate(this.roomName, opts);
      if (this.closed || attempt !== this.attempt) { void room.leave(); return; }
      room.reconnection.enabled = false; // the kit only retries the same seat; joining again also works on a front that restarted
      this.room = room;
      const on = <T>(type: string, take: (m: T) => void) => room.onMessage<T>(type, m => { if (this.room === room) take(m); });
      on<WelcomeMsg>('welcome', m => {
        if (m.v !== PROTOCOL_VERSION) {
          console.warn(`[warfare] server protocol ${m.v}, client ${PROTOCOL_VERSION}`);
          this.lose('unreachable');
          return;
        }
        this.from = null; // from now on you stand where you stand
        this.serverId = m.id;
        this.code = m.code ?? null;
        this.meView = null;
        this.acked = null; this.pending = []; this.inbox = []; this.frames = []; this.battleIn = [];
        this.offset = m.time - performance.now() / 1000;
        this.fresh = true;
        this.heardAt = performance.now() / 1000;
        this.held = { reload: false, swap: null };
        this.status = 'online';
        clearTimeout(this.patience);
        this.loss = null;
        this.tries = 0;
        this.doors = m.doors ?? null;
        this.places = {};
        this.onWelcome?.();
      });
      on<RosterMsg>('roster', m => { this.roster = m; this.rosterIn = true; });
      on<SnapshotMsg>('snap', m => { this.inbox.push(m); this.heardAt = performance.now() / 1000; });
      on<ChatLineMsg>('chat', m => this.social?.chat(m));
      on<SysMsg>('sys', m => this.social?.sys(m));
      on<InviteMsg>('invite', m => this.social?.invite(m));
      on<MateView[]>('mates', m => this.social?.mates(m));
      on<BagStateMsg>('bag', m => { this.bagIn = m; });
      on<StashMsg>('stash', m => { this.stashIn = m; });
      on<BeatMsg>('beat', m => { this.beat = m.b.map(([x, y, d]) => ({ x, y, dead: d === 1 })); });
      on<LookMsg>('look', m => { Object.assign(this.lookIn, m); });
      on<GroundMsg>('ground', m => { this.groundIn = this.mine(m); });
      on<BoardMsg>('board', m => { this.boardIn = this.mine(m); });
      on<SupplyMsg>('supply', m => { this.supplyIn = this.mine(m); });
      on<PointsMsg>('points', m => { this.pointsIn = this.mine(m); });
      on<ArenaMsg>('arena', m => { this.arenaIn = this.mine(m); });
      on<SiegeView>('siege', m => { this.siegeIn = this.mine(m); });
      on<RaidView>('raid', m => { this.raidIn = this.mine(m); });
      on<BattleMsg>('battle', m => { this.battleIn.push(this.mine(m)); });
      on<FameView>('fame', m => { this.fameIn = this.mine(m); });
      on<MarketMsg>('market', m => { this.marketIn = m; });
      on<CamMsg>('cam', m => { this.cam.push(this.mine(m)); if (this.cam.length > 40) this.cam.shift(); });
      on<RecapView>('recap', m => { this.recap = this.mine(m); });
      on<unknown>('places', m => { this.places = cleanPlaces(m); });
      on<KingMsg>('king', m => { this.kingIn = m; });
      on<TracksMsg>('tracks', m => { this.tracksIn.push(...m); });
      on<RecordMsg>('record', m => { this.recordIn = this.mine(m); });
      on<LedgerEntry[]>('news', m => { this.news.push(...this.mine(m)); });
      room.onLeave(code => {
        if (this.room !== room) return;
        this.room = null;
        if (this.closed) return;
        const why = LOSS[code];
        if (why) { this.lose(why); return; }
        this.dropped();
      });
    } catch (err) {
      if (attempt !== this.attempt) return;
      this.attempt++;
      if ((err as { code?: number }).code === NO_ROOM) { this.lose('unreachable'); return; }
      console.warn('[warfare] could not reach the front server', err);
      this.again();
    }
  }

  /** The invite link did its work: a reload or a new connection does not use it again. */
  linkUsed(): void {
    if (!this.opened) return;
    this.opened = null;
    const url = new URL(location.href);
    url.searchParams.delete('party');
    history.replaceState(history.state, '', url);
  }

  /** Whole seconds without a front so far. */
  get waited(): number { return Math.max(0, Math.floor(performance.now() / 1000 - this.goodAt)); }

  private dropped(): void {
    if (this.status === 'online') { this.goodAt = performance.now() / 1000; this.status = 'back'; }
    this.again();
  }

  /** Try again in a moment, or give up. */
  private again(): void {
    if (this.closed || this.status === 'lost') return;
    if (performance.now() / 1000 - this.goodAt > GIVE_UP_S) { this.lose('unreachable'); return; }
    const wait = RETRY_S[Math.min(this.tries++, RETRY_S.length - 1)];
    this.retry = window.setTimeout(() => void this.connect(), wait * 1000 * (0.75 + Math.random() * 0.5));
  }

  private lose(why: NetLoss): void {
    this.status = 'lost';
    this.loss = why;
    const room = this.room;
    this.room = null;
    void room?.leave();
  }

  /** The player is back at the keys after being let go. */
  comeBack(): void {
    if (this.status !== 'lost' || this.loss === 'unreachable' || this.closed) return;
    this.loss = null;
    this.status = 'back';
    this.tries = 0;
    this.goodAt = performance.now() / 1000;
    void this.connect();
  }

  /** Your server id becomes game.ts's local id, wherever it stands in a message, so no screen needs to know there are two. */
  private mine<T>(m: T): T {
    return this.serverId ? JSON.parse(JSON.stringify(m).replaceAll(`"${this.serverId}"`, `"${this.meId}"`)) as T : m;
  }

  /** Your ledger rows since the last call. */
  takeNews(): LedgerEntry[] { return this.news.splice(0); }
  nameOf(id: string): string | null { return this.names[id] ?? this.roster[id] ?? null; }
  /** A new name from the Locker (also the one we come back with). */
  rename(name: string): void { this.name = name; this.room?.send('name', name); }
  /** On joining and while the Locker is open: ask for the totals and the guns' papers. */
  askRecord(): void { this.room?.send('record'); }
  /** Sat down at the war screen or got up; `next`: somebody else, please. */
  watch(on: boolean, next = false): void { if (!on) { this.cam = []; this.recap = null; } this.room?.send('watch', { on, next } satisfies WatchMsg); }
  takeCam(): CamMsg[] { return this.cam.splice(0); }

  /** Send a chat, party or report message (the server checks all of it). Words said while the line is quiet go out once it is back; a Bag move does not. */
  send(type: 'chat' | 'party' | 'report' | 'bag', msg: object): void {
    if (type === 'bag' || (this.room && !this.silent)) this.room?.send(type, msg);
    else if (this.unsaid.length < UNSAID) this.unsaid.push([type, msg]);
  }

  private get silent(): boolean { return performance.now() / 1000 - this.heardAt > QUIET_S; }
  /**
   * On a front, but nothing heard for a moment. On a device busy drawing, the browser can hold the server's messages back
   * for seconds while you type: the frame loop then leaves it room to hand them over, or we would hang up on a good line.
   */
  get behind(): boolean { return this.status === 'online' && this.silent; }

  get myServerId(): string | null { return this.serverId; }

  /** Server time in seconds, or local time before the first snapshot. */
  now(): number { return performance.now() / 1000 + (this.offset ?? 0); }

  /** Everyone else on this front, from the roster (seen or not). */
  rosterList(): { id: string; name: string }[] {
    return Object.entries(this.roster).filter(([id]) => id !== this.serverId).map(([id, name]) => ({ id, name }));
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retry);
    clearTimeout(this.patience);
    void this.room?.leave();
    this.room = null;
  }

  /** Replaces setInput + step for one fixed step when online. */
  step(world: World, input: SoldierInput): void {
    const me = world.soldiers.get(this.meId);
    if (this.offset !== null) world.time = performance.now() / 1000 + this.offset;
    if (!me) return;
    // The first bag comes with the first snapshot: until then your guns have no papers here.
    if (this.status !== 'online' || !this.room || (this.fresh && !this.bagIn)) { me.input = idleInput(); drainLedger(world.ledger); return; }

    this.takeIn(world, me);
    const waiting = this.inbox.splice(0);
    waiting.forEach((snap, i) => this.applySnapshot(world, snap, i >= waiting.length - FRESH_SNAPS));
    if (this.doors) {
      for (const [i, st] of this.doors) { const o = world.map.openings?.get(i); if (o) applyOpeningState(o, st); }
      for (const [i] of this.doors) world.events.push({ type: 'opening', i, s: 0, why: 'damage' });
      this.doors = null;
    }
    const quiet = performance.now() / 1000 - this.heardAt;
    if (quiet > DEAD_S) { const room = this.room; this.room = null; void room.leave(); this.dropped(); }
    if (input.toss || input.strike || input.morph) this.heldAt = performance.now() / 1000;
    if (performance.now() / 1000 - this.heldAt > STALE_S) { this.held.toss = 0; this.held.strike = false; this.held.morph = false; }
    const { reload, swap, toss, strike, morph } = this.held;
    const press = { reload: reload || input.reload, swap: input.swap ?? swap, toss: input.toss || toss, strike: strike || input.strike, morph: input.morph || morph };
    if (quiet > QUIET_S || !this.room) { this.held = press; me.input = { ...idleInput(), aim: input.aim }; this.interpolate(world); drainLedger(world.ledger); return; }
    if (this.meView) {
      const msg: InputMsg = { seq: ++this.seq, mx: input.mx, my: input.my, aim: input.aim, fire: input.fire, reload: press.reload, swap: press.swap, stance: input.stance ?? null, use: !!input.use, barricade: !!input.barricade, toss: press.toss ?? 0, strike: !!press.strike, morph: !!press.morph };
      this.held = { reload: false, swap: null };
      this.room.send('input', msg);
      this.pending.push(msg);
      if (this.pending.length > SIM_HZ * 2) this.pending.shift();
    }
    for (const [type, msg] of this.unsaid.splice(0)) this.room.send(type, msg);
    // Predict your own movement now; guns, hits and kills wait for the server.
    me.input = { ...input, toss: press.toss, strike: press.strike, morph: press.morph };
    this.walk(world, me, this.pending.length);
    this.interpolate(world);
    drainLedger(world.ledger); // the server keeps the real ledger; your own rows come as news
  }

  /** One step of your own soldier, at the time the server will take its `n`th input from here: what a leap waits for and a web lasts until is on the server's clock. */
  private walk(world: World, me: Soldier, n: number): void {
    if (!me.alive) return;
    const now = world.time;
    if (this.meView) world.time = this.toldAt + n * STEP;
    if (me.risen) {
      risenWalk(world, me, STEP, safeGround);
      if (world.battle) me.inSafe = safeGround(world, me.x, me.y); // the hive has a home of its own
    } else { moveSoldier(world, me, STEP); beastAhead(world, me, STEP, safeGround); }
    world.time = now;
  }

  /** The slower messages that came in since the last step. */
  private takeIn(world: World, me: Soldier): void {
    if (this.fresh) { me.stash = undefined; this.askRecord(); this.fresh = false; world.armory.guns.clear(); for (const id of [...world.soldiers.keys()]) if (id !== this.meId) world.soldiers.delete(id); }
    if (this.rosterIn) {
      this.rosterIn = false;
      for (const [id, name] of Object.entries(this.roster)) if (id !== this.serverId) (world.soldiers.get(id) ?? this.addOther(world, id)).name = name;
      for (const id of [...world.soldiers.keys()]) if (id !== this.meId && !id.startsWith('pit-') && !(id in this.roster)) world.soldiers.delete(id);
    }
    for (const [id, look] of Object.entries(this.lookIn)) applyLook(world, world.soldiers.get(id) ?? this.addOther(world, id), look);
    this.lookIn = {};
    if (this.bagIn) { applyBagState(world, me, this.bagIn); this.bagIn = null; }
    if (this.stashIn) { applyStash(world, me, this.stashIn); this.stashIn = null; }
    if (this.groundIn) { applyGround(world, this.groundIn); Object.assign(this.names, this.groundIn.names); this.groundIn = null; }
    if (this.boardIn) { applyBoard(world, this.meId, this.boardIn); this.boardIn = null; }
    if (this.tracksIn.length) applyTracks(world, this.tracksIn.splice(0));
    if (this.supplyIn) { applySupply(world, this.meId, this.supplyIn); this.supplyIn = null; }
    if (this.pointsIn) { applyPoints(world, this.pointsIn); this.pointsIn = null; }
    if (this.siegeIn && world.siege) { world.siege.told = this.siegeIn; world.siege.phase = this.siegeIn.phase; world.siege.wave = this.siegeIn.wave; this.siegeIn = null; }
    if (this.raidIn && world.raid) { world.raid.told = this.raidIn; this.raidIn = null; }
    for (const m of this.battleIn.splice(0)) applyBattle(world, this.meId, m);
    if (this.fameIn) { world.fameTold = this.fameIn; me.season = this.fameIn.season.mine; this.fameIn = null; }
    if (this.marketIn) { world.market = this.marketIn; this.marketIn = null; }
    if (this.arenaIn) {
      applyArena(world, me, this.arenaIn);
      for (const q of this.arenaIn.sides.flat()) if (q.house !== undefined) (world.soldiers.get(q.id) ?? this.addOther(world, q.id)).name = q.name;
      this.arenaIn = null;
    }
    if (this.kingIn !== undefined) { applyKing(world, this.kingIn); this.kingIn = undefined; }
    if (this.recordIn) { applyRecord(world, me, this.recordIn); Object.assign(this.names, this.recordIn.names); this.recordIn = null; this.recorded = true; }
  }

  private applySnapshot(world: World, m: SnapshotMsg, fresh: boolean): void {
    // Clock: nudge toward the newest server time (never jump back by more than a little).
    const est = m.t - performance.now() / 1000;
    // The next night of Zombies vs Humans begins a day later: a new time, not a late picture.
    if (this.offset !== null && Math.abs(est - this.offset) > JUMP_S) { this.offset = est; this.frames = []; }
    this.offset = this.offset === null ? est : this.offset + (est - this.offset) * 0.1;

    // Your soldier arrives as a delta: fold it into the last full view (sim/protocol.ts applyMeDelta).
    this.meView = applyMeDelta(this.meView, m.me);
    const me = world.soldiers.get(this.meId);
    const v = this.meView;
    if (me && v) {
      me.x = v.x; me.y = v.y; me.hp = v.hp; me.alive = v.alive; me.respawnAt = v.respawnAt;
      me.guns[0].id = v.guns[0][0]; me.guns[0].ammo = v.guns[0][1];
      me.guns[1].id = v.guns[1][0]; me.guns[1].ammo = v.guns[1][1];
      me.active = v.active; me.nextShotAt = v.nextShotAt; me.reloadUntil = v.reloadUntil;
      me.combatUntil = v.combatUntil; me.shieldUntil = v.shieldUntil; me.inSafe = v.inSafe;
      me.kills = v.kills; me.zombieKills = v.zombieKills; me.killedBy = v.killedBy;
      // Only the clock reaches the client: who bit you stays on the server's ledger.
      me.infection = v.infectedUntil ? { since: me.infection?.since ?? world.time, until: v.infectedUntil, by: me.infection?.by ?? '', byKind: me.infection?.byKind ?? 'walker' } : null;
      me.stance = v.stance; me.armour = v.armour; me.maxArmour = v.maxArmour; me.planks = v.planks;
      me.risen = v.risen ? risenState(v.risen[0], v.risen[1], v.risen[2]) : null;
      me.prying = v.busy?.[0] ?? 0; me.cutting = v.busy?.[1] ?? 0; me.boarding = v.busy?.[2] ?? 0;
      me.daily = { day: v.daily[0], n: v.daily.slice(1) };
      // A build from a newer server than this page: the skills count, the plan is unknown here.
      me.skills = v.skills ? { ...v.skills, build: isBuild(v.skills.build) ? v.skills.build : undefined } : undefined;
      me.slowUntil = v.slowUntil ?? 0;
      applyBeast(me, v.beast, m.t);
      // Replay what the server has not applied yet.
      this.toldAt = m.t;
      this.acked = this.pending.filter(p => p.seq <= m.ack).pop() ?? this.acked;
      this.pending = this.pending.filter(p => p.seq > m.ack);
      if (me.beast && this.acked) { me.beast.pressed = this.acked.morph; me.beast.moved = bigKey(this.acked); }
      this.pending.forEach((p, i) => {
        me.input = { mx: p.mx, my: p.my, aim: p.aim, fire: p.fire, reload: false, swap: null, stance: p.stance, toss: p.toss, strike: p.strike, morph: p.morph };
        this.walk(world, me, i + 1);
      });
    }

    this.partyView = m.party ?? null;
    world.parties.of = new Map((m.party?.m ?? []).map(p => [p[0] === this.serverId ? this.meId : p[0], m.party!.id]));
    this.frames.push({ t: m.t, s: new Map(m.s.map(v => [v[0], v])), z: new Map(m.z.map(v => [v[0], v])) });
    if (this.frames.length > SNAP_KEEP) this.frames.shift();
    for (const e of this.mine(m.e)) {
      // Doors and windows: the server's word is the map's state (sim/houses.ts).
      if (e.type === 'opening') { const o = world.map.openings?.get(e.i); if (o) applyOpeningState(o, e.s); }
      // Smoke stands in your own sight too, so the browser keeps the cloud (sim/arms.ts smokeReach).
      else if (e.type === 'throw' && itemDef(e.item)?.throwable?.does === 'smoke') this.cloud(world, e);
      else if (!fresh && e.type !== 'death') continue; // the tab slept: no volley of old shots
      if (e.type === 'bite') this.bitten(world, e);
      // A gun looks where it shot last (sim/online.ts BattleMsg).
      const gun = e.type === 'fired' && world.battle?.buildings.list.find(b => Math.hypot(b.x - e.x1, b.y - e.y1) < TILE);
      if (gun && e.type === 'fired') gun.rot = Math.atan2(e.y2 - e.y1, e.x2 - e.x1);
      if (me && (e.type === 'zombieKill' || (e.type === 'kill' && !e.tool && !e.asZombie)) && e.killer === this.meId) this.counted(world, me, e.type);
      world.events.push(e);
    }
  }

  private cloud(world: World, e: Extract<WarEvent, { type: 'throw' }>): void {
    const live = world.arms.live.filter(t => t.ends > e.at);
    live.push({ id: world.arms.nextId++, item: e.item, by: e.by, x0: e.x0, y0: e.y0, x: e.x, y: e.y, at: e.at, land: e.land, ends: e.ends, next: Infinity });
    world.arms.live = live;
  }

  /** Your gun's own count goes up at once; its whole paper follows and puts right what a grenade did. */
  private counted(world: World, me: Soldier, type: 'kill' | 'zombieKill'): void {
    const kills = gunRecord(world.armory, me.guns[me.active].serial)?.kills, of = type === 'kill' ? 'player' : 'walker';
    if (kills) kills[of] = (kills[of] ?? 0) + 1;
    this.askRecord();
  }

  /** Whoever stands nearest did the biting: they play it (the server does not say which of the dead it was). */
  private bitten(world: World, e: Extract<WarEvent, { type: 'bite' }>): void {
    const s = world.soldiers.get(e.target);
    let best: Zombie | null = null, bd = TILE * 2.5;
    if (s) for (const z of this.zombies.values()) { const d = Math.hypot(z.x - s.x, z.y - s.y); if (d < bd) { bd = d; best = z; } }
    if (best) best.biteAt = world.time;
  }

  /** Others and Walkers drawn INTERP_DELAY_S behind the newest snapshot. */
  private interpolate(world: World): void {
    if (!this.frames.length) { world.zombies.length = 0; return; }
    const t = world.time - INTERP_DELAY_S;
    let a = this.frames[0], b = this.frames[0];
    for (let i = this.frames.length - 1; i >= 0; i--) {
      if (this.frames[i].t <= t) { a = this.frames[i]; b = this.frames[Math.min(i + 1, this.frames.length - 1)]; break; }
    }
    const k = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 1;
    const lerp = (x: number, y: number) => x + (y - x) * k;
    const lerpAngle = (x: number, y: number) => x + Math.atan2(Math.sin(y - x), Math.cos(y - x)) * k;

    // Soldiers: present in the later frame = drawn; everyone else is hidden (alive = false), never removed,
    // so the 3D figure pool hides them instead of leaving a ghost.
    for (const s of world.soldiers.values()) if (s.id !== this.meId && !b.s.has(s.id)) s.alive = false;
    for (const [id, vb] of b.s) {
      const va = a.s.get(id) ?? vb;
      const s = world.soldiers.get(id) ?? this.addOther(world, id);
      const x = lerp(va[1], vb[1]), y = lerp(va[2], vb[2]);
      s.input.mx = x - s.x; s.input.my = y - s.y; // walking animation
      s.x = x; s.y = y; s.aim = lerpAngle(va[3], vb[3]); s.hp = vb[4]; s.active = vb[5]; s.stance = vb[6] ?? 'stand'; s.alive = true;
      s.inSafe = safeGround(world, x, y);
      const doing = vb[7] ?? 0;
      s.risen = doing >= 2 ? risenState(Infinity, doing - 2, 0) : null;
      applyOther(s, vb[8]);
      if (doing !== 1) s.reloadUntil = 0;
      else if (s.reloadUntil <= world.time) s.reloadUntil = world.time + handStats(world, s).reloadS;
    }

    const seenZ = new Set<number>();
    world.zombies.length = 0;
    for (const [id, vb] of b.z) {
      const va = a.z.get(id) ?? vb;
      let z = this.zombies.get(id);
      if (!z) {
        z = { id, x: vb[1], y: vb[2], hp: vb[3], maxHp: vb[4], heat: vb[5], targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, ...(vb[6] ? { kind: vb[6] } : {}) };
        this.zombies.set(id, z);
      }
      z.x = lerp(va[1], vb[1]); z.y = lerp(va[2], vb[2]); z.hp = vb[3]; z.maxHp = vb[4]; z.heat = vb[5]; z.targetId = vb[7] ? 'someone' : null;
      if (vb[8] !== undefined) { z.aim = lerpAngle(va[8] ?? vb[8], vb[8]); z.side = 'robots'; }
      world.zombies.push(z);
      seenZ.add(id);
    }
    for (const id of this.zombies.keys()) if (!seenZ.has(id)) this.zombies.delete(id);
  }

  private addOther(world: World, id: string): Soldier {
    const s = addSoldier(world, id, this.roster[id] ?? '', false);
    // The start kit this browser just numbered could carry the serial of a real gun on the server.
    s.guns.forEach((g, k) => { world.armory.guns.delete(g.serial); g.serial = `${id}/${k}`; });
    s.alive = false;
    return s;
  }
}

const risenState = (until: number, swings: number, kills: number): NonNullable<Soldier['risen']> => ({ until, swings, kills, kind: 'walker', by: '', byKind: 'walker', bites: 0, damage: 0, biteAt: 0 });
