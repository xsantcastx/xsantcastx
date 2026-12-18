/**
 * hud-dom.ts — the Warfare HUD as plain DOM plates over the world (owner-approved dark mock-up, 2026-12-18).
 *
 * Built once, then updated every frame by writing only what changed: text through `textContent`, bars
 * through `transform: scaleX()` (compositor only, no layout). Nothing here reads layout, so the frame
 * never forces a reflow. The minimap is a small canvas of its own, redrawn ten times a second.
 *
 * Layout (CSS in warfare.component.css, `.wf-h-*`): minimap and zone top-left, notices top-centre,
 * kill feed top-right, soldier plate bottom-left, gun plate bottom-right. On phones the plates pack
 * into the top corners so the thumb sticks own the bottom, and the middle half of the world stays clear.
 */
import { activeOutpost, HAVEN_RADIUS, MAP_PX, OUTPOST_RADIUS, OUTPOSTS } from '../sim/rules';
import type { Soldier, World } from '../sim/world';

export type ChipTone = 'info' | 'warn' | 'alert';

export interface FeedRow { who: string; verb: string; whom: string; tail: string; mine: boolean; alpha: number }

export interface HudFrame {
  zone: string;
  zoneSub: string;
  hot: boolean;
  chip: { text: string; tone: ChipTone } | null;
  name: string;
  lifeLine: string;
  hp: number;
  hpMax: number;
  todayLine: string;
  gunName: string;
  gunKind: string;
  ammo: number;
  mag: number;
  reloadFrac: number | null;
  reloadLabel: string;
  gunRecord: string;
  altLine: string;
  feed: readonly FeedRow[];
  /** Your party (not you): teal on the minimap wherever they are (client/social.ts). */
  mates?: readonly { id: string; x: number; y: number }[];
}

const FEED_ROWS = 4;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.appendChild(e);
  return e;
}

export class WarHud {
  private readonly cache = new Map<HTMLElement, string>();
  private readonly props = new Map<HTMLElement, Record<string, string>>();
  private readonly map: HTMLCanvasElement;
  private readonly mapCtx: CanvasRenderingContext2D;
  private mapAt = -1;
  private readonly zone: HTMLElement;
  private readonly zoneSub: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly name: HTMLElement;
  private readonly life: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly hpText: HTMLElement;
  private readonly today: HTMLElement;
  private readonly gunName: HTMLElement;
  private readonly gunKind: HTMLElement;
  private readonly ammo: HTMLElement;
  private readonly mag: HTMLElement;
  private readonly reload: HTMLElement;
  private readonly reloadFill: HTMLElement;
  private readonly gunRecord: HTMLElement;
  private readonly alt: HTMLElement;
  private readonly feed: { row: HTMLElement; who: HTMLElement; verb: HTMLElement; whom: HTMLElement; tail: HTMLElement }[] = [];

