/**
 * net.ts — online play against a front server (game-server/), behind a config.
 *
 * Offline with stand-in bots stays the default: with no server URL set, game.ts runs the sim locally
 * exactly as before and this file is never loaded past `frontServerUrl()`. Online:
 *  - Your soldier is predicted: each input is applied locally at once (`moveSoldier`, the same code the
 *    server runs) and kept until the server acks it; every snapshot resets you to the server's word
 *    and replays the inputs it has not applied yet.
 *  - Everyone else is interpolated about 100 ms behind the newest snapshot, so they move smoothly
 *    between the 20 Hz snapshots.
 *  - The server only sends what your soldier can see; soldiers it stops sending are hidden.
 * The Colyseus SDK is loaded with a dynamic import, so the offline game does not download it.
 */
import type { FrontRoomConnection } from './colyseus-sdk';
import { drainLedger } from '../sim/ledger';
import { applyOpeningState } from '../sim/houses';
import {
  applyMeDelta, FRONT_ROOM, PROTOCOL_VERSION, SIM_HZ, SNAPSHOT_HZ,
  type ChatLineMsg, type InputMsg, type InviteMsg, type MeView, type PartyView, type RosterMsg, type SnapshotMsg, type SoldierView, type SysMsg,
  type WelcomeMsg, type ZombieView, type BagStateMsg, type BeatMsg,
} from '../sim/protocol';
import { applyBagState, type Blip } from '../sim/bag';
import { addSoldier, moveSoldier, type Soldier, type SoldierInput, type WarEvent, type World, type Zombie } from '../sim/world';

/**
 * The front server for this build. Empty = offline with bots (the default until servers run).
 * A tester can point one browser at a server with localStorage `xw.server` = `ws://localhost:2567`.
 */
export const WARFARE_SERVER_URL = '';

export function frontServerUrl(): string | null {
  let url = WARFARE_SERVER_URL;
  try { url = localStorage.getItem('xw.server') || url; } catch { /* storage blocked */ }
  return /^wss?:\/\/[^\s]+$/.test(url) ? url : null;
}

/** How far behind the newest snapshot others are drawn (two snapshot gaps, rides out one lost packet). */
const INTERP_DELAY_S = 2 / SNAPSHOT_HZ;
const STEP = 1 / SIM_HZ;
/** Snapshots kept for interpolation. */
const SNAP_KEEP = 30;

interface Frame { t: number; s: Map<string, SoldierView>; z: Map<number, ZombieView> }

export type NetStatus = 'connecting' | 'online' | 'offline';

export class FrontNet {
  status: NetStatus = 'connecting';
  private room: FrontRoomConnection | null = null;
  private serverId: string | null = null;
  private seq = 0;
  private pending: InputMsg[] = [];
  private inbox: SnapshotMsg[] = [];
  /** The server's latest view of your bag (applied on the next step), and the last heartbeat pulse. */
  private bagIn: BagStateMsg | null = null;
  beat: Blip[] = [];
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
  social: { chat(m: ChatLineMsg): void; sys(m: SysMsg): void; invite(m: InviteMsg): void } | null = null;

  /** Door and window states from the welcome, folded into the map on the next step. */
  private doors: [number, number][] | null = null;

  /** `meId` is the local id game.ts uses for you; the server's id for you is mapped onto it. */
  constructor(private readonly url: string, private readonly name: string, private readonly meId: string) {
    void this.connect();
  }

  private async connect(): Promise<void> {
    try {
      const { Client } = await import('./colyseus-sdk');
      const room = await new Client(this.url).joinOrCreate(FRONT_ROOM, { name: this.name });
      this.room = room;
      room.onMessage<WelcomeMsg>('welcome', m => {
        if (m.v !== PROTOCOL_VERSION) console.warn(`[warfare] server protocol ${m.v}, client ${PROTOCOL_VERSION}`);
        this.serverId = m.id;
        this.meView = null;
        this.offset = m.time - performance.now() / 1000;
        this.status = 'online';
        this.doors = m.doors ?? null;
      });
      room.onMessage<RosterMsg>('roster', m => { this.roster = m; });
      room.onMessage<SnapshotMsg>('snap', m => { this.inbox.push(m); });
      room.onMessage<ChatLineMsg>('chat', m => this.social?.chat(m));
      room.onMessage<SysMsg>('sys', m => this.social?.sys(m));
      room.onMessage<InviteMsg>('invite', m => this.social?.invite(m));
      room.onMessage<BagStateMsg>('bag', m => { this.bagIn = m; });
      room.onMessage<BeatMsg>('beat', m => { this.beat = m.b.map(([x, y, d]) => ({ x, y, dead: d === 1 })); });
      room.onLeave(() => { this.status = 'offline'; this.room = null; });
    } catch (err) {
      console.warn('[warfare] could not reach the front server', err);
      this.status = 'offline';
    }
  }

