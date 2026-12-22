/**
 * game.ts — the Warfare client: input → sim → canvas, sixty times a second.
 *
 * Runs outside Angular. The world is a Three.js scene (scene3d.ts) on one canvas; the sight mask, name
 * tags and thumb sticks are 2D on a second canvas laid over it; the HUD orbs and notice are DOM (hud-dom.ts).
 * Layout follows the studio's phone rule: the HUD lives in the corners and the top strip, never
 * over the middle half of the world; on phones the two thumb sticks sit in the bottom corners.
 */
import {
  activeOutpost, AWARENESS, HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOST_WARN_S, OUTPOSTS, SOLDIER_HP, TILE, WEAPONS, type WeaponDef, type WeaponId,
} from '../sim/rules';
import type { Stance } from '../sim/rules';
import { statsOf, type SoldierStats } from '../sim/ledger';
import { WarHud, type ChipTone } from './hud-dom';
import { activeGunSummary, addSoldier, canSee, headOf, createWorld, drainEvents, setInput, step, visionFan, type Soldier, type SoldierInput, type World } from '../sim/world';
import { FrontNet, frontServerUrl } from './net';
import { WarScene } from './scene3d';
import { clockAt, infect, rise, RISEN, risenPrey } from '../sim/zombies';
import { BARRICADE_S, MAX_PLANKS } from '../sim/houses';
import { canBoard, nearestOpening } from '../sim/openings';
import { wearLevel } from './grime';
import { ELITE_TIER, GUN_TIERS, gunRecord, type HandOver, type KillType } from '../sim/guns';
import { addTodayKill, readToday, type TodayKills } from './today';
import { ChatPanel } from './chat-ui';
import { BagPanel, type BagPile, type BagView, cellsOf, RARITY_COLOR } from './bag-ui';
import { applyBagOp, type BagOp, type Blip, handStats, heartbeat, reserveAmmo } from '../sim/bag';
import { BAG_COLS, bagRows } from '../sim/inventory';
import { HEARTBEAT_PULSE_S, HEARTBEAT_RANGE, itemDef, type Mount } from '../sim/items';
import { LOOT_REACH, materialise, nearestCrate, nearestPile, sizer, spill, takeFromPile } from '../sim/loot';
import { addToBag } from '../sim/inventory';
import { WarSound } from './sound';
import { LocalSocial, NetSocial, type PartyInfo, type Social } from './social';

/** Same seed for everyone, so every client and the server build the same Ashfall. */
export const ASHFALL_SEED = 20261218;
const STEP = 1 / 60;
const RARITY_RANK = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 } as const;
const ME = 'me';
/** The HUD warns this long before night falls. */
const NIGHT_WARN_S = 120;
/** How long a kill line stays under the notice chip. */
const KILL_LINE_S = 2;

export interface GameHost {
  t: (key: string, vars?: Record<string, string | number>) => string;
  touch: boolean;
  onMenu: () => void;
  /** Where the DOM HUD plates go (hud-dom.ts). */
  hud: HTMLElement;
  /** Where the chat window and invite chip go (chat-ui.ts). */
  chat: HTMLElement;
  /** Where the Bag screen and its phone button go (bag-ui.ts). */
  bag: HTMLElement;
}

/** One gun's war record, printed on the Locker's war paper (sim/guns.ts GunRecord, read-only). */
export interface GunPaper {
  serial: string;
  name: string | null;
  tierId: string;
  kp: number;
  nextKp: number | null;
  kills: { type: KillType; n: number }[];
  victims: { name: string; n: number }[];
  owners: { name: string; how: HandOver; from: string | null; kills: number; you: boolean }[];
  /** Owners left out of the middle of a long lineage. */
  hidden: number;
  totalOwners: number;
  longestM: number;
  mostWanted: boolean;
}

/** What the Locker shows: your loadout and your ledger totals (read when it opens, refreshed while open). */
export interface LockerView {
  name: string;
  active: 0 | 1;
  guns: { id: WeaponId; ammo: number; def: WeaponDef; shots: number; hits: number; kills: number; zombieKills: number; paper: GunPaper | null }[];
  /** UI wear 0–5 (client/grime.ts): the Locker's iron rusts with the HUD. */
  wear: number;
  stats: SoldierStats;
  victims: { name: string; n: number }[];
  nemesis: { name: string; n: number } | null;
  /** Everyone else on this front, for the Locker's Front tab (invite, mute, report). */
  front: { id: string; name: string; inParty: boolean; muted: boolean }[];
  party: PartyInfo | null;
}

/** Map pixels to metres (one 32 px tile is about 2 m). */
export const metres = (px: number) => Math.round(px / 16);

interface Stick { id: number; ox: number; oy: number; x: number; y: number }

export class WarfareGame {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly world: World;
  private readonly me: Soldier;
  private readonly view: WarScene;
  /** Set when a front server URL is configured (net.ts); null = offline with bots, the default. */
  private readonly net: FrontNet | null;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private running = false;

  // view
  private w = 0;
  private h = 0;
  private dpr = 1;
  private camX = 0;
  private camY = 0;

  // input
  private readonly keys = new Set<string>();
  private mouseX = 0;
  private mouseY = 0;
  private mouseDown = false;
  private pressedReload = false;
  private pressedSwap: 0 | 1 | null = null;
  /** Hit-direction arcs: world bearing toward the shooter, seconds shown, vague for a silenced gun. */
  private hitArcs: { a: number; age: number; wide: boolean }[] = [];
  private lastFrameDt = 0;
  /** Stance the player asked for (C crouch, Z prone, or the phone's Stance button); null = keep. */
  private pressedStance: Stance | null = null;
  /** Phone "Use" button: a tap opens or shuts a door, holding it boards up (sim/openings.ts). */
  private pressedUse = false;
  private holdBarricade = false;
  private moveStick: Stick | null = null;
  private aimStick: Stick | null = null;
  private lastAim = 0;

  // effects and HUD state
  /** A kill by you or your party: one line under the notice chip for KILL_LINE_S. */
  private killLine: { text: string; age: number } | null = null;
  /** The heartbeat sensor's last pulse (sim/bag.ts heartbeat): what it showed and when. */
  private beat: { blips: Blip[]; at: number } = { blips: [], at: -99 };
  /** The Bag screen (bag-ui.ts). */
  readonly bag: BagPanel;
  /** When this life began (world seconds): the UI wears with time alive and is clean again after a death. */
  private lifeStart = 0;
  private living = false;
  /** Playtest override for the wear level (`__warfare.setWear`). */
  private wearForce: number | null = null;
  private mapOpen = false;
  private facing = new Map<number, number>();
  private today: TodayKills = readToday();
  private readonly cleanups: (() => void)[] = [];
  private readonly mask = document.createElement('canvas');
  private readonly dom: WarHud;
  /** Chat and parties (social.ts), offline against bots or through the front server. */
  readonly social: Social;
  private readonly chat: ChatPanel;
  /** Everything you hear (sound.ts); the Locker sets its volume. */
  readonly sound: WarSound;
  /** Name plates drawn this frame (screen px), so the next one never lands on top of them. */
  private tagBoxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  /** Name tags drawn this frame (screen px): in a safe zone a click on one invites that soldier. */
  private tagHits: { id: string; x0: number; y0: number; x1: number; y1: number }[] = [];

  constructor(glCanvas: HTMLCanvasElement, private readonly canvas: HTMLCanvasElement, private readonly host: GameHost) {
    this.ctx = canvas.getContext('2d')!;
    const server = frontServerUrl();
    this.world = createWorld(ASHFALL_SEED, server ? 0 : undefined, Date.now() / 1000);
    this.me = addSoldier(this.world, ME, guestName(), false);
    this.net = server ? new FrontNet(server, this.me.name, ME) : null;
    this.view = new WarScene(glCanvas, this.world, ME);
    this.dom = new WarHud(host.hud);
    this.sound = new WarSound(this.world, this.me, this.view.screenToWorldDir(1, 0));
    this.social = this.net ? new NetSocial(this.net, host.t, ME) : new LocalSocial(this.world, host.t, ME);
    this.chat = new ChatPanel(host.chat, this.social, host.t, host.touch, typing => { if (typing) { this.keys.clear(); this.mouseDown = false; } });
    this.bag = new BagPanel(host.bag, {
      view: () => this.bagView(),
      rev: () => this.bagRev(),
      armour: () => ({ n: this.me.armour, max: this.me.maxArmour ?? 0 }),
      op: (o: BagOp) => this.bagOp(o),
    }, host.t, host.touch);
  }