  constructor(private readonly root: HTMLElement) {
    root.replaceChildren();
    // Top-left: the round minimap and where you are.
    const mapBox = el('div', 'wf-h-map', root);
    this.map = el('canvas', 'wf-h-map-cv', mapBox);
    this.mapCtx = this.map.getContext('2d')!;
    const where = el('div', 'wf-h-where', root);
    this.zone = el('div', 'wf-h-zone', where);
    this.zoneSub = el('div', 'wf-h-small wf-h-zonesub', where);
    // Top-centre: the one notice that matters now.
    this.chip = el('div', 'wf-h-plate wf-h-chip', root);
    // Top-right: kill feed.
    const feed = el('div', 'wf-h-feed', root);
    for (let i = 0; i < FEED_ROWS; i++) {
      const row = el('div', 'wf-h-plate wf-h-kf', feed);
      const line = el('span', 'wf-h-kf-line', row);
      const who = el('b', '', line);
      const verb = el('span', 'wf-h-dim', line);
      const whom = el('b', 'wf-h-victim', line);
      const tail = el('span', 'wf-h-kf-gun', row);
      row.style.display = 'none';
      this.feed.push({ row, who, verb, whom, tail });
    }
    // Bottom-left: you.
    const vit = el('div', 'wf-h-plate wf-h-vit', root);
    const vitTop = el('div', 'wf-h-row', vit);
    this.name = el('span', 'wf-h-serif wf-h-name', vitTop);
    this.life = el('span', 'wf-h-small', vitTop);
    const bar = el('div', 'wf-h-bar', vit);
    this.hpFill = el('div', 'wf-h-fill wf-h-hp', bar);
    this.hpText = el('span', 'wf-h-bar-n', bar);
    this.today = el('div', 'wf-h-small wf-h-today', vit);
    // Bottom-right: the gun in your hands.
    const wep = el('div', 'wf-h-plate wf-h-wep', root);
    const wepTop = el('div', 'wf-h-row', wep);
    this.gunName = el('span', 'wf-h-serif wf-h-gun', wepTop);
    this.gunKind = el('span', 'wf-h-small', wepTop);
    const ammoRow = el('div', 'wf-h-row wf-h-ammo-row', wep);
    const ammo = el('div', 'wf-h-ammo', ammoRow);
    this.ammo = el('span', '', ammo);
    this.mag = el('small', '', ammo);
    this.reload = el('span', 'wf-h-reload', ammoRow);
    const rbar = el('div', 'wf-h-bar wf-h-bar-thin', wep);
    this.reloadFill = el('div', 'wf-h-fill wf-h-ember', rbar);
    this.gunRecord = el('div', 'wf-h-small wf-h-record', wep);
    this.alt = el('div', 'wf-h-small wf-h-alt', wep);
  }

  /** Write a string only when it changed (no DOM work on a quiet frame). */
  private set(e: HTMLElement, v: string): void {
    if (this.cache.get(e) === v) return;
    this.cache.set(e, v);
    e.textContent = v;
  }

  /** Same for a style or attribute value, keyed separately from the text. */
  private prop(e: HTMLElement, key: string, v: string, apply: () => void): void {
    let store = this.props.get(e);
    if (!store) this.props.set(e, (store = {}));
    if (store[key] === v) return;
    store[key] = v;
    apply();
  }

  update(f: HudFrame, world: World, me: Soldier, alive: boolean): void {
    this.prop(this.root, 'dead', String(!alive), () => this.root.classList.toggle('wf-h-dead', !alive));
    this.set(this.zone, f.zone);
    this.set(this.zoneSub, f.zoneSub);
    this.prop(this.zoneSub, 'hot', String(f.hot), () => this.zoneSub.classList.toggle('wf-h-hot', f.hot));
    if (f.chip) {
      this.set(this.chip, f.chip.text);
      const tone = f.chip.tone;
      this.prop(this.chip, 'tone', tone, () => { this.chip.dataset['tone'] = tone; });
    }
    this.prop(this.chip, 'show', String(!!f.chip), () => { this.chip.style.display = f.chip ? '' : 'none'; });

    this.set(this.name, f.name);
    this.set(this.life, f.lifeLine);
    const hp = Math.max(0, Math.min(1, f.hp / f.hpMax));
    this.prop(this.hpFill, 'w', hp.toFixed(3), () => { this.hpFill.style.transform = `scaleX(${hp.toFixed(3)})`; });
    this.prop(this.hpFill, 'low', String(hp <= 0.35), () => this.hpFill.classList.toggle('wf-h-low', hp <= 0.35));
    this.set(this.hpText, `${Math.ceil(f.hp)} / ${f.hpMax}`);
    this.set(this.today, f.todayLine);

    this.set(this.gunName, f.gunName);
    this.set(this.gunKind, f.gunKind);
    this.set(this.ammo, String(f.ammo));
    this.set(this.mag, ` / ${f.mag}`);
    this.set(this.reload, f.reloadFrac === null ? '' : f.reloadLabel);
    const r = f.reloadFrac === null ? f.ammo / f.mag : f.reloadFrac;
    this.prop(this.reloadFill, 'w', r.toFixed(3), () => { this.reloadFill.style.transform = `scaleX(${r.toFixed(3)})`; });
    this.set(this.gunRecord, f.gunRecord);
    this.set(this.alt, f.altLine);

    for (let i = 0; i < FEED_ROWS; i++) {
      const slot = this.feed[i];
      const row = f.feed[i];
      this.prop(slot.row, 'show', String(!!row), () => { slot.row.style.display = row ? '' : 'none'; });
      if (!row) continue;
      this.set(slot.who, row.who);
      this.set(slot.verb, ` ${row.verb} `);
      this.set(slot.whom, row.whom);
      this.set(slot.tail, row.tail);
      this.prop(slot.row, 'mine', String(row.mine), () => slot.row.classList.toggle('wf-h-mine', row.mine));
      const a = row.alpha.toFixed(2);
      this.prop(slot.row, 'a', a, () => { slot.row.style.opacity = a; });
    }

    if (world.time - this.mapAt >= 0.1 || world.time < this.mapAt) {
      this.mapAt = world.time;
      this.drawMap(world, me, f.mates ?? []);
    }
  }

