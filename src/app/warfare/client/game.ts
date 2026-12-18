/**
 * game.ts — the Warfare client: input → sim → canvas, sixty times a second.
 *
 * Runs outside Angular. The world is a Three.js scene (scene3d.ts) on one canvas; the HUD is 2D on a
 * second canvas laid over it; the DOM holds only the buttons and the menu.
 * Layout follows the studio's phone rule: the HUD lives in the corners and the top strip, never
 * over the middle half of the world; on phones the two thumb sticks sit in the bottom corners.
 */
import {
  activeOutpost, AWARENESS, heatAt, HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOST_WARN_S, OUTPOSTS, SOLDIER_HP, WEAPONS,
} from '../sim/rules';
import { activeGunSummary, addSoldier, canSee, createWorld, drainEvents, setInput, step, visionFan, type Soldier, type SoldierInput, type World } from '../sim/world';
import { FrontNet, frontServerUrl } from './net';
import { WarScene } from './scene3d';
import { clockAt, rise, RISEN } from '../sim/zombies';
import { addTodayKill, readToday, type TodayKills } from './today';

/** Same seed for everyone, so every client and the server build the same Ashfall. */
export const ASHFALL_SEED = 20261218;
const STEP = 1 / 60;
const ME = 'me';
/** The HUD warns this long before night falls. */
const NIGHT_WARN_S = 120;

export interface GameHost {
  t: (key: string, vars?: Record<string, string | number>) => string;
  touch: boolean;
  onMenu: () => void;
}