  start(): void {
    this.running = true;
    this.resize();
    // Until the mouse moves, the crosshair (and the ammo beside it) rests just right of your soldier,
    // not clipped into the top-left corner.
    this.mouseX = this.w / 2 + 160; this.mouseY = this.h / 2;
    this.bindInput();
    this.camX = this.me.x;
    this.camY = this.me.y;
    this.last = performance.now();
    const frame = (now: number) => {
      if (!this.running) return;
      this.tick(Math.min(0.25, (now - this.last) / 1000));
      this.last = now;
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
    if (navigator.webdriver) this.exposeTestHooks();
  }

  stop(): void {
    this.running = false;
    this.net?.close();
    cancelAnimationFrame(this.raf);
    for (const c of this.cleanups) c();
    this.view.dispose();
    this.bag.dispose();
    this.sound.dispose();
    delete (window as unknown as Record<string, unknown>)['__warfare'];
  }

  /** The Locker's snapshot of your loadout and ledger totals. */
  locker(): LockerView {
    const st = statsOf(this.world.ledger, ME);
    const nameOf = (id: string) => id === ME ? this.host.t('warfare.you')
      : id.startsWith('z:') || id === 'zombie' ? this.host.t('warfare.feed.dead') : this.world.soldiers.get(id)?.name ?? id;
    const top = (rec: Record<string, number>) => Object.entries(rec).sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ name: nameOf(id), n }));
    // Deaths to the dead are folded into one line, whichever zombie did it.
    const killers: Record<string, number> = {};
    for (const [id, n] of Object.entries(st.deathsByKiller)) {
      const k = id.startsWith('z:') ? 'zombie' : id;
      killers[k] = (killers[k] ?? 0) + n;
    }
    return {
      name: this.me.name,
      active: this.me.active,
      guns: this.me.guns.map(g => {
        const w = st.byWeapon[g.id] ?? { shots: 0, hits: 0, kills: 0, zombieKills: 0 };
        return { id: g.id, ammo: g.ammo, def: WEAPONS[g.id], ...w, paper: this.paper(g.serial, nameOf) };
      }),
      wear: this.wear(),
      stats: st,
      victims: top(st.killsByVictim).slice(0, 3),
      nemesis: top(killers)[0] ?? null,
      front: this.social.soldiers().map(s => ({ ...s, inParty: this.social.inParty(s.id), muted: this.social.isMuted(s.name) })),
      party: this.social.party(),
    };
  }

  /** The war record of one gun, from its record in the armory (every owner, kill and victim). */
  private paper(serial: string, nameOf: (id: string) => string): GunPaper | null {
    const g = gunRecord(this.world.armory, serial);
    if (!g) return null;
    const order: KillType[] = ['player', 'walker', 'runner', 'bloater', 'brute', 'legendaryZombie'];
    const all = g.owners.map(o => ({ name: o.id === ME ? this.host.t('warfare.you') : o.name, how: o.how, from: o.fromOwner ? nameOf(o.fromOwner) : null, kills: o.kills, you: o.id === ME }));
    // A long line keeps its first owner and the last four.
    const owners = all.length > 6 ? [all[0], ...all.slice(-4)] : all;
    return {
      serial: g.serial, name: g.name, tierId: GUN_TIERS[g.tier].id, kp: g.kp,
      nextKp: GUN_TIERS[g.tier + 1]?.kp ?? null,
      kills: order.filter(k => (g.kills[k] ?? 0) > 0 || k === 'player' || k === 'walker').map(type => ({ type, n: g.kills[type] ?? 0 })),
      victims: Object.entries(g.victims).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ name: nameOf(id), n })),
      owners, hidden: all.length - owners.length, totalOwners: all.length,
      longestM: metres(g.longestKill), mostWanted: g.tier >= ELITE_TIER,
    };
  }

  /** From the Locker's Front tab. */
  invite(id: string): void { this.social.invite(id); }
  mute(name: string, on: boolean): void { this.social.mute(name, on); }
  report(id: string): void { this.social.report(id); }
  leaveParty(): void { this.social.leaveParty(); }

  /** From the phone buttons. */
  press(what: 'reload' | 'swap' | 'stance' | 'use'): void {
    if (what === 'use') { this.pressedUse = true; return; }
    if (what === 'stance') { this.pressedStance = this.me.stance === 'stand' ? 'crouch' : this.me.stance === 'crouch' ? 'prone' : 'stand'; return; }
    if (what === 'reload') this.pressedReload = true;
    else this.pressedSwap = this.me.active === 0 ? 1 : 0;
  }

  /** Phone "Use" button held down: board up the nearest door or window. */
  holdUse(on: boolean): void { this.holdBarricade = on; }

  // ── Loop ─────────────────────────────────────────────────────────────────

  private tick(dt: number): void {
    this.lastFrameDt = dt;
    this.acc += dt;
    while (this.acc >= STEP) {
      if (this.net) this.net.step(this.world, this.readInput());
      else { setInput(this.world, ME, this.readInput()); step(this.world, STEP); }
      this.pressedReload = false;
      this.pressedSwap = null;
      this.pressedStance = null;
      this.pressedUse = false;
      this.acc -= STEP;
      this.consumeEvents();
    }
    this.ageEffects(dt);
    this.social.update(this.world.time);
    this.chat.update();
    this.bag.update();
    this.pulse();
    // Camera follows you, leaning a little toward where you aim.
    const lean = this.host.touch ? 0 : 48;
    const tx = this.me.x + Math.cos(this.me.aim) * lean;
    const ty = this.me.y + Math.sin(this.me.aim) * lean;
    const k = 1 - Math.exp(-dt * 10);
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    const seen = (x: number, y: number, head?: number) => !this.me.alive || canSee(this.world, this.me, x, y, head);
    this.view.render(this.world, this.camX, this.camY, dt, seen);
    this.drawHud();
  }

  private readInput(): SoldierInput {
    let mx = 0, my = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    let aim = this.lastAim;
    let fire = this.mouseDown;
    if (this.moveStick) {
      const v = stickVector(this.moveStick);
      mx = v.x; my = v.y;
    }
    // Keys and sticks are screen-relative (W walks up the screen); the sim wants world directions.
    const move = this.view.screenToWorldDir(mx, my);
    mx = move.x; my = move.y;
    if (this.aimStick) {
      const v = stickVector(this.aimStick);
      const d = this.view.screenToWorldDir(v.x, v.y);
      if (v.len > 0.2) aim = Math.atan2(d.y, d.x);
      fire = v.len > 0.35; // auto-fire while the aim stick is pushed
    } else if (!this.host.touch) {
      const p = this.view.groundPoint(this.mouseX, this.mouseY);
      if (p) aim = Math.atan2(p.y - this.me.y, p.x - this.me.x);
    } else if (mx || my) {
      aim = Math.atan2(my, mx); // no aim stick: face where you walk
    }
    this.lastAim = aim;
    return { mx, my, aim, fire, reload: this.pressedReload || this.keys.has('KeyR'), swap: this.pressedSwap, stance: this.pressedStance,
      use: this.pressedUse || this.keys.has('KeyE'), barricade: this.holdBarricade || this.keys.has('KeyF') };
  }

  private consumeEvents(): void {
    for (const e of drainEvents(this.world)) {
      this.social.onEvent(e);
      this.sound.event(e);
      if (e.type === 'death') this.view.addFallen(this.world, e.victim, e.by);
      if (e.type === 'shot') {
        if (this.onScreen(e.x2, e.y2) || this.onScreen(e.x1, e.y1)) this.view.addTracer(e.x1, e.y1, e.x2, e.y2);
      } else if (e.type === 'hit') {
        if (this.onScreen(e.x, e.y)) this.view.addHit(e.x, e.y, e.zombie);
        if (e.victim === ME && e.fromX !== undefined && e.fromY !== undefined) {
          // Offline the sim knows the exact source; a silenced gun still only shows a rough bearing.
          const fuzz = e.silenced ? (Math.random() * 2 - 1) * (Math.PI / 3) : 0;
          this.hitArcs.push({ a: Math.atan2(e.fromY - this.me.y, e.fromX - this.me.x) + fuzz, age: 0, wide: !!e.silenced });
          if (this.hitArcs.length > 6) this.hitArcs.shift();
        }
      } else if (e.type === 'zombieKill') {
        this.view.addBlood(e.x, e.y);
        this.view.addZombieFallen(this.world, e.x, e.y, e.killer);
        if (e.killer === ME) this.today = addTodayKill('zombies');
      } else if (e.type === 'kill') {
        const victim = this.world.soldiers.get(e.victim);
        if (victim) this.view.addBlood(victim.x, victim.y);
        const t = this.host.t;
        const name = (id: string, n: string) => id === ME ? t('warfare.you') : n;
        if (e.killer === ME || this.social.inParty(e.killer)) {
          this.killLine = { text: `${name(e.killer, e.killerName)} ${t('warfare.feed.killed')} ${name(e.victim, e.victimName)} · ${t(`warfare.gun.${e.weapon}`)}`, age: 0 };
        }
        if (e.killer === ME) this.today = addTodayKill('players');
      } else if (e.type === 'opening') {
        this.view.refreshOpening(e.i);
      } else if (e.type === 'blast') {
        if (this.onScreen(e.x, e.y)) this.view.addBlast(e.x, e.y);
      } else if (e.type === 'death' && e.by === 'zombie') {
        const victim = this.world.soldiers.get(e.victim);
        if (victim) this.view.addBlood(victim.x, victim.y);
      }
    }
    this.sound.update();
  }

  private ageEffects(dt: number): void {
    if (this.killLine && (this.killLine.age += dt) >= KILL_LINE_S) this.killLine = null;
  }

  // ── View ─────────────────────────────────────────────────────────────────

  private resize(): void {
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = this.canvas.clientWidth || window.innerWidth;
    this.h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.view.resize(this.w, this.h, this.dpr);
  }

  private onScreen(x: number, y: number): boolean {
    const p = this.view.toScreen(x, y);
    return p.x > -80 && p.y > -80 && p.x < this.w + 80 && p.y < this.h + 80;
  }

  private sees(x: number, y: number, head?: number): boolean {
    return !this.me.alive || canSee(this.world, this.me, x, y, head);
  }

  /**
   * Sight (owner, 2026-12-18): dark everywhere except the cone you face and a small circle round you (by day
   * only a light veil, 2026-12-19),
   * with walls casting the cone's shadows. Drawn as a mask over the 3D view.
   */
  private drawDarkness(): void {
    if (!this.me.alive) return;
    const m = this.mask;
    if (m.width !== this.canvas.width || m.height !== this.canvas.height) { m.width = this.canvas.width; m.height = this.canvas.height; }
    const g = m.getContext('2d')!;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, this.w, this.h);
    // Outside your sight: at night it is near black. By day the world stays lit and only a light ash veil
    // marks where your eyes are not (owner, 2026-12-19: "everything lit up, I just can't see the enemies").
    // What you can't see is still hidden by day: soldiers and the undead outside the cone are not drawn.
    const day = clockAt(this.world.time).daylight;
    g.fillStyle = `rgba(${Math.round(2 + 14 * day)},${Math.round(2 + 12 * day)},${Math.round(4 + 7 * day)},${0.97 - 0.75 * day})`;
    g.fillRect(0, 0, this.w, this.h);
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    // The cone: each ray pushed a little into what stopped it, so the wall face you look at is lit.
    const fan = visionFan(this.world, this.me);
    g.beginPath();
    const o = this.view.toScreen(this.me.x, this.me.y);
    g.moveTo(o.x, o.y);
    for (const p of fan) {
      const dx = p.x - this.me.x, dy = p.y - this.me.y, d = Math.hypot(dx, dy) || 1;
      const q = this.view.toScreen(p.x + (dx / d) * 22, p.y + (dy / d) * 22);
      g.lineTo(q.x, q.y);
    }
    g.closePath();
    g.fill();
    // The awareness circle (an ellipse on screen), and a soft lift above your head so you are never cut.
    g.beginPath();
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const q = this.view.toScreen(this.me.x + Math.cos(a) * AWARENESS, this.me.y + Math.sin(a) * AWARENESS);
      if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y);
    }
    g.fill();
    const head = this.view.toScreen(this.me.x, this.me.y, 1.4);
    g.beginPath(); g.ellipse(head.x, head.y + 10, 26, 44, 0, 0, Math.PI * 2); g.fill();
    // Inside a safe zone there is no cone: the whole zone is open to you (owner, 2026-12-18).
    if (this.me.inSafe) {
      const inHavenNow = Math.hypot(this.me.x - MAP_PX / 2, this.me.y - MAP_PX / 2) < HAVEN_RADIUS;
      const o = OUTPOSTS[activeOutpost(this.world.time).index];
      const cx = inHavenNow ? MAP_PX / 2 : o.x, cy = inHavenNow ? MAP_PX / 2 : o.y;
      const r = (inHavenNow ? HAVEN_RADIUS : OUTPOST_RADIUS) + TILE * 0.6;
      g.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const q = this.view.toScreen(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y);
      }
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    const hud = this.ctx;
    hud.save();
    hud.setTransform(1, 0, 0, 1, 0, 0);
    if (!this.host.touch) hud.filter = 'blur(5px)';
    hud.drawImage(m, 0, 0);
    hud.restore();
  }

  /** Names and health over the other soldiers, health over hurt Walkers. */
  private drawTags(): void {
    const g = this.ctx;
    for (const z of this.world.zombies) {
      if (z.hp >= z.maxHp || !this.onScreen(z.x, z.y) || !this.sees(z.x, z.y)) continue;
      const p = this.view.toScreen(z.x, z.y, 1.45);
      this.bar(p.x, p.y, 26, z.hp / z.maxHp, '#7c9a5a');
    }
    this.tagHits = [];
    this.tagBoxes = [];
    const party = this.social.party();
    const mates = new Set(party?.members.filter(m => !m.me).map(m => m.id));
    // In a safe zone a tag can be clicked to invite. Only the tag under the pointer says so (D2R shows a
    // name and nothing else); the chat hint already tells players how to invite.
    const canInvite = this.me.alive && this.me.inSafe && (party?.members.length ?? 1) < 4;
    for (const s of this.world.soldiers.values()) {
      if (s.id === ME || !s.alive || mates.has(s.id) || !this.onScreen(s.x, s.y) || !this.sees(s.x, s.y, headOf(s))) continue;
      const p = this.view.toScreen(s.x, s.y, 1.6);
      this.bar(p.x, p.y, 30, s.hp / SOLDIER_HP, '#b8322a');
      const box = this.tag(s.name, p.x, p.y - 5, '#e0c38a');
      if (canInvite) {
        this.tagHits.push({ id: s.id, x0: box.x0 - 6, y0: box.y0 - 14, x1: box.x1 + 6, y1: p.y + 10 });
        const hover = !this.host.touch && this.mouseX >= box.x0 - 6 && this.mouseX <= box.x1 + 6 && this.mouseY >= box.y0 - 14 && this.mouseY <= p.y + 10;
        if (hover) {
          g.font = '700 9px Cinzel, Georgia, "Times New Roman", serif';
          g.textAlign = 'center';
          g.fillStyle = '#000'; g.fillText(this.host.t('warfare.party.tagClick'), box.cx + 1, box.y0 - 3);
          g.fillStyle = 'rgba(240,214,160,0.95)'; g.fillText(this.host.t('warfare.party.tagClick'), box.cx, box.y0 - 4);
        }
      }
    }
    // Your party: a teal tag even out of sight (their position is shared with you, nothing else).
    for (const m of party?.members ?? []) {
      if (m.me || !m.alive) continue;
      const s = this.world.soldiers.get(m.id);
      const live = s && s.alive && this.sees(s.x, s.y, headOf(s));
      const x = live ? s.x : m.x, y = live ? s.y : m.y;
      if (!this.onScreen(x, y)) continue;
      const p = this.view.toScreen(x, y, 1.6);
      if (live) this.bar(p.x, p.y, 30, s.hp / SOLDIER_HP, '#3fb8a8');
      else { g.fillStyle = '#5fd4c4'; g.beginPath(); g.arc(p.x, p.y + 30, 4, 0, Math.PI * 2); g.fill(); }
      this.tag(`◆ ${m.name}`, p.x, p.y - 5, '#5fd4c4');
    }
    if (this.me.alive && this.world.time < this.me.shieldUntil) {
      const p = this.view.toScreen(this.me.x, this.me.y, 0.7);
      g.strokeStyle = 'rgba(217,164,65,0.8)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(p.x, p.y, 26, 34, 0, 0, Math.PI * 2); g.stroke();
    }
  }

  /**
   * A name over a soldier, D2R-style: carved caps on a small dark plate. Tags never overlap: one that would
   * land on a tag already drawn this frame steps up above it. Returns where it went.
   */
  private tag(name: string, x: number, y: number, color: string): { x0: number; y0: number; x1: number; y1: number; cx: number } {
    const g = this.ctx;
    g.font = '700 11px Cinzel, Georgia, "Times New Roman", serif';
    g.textAlign = 'center';
    const w = Math.ceil(g.measureText(name).width) + 10, h = 15;
    let box = { x0: x - w / 2, y0: y - 11, x1: x + w / 2, y1: y - 11 + h, cx: x };
    for (let tries = 0; tries < 6; tries++) {
      const hit = this.tagBoxes.find(b => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0);
      if (!hit) break;
      const dy = box.y1 - hit.y0 + 2;
      box = { ...box, y0: box.y0 - dy, y1: box.y1 - dy };
    }
    this.tagBoxes.push(box);
    g.fillStyle = 'rgba(8,6,5,0.62)';
    g.fillRect(Math.round(box.x0), Math.round(box.y0), w, h);
    g.strokeStyle = 'rgba(120,96,66,0.45)'; g.lineWidth = 1;
    g.strokeRect(Math.round(box.x0) + 0.5, Math.round(box.y0) + 0.5, w - 1, h - 1);
    const ty = box.y0 + 11;
    g.fillStyle = '#000';
    g.fillText(name, x + 1, ty + 1);
    g.fillStyle = color;
    g.fillText(name, x, ty);
    return box;
  }

  private bar(x: number, y: number, w: number, frac: number, color: string): void {
    const g = this.ctx;
    g.fillStyle = '#0a0808';
    g.fillRect(Math.round(x - w / 2) - 1, Math.round(y) - 1, w + 2, 5);
    g.fillStyle = color;
    g.fillRect(Math.round(x - w / 2), Math.round(y), Math.round(w * Math.max(0, frac)), 3);
  }

  // ── HUD (CSS pixels) ─────────────────────────────────────────────────────

  private drawHud(): void {
    const g = this.ctx;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    // The dark closes in at the edges.
    const v = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.3, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, `rgba(0,0,0,${0.75 - 0.5 * clockAt(this.world.time).daylight})`);
    g.fillStyle = v;
    g.fillRect(0, 0, this.w, this.h);
    this.drawDarkness();
    if (this.me.risen) this.drawRot();
    this.drawTags();
    const me = this.me;
    const now = this.world.time;
    const kl = this.killLine;
    const living = me.alive && !me.risen;
    if (living && !this.living) this.lifeStart = now;
    this.living = living;
    const inf = living && me.infection ? me.infection : null;
    this.dom.update({
      chip: me.alive && !inf ? this.notice() : null,
      killLine: kl ? { text: kl.text, alpha: Math.min(1, (KILL_LINE_S - kl.age) / 0.4) } : null,
      hp: me.hp,
      hpMax: me.risen ? RISEN.hp : SOLDIER_HP,
      risen: !!me.risen,
      infected: inf ? { title: this.host.t('warfare.infected.title', { time: clock(Math.max(0, inf.until - now)) }), sub: this.host.t('warfare.infected.sub') } : null,
      wear: this.wear(),
      armour: me.armour,
      armourMax: me.maxArmour,
      map: this.hasMap() && this.mapOpen,
      mates: this.social.party()?.members.filter(m => !m.me && m.alive) ?? [],
    }, this.world, me, me.alive);

    this.drawHitArcs();
    this.drawLoot();
    if (me.alive && !me.risen && !this.drawLootHint()) this.drawDoorHint();
    this.drawHeartbeat();
    if (me.alive && me.risen) this.drawScent();

    // Phone sticks.
    if (this.host.touch) {
      this.drawStick(this.moveStick, 90, this.h - 90);
      this.drawStick(this.aimStick, this.w - 90, this.h - 90);
    }
    this.drawAmmo(me.alive && !me.risen); // a zombie has no gun

    if (!me.alive) {
      const t = this.host.t;
      g.fillStyle = 'rgba(10,10,10,0.55)';
      g.fillRect(0, 0, this.w, this.h);
      text(g, me.killedBy ? t('warfare.dead.by', { name: me.killedBy }) : t('warfare.dead.zombie'), this.w / 2, this.h / 2 - 8, 22, '#ffffff', 'center');
      text(g, t('warfare.dead.respawn', { s: Math.max(1, Math.ceil(me.respawnAt - now)) }), this.w / 2, this.h / 2 + 20, 14, '#c9c3b8', 'center');
    }
  }

  /**
   * Beside a door or window: what the keys do there, and the hammering progress while boarding up.
   * One plain line ("for dummies"): the key and the action, with the planks you have left.
   */
  private drawDoorHint(): void {
    const me = this.me;
    const o = nearestOpening(this.world, me.x, me.y);
    if (!o) return;
    const t = this.host.t, touch = this.host.touch;
    const parts: string[] = [];
    if (o.kind === 'door' && !o.broken && o.planks === 0) parts.push(t(touch ? 'warfare.house.tapDoor' : 'warfare.house.door', { what: t(o.open ? 'warfare.house.close' : 'warfare.house.open') }));
    if (canBoard(o)) parts.push(t(touch ? 'warfare.house.holdBoard' : 'warfare.house.board', { n: me.planks }));
    else if (o.planks >= MAX_PLANKS) parts.push(t('warfare.house.boarded'));
    if (!parts.length) return;
    const g = this.ctx, y = this.h - (touch ? 150 : 64);
    text(g, parts.join('  ·  '), this.w / 2, y, 14, me.planks || !canBoard(o) ? '#e8dcc4' : '#c98a6a', 'center');
    if (me.boarding > 0) {
      const w = 120, k = Math.min(1, me.boarding / BARRICADE_S);
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(this.w / 2 - w / 2, y + 10, w, 6);
      g.fillStyle = '#d8a25a'; g.fillRect(this.w / 2 - w / 2, y + 10, w * k, 6);
    }
  }

  // ── Items: the Bag screen, loot on the ground, the heartbeat sensor ──────

  /** The heartbeat sensor on the gun in hand is the map (owner, 2026-12-18: it replaces the compass). */
  private hasMap(): boolean {
    return this.me.alive && !this.me.risen && handStats(this.world, this.me).heartbeat;
  }

  private bagRev(): string {
    const me = this.me;
    // Only the piles within reach count: the world's loot changes all the time out in the war zone
    // (drops, despawns, crates), and redrawing the Bag for that made it flicker under the mouse.
    const piles = this.nearPiles().map(p => `${p.id}=${p.items.map(i => `${i.id}x${i.qty}`).join('+')}`).join(',');
    return `${me.invRev ?? 0}:${piles}:${me.alive}:${me.guns[0].serial}:${me.guns[1].serial}:${me.maxArmour ?? 0}:${me.using?.id ?? ''}:${me.scrap ?? 0}`;
  }

  private nearPiles() {
    return this.world.loot.piles.filter(p => Math.hypot(p.x - this.me.x, p.y - this.me.y) <= LOOT_REACH);
  }

  bagView(): BagView {
    const me = this.me, w = this.world, size = sizer(w);
    const extra = (inst: { serial?: string; ammo?: number }) => {
      if (!inst.serial) return {};
      const rec = w.armory.guns.get(inst.serial);
      const atts: Partial<Record<Mount, string>> = {};
      for (const a of rec?.attachments ?? []) { const m = itemDef(a.id)?.attachment?.mount; if (m) atts[m] = a.id; }
      const held = me.guns.find(g => g.serial === inst.serial);
      return { serial: inst.serial, ammo: held ? held.ammo : inst.ammo, atts };
    };
    const { items, equip } = cellsOf(me.inv, uid => size(me.inv.items.get(uid)!), uid => extra(me.inv.items.get(uid)!));
    const ground: BagPile[] = this.nearPiles().map(p => ({
      pile: p.id, of: p.of ? (w.soldiers.get(p.of)?.name ?? p.of) : undefined,
      items: p.items.map(i => { const [cw, ch] = size(i); return { uid: i.uid, id: i.id, qty: i.qty, x: 0, y: 0, w: cw, h: ch, rot: false, ...extra(i) }; }),
    }));
    return { cols: BAG_COLS, rows: bagRows(me.inv), items, equip, ground, scrap: me.scrap ?? 0, armour: me.armour, armourMax: me.maxArmour, using: me.using?.id ?? null, alive: me.alive, hand: me.active };
  }

  /** A Bag screen action: the sim decides (offline here; through the front server when online). */
  bagOp(op: BagOp): boolean {
    if (this.net) { this.net.send('bag', op); return true; }
    return applyBagOp(this.world, this.me, op);
  }

  /** Every pulse of the heartbeat sensor: who is near (offline the sim answers; online the server sends it). */
  private pulse(): void {
    const now = this.world.time;
    if (now - this.beat.at < HEARTBEAT_PULSE_S) return;
    this.beat = { blips: this.net ? this.net.beat.splice(0) : heartbeat(this.world, this.me), at: now };
  }

  /**
   * The sensor's screen, Modern Warfare 3 style: a small round scope at the bottom centre, you in the
   * middle, aim up; each pulse lights the blips, which fade until the next one. Only while the gun in
   * hand carries a sensor.
   */
  /**
   * Playing a zombie: you smell the living (Left 4 Dead's infected see survivors through walls). A red
   * claw-mark arrow round you points at the nearest living soldier outside the safe zones, brighter the
   * closer they are, and whoever your next swipe would leap at gets a red ring at their feet.
   */
  private drawScent(): void {
    const g = this.ctx, me = this.me;
    let near: Soldier | null = null, best = Infinity;
    for (const o of this.world.soldiers.values()) {
      if (o === me || !o.alive || o.risen || o.inSafe) continue;
      const d = Math.hypot(o.x - me.x, o.y - me.y);
      if (d < best) { best = d; near = o; }
    }
    const pulse = 0.5 + 0.5 * Math.sin(this.world.time * 6);
    g.save();
    // You smell the living through the dark and walls nearby: a faint red ring at each one's feet.
    for (const o of this.world.soldiers.values()) {
      if (o === me || !o.alive || o.risen || o.inSafe || Math.hypot(o.x - me.x, o.y - me.y) > SCENT_RANGE) continue;
      const p = this.view.toScreen(o.x, o.y);
      g.fillStyle = `rgba(220,30,20,${0.32 + 0.18 * pulse})`;
      g.beginPath(); g.ellipse(p.x, p.y, 18, 9, 0, 0, Math.PI * 2); g.fill();
    }
    const prey = risenPrey(this.world, me);
    if (prey) {
      const p = this.view.toScreen(prey.x, prey.y);
      g.strokeStyle = `rgba(230,40,30,${0.55 + 0.45 * pulse})`; g.lineWidth = 3;
      g.beginPath(); g.ellipse(p.x, p.y, 22, 11, 0, 0, Math.PI * 2); g.stroke();
    }
    if (near && best > RISEN.reach + RISEN.lunge) {
      const o = this.view.toScreen(me.x, me.y);
      const q = this.view.toScreen(near.x, near.y);
      const a = Math.atan2(q.y - o.y, q.x - o.x);
      const close = Math.max(0, 1 - best / (TILE * 40));
      const r = 58, x = o.x + Math.cos(a) * r, y = o.y + Math.sin(a) * r;
      g.translate(x, y); g.rotate(a);
      g.fillStyle = `rgba(220,40,30,${0.35 + 0.4 * close + 0.25 * pulse})`;
      g.strokeStyle = 'rgba(20,0,0,0.8)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(14, 0); g.lineTo(-8, -10); g.lineTo(-3, 0); g.lineTo(-8, 10); g.closePath();
      g.fill(); g.stroke();
    }
    g.restore();
  }

  private drawHeartbeat(): void {
    if (!this.hasMap()) return;
    const g = this.ctx, r = 46;
    const cx = this.w / 2, cy = this.h - (this.host.touch ? 70 : 62);
    const k = Math.max(0, 1 - (this.world.time - this.beat.at) / HEARTBEAT_PULSE_S);
    g.save();
    g.fillStyle = 'rgba(6,14,8,0.72)'; g.strokeStyle = 'rgba(120,200,120,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = `rgba(120,220,120,${0.25 + 0.5 * k})`; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, r * (1 - k), 0, Math.PI * 2); g.stroke();
    // Rotate so your aim points up the scope.
    const a = -this.me.aim - Math.PI / 2;
    for (const b of this.beat.blips) {
      const dx = b.x - this.me.x, dy = b.y - this.me.y;
      const d = Math.min(1, Math.hypot(dx, dy) / HEARTBEAT_RANGE) * (r - 5);
      const ang = Math.atan2(dy, dx) + a;
      g.fillStyle = b.dead ? `rgba(140,220,90,${0.3 + 0.7 * k})` : `rgba(240,70,60,${0.3 + 0.7 * k})`;
      g.beginPath(); g.arc(cx + Math.cos(ang) * d, cy + Math.sin(ang) * d, b.dead ? 2.5 : 3.5, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#e8dcc4'; g.beginPath(); g.arc(cx, cy, 2.5, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  /** Loot you can see, Diablo-style: its name on the ground in its rarity colour. */
  private drawLoot(): void {
    if (!this.me.alive) return;
    const g = this.ctx, t = this.host.t;
    for (const p of this.world.loot.piles) {
      if (!this.onScreen(p.x, p.y) || !this.sees(p.x, p.y, 0.2)) continue;
      const pt = this.view.toScreen(p.x, p.y, 0.15);
      let label: string, color: string;
      if (p.items.length === 1 && !p.of) {
        const d = itemDef(p.items[0].id);
        label = t(`warfare.item.${d?.id ?? p.items[0].id}`) + (p.items[0].qty > 1 ? ` x${p.items[0].qty}` : '');
        color = RARITY_COLOR[d?.rarity ?? 'common'];
      } else {
        const best = p.items.map(i => itemDef(i.id)?.rarity ?? 'common').sort((a, b) => RARITY_RANK[b] - RARITY_RANK[a])[0] ?? 'common';
        label = p.of ? t('warfare.loot.bagOf', { name: this.world.soldiers.get(p.of)?.name ?? '?' }) : t('warfare.loot.items', { n: p.items.length });
        color = RARITY_COLOR[best];
      }
      g.font = '600 12px Georgia, "Times New Roman", serif';
      const tw = g.measureText(label).width + 12;
      g.fillStyle = 'rgba(8,6,5,0.72)';
      g.fillRect(pt.x - tw / 2, pt.y - 22, tw, 17);
      g.fillStyle = color;
      g.beginPath(); g.moveTo(pt.x, pt.y - 3); g.lineTo(pt.x + 4, pt.y + 1); g.lineTo(pt.x, pt.y + 5); g.lineTo(pt.x - 4, pt.y + 1); g.fill();
      text(g, label, pt.x, pt.y - 9, 12, color, 'center');
    }
  }

  /** Beside a crate or loot: what the use key does there. Returns true when it drew a hint. */
  private drawLootHint(): boolean {
    const me = this.me, t = this.host.t, touch = this.host.touch;
    const pile = nearestPile(this.world, me.x, me.y);
    const crate = pile ? null : nearestCrate(this.world, me.x, me.y);
    if (!pile && crate === null) return false;
    const line = pile ? t(touch ? 'warfare.loot.tapTake' : 'warfare.loot.take') : t(touch ? 'warfare.loot.tapSearch' : 'warfare.loot.search');
    text(this.ctx, line, this.w / 2, this.h - (touch ? 150 : 64), 14, '#e8dcc4', 'center');
    return true;
  }

  /** How worn the UI is: 0 fresh … 5 after ten days of this life (client/grime.ts). The Locker reads it too. */
  wear(): number {
    return this.wearForce ?? (this.living ? wearLevel(this.world.time - this.lifeStart) : 0);
  }

  /** Playing a zombie: the screen rots green from the edges in. */
  private drawRot(): void {
    const g = this.ctx;
    const r = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.22, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.7);
    r.addColorStop(0, 'rgba(40,90,20,0)');
    r.addColorStop(0.6, 'rgba(40,90,20,0.22)');
    r.addColorStop(1, 'rgba(18,48,8,0.75)');
    g.fillStyle = r;
    g.fillRect(0, 0, this.w, this.h);
  }

  private notice(): { text: string; tone: ChipTone } {
    const t = this.host.t;
    const me = this.me;
    const now = this.world.time;
    if (me.risen) return { text: t(this.host.touch ? 'warfare.risenTouch' : 'warfare.risen', { s: Math.max(0, Math.ceil(me.risen.until - now)), n: me.risen.kills }), tone: 'alert' };
    if (!me.inSafe && now < me.combatUntil) return { text: t('warfare.tagged', { s: Math.ceil(me.combatUntil - now) }), tone: 'alert' };
    const { index, closesIn } = activeOutpost(now);
    const o = OUTPOSTS[index];
    if (closesIn < OUTPOST_WARN_S) {
      const next = OUTPOSTS[(index + 1) % OUTPOSTS.length];
      return { text: t('warfare.outpost.closing', { name: t(`warfare.outpost.${o.id}`), time: clock(closesIn), next: t(`warfare.outpost.${next.id}`) }), tone: 'warn' };
    }
    if (me.inSafe && me.input.fire) return { text: t('warfare.noFire'), tone: 'warn' };
    if (now < me.shieldUntil) return { text: t('warfare.shield'), tone: 'warn' };
    const day = clockAt(now);
    if (day.night) return { text: t('warfare.night', { time: clock(day.untilChange) }), tone: 'info' };
    if (day.untilChange < NIGHT_WARN_S) return { text: t('warfare.nightFalls', { time: clock(day.untilChange) }), tone: 'warn' };
    return { text: t('warfare.outpost.safeNow', { name: t(`warfare.outpost.${o.id}`), time: clock(closesIn) }), tone: 'info' };
  }

  /**
   * Hit direction (owner, 2026-12-18): a red arc round your soldier pointing at whoever shot you; a silenced
   * gun gives only a wide, faint arc. Each fades out over 1.6 s.
   */
  private drawHitArcs(): void {
    if (!this.hitArcs.length) return;
    const g = this.ctx;
    const me = this.view.toScreen(this.me.x, this.me.y, 0.5);
    const r = Math.min(this.w, this.h) * 0.24;
    const dt = this.lastFrameDt;
    this.hitArcs = this.hitArcs.filter(h => (h.age += dt) < 1.6);
    for (const h of this.hitArcs) {
      // Bearing on screen: project a point 100 px toward the shooter.
      const p = this.view.toScreen(this.me.x + Math.cos(h.a) * 100, this.me.y + Math.sin(h.a) * 100, 0.5);
      const sa = Math.atan2(p.y - me.y, p.x - me.x);
      const half = h.wide ? Math.PI / 3 : Math.PI / 9;
      const fade = Math.min(1, (1.6 - h.age) / 0.6) * (h.wide ? 0.45 : 0.9);
      g.save();
      g.lineCap = 'round';
      g.strokeStyle = `rgba(210,30,24,${fade})`;
      g.shadowColor = 'rgba(255,40,30,0.8)';
      g.shadowBlur = 12;
      g.lineWidth = h.wide ? 10 : 7;
      g.beginPath();
      g.arc(me.x, me.y, r, sa - half, sa + half);
      g.stroke();
      if (!h.wide) {
        // A small arrowhead at the arc's middle, pointing out toward the shooter.
        const tx = me.x + Math.cos(sa) * (r + 14), ty = me.y + Math.sin(sa) * (r + 14);
        g.fillStyle = `rgba(230,40,30,${fade})`;
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(me.x + Math.cos(sa - 0.07) * (r + 2), me.y + Math.sin(sa - 0.07) * (r + 2));
        g.lineTo(me.x + Math.cos(sa + 0.07) * (r + 2), me.y + Math.sin(sa + 0.07) * (r + 2));
        g.fill();
      }
      g.restore();
    }
  }

  /**
   * Ammo is a small number by the crosshair (owner, 2026-12-18). Desktop: a small crosshair at the mouse
   * with "24 / 30" beside it; phones: next to the aim stick. Reloading shows as a thin ring filling up.
   */
  private drawAmmo(alive: boolean): void {
    const g = this.ctx;
    const me = this.me;
    const gun = me.guns[me.active];
    const st = handStats(this.world, me);
    const reload = me.reloadUntil > 0 ? Math.max(0, Math.min(1, 1 - (me.reloadUntil - this.world.time) / st.reloadS)) : null;
    let x: number, y: number, ring: number;
    if (this.host.touch) {
      const s = this.aimStick;
      const ox = s ? s.ox : this.w - 90, oy = s ? s.oy : this.h - 90;
      ring = 58;
      x = ox - ring - 8; y = oy + 5;
      if (!alive) return;
      if (reload !== null) this.ring(ox, oy, ring, reload);
    } else {
      const cx = this.mouseX, cy = this.mouseY;
      g.strokeStyle = 'rgba(232,216,176,0.85)'; g.lineWidth = 2;
      g.beginPath();
      for (const [a, b, c, d] of [[0, -14, 0, -5], [0, 5, 0, 14], [-14, 0, -5, 0], [5, 0, 14, 0]]) { g.moveTo(cx + a, cy + b); g.lineTo(cx + c, cy + d); }
      g.stroke();
      ring = 19;
      if (reload !== null) this.ring(cx, cy, ring, reload);
      x = cx + 24; y = cy + 12;
    }
    if (!alive) return;
    const low = gun.ammo <= Math.ceil(st.magazine * 0.2);
    const align: CanvasTextAlign = this.host.touch ? 'right' : 'left';
    g.font = '600 13px Georgia, "Times New Roman", serif';
    // Rounds in the magazine / rounds of that calibre left in the bag.
    const left = reserveAmmo(me);
    const tail = ` / ${Number.isFinite(left) ? left : '∞'}`;
    const tw = g.measureText(tail).width;
    if (align === 'left') {
      text(g, String(gun.ammo), x, y, 16, low ? '#e8574a' : '#d9c08a', 'left');
      g.font = '600 16px Georgia, "Times New Roman", serif';
      text(g, tail, x + g.measureText(String(gun.ammo)).width, y, 13, '#7a6a52', 'left');
    } else {
      text(g, tail, x, y, 13, '#7a6a52', 'right');
      text(g, String(gun.ammo), x - tw, y, 16, low ? '#e8574a' : '#d9c08a', 'right');
    }
  }

  /** A thin ring filling clockwise from the top. */
  private ring(x: number, y: number, r: number, frac: number): void {
    const g = this.ctx;
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(232,140,60,0.95)';
    g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); g.stroke();
  }

  /** A thumb stick in the HUD's iron: a dark socket in a riveted iron ring, a worn bronze knob. */
  private drawStick(stick: Stick | null, homeX: number, homeY: number): void {
    const g = this.ctx;
    const ox = stick ? stick.ox : homeX, oy = stick ? stick.oy : homeY;
    const R = 52;
    g.save();
    g.globalAlpha = stick ? 0.95 : 0.7;
    const socket = g.createRadialGradient(ox, oy - 8, 6, ox, oy, R);
    socket.addColorStop(0, 'rgba(30,24,19,0.55)');
    socket.addColorStop(1, 'rgba(6,5,4,0.8)');
    g.fillStyle = socket;
    g.beginPath(); g.arc(ox, oy, R, 0, Math.PI * 2); g.fill();
    g.lineWidth = 7; g.strokeStyle = '#0a0807';
    g.beginPath(); g.arc(ox, oy, R + 1, 0, Math.PI * 2); g.stroke();
    const rim = g.createLinearGradient(ox, oy - R, ox, oy + R);
    rim.addColorStop(0, '#8a7458'); rim.addColorStop(0.5, '#4a3c2e'); rim.addColorStop(1, '#241c15');
    g.lineWidth = 4; g.strokeStyle = rim;
    g.beginPath(); g.arc(ox, oy, R + 1, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      g.fillStyle = '#1a140f'; g.beginPath(); g.arc(ox + Math.cos(a) * (R + 1), oy + Math.sin(a) * (R + 1), 2.6, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#b09068'; g.beginPath(); g.arc(ox + Math.cos(a) * (R + 1) - 0.6, oy + Math.sin(a) * (R + 1) - 0.6, 1.2, 0, Math.PI * 2); g.fill();
    }
    const v = stick ? stickVector(stick) : { x: 0, y: 0 };
    const kx = ox + v.x * R, ky = oy + v.y * R, kr = 22;
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.arc(kx + 2, ky + 4, kr, 0, Math.PI * 2); g.fill();
    const knob = g.createRadialGradient(kx - 7, ky - 8, 2, kx, ky, kr);
    knob.addColorStop(0, '#c9a878'); knob.addColorStop(0.45, '#7a5f42'); knob.addColorStop(1, '#2a2018');
    g.fillStyle = knob; g.beginPath(); g.arc(kx, ky, kr, 0, Math.PI * 2); g.fill();
    g.lineWidth = 2; g.strokeStyle = '#0a0807'; g.stroke();
    g.restore();
  }

  // ── Input ────────────────────────────────────────────────────────────────

  private bindInput(): void {
    const on = <K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.cleanups.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };
    // The canvas can change size without the window doing so (the consent bar docking below it).
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.canvas);
    this.cleanups.push(() => ro.disconnect());
    on(window, 'keydown', e => {
      // Esc closes the inventory first (owner, 2026-12-19); only with nothing open does it bring up the menu.
      if (e.code === 'Escape') { if (this.bag.isOpen) { e.preventDefault(); this.bag.setOpen(false); } else this.host.onMenu(); return; }
      if ((e.target as HTMLElement)?.closest?.('button, a, input')) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.keys.clear(); this.chat.open(); return; }
      this.keys.add(e.code);
      if (e.code === 'Digit1') this.pressedSwap = 0;
      if (e.code === 'Digit2') this.pressedSwap = 1;
      if (e.code === 'KeyQ') this.pressedSwap = this.me.active === 0 ? 1 : 0;
      if (e.code === 'KeyC') this.pressedStance = this.me.stance === 'crouch' ? 'stand' : 'crouch';
      if (e.code === 'KeyM' && this.hasMap()) this.mapOpen = !this.mapOpen;
      if (this.bag.key(e.code)) return;
      if (e.code === 'KeyB' || e.code === 'KeyI' || e.code === 'Tab') { e.preventDefault(); this.bag.setOpen(!this.bag.isOpen); }
      if (e.code === 'KeyZ') this.pressedStance = this.me.stance === 'prone' ? 'stand' : 'prone';
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    on(window, 'keyup', e => this.keys.delete(e.code));
    on(window, 'blur', () => { this.keys.clear(); this.mouseDown = false; });

    const c = this.canvas;
    on(c, 'contextmenu', e => e.preventDefault());
    on(c, 'pointerdown', e => {
      // In a safe zone, a click or tap on a soldier's name tag invites them to your party.
      const hit = this.tagHits.find(h => e.clientX >= h.x0 && e.clientX <= h.x1 && e.clientY >= h.y0 && e.clientY <= h.y1);
      if (hit && this.me.inSafe) { this.social.invite(hit.id); return; }
      if (e.pointerType === 'touch') {
        const stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
        if (e.clientX < this.w / 2) this.moveStick ??= stick; else this.aimStick ??= stick;
        c.setPointerCapture(e.pointerId);
        return;
      }
      this.mouseX = e.clientX; this.mouseY = e.clientY;
      if (e.button === 0) this.mouseDown = true;
    });
    on(c, 'pointermove', e => {
      if (e.pointerType === 'touch') {
        for (const s of [this.moveStick, this.aimStick]) if (s && s.id === e.pointerId) { s.x = e.clientX; s.y = e.clientY; }
        return;
      }
      this.mouseX = e.clientX; this.mouseY = e.clientY;
    });
    const up = (e: PointerEvent) => {
      if (this.moveStick?.id === e.pointerId) this.moveStick = null;
      if (this.aimStick?.id === e.pointerId) this.aimStick = null;
      if (e.pointerType !== 'touch' && e.button === 0) this.mouseDown = false;
    };
    on(c, 'pointerup', up);
    on(c, 'pointercancel', up);
  }

  // ── Playwright hooks (only when a browser is driven by automation) ──────

  private exposeTestHooks(): void {
    (window as unknown as Record<string, unknown>)['__warfare'] = {
      state: () => ({
        x: this.me.x, y: this.me.y, alive: this.me.alive, inSafe: this.me.inSafe, hp: this.me.hp,
        kills: this.me.kills, zombieKills: this.me.zombieKills, ammo: this.me.guns[this.me.active].ammo,
        active: this.me.active, today: this.today, zombies: this.world.zombies.length,
        gun: activeGunSummary(this.world, this.me.id), armour: this.me.armour, scrap: this.me.scrap ?? 0, map: this.hasMap(),
        risen: !!this.me.risen, infected: !!this.me.infection, wear: this.wear(), night: clockAt(this.world.time).night, planks: this.me.planks, boarding: this.me.boarding,
        kinds: this.world.zombies.reduce<Record<string, number>>((n, z) => ((n[z.kind ?? 'walker'] = (n[z.kind ?? 'walker'] ?? 0) + 1), n), {}),
      }),
      /** Jump the world clock to `phase` seconds into the 40-minute day (0–1800 day, 1800–2400 night). */
      setClock: (phase: number) => { const w = this.world; w.time = Math.floor(w.time / 2400) * 2400 + phase; },
      /** Die to the dead right now and rise as a zombie (screenshots and playtests). */
      infect: () => rise(this.world, this.me, 'z:0', 'walker'),
      /** Get bitten and live: the three-minute infection starts (Doc Ivy in Haven cures it). */
      bite: () => { this.me.inSafe = false; infect(this.world, this.me, 'z:0', 'walker'); },
      /** Show the UI at a wear level 0–5 (null = from time alive). */
      setWear: (n: number | null) => { this.wearForce = n; },
      /** Raise a zombie of a kind at a point. */
      addZombie: (kind: 'walker' | 'runner' | 'bloater', x: number, y: number) => {
        this.world.zombies.push({ id: 800000 + this.world.zombies.length, x, y, hp: 60, maxHp: 60, heat: 3, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind });
      },
      /** A door or window's state by tile index. */
      opening: (i: number) => { const o = this.world.map.openings?.get(i); return o ? { kind: o.kind, open: o.open, broken: o.broken, planks: o.planks, hp: o.hp } : null; },
      /** Stand by house `n`'s first way in: outside it, or a tile inside (screenshots and playtests). */
      goHouse: (n: number, inside: boolean) => {
        const m = this.world.map, h = m.houses?.[n];
        if (!h) return null;
        const o = m.openings!.get(h.ways[0])!;
        const cx = ((o.i % m.size) + 0.5) * TILE, cy = (Math.floor(o.i / m.size) + 0.5) * TILE;
        const k = inside ? -1.3 : 1.6;
        this.me.x = cx + o.ox * TILE * k; this.me.y = cy + o.oy * TILE * k; this.me.shieldUntil = 0;
        this.lastAim = Math.atan2(-o.oy * (inside ? -1 : 1), -o.ox * (inside ? -1 : 1));
        for (const s of this.world.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        return { door: o.i, kind: o.kind, x: this.me.x, y: this.me.y, ox: o.ox, oy: o.oy, houses: m.houses!.length };
      },
      /** Put a Walker next to you and you next to it, away from the safe zones, for a kill test. */
      stageZombie: () => {
        const x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        this.me.x = x; this.me.y = y; this.me.shieldUntil = 0;
        for (const s of this.world.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        this.world.zombies.length = 0;
        this.world.zombies.push({ id: 999999, x: x + 90, y, hp: 40, maxHp: 40, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
        this.camX = x; this.camY = y;
      },
      /** Rise as a zombie in the street with one bot two tiles east, so the lunge and bite can be played. */
      stageRisen: () => {
        const x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        this.world.zombies.length = 0;
        this.world.spawnCheckAt = Infinity;
        rise(this.world, this.me, 'z:0', 'walker');
        this.me.x = x; this.me.y = y;
        let first = true;
        for (const s of this.world.soldiers.values()) {
          if (!s.bot) continue;
          if (first) { s.alive = true; s.x = x + 2 * TILE; s.y = y; s.inSafe = false; s.shieldUntil = 0; s.hp = SOLDIER_HP; s.risen = null; first = false; }
          else { s.alive = false; s.respawnAt = Infinity; }
        }
        this.camX = x; this.camY = y;
        const prey = [...this.world.soldiers.values()].find(s => s.bot && s.alive)!;
        return { id: prey.id, x: prey.x, y: prey.y };
      },
      soldierHp: (id: string) => this.world.soldiers.get(id)?.hp ?? null,
      soldierPos: (id: string) => { const s = this.world.soldiers.get(id); return s ? { x: s.x, y: s.y, alive: s.alive } : null; },
      swings: () => this.me.risen?.swings ?? 0,
      screenOf: (x: number, y: number) => this.view.toScreen(x, y),
      /** Put any catalogue item in your bag (offline playtests and screenshots). Returns what did not fit. */
      give: (id: string, n = 1) => addToBag(this.me.inv, sizer(this.world), id, n),
      /** Wear these gear items (item ids) right now, straight from nowhere (model screenshots and playtests). */
      dress: (ids: string[]) => {
        const me = this.me, size = sizer(this.world);
        for (const id of ids) {
          const slot = itemDef(id)?.slot;
          if (!slot || slot === 'gun' || slot === 'sidearm') continue;
          addToBag(me.inv, size, id, 1);
          const it = [...me.inv.items.values()].reverse().find(i => i.id === id && !Object.values(me.inv.equip).includes(i.uid));
          if (it) applyBagOp(this.world, me, { op: 'equip', uid: it.uid, slot });
        }
        me.invRev = (me.invRev ?? 0) + 1;
      },
      /** Fill the bag with a spread of loot and drop a pile at your feet (screenshots and playtests). */
      giveKit: () => {
        const w = this.world, me = this.me, size = sizer(w);
        for (const [id, n] of [['suppressor', 1], ['red_dot', 1], ['heartbeat_sensor', 1], ['medkit', 1], ['scrap', 120], ['thermal', 1], ['plate_carrier', 1]] as const) addToBag(me.inv, size, id, n);
        const gun = spill(w, me.x, me.y, materialise(w, [{ id: 'hornet', qty: 1 }], me))!;
        takeFromPile(w, me, gun);
        spill(w, me.x + 10, me.y, materialise(w, [{ id: 'helmet_combat', qty: 1 }, { id: 'ammo_rifle', qty: 45 }, { id: 'scope_4x', qty: 1 }, { id: 'backpack_assault', qty: 1 }], me));
        me.invRev = (me.invRev ?? 0) + 1;
      },
      bag: () => this.bagView(),
      /** Lose this much health (medicine tests). */
      hurt: (n: number) => { this.me.hp = Math.max(1, this.me.hp - n); },
      bagOp: (op: BagOp) => this.bagOp(op),
      piles: () => this.world.loot.piles.map(p => ({ id: p.id, x: p.x, y: p.y, n: p.items.length, of: p.of ?? null })),
      /** Move you (screenshots and playtests). */
      teleport: (x: number, y: number) => { this.me.x = x; this.me.y = y; this.camX = x; this.camY = y; },
      /** Raise a Walker at a point (screenshots and playtests). */
      addWalker: (x: number, y: number) => {
        this.world.zombies.push({ id: 900000 + this.world.zombies.length, x, y, hp: 60, maxHp: 60, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
      },
      zombie: () => { const z = this.world.zombies[0]; return z ? { x: z.x, y: z.y } : null; },
      /** A bot invites you (the Accept / Decline chip). */
      botInvite: () => (this.social as LocalSocial).botInvite?.(),
      party: () => this.social.party()?.members.map(m => m.name) ?? [],
      chatLines: () => this.social.lines.map(l => l.text),
      soldierAt: (name: string) => { const s = [...this.world.soldiers.values()].find(o => o.name === name); return s ? { id: s.id, x: s.x, y: s.y } : null; },
    };
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

function stickVector(s: Stick): { x: number; y: number; len: number } {
  const dx = s.x - s.ox, dy = s.y - s.oy;
  const d = Math.hypot(dx, dy);
  const len = Math.min(1, d / 52);
  return d < 1 ? { x: 0, y: 0, len: 0 } : { x: (dx / d) * len, y: (dy / d) * len, len };
}

/** Outlined HUD text. With maxWidth, the font shrinks (down to 8 px) until the line fits. */
/** How far a risen soldier smells the living through the dark (px). */
const SCENT_RANGE = TILE * 12;

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', maxWidth = 0): void {
  g.font = `600 ${size}px Georgia, "Times New Roman", serif`;
  while (maxWidth && size > 8 && g.measureText(s).width > maxWidth) {
    size--;
    g.font = `600 ${size}px Georgia, "Times New Roman", serif`;
  }
  g.textAlign = align;
  g.fillStyle = '#000';
  g.fillText(s, x + 1, y + 1);
  g.fillStyle = color;
  g.fillText(s, x, y);
}

function clock(s: number): string {
  const total = Math.max(0, Math.ceil(s));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function guestName(): string {
  const KEY = 'xw.guest';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved;
    const name = `Guest ${1000 + Math.floor(Math.random() * 9000)}`;
    localStorage.setItem(KEY, name);
    return name;
  } catch {
    return 'Guest';
  }
}