  /** The round minimap: heat rings, Haven, the outposts (the safe one lit), soldiers, you. */
  private drawMap(world: World, me: Soldier, mates: readonly { id: string; x: number; y: number }[]): void {
    const cv = this.map;
    const size = cv.clientWidth;
    if (!size) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    if (cv.width !== px) { cv.width = px; cv.height = px; }
    const g = this.mapCtx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    const k = size / MAP_PX;
    const c = MAP_PX / 2;
    g.save();
    g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.clip();
    const heat = ['#1b1712', '#211812', '#281813', '#2f1714', '#371514'];
    for (let h = 5; h >= 1; h--) {
      g.fillStyle = heat[h - 1];
      g.beginPath(); g.arc(c * k, c * k, (h / 5) * c * Math.SQRT2 * k, 0, Math.PI * 2); g.fill();
    }
    // A faint survey grid.
    g.strokeStyle = 'rgba(176,138,74,0.08)'; g.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const p = Math.round((i / 8) * size) + 0.5;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
    }
    const ring = (x: number, y: number, r: number, stroke: string, dashed: boolean) => {
      g.fillStyle = 'rgba(127,178,255,0.12)'; g.strokeStyle = stroke; g.lineWidth = 1.5;
      g.setLineDash(dashed ? [3, 3] : []);
      g.beginPath(); g.arc(x * k, y * k, Math.max(4, r * k), 0, Math.PI * 2); g.fill(); g.stroke();
      g.setLineDash([]);
    };
    ring(c, c, HAVEN_RADIUS, '#7fb2ff', false);
    const { index } = activeOutpost(world.time);
    OUTPOSTS.forEach((o, i) => ring(o.x, o.y, OUTPOST_RADIUS, i === index ? '#7fb2ff' : 'rgba(154,140,120,0.5)', i !== index));
    g.fillStyle = '#c0392b';
    const team = new Set(mates.map(m => m.id));
    for (const s of world.soldiers.values()) {
      if (!s.alive || s.id === me.id || team.has(s.id)) continue;
      g.beginPath(); g.arc(s.x * k, s.y * k, 2, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#5fd4c4'; g.strokeStyle = '#000'; g.lineWidth = 1;
    for (const m of mates) {
      g.beginPath(); g.arc(m.x * k, m.y * k, 3.5, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    if (me.alive) {
      // You: a bone-white arrowhead pointing where you aim.
      g.save();
      g.translate(me.x * k, me.y * k);
      g.rotate(me.aim);
      g.fillStyle = '#e8dcc4'; g.strokeStyle = '#000'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(6, 0); g.lineTo(-4, -4); g.lineTo(-2, 0); g.lineTo(-4, 4); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
    g.restore();
    // Inner shade at the rim.
    const v = g.createRadialGradient(size / 2, size / 2, size * 0.36, size / 2, size / 2, size / 2);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = v;
    g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.fill();
  }
}