  /** Send a chat, party or report message (the server checks all of it). */
  send(type: 'chat' | 'party' | 'report' | 'bag', msg: object): void {
    this.room?.send(type, msg);
  }

  get myServerId(): string | null { return this.serverId; }

  /** Server time in seconds, or local time before the first snapshot. */
  now(): number { return performance.now() / 1000 + (this.offset ?? 0); }

  /** Everyone else on this front, from the roster (seen or not). */
  rosterList(): { id: string; name: string }[] {
    return Object.entries(this.roster).filter(([id]) => id !== this.serverId).map(([id, name]) => ({ id, name }));
  }

  close(): void {
    void this.room?.leave();
    this.room = null;
  }

  /** Replaces setInput + step for one fixed step when online. */
  step(world: World, input: SoldierInput): void {
    const me = world.soldiers.get(this.meId);
    for (const snap of this.inbox.splice(0)) this.applySnapshot(world, snap);
    if (this.bagIn && me && this.serverId) { applyBagState(world, me, this.bagIn); this.bagIn = null; }
    if (this.offset !== null) world.time = performance.now() / 1000 + this.offset;
    if (!me) return;

    if (this.room && this.serverId) {
      const msg: InputMsg = { seq: ++this.seq, mx: input.mx, my: input.my, aim: input.aim, fire: input.fire, reload: input.reload, swap: input.swap, stance: input.stance ?? null, use: !!input.use, barricade: !!input.barricade, toss: input.toss ?? 0, strike: !!input.strike };
      this.room.send('input', msg);
      this.pending.push(msg);
      if (this.pending.length > SIM_HZ * 2) this.pending.shift();
    }
    if (this.doors) {
      for (const [i, st] of this.doors) { const o = world.map.openings?.get(i); if (o) applyOpeningState(o, st); }
      for (const [i] of this.doors) world.events.push({ type: 'opening', i, s: 0, why: 'damage' });
      this.doors = null;
    }
    // Predict your own movement now; guns, hits and kills wait for the server.
    me.input = input;
    if (me.alive) moveSoldier(world, me, STEP);
    this.interpolate(world);
    drainLedger(world.ledger); // the server keeps the real ledger
  }

  private applySnapshot(world: World, m: SnapshotMsg): void {
    // Clock: nudge toward the newest server time (never jump back by more than a little).
    const est = m.t - performance.now() / 1000;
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
      // Replay what the server has not applied yet.
      this.pending = this.pending.filter(p => p.seq > m.ack);
      if (me.alive) {
        for (const p of this.pending) {
          me.input = { mx: p.mx, my: p.my, aim: p.aim, fire: p.fire, reload: false, swap: null };
          moveSoldier(world, me, STEP);
        }
      }
    }

    this.partyView = m.party ?? null;
    this.frames.push({ t: m.t, s: new Map(m.s.map(v => [v[0], v])), z: new Map(m.z.map(v => [v[0], v])) });
    if (this.frames.length > SNAP_KEEP) this.frames.shift();
    for (const e of m.e) {
      // Doors and windows: the server's word is the map's state (sim/houses.ts).
      if (e.type === 'opening') { const o = world.map.openings?.get(e.i); if (o) applyOpeningState(o, e.s); }
      world.events.push(this.localIds(e));
    }
  }

  /** Your server id becomes game.ts's local id in events, so the HUD code needs no change. */
  private localIds(e: WarEvent): WarEvent {
    const id = (x: string) => (x === this.serverId ? this.meId : x);
    switch (e.type) {
      case 'shot': return { ...e, by: id(e.by) };
      case 'kill': return { ...e, killer: id(e.killer), victim: id(e.victim) };
      case 'zombieKill': return { ...e, killer: id(e.killer) };
      case 'death': return { ...e, victim: id(e.victim), by: id(e.by) };
      case 'bite': return { ...e, target: id(e.target) };
      case 'throw': case 'swing': return { ...e, by: id(e.by) };
      default: return e;
    }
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
      s.name = this.roster[id] ?? s.name;
    }

    const seenZ = new Set<number>();
    world.zombies.length = 0;
    for (const [id, vb] of b.z) {
      const va = a.z.get(id) ?? vb;
      let z = this.zombies.get(id);
      if (!z) {
        z = { id, x: vb[1], y: vb[2], hp: vb[3], maxHp: vb[4], heat: vb[5], targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 };
        this.zombies.set(id, z);
      }
      z.x = lerp(va[1], vb[1]); z.y = lerp(va[2], vb[2]); z.hp = vb[3]; z.maxHp = vb[4]; z.heat = vb[5];
      world.zombies.push(z);
      seenZ.add(id);
    }
    for (const id of this.zombies.keys()) if (!seenZ.has(id)) this.zombies.delete(id);
  }

  private addOther(world: World, id: string): Soldier {
    const s = addSoldier(world, id, this.roster[id] ?? '', false);
    s.alive = false;
    return s;
  }
}
