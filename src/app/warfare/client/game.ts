/**
 * game.ts — the Warfare client: input → sim → canvas, sixty times a second.
 *
 * Runs outside Angular. Everything on screen is drawn here except the DOM buttons and the menu.
 * Layout follows the studio's phone rule: the HUD lives in the corners and the top strip, never
 * over the middle half of the world; on phones the two thumb sticks sit in the bottom corners.
 */
import { Tile, tileAt } from '../sim/map';
import {
  activeOutpost, heatAt, HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOST_WARN_S, OUTPOSTS, SOLDIER_HP, TILE, WEAPONS,
} from '../sim/rules';
import { addSoldier, createWorld, drainEvents, setInput, step, type Soldier, type SoldierInput, type World } from '../sim/world';
import { ART_PX, buildSprites, buildTileArt, frameFor, type SpriteSet } from './art';
import { addTodayKill, readToday, type TodayKills } from './today';

/** Same seed for everyone, so every client and the server build the same Ashfall. */
export const ASHFALL_SEED = 20261218;
const STEP = 1 / 60;
const ME = 'me';

export interface GameHost {
  t: (key: string, vars?: Record<string, string | number>) => string;
  touch: boolean;
  onMenu: () => void;
}

interface Tracer { x1: number; y1: number; x2: number; y2: number; age: number; mine: boolean }
interface Spark { x: number; y: number; vx: number; vy: number; age: number; color: string }
interface Decal { x: number; y: number; r: number; color: string }
interface FeedLine { text: string; age: number; mine: boolean }
interface Stick { id: number; ox: number; oy: number; x: number; y: number }

export class WarfareGame {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly world: World;
  private readonly me: Soldier;
  private readonly tiles = buildTileArt();
  private readonly sprites: SpriteSet = buildSprites();
  private raf = 0;
  private last = 0;
  private acc = 0;
  private running = false;