interface FeedLine { text: string; age: number; mine: boolean }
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
  private moveStick: Stick | null = null;
  private aimStick: Stick | null = null;
  private lastAim = 0;

  // effects and HUD state
  private feed: FeedLine[] = [];
  private facing = new Map<number, number>();
  private today: TodayKills = readToday();
  private readonly cleanups: (() => void)[] = [];
  private readonly mask = document.createElement('canvas');

  constructor(glCanvas: HTMLCanvasElement, private readonly canvas: HTMLCanvasElement, private readonly host: GameHost) {
    this.ctx = canvas.getContext('2d')!;
    const server = frontServerUrl();
    this.world = createWorld(ASHFALL_SEED, server ? 0 : undefined, Date.now() / 1000);
    this.me = addSoldier(this.world, ME, guestName(), false);
    this.net = server ? new FrontNet(server, this.me.name, ME) : null;
    this.view = new WarScene(glCanvas, this.world, ME);
  }

  start(): void {
    this.running = true;
    this.resize();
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
    delete (window as unknown as Record<string, unknown>)['__warfare'];
  }

  /** From the phone buttons. */
  press(what: 'reload' | 'swap'): void {
    if (what === 'reload') this.pressedReload = true;
    else this.pressedSwap = this.me.active === 0 ? 1 : 0;
  }

  // ── Loop ─────────────────────────────────────────────────────────────────

  private tick(dt: number): void {
    this.acc += dt;
    while (this.acc >= STEP) {
      if (this.net) this.net.step(this.world, this.readInput());
      else { setInput(this.world, ME, this.readInput()); step(this.world, STEP); }
      this.pressedReload = false;
      this.pressedSwap = null;
      this.acc -= STEP;
      this.consumeEvents();
    }
    this.ageEffects(dt);
    // Camera follows you, leaning a little toward where you aim.
    const lean = this.host.touch ? 0 : 48;
    const tx = this.me.x + Math.cos(this.me.aim) * lean;
    const ty = this.me.y + Math.sin(this.me.aim) * lean;
    const k = 1 - Math.exp(-dt * 10);
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    const seen = (x: number, y: number) => !this.me.alive || canSee(this.world, this.me, x, y);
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
    return { mx, my, aim, fire, reload: this.pressedReload || this.keys.has('KeyR'), swap: this.pressedSwap };
  }

  private consumeEvents(): void {
    for (const e of drainEvents(this.world)) {
      if (e.type === 'shot') {
        if (this.onScreen(e.x2, e.y2) || this.onScreen(e.x1, e.y1)) this.view.addTracer(e.x1, e.y1, e.x2, e.y2);
      } else if (e.type === 'hit') {
        if (this.onScreen(e.x, e.y)) this.view.addHit(e.x, e.y, e.zombie);
      } else if (e.type === 'zombieKill') {
        this.view.addBlood(e.x, e.y);
        if (e.killer === ME) this.today = addTodayKill('zombies');
      } else if (e.type === 'kill') {
        const victim = this.world.soldiers.get(e.victim);
        if (victim) this.view.addBlood(victim.x, victim.y);
        const name = (id: string, n: string) => id === ME ? this.host.t('warfare.you') : n;
        this.feed.unshift({ text: `${name(e.killer, e.killerName)}  ▸  ${name(e.victim, e.victimName)}`, age: 0, mine: e.killer === ME || e.victim === ME });
        this.feed.length = Math.min(this.feed.length, 5);
        if (e.killer === ME) this.today = addTodayKill('players');
      } else if (e.type === 'blast') {
        if (this.onScreen(e.x, e.y)) this.view.addBlast(e.x, e.y);
      } else if (e.type === 'death' && e.by === 'zombie') {
        const victim = this.world.soldiers.get(e.victim);
        if (victim) this.view.addBlood(victim.x, victim.y);
      }
    }
  }

  private ageEffects(dt: number): void {
    for (const f of this.feed) f.age += dt;
    this.feed = this.feed.filter(f => f.age < 6);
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

  private sees(x: number, y: number): boolean {
    return !this.me.alive || canSee(this.world, this.me, x, y);
  }

  /**
   * Sight (owner, 2026-12-18): black everywhere except the cone you face and a small circle round you,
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
    // Outside your sight stays black; by day it is the grey-brown of ash, not the blue-black of night.
    const day = clockAt(this.world.time).daylight;
    g.fillStyle = `rgba(${Math.round(2 + 14 * day)},${Math.round(2 + 12 * day)},${Math.round(4 + 7 * day)},${0.97 - 0.05 * day})`;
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
    for (const s of this.world.soldiers.values()) {
      if (s.id === ME || !s.alive || !this.onScreen(s.x, s.y) || !this.sees(s.x, s.y)) continue;
      const p = this.view.toScreen(s.x, s.y, 1.6);
      this.bar(p.x, p.y, 30, s.hp / SOLDIER_HP, '#b8322a');
      g.font = '600 11px Georgia, "Times New Roman", serif';
      g.textAlign = 'center';
      g.fillStyle = '#000';
      g.fillText(s.name, p.x + 1, p.y - 4);
      g.fillStyle = '#e0c38a';
      g.fillText(s.name, p.x, p.y - 5);
    }
    if (this.me.alive && this.world.time < this.me.shieldUntil) {
      const p = this.view.toScreen(this.me.x, this.me.y, 0.7);
      g.strokeStyle = 'rgba(217,164,65,0.8)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(p.x, p.y, 26, 34, 0, 0, Math.PI * 2); g.stroke();
    }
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
    v.addColorStop(1, 'rgba(0,0,0,0.75)');
    g.fillStyle = v;
    g.fillRect(0, 0, this.w, this.h);
    this.drawDarkness();
    if (this.me.risen) this.drawRot();
    this.drawTags();
    const t = this.host.t;
    const me = this.me;
    const now = this.world.time;
    const small = this.w < 600 || this.h < 500;
    const left = 92; // right of the Menu button

    // Top-left: health and where you are.
    const pw = small ? 150 : 190;
    panel(g, left, 8, pw, 40);
    this.hudBar(left + 8, 14, pw - 16, 10, me.hp / (me.risen ? RISEN.hp : SOLDIER_HP), me.risen ? '#5f8a3a' : me.hp > 35 ? '#a8231c' : '#e0473f');
    text(g, this.zoneLabel(), left + 8, 40, small ? 11 : 12, me.inSafe ? '#e0c38a' : '#f0c27a', 'left', pw - 16);

    // Under it: the gun.
    const gun = me.guns[me.active];
    const def = WEAPONS[gun.id];
    panel(g, left, 54, pw, 30);
    const reloading = me.reloadUntil > 0;
    text(g, t(`warfare.gun.${gun.id}`), left + 8, 74, small ? 11 : 12, '#f2efe8', 'left', pw - 70);
    text(g, reloading ? t('warfare.reloading') : `${gun.ammo} / ${def.magazine}`, left + pw - 8, 74, 13, reloading ? '#f0c27a' : '#ffffff', 'right');
    // Under it: the gun's own record (sim/guns.ts): tier, Kill Points, kills, owners.
    const rec = activeGunSummary(this.world, me.id);
    if (rec) {
      panel(g, left, 88, pw, 22);
      const head = rec.name ? `“${rec.name}” · ` : '';
      text(g, head + t('warfare.gunRecord', { tier: t(`warfare.gunTier.${rec.tierId}`), kp: rec.kp, k: rec.playerKills + rec.zombieKills, o: rec.owners }),
        left + 8, 103, 10, rec.tier ? '#e0c38a' : '#c9c3b8', 'left', pw - 16);
    }

    // Top-right: minimap, then kills.
    const mm = small ? 96 : 132;
    const mx = this.w - mm - 8;
    this.drawMinimap(mx, 8, mm);
    const kw = small ? 180 : 220;
    panel(g, this.w - kw - 8, mm + 14, kw, 42);
    text(g, t('warfare.kills.life', { n: me.kills + me.zombieKills }), this.w - 16, mm + 31, 13, '#ffffff', 'right', kw - 16);
    text(g, t('warfare.kills.today', { p: this.today.players, z: this.today.zombies }), this.w - 16, mm + 49, 11, '#c9c3b8', 'right', kw - 16);

    // Top strip, centred: the one most important notice. On narrow screens it drops under the corners.
    const notice = this.notice();
    const noticeY = small ? mm + 66 : 10;
    if (notice && me.alive) {
      const wdt = this.w - 16;
      g.font = '600 13px Georgia, "Times New Roman", serif';
      const need = Math.min(wdt, g.measureText(notice.text).width + 24);
      panel(g, (this.w - need) / 2, noticeY, need, 28, notice.color);
      text(g, notice.text, this.w / 2, noticeY + 19, 13, '#ffffff', 'center', need - 16);
    }

    // Kill feed, under the counters (and under the notice on narrow screens).
    const feedY = small ? noticeY + 50 : mm + 76;
    this.feed.forEach((f, i) => {
      g.globalAlpha = Math.min(1, (6 - f.age) / 1.5);
      text(g, f.text, this.w - 16, feedY + i * 16, 12, f.mine ? '#fff3a0' : '#e8e2d6', 'right');
    });
    g.globalAlpha = 1;

    // Phone sticks.
    if (this.host.touch) {
      this.drawStick(this.moveStick, 90, this.h - 90);
      this.drawStick(this.aimStick, this.w - 90, this.h - 90);
    }

    if (!me.alive) {
      g.fillStyle = 'rgba(10,10,10,0.55)';
      g.fillRect(0, 0, this.w, this.h);
      text(g, me.killedBy ? t('warfare.dead.by', { name: me.killedBy }) : t('warfare.dead.zombie'), this.w / 2, this.h / 2 - 8, 22, '#ffffff', 'center');
      text(g, t('warfare.dead.respawn', { s: Math.max(1, Math.ceil(me.respawnAt - now)) }), this.w / 2, this.h / 2 + 20, 14, '#c9c3b8', 'center');
    }
  }

  private zoneLabel(): string {
    const t = this.host.t;
    const me = this.me;
    if (!me.inSafe) return t('warfare.zone.heat', { n: heatAt(me.x, me.y) });
    if (Math.hypot(me.x - MAP_PX / 2, me.y - MAP_PX / 2) < HAVEN_RADIUS) return t('warfare.zone.haven');
    const o = OUTPOSTS[activeOutpost(this.world.time).index];
    return t('warfare.zone.outpost', { name: t(`warfare.outpost.${o.id}`) });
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

  private notice(): { text: string; color: string } | null {
    const t = this.host.t;
    const me = this.me;
    const now = this.world.time;
    if (me.risen) return { text: t('warfare.risen', { s: Math.max(0, Math.ceil(me.risen.until - now)), n: me.risen.kills }), color: 'rgba(48,84,30,0.92)' };
    if (!me.inSafe && now < me.combatUntil) return { text: t('warfare.tagged', { s: Math.ceil(me.combatUntil - now) }), color: 'rgba(150,30,30,0.9)' };
    const { index, closesIn } = activeOutpost(now);
    const o = OUTPOSTS[index];
    if (closesIn < OUTPOST_WARN_S) {
      const next = OUTPOSTS[(index + 1) % OUTPOSTS.length];
      return { text: t('warfare.outpost.closing', { name: t(`warfare.outpost.${o.id}`), time: clock(closesIn), next: t(`warfare.outpost.${next.id}`) }), color: 'rgba(150,95,20,0.92)' };
    }
    if (me.inSafe && me.input.fire) return { text: t('warfare.noFire'), color: 'rgba(74,52,18,0.92)' };
    if (now < me.shieldUntil) return { text: t('warfare.shield'), color: 'rgba(74,52,18,0.92)' };
    const day = clockAt(now);
    if (day.night) return { text: t('warfare.night', { time: clock(day.untilChange) }), color: 'rgba(22,30,58,0.92)' };
    if (day.untilChange < NIGHT_WARN_S) return { text: t('warfare.nightFalls', { time: clock(day.untilChange) }), color: 'rgba(40,40,64,0.92)' };
    if (me.inSafe) return { text: t('warfare.outpost.safeNow', { name: t(`warfare.outpost.${o.id}`), time: clock(closesIn) }), color: 'rgba(60,42,16,0.88)' };
    return null;
  }

  private hudBar(x: number, y: number, w: number, h: number, frac: number, color: string): void {
    const g = this.ctx;
    g.fillStyle = '#0d0d0c'; g.fillRect(x - 2, y - 2, w + 4, h + 4);
    g.fillStyle = '#3a3833'; g.fillRect(x, y, w, h);
    g.fillStyle = color; g.fillRect(x, y, Math.round(w * Math.max(0, Math.min(1, frac))), h);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x, y, Math.round(w * Math.max(0, Math.min(1, frac))), 2);
  }

  private drawMinimap(x: number, y: number, size: number): void {
    const g = this.ctx;
    const k = size / MAP_PX;
    panel(g, x - 4, y - 4, size + 8, size + 8);
    // Heat bands, hottest at the corners.
    const c = MAP_PX / 2;
    g.save();
    g.beginPath(); g.rect(x, y, size, size); g.clip();
    const heatColors = ['#3b3a33', '#463a30', '#52352b', '#5e2f27', '#6b2722'];
    for (let h = 5; h >= 1; h--) {
      g.fillStyle = heatColors[h - 1];
      g.beginPath(); g.arc(x + c * k, y + c * k, (h / 5) * c * Math.SQRT2 * k, 0, Math.PI * 2); g.fill();
    }
    g.restore();
    const dot = (px: number, py: number, r: number, color: string) => { g.fillStyle = color; g.beginPath(); g.arc(x + px * k, y + py * k, r, 0, Math.PI * 2); g.fill(); };
    dot(c, c, HAVEN_RADIUS * k, '#d9a441');
    const { index } = activeOutpost(this.world.time);
    OUTPOSTS.forEach((o, i) => dot(o.x, o.y, Math.max(3, OUTPOST_RADIUS * k), i === index ? '#d9a441' : '#7a746a'));
    for (const s of this.world.soldiers.values()) if (s.alive && s.id !== ME) dot(s.x, s.y, 2, '#ff9a5c');
    if (this.me.alive) dot(this.me.x, this.me.y, 3, '#ffffff');
  }

  private drawStick(stick: Stick | null, homeX: number, homeY: number): void {
    const g = this.ctx;
    const ox = stick ? stick.ox : homeX, oy = stick ? stick.oy : homeY;
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3;
    g.beginPath(); g.arc(ox, oy, 52, 0, Math.PI * 2); g.stroke();
    const v = stick ? stickVector(stick) : { x: 0, y: 0 };
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath(); g.arc(ox + v.x * 52, oy + v.y * 52, 22, 0, Math.PI * 2); g.fill();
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
      if (e.code === 'Escape') { this.host.onMenu(); return; }
      if ((e.target as HTMLElement)?.closest?.('button, a, input')) return;
      this.keys.add(e.code);
      if (e.code === 'Digit1') this.pressedSwap = 0;
      if (e.code === 'Digit2') this.pressedSwap = 1;
      if (e.code === 'KeyQ') this.pressedSwap = this.me.active === 0 ? 1 : 0;
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    on(window, 'keyup', e => this.keys.delete(e.code));
    on(window, 'blur', () => { this.keys.clear(); this.mouseDown = false; });

    const c = this.canvas;
    on(c, 'contextmenu', e => e.preventDefault());
    on(c, 'pointerdown', e => {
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
        gun: activeGunSummary(this.world, this.me.id),
        risen: !!this.me.risen, night: clockAt(this.world.time).night,
        kinds: this.world.zombies.reduce<Record<string, number>>((n, z) => ((n[z.kind ?? 'walker'] = (n[z.kind ?? 'walker'] ?? 0) + 1), n), {}),
      }),
      /** Jump the world clock to `phase` seconds into the 40-minute day (0–1800 day, 1800–2400 night). */
      setClock: (phase: number) => { const w = this.world; w.time = Math.floor(w.time / 2400) * 2400 + phase; },
      /** Die to the dead right now and rise as a zombie (screenshots and playtests). */
      infect: () => rise(this.world, this.me, 'z:0', 'walker'),
      /** Raise a zombie of a kind at a point. */
      addZombie: (kind: 'walker' | 'runner' | 'bloater', x: number, y: number) => {
        this.world.zombies.push({ id: 800000 + this.world.zombies.length, x, y, hp: 60, maxHp: 60, heat: 3, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind });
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
      screenOf: (x: number, y: number) => this.view.toScreen(x, y),
      /** Move you (screenshots and playtests). */
      teleport: (x: number, y: number) => { this.me.x = x; this.me.y = y; this.camX = x; this.camY = y; },
      /** Raise a Walker at a point (screenshots and playtests). */
      addWalker: (x: number, y: number) => {
        this.world.zombies.push({ id: 900000 + this.world.zombies.length, x, y, hp: 60, maxHp: 60, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
      },
      zombie: () => { const z = this.world.zombies[0]; return z ? { x: z.x, y: z.y } : null; },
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

/** A HUD plate: black iron edge, a thin tarnished-gold line, dark fill. */
function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill = 'rgba(14,11,10,0.86)'): void {
  const X = Math.round(x), Y = Math.round(y), W = Math.round(w);
  g.fillStyle = '#050404'; g.fillRect(X - 3, Y - 3, W + 6, h + 6);
  g.fillStyle = '#6e5424'; g.fillRect(X - 1, Y - 1, W + 2, h + 2);
  g.fillStyle = fill; g.fillRect(X, Y, W, h);
  g.fillStyle = 'rgba(217,164,65,0.12)'; g.fillRect(X, Y, W, 1);
}

/** Outlined HUD text. With maxWidth, the font shrinks (down to 8 px) until the line fits. */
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