  // view
  private w = 0;
  private h = 0;
  private dpr = 1;
  private zoom = 1;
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
  private tracers: Tracer[] = [];
  private sparks: Spark[] = [];
  private decals: Decal[] = [];
  private feed: FeedLine[] = [];
  private facing = new Map<number, number>();
  private today: TodayKills = readToday();
  private readonly cleanups: (() => void)[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, private readonly host: GameHost) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.world = createWorld(ASHFALL_SEED, undefined, Date.now() / 1000);
    this.me = addSoldier(this.world, ME, guestName(), false);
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
    cancelAnimationFrame(this.raf);
    for (const c of this.cleanups) c();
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
      setInput(this.world, ME, this.readInput());
      this.pressedReload = false;
      this.pressedSwap = null;
      step(this.world, STEP);
      this.acc -= STEP;
      this.consumeEvents();
    }
    this.ageEffects(dt);
    // Camera follows you, leaning a little toward where you aim.
    const lean = this.host.touch ? 0 : 70;
    const tx = this.me.x + Math.cos(this.me.aim) * lean;
    const ty = this.me.y + Math.sin(this.me.aim) * lean;
    const k = 1 - Math.exp(-dt * 10);
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    this.draw();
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
    if (this.aimStick) {
      const v = stickVector(this.aimStick);
      if (v.len > 0.2) aim = Math.atan2(v.y, v.x);
      fire = v.len > 0.35; // auto-fire while the aim stick is pushed
    } else if (!this.host.touch) {
      const p = this.toScreen(this.me.x, this.me.y);
      aim = Math.atan2(this.mouseY - p.y, this.mouseX - p.x);
    } else if (mx || my) {
      aim = Math.atan2(my, mx); // no aim stick: face where you walk
    }
    this.lastAim = aim;
    return { mx, my, aim, fire, reload: this.pressedReload || this.keys.has('KeyR'), swap: this.pressedSwap };
  }

  private consumeEvents(): void {
    for (const e of drainEvents(this.world)) {
      if (e.type === 'shot') {
        if (this.onScreen(e.x2, e.y2) || this.onScreen(e.x1, e.y1)) this.tracers.push({ x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, age: 0, mine: e.by === ME });
      } else if (e.type === 'hit') {
        const color = e.zombie ? '#7c9a5a' : '#c23b3b';
        for (let i = 0; i < 5; i++) this.sparks.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 180, vy: (Math.random() - 0.5) * 180, age: 0, color });
      } else if (e.type === 'zombieKill') {
        this.addDecal(e.x, e.y, '#3f5230');
        if (e.killer === ME) this.today = addTodayKill('zombies');
      } else if (e.type === 'kill') {
        const victim = this.world.soldiers.get(e.victim);
        if (victim) this.addDecal(victim.x, victim.y, '#5c1d1d');
        const name = (id: string, n: string) => id === ME ? this.host.t('warfare.you') : n;
        this.feed.unshift({ text: `${name(e.killer, e.killerName)}  ▸  ${name(e.victim, e.victimName)}`, age: 0, mine: e.killer === ME || e.victim === ME });
        this.feed.length = Math.min(this.feed.length, 5);
        if (e.killer === ME) this.today = addTodayKill('players');
      } else if (e.type === 'death' && e.by === 'zombie') {
        const victim = this.world.soldiers.get(e.victim);
        if (victim) this.addDecal(victim.x, victim.y, '#5c1d1d');
      }
    }
  }

  private addDecal(x: number, y: number, color: string): void {
    this.decals.push({ x, y, r: 6 + Math.random() * 5, color });
    if (this.decals.length > 160) this.decals.shift();
  }

  private ageEffects(dt: number): void {
    for (const t of this.tracers) t.age += dt;
    this.tracers = this.tracers.filter(t => t.age < 0.09);
    for (const s of this.sparks) { s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; }
    this.sparks = this.sparks.filter(s => s.age < 0.3);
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
    // About 15 tiles across the short side; snapped so one art pixel is a whole number of device pixels.
    const raw = Math.max(0.6, Math.min(1.6, Math.min(this.w, this.h) / (15 * TILE)));
    const unit = ART_PX * this.dpr;
    this.zoom = Math.max(1, Math.round(raw * unit)) / unit;
  }

  private toScreen(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.camX) * this.zoom + this.w / 2, y: (y - this.camY) * this.zoom + this.h / 2 };
  }

  private onScreen(x: number, y: number): boolean {
    const p = this.toScreen(x, y);
    return p.x > -50 && p.y > -50 && p.x < this.w + 50 && p.y < this.h + 50;
  }

  private draw(): void {
    const g = this.ctx;
    const z = this.zoom * this.dpr;
    g.imageSmoothingEnabled = false;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#1b1a18';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // World space: snap the camera to whole device pixels so tiles never shimmer.
    const ox = Math.round(this.w / 2 * this.dpr - this.camX * z);
    const oy = Math.round(this.h / 2 * this.dpr - this.camY * z);
    g.setTransform(z, 0, 0, z, ox, oy);
    this.drawTiles();
    this.drawSafeZones();
    for (const d of this.decals) { g.fillStyle = d.color; g.fillRect(Math.round(d.x - d.r), Math.round(d.y - d.r / 2), d.r * 2, d.r); }
    this.drawZombies();
    this.drawSoldiers();
    for (const t of this.tracers) {
      g.strokeStyle = t.mine ? '#fff3a0' : '#ffb35c';
      g.globalAlpha = 1 - t.age / 0.09;
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(t.x1, t.y1); g.lineTo(t.x2, t.y2); g.stroke();
      g.fillStyle = '#fff6c8';
      g.fillRect(t.x1 - 3, t.y1 - 3, 6, 6);
    }
    g.globalAlpha = 1;
    for (const s of this.sparks) { g.fillStyle = s.color; g.fillRect(Math.round(s.x) - 2, Math.round(s.y) - 2, 4, 4); }

    // Screen space, CSS pixels.
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawHud();
  }

  private drawTiles(): void {
    const g = this.ctx;
    const halfW = this.w / 2 / this.zoom, halfH = this.h / 2 / this.zoom;
    const tx0 = Math.max(0, Math.floor((this.camX - halfW) / TILE) - 1);
    const ty0 = Math.max(0, Math.floor((this.camY - halfH) / TILE) - 1);
    const tx1 = Math.min(this.world.map.size - 1, Math.ceil((this.camX + halfW) / TILE) + 1);
    const ty1 = Math.min(this.world.map.size - 1, Math.ceil((this.camY + halfH) / TILE) + 1);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = tileAt(this.world.map, tx, ty);
        const v = this.tiles.get(t)!;
        g.drawImage(v[(tx * 7 + ty * 13) % 3], tx * TILE, ty * TILE);
        // Wall shadow on the ground below, for depth.
        if (t !== Tile.Wall && t !== Tile.Crate && tileAt(this.world.map, tx, ty - 1) === Tile.Wall) {
          g.fillStyle = 'rgba(0,0,0,0.28)';
          g.fillRect(tx * TILE, ty * TILE, TILE, 6);
        }
      }
    }
  }

  private drawSafeZones(): void {
    const g = this.ctx;
    const now = this.world.time;
    const tagged = now < this.me.combatUntil && !this.me.inSafe;
    const pulse = 0.55 + 0.45 * Math.sin(now * 6);
    const ring = (x: number, y: number, r: number, color: string, dashed: boolean) => {
      g.strokeStyle = color;
      g.lineWidth = 4;
      g.setLineDash(dashed ? [12, 10] : []);
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
    };
    const c = MAP_PX / 2;
    ring(c, c, HAVEN_RADIUS, tagged ? `rgba(226,61,61,${pulse})` : 'rgba(63,181,173,0.9)', false);
    const { index, closesIn } = activeOutpost(now);
    OUTPOSTS.forEach((o, i) => {
      if (i === index) {
        const warn = closesIn < OUTPOST_WARN_S;
        ring(o.x, o.y, OUTPOST_RADIUS, tagged ? `rgba(226,61,61,${pulse})` : warn ? `rgba(240,170,60,${pulse})` : 'rgba(63,181,173,0.9)', false);
      } else {
        ring(o.x, o.y, OUTPOST_RADIUS, 'rgba(150,140,125,0.55)', true);
      }
    });
  }

  private drawZombies(): void {
    const g = this.ctx;
    const shamble = Math.floor(this.world.time * 4) % 2 as 0 | 1;
    for (const z of this.world.zombies) {
      if (!this.onScreen(z.x, z.y)) continue;
      const prev = this.facing.get(z.id);
      const target = z.targetId ? this.world.soldiers.get(z.targetId) : null;
      const a = target ? Math.atan2(target.y - z.y, target.x - z.x) : (prev ?? z.wander);
      this.facing.set(z.id, a);
      const img = this.sprites.walker[shamble][frameFor(a)];
      g.drawImage(img, Math.round(z.x - img.width / 2), Math.round(z.y - img.height / 2));
      if (z.hp < z.maxHp) this.bar(z.x, z.y - 20, 22, z.hp / z.maxHp, '#7c9a5a');
    }
    if (this.facing.size > 400) this.facing.clear();
  }

  private drawSoldiers(): void {
    const g = this.ctx;
    for (const s of this.world.soldiers.values()) {
      if (!s.alive || !this.onScreen(s.x, s.y)) continue;
      const look = s.id === ME ? 'you' : 'bot';
      const img = this.sprites.soldier[look][s.guns[s.active].id][frameFor(s.aim)];
      g.drawImage(img, Math.round(s.x - img.width / 2), Math.round(s.y - img.height / 2));
      if (this.world.time < s.shieldUntil) {
        g.strokeStyle = 'rgba(127,224,214,0.8)'; g.lineWidth = 2;
        g.beginPath(); g.arc(s.x, s.y, 18, 0, Math.PI * 2); g.stroke();
      }
      if (s.id !== ME) {
        this.bar(s.x, s.y - 22, 26, s.hp / SOLDIER_HP, '#d9534f');
        g.font = 'bold 10px system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillStyle = '#000';
        g.fillText(s.name, s.x + 1, s.y - 27);
        g.fillStyle = '#ffd9a8';
        g.fillText(s.name, s.x, s.y - 28);
      }
    }
  }

  private bar(x: number, y: number, w: number, frac: number, color: string): void {
    const g = this.ctx;
    g.fillStyle = '#111';
    g.fillRect(Math.round(x - w / 2) - 1, Math.round(y) - 1, w + 2, 5);
    g.fillStyle = color;
    g.fillRect(Math.round(x - w / 2), Math.round(y), Math.round(w * Math.max(0, frac)), 3);
  }

  // ── HUD (CSS pixels) ─────────────────────────────────────────────────────

  private drawHud(): void {
    const g = this.ctx;
    const t = this.host.t;
    const me = this.me;
    const now = this.world.time;
    const small = this.w < 600 || this.h < 500;
    const left = 92; // right of the Menu button

    // Top-left: health and where you are.
    const pw = small ? 150 : 190;
    panel(g, left, 8, pw, 40);
    this.hudBar(left + 8, 14, pw - 16, 10, me.hp / SOLDIER_HP, me.hp > 35 ? '#4caf50' : '#e0473f');
    text(g, this.zoneLabel(), left + 8, 40, small ? 11 : 12, me.inSafe ? '#7fe0d6' : '#f0c27a', 'left', pw - 16);

    // Under it: the gun.
    const gun = me.guns[me.active];
    const def = WEAPONS[gun.id];
    panel(g, left, 54, pw, 30);
    const reloading = me.reloadUntil > 0;
    text(g, t(`warfare.gun.${gun.id}`), left + 8, 74, small ? 11 : 12, '#f2efe8', 'left', pw - 70);
    text(g, reloading ? t('warfare.reloading') : `${gun.ammo} / ${def.magazine}`, left + pw - 8, 74, 13, reloading ? '#f0c27a' : '#ffffff', 'right');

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
      g.font = 'bold 13px system-ui, sans-serif';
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

  private notice(): { text: string; color: string } | null {
    const t = this.host.t;
    const me = this.me;
    const now = this.world.time;
    if (!me.inSafe && now < me.combatUntil) return { text: t('warfare.tagged', { s: Math.ceil(me.combatUntil - now) }), color: 'rgba(150,30,30,0.9)' };
    const { index, closesIn } = activeOutpost(now);
    const o = OUTPOSTS[index];
    if (closesIn < OUTPOST_WARN_S) {
      const next = OUTPOSTS[(index + 1) % OUTPOSTS.length];
      return { text: t('warfare.outpost.closing', { name: t(`warfare.outpost.${o.id}`), time: clock(closesIn), next: t(`warfare.outpost.${next.id}`) }), color: 'rgba(150,95,20,0.92)' };
    }
    if (me.inSafe && me.input.fire) return { text: t('warfare.noFire'), color: 'rgba(29,92,89,0.92)' };
    if (now < me.shieldUntil) return { text: t('warfare.shield'), color: 'rgba(29,92,89,0.92)' };
    if (me.inSafe) return { text: t('warfare.outpost.safeNow', { name: t(`warfare.outpost.${o.id}`), time: clock(closesIn) }), color: 'rgba(29,92,89,0.85)' };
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
    dot(c, c, HAVEN_RADIUS * k, '#3fb5ad');
    const { index } = activeOutpost(this.world.time);
    OUTPOSTS.forEach((o, i) => dot(o.x, o.y, Math.max(3, OUTPOST_RADIUS * k), i === index ? '#3fb5ad' : '#7a746a'));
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
      }),
      /** Put a Walker next to you and you next to it, away from the safe zones, for a kill test. */
      stageZombie: () => {
        const x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        this.me.x = x; this.me.y = y; this.me.shieldUntil = 0;
        for (const s of this.world.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        this.world.zombies.length = 0;
        this.world.zombies.push({ id: 999999, x: x + 90, y, hp: 40, maxHp: 40, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
        this.camX = x; this.camY = y;
      },
      screenOf: (x: number, y: number) => this.toScreen(x, y),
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

function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill = 'rgba(27,26,24,0.82)'): void {
  g.fillStyle = '#0d0d0c'; g.fillRect(Math.round(x) - 2, Math.round(y) - 2, Math.round(w) + 4, h + 4);
  g.fillStyle = fill; g.fillRect(Math.round(x), Math.round(y), Math.round(w), h);
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(Math.round(x), Math.round(y), Math.round(w), 2);
}

/** Outlined HUD text. With maxWidth, the font shrinks (down to 8 px) until the line fits. */
function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', maxWidth = 0): void {
  g.font = `bold ${size}px system-ui, sans-serif`;
  while (maxWidth && size > 8 && g.measureText(s).width > maxWidth) {
    size--;
    g.font = `bold ${size}px system-ui, sans-serif`;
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
