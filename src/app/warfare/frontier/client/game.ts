/**
 * game.ts — Your Base in one browser: runs the rules (sim/frontier.ts) in fixed steps, turns taps and keys into
 * orders, and tells the page what to show as one plain `Hud` object a few times a second. Everything is played with
 * one tap at a time, and `guide` below always knows which button comes next.
 */
import {
  type AwayReport, army, away, type Base, baseOf, type Building, canPlace, claim, clear, createFrontier, type Frontier, type FrontierEvent, freeLands, grown, heartOf, hero, load, make, makerOf, ME, order, pick, place,
  raid, recycle, type Refusal, save, shareCopy, snap, step, suggest, transform, upgrade, upgradeCost, type Visitor, welcome,
} from '../sim/frontier';
import { BALANCE, BUILDINGS, type BuildingKind, type Combo, combosOf, heroGain, kindFor, kindsOf, type Mutation, type Mutations, type Side, SIDES, TILE, TITAN, type UnitKind, UNITS } from '../sim/kit';
import { levelOf, readCopy } from '../sim/copy';
import { BASE_PAY, isBaseLevel } from '../../sim/basepay';
import { headHome, linkToday, takeHome } from '../../client/base-link';
import { readWho } from '../../client/who';
import { type Online, type Sign, type Visit } from './online';
import { type Sfx, Sounds } from './sfx';
import { FrontierView, type Mode } from './view';
import * as keep from '../../client/keep';
import { You } from './you3d';

const KEY = 'xw.frontier', STEP = 1 / 30;

export type Panel = 'home' | 'build' | 'place' | 'army' | 'attack' | 'building';
export interface BuildCard { kind: BuildingKind; cost: number; have: number; poor: boolean }
export interface UnitCard { kind: UnitKind; cost: number; have: number; making: number; share: number; no: Refusal | null }
export interface FoeCard { id: string; side: Side; level: number; shield: number; real: boolean; revenge: boolean }
export interface Notice { key: string; vars?: Record<string, string | number>; tone: 'good' | 'bad' | 'plain' }
export interface Hud {
  phase: 'load' | 'side' | 'land' | 'play';
  side: Side;
  panel: Panel;
  salvage: number;
  used: number;
  room: number;
  heart: number;
  wins: number;
  raiding: string | null;
  raided: boolean;
  form: { share: number; ready: boolean; left: number };
  build: BuildCard[];
  units: UnitCard[];
  foes: FoeCard[];
  guard: boolean;
  chosen: { kind: BuildingKind; level: number; cost: number; poor: boolean; top: boolean; busy: boolean; heart: boolean } | null;
  placing: { kind: BuildingKind; ok: boolean } | null;
  draft: Mutation[] | null;
  mutations: Mutations;
  combos: Combo[];
  notice: Notice | null;
  /** What to do next, and the button that does it. */
  hint: string | null;
  pulse: string | null;
  map: boolean;
  /** Real players: not yet (before your first win, or the database does not answer), your base is not shared, or it is. */
  online: 'later' | 'off' | 'on';
  /** Today between your base and your soldier: salvage in, Scrap out, and whether it went out already. */
  war: { came: number; pay: number; paid: boolean };
  /** Plots nobody has claimed. */
  free: number[];
}
export interface Hooks {
  onHud(h: Hud): void;
  onAway(r: AwayReport): void;
  /** Salvage your soldier sent home, when the plate about your time away is up to say it. */
  onSent(n: number): void;
  /** Players who raided the copy of your base while you were away. */
  onVisits(v: Visit[]): void;
  onLoad(share: number): void;
  onPictures(p: Record<string, string>): void;
  name(owner: string): string;
  t(key: string, vars?: Record<string, string | number>): string;
  /** A plate over the game (powers, real players, news): only Esc and K reach through it, and close it. */
  plateOpen(): boolean;
  closePlate(): void;
  onPowers(): void;
  /** Press the button that glows; false when none does. */
  press(): boolean;
  touch: boolean;
  online: Online;
}

export class FrontierGame {
  w: Frontier;
  private readonly view: FrontierView;
  private readonly sfx = new Sounds();
  private readonly pictures: Record<string, string> = {};
  private phase: Hud['phase'] = 'load';
  private panel: Panel = 'home';
  private side: Side = 'hive';
  private chosen = 0;
  private placing: { kind: BuildingKind; x: number; y: number } | null = null;
  private map = false;
  private notice: (Notice & { until: number }) | null = null;
  private real = 0;
  private lag = 0;
  private last = 0;
  private hudAt = 0;
  private savedAt = 0;
  private raf = 0;
  private hiddenAt = 0;
  private stopped = false;
  private readonly keys = new Set<string>();
  private readonly touches = new Map<number, { x: number; y: number; x0: number; y0: number; moved: boolean }>();
  private spread = 0;
  private readonly off = new AbortController();
  /** Real players waiting for a plot, the next one first, and who of them raided you. */
  private queue: Visitor[] = [];
  private readonly raiders = new Set<string>();
  private metAt = -Infinity;
  /** The soldier who came through the gate. */
  private readonly who = readWho();

  constructor(gl: HTMLCanvasElement, private readonly over: HTMLCanvasElement, private readonly on: Hooks) {
    this.w = createFrontier((Math.random() * 2 ** 31) | 0);
    this.view = new FrontierView(gl, over, on.touch, {
      you: this.who.name || on.t('frontier.you'), level: this.who.name ? on.t('frontier.yourLevel', { n: this.who.level }) : '', name: on.name, pick: on.t('frontier.pickLand'),
    }, new You(this.who));
  }

  async start(): Promise<void> {
    this.listen();
    await this.view.load(s => this.on.onLoad(s));
    if (this.stopped) return;
    let report: AwayReport | null = null;
    const old = this.read();
    if (old) {
      this.w = old.w;
      report = away(this.w, Math.max(0, (Date.now() - old.at) / 1000));
    }
    grown(this.w, this.who.level);
    const me = baseOf(this.w, ME);
    this.view.settle(this.w);
    this.phase = me ? 'play' : 'side';
    if (me) this.side = me.side;
    this.photograph(me ? [me.side] : []);
    this.view.resize();
    this.last = performance.now();
    this.collect(!!report);
    this.hud();
    const more = Math.round((heroGain(this.who.level) - 1) * 100);
    if (me && more) this.say('strong', 'good', { n: this.who.level, p: more }, 5);
    if (report) this.on.onAway(report);
    void this.on.online.resume().then(() => this.meet(true));
    const loop = (now: number) => { if (this.stopped) return; this.raf = requestAnimationFrame(loop); this.frame(Math.min(0.25, (now - this.last) / 1000)); this.last = now; };
    this.raf = requestAnimationFrame(loop);
  }
  stop(): void {
    this.write();
    if (this.phase === 'play') headHome();
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.off.abort();
    this.sfx.close();
    this.view.dispose();
  }

  /** What your soldier sent home from the war, taken in once and written down at once. */
  private collect(plate = false): void {
    const me = this.phase === 'play' && baseOf(this.w, ME), n = me ? takeHome() : 0;
    if (!me || !n) return;
    me.salvage += n;
    this.write();
    if (plate) this.on.onSent(n); else { this.sfx.play('pickup'); this.say('sent', 'good', { n }, 5); }
  }

  /** Hearts and giants of every side for the first screen; everything of a side once it is chosen. */
  private photograph(sides: readonly Side[]): void {
    const take = (k: BuildingKind | UnitKind, side: Side) => { this.pictures[k] ??= this.view.portrait(k, side); };
    for (const s of SIDES) { take(kindFor(s, 'heart'), s); take(TITAN[s], s); }
    for (const s of sides) for (const b of kindsOf(s)) { take(b, s); const u = BUILDINGS[b].makes; if (u) take(u, s); }
    this.on.onPictures({ ...this.pictures });
  }

  // ── Real players ─────────────────────────────────────────────────────────────────────────────────────────────
  /** Fetch who is around, and with `news` also who came to you. Newcomers meet nobody before their first win. */
  private async meet(news = false): Promise<void> {
    if (this.phase !== 'play' || !this.w.wins || this.stopped) return;
    this.metAt = this.real;
    const online = this.on.online, [found, mail] = await Promise.all([online.players(), news ? online.visits() : null]);
    const me = baseOf(this.w, ME);
    if (this.stopped) this.payLate(mail?.visits ?? []);
    if (this.stopped || !me) return;
    const want = Math.min(4, 1 + this.w.wins / 2), far = new Map(found.map(v => [v.id, Math.abs(levelOf(readCopy(v.copy)!) - want) + Math.random() * 1.5]));
    found.sort((a, b) => far.get(a.id)! - far.get(b.id)!);
    const back = mail?.bases ?? [];
    for (const v of back) this.raiders.add(v.id);
    this.queue = [...back, ...found.filter(v => !back.some(b => b.id === v.id))];
    if (this.queue.length) for (const b of this.w.bases.filter(x => x.copy && !this.w.raids.some(r => r.on === x.id))) clear(this.w, b.id);
    this.arrive(this.queue);
    if (mail?.visits.length) {
      me.salvage += this.wages(mail.visits);
      if (mail.visits.some(v => !v.won)) this.sfx.result('pay');
      this.write();
      this.on.onVisits(mail.visits);
    }
    this.share();
    this.hud();
  }
  private wages(v: readonly Visit[]): number { return BALANCE.guardPay * v.filter(x => !x.won).length; }
  /** You went back to Haven while the news was on its way. It is told only once, so what the guards earned goes on the save. */
  private payLate(v: readonly Visit[]): void {
    const old = this.wages(v) ? this.read() : null, me = old && baseOf(old.w, ME);
    if (!old || !me) return;
    me.salvage += this.wages(v);
    keep.write(KEY, JSON.stringify(save(old.w, old.at)));
  }
  private arrive(who: readonly Visitor[]): void {
    const came = welcome(this.w, who);
    // Whoever got a plot goes to the end of the line.
    this.queue = [...this.queue.filter(v => !came.includes(v.id)), ...this.queue.filter(v => came.includes(v.id))];
  }
  /** A beaten player's plot goes to the next one when the ruins are cleared; every half hour we look who else is around. */
  private neighbours(): void {
    if (this.w.bases.some(b => b.copy && b.beaten && b.shieldUntil < this.w.time + 3)) this.arrive(this.queue.filter(v => !baseOf(this.w, v.id)).slice(0, 1));
    if (this.w.wins && this.real - this.metAt > 1800) void this.meet();
  }
  private share(now = false): Promise<boolean> {
    const copy = this.on.online.me ? shareCopy(this.w) : null;
    return copy ? this.on.online.share(copy, this.w.wins, now) : Promise.resolve(false);
  }
  /** "Put my base online": sign in, share it, and it is on other players' maps. */
  async goOnline(): Promise<Sign> {
    this.write();
    const s = await this.on.online.signIn();
    if (s !== 'on') return s;
    const there = await this.share(true);
    if (!there) this.on.online.leave();
    else void this.meet(true);
    this.hud();
    return there ? 'on' : 'failed';
  }
  async goOffline(): Promise<boolean> { const done = await this.on.online.takeDown(); this.hud(); return done; }

  private frame(dt: number): void {
    this.real += dt;
    this.steer();
    this.lag += dt;
    let n = 0;
    // Nothing moves while you choose a side or a card: both can be read in peace.
    const still = this.phase !== 'play' || !!this.w.draft;
    while (this.lag >= STEP) { this.lag -= STEP; if (!still && n++ < 8) step(this.w, STEP); }
    this.drain();
    this.look();
    this.view.draw(this.w, dt);
    if (this.real - this.hudAt > 0.2) this.hud();
    if (this.real - this.savedAt > 5) { this.write(); this.neighbours(); void this.share(); }
  }
  private look(): void {
    const mode: Mode = this.phase === 'side' || this.phase === 'land' ? 'claim' : this.map || this.panel === 'attack' ? 'map' : this.panel === 'build' || this.panel === 'place' ? 'build' : 'walk';
    if (mode !== this.view.mode) { this.view.mode = mode; this.view.recentre(); }
    this.view.ghost = this.panel === 'place' ? this.placing : null;
  }

  // ── What happened ────────────────────────────────────────────────────────────────────────────────────────────
  private drain(): void {
    for (const e of this.w.events) { this.view.happened(this.w, e); this.heard(e); }
    this.w.events = [];
  }
  private say(key: string, tone: Notice['tone'] = 'plain', vars?: Notice['vars'], secs = 3.5): void {
    this.notice = { key: `frontier.${key}`, vars, tone, until: this.real + secs };
    this.hud();
  }
  private heard(e: FrontierEvent): void {
    const at = 'x' in e ? e : 'x1' in e ? { x: e.x1, y: e.y1 } : null, h = hero(this.w), far = at && h ? Math.hypot(at.x - h.x, at.y - h.y) : 0;
    const play = (s: Sfx, loud = 1) => this.sfx.play(s, far, loud);
    switch (e.type) {
      case 'shot': play(e.by === 'spitter' ? 'gurgle' : e.by === 'tank' || e.by === 'colossus' ? 'blast' : e.by === 'lance' ? 'shot_longreach' : e.by === 'turret' || e.by === 'juggernaut' ? 'shot_gravedigger' : 'shot_ridgeback', e.by === 'hero' ? 0.7 : 0.4); break;
      case 'hit': play(Math.random() < 0.5 ? 'bite' : 'swipe', 0.6); break;
      case 'boom': play('blast', 0.7); break;
      case 'die': play(UNITS[e.kind].side === 'hive' ? 'zombie_die' : UNITS[e.kind].side === 'machine' ? 'hit_armour' : 'dying', 0.6); break;
      case 'rise': play('groan'); break;
      case 'built': if (e.mine) play('hammer'); break;
      case 'fell': play(BUILDINGS[e.kind].job === 'heart' ? 'blast' : 'splinter'); break;
      case 'made': play('pickup', 0.6); break;
      case 'form': if (e.on) play('screech'); break;
      case 'warning': play('screech', 1); this.say('warning', 'bad', undefined, 8); break;
      case 'won': this.sfx.result('win'); this.sfx.result('pay'); this.say('won', 'good', { loot: e.loot, name: this.on.name(e.on) }, 6); this.panel = 'home'; this.placing = null; this.met(e.on, true); if (this.w.wins === 1) void this.meet(true); break;
      case 'lostRaid': this.sfx.result('loss'); this.say('lostRaid', 'plain'); this.met(e.on, false); break;
      case 'held': this.sfx.result('win'); this.sfx.result('pay'); this.say('held', 'good', { loot: e.loot }, 6); break;
      case 'robbed': this.sfx.result('loss'); this.say('robbed', 'bad', { loss: e.loss }, 7); break;
      case 'heroDown': play('death', 1); this.say('heroDown', 'bad', undefined, BALANCE.heroBack); break;
    }
  }

  /** How a raid on a real player went: they hear of it, and a debt is paid. */
  private met(id: string, won: boolean): void {
    if (!baseOf(this.w, id)?.copy) return;
    if (won) this.raiders.delete(id);
    void this.on.online.report(id, won);
  }

  // ── Buttons ──────────────────────────────────────────────────────────────────────────────────────────────────
  chooseSide(s: Side): void {
    this.side = s;
    this.phase = 'land';
    this.photograph([s]);
    this.view.resize();
    this.hud();
  }
  backToSides(): void { this.phase = 'side'; this.hud(); }
  settleOn(land: number): void {
    if (!claim(this.w, this.side, land)) return;
    this.phase = 'play';
    this.sfx.play('door_bang');
    this.write();
    this.collect();
    this.hud();
  }
  open(p: Panel): void {
    this.panel = this.panel === p ? 'home' : p;
    this.map = false;
    this.placing = null;
    this.hud();
  }
  back(): void {
    if (this.map) this.map = false; else this.panel = this.panel === 'place' ? 'build' : 'home';
    this.placing = null;
    this.hud();
  }
  toggleMap(): void { this.map = !this.map; this.panel = 'home'; this.placing = null; this.hud(); }

  chooseBuilding(kind: BuildingKind): void {
    const at = suggest(this.w, ME, kind);
    if (baseOf(this.w, ME)!.salvage < BUILDINGS[kind].cost) return this.refuse('poor');
    if (!at) return this.refuse('room');
    this.placing = { kind, ...at };
    this.panel = 'place';
    this.hud();
  }
  put(): void {
    const g = this.placing;
    if (!g) return;
    const done = place(this.w, ME, g.kind, g.x, g.y);
    if (typeof done === 'string') return this.refuse(done);
    this.sfx.play('hammer');
    this.placing = null;
    this.panel = 'home';
    this.write();
    this.hud();
  }
  makeUnit(kind: UnitKind): void {
    const no = make(this.w, ME, kind);
    if (no) return this.refuse(no);
    this.sfx.play('scrap');
    this.hud();
  }
  orders(o: 'follow' | 'guard'): void { order(this.w, o); this.w.events = this.w.events.filter(e => e.type !== 'lostRaid'); this.say(o, 'plain', undefined, 2); }
  attack(id: string): void {
    const no = raid(this.w, id);
    // Nobody to send: back to the big buttons, where the one that makes fighters glows.
    if (no === 'noArmy') { this.panel = 'home'; this.map = false; }
    if (no) return this.refuse(no);
    this.panel = 'home';
    this.map = false;
    this.sfx.play('screech');
    this.say('go', 'plain', { name: this.on.name(id) }, 3);
  }
  retreat(): void {
    order(this.w, 'follow');
    this.w.events = this.w.events.filter(e => e.type !== 'lostRaid');
    const l = this.w.lands[baseOf(this.w, ME)!.land];
    this.w.goal = { x: l.x, y: l.y + 6 };
    this.say('retreat', 'plain', undefined, 2.5);
  }
  grow(): void { if (!transform(this.w)) this.refuse('form'); else this.hud(); }
  take(m: Mutation): void {
    const before = combosOf(baseOf(this.w, ME)!.mutations);
    if (!pick(this.w, m)) return;
    this.sfx.play('find_epic');
    const fresh = combosOf(baseOf(this.w, ME)!.mutations).find(c => !before.includes(c));
    if (fresh) this.say('combo', 'good', { name: this.on.t(`frontier.combo.${fresh}`) }, 6); else this.say('took', 'good', { name: this.on.t(`frontier.mut.${m}`) }, 3);
    this.write();
  }
  better(): void { const no = upgrade(this.w, this.chosen); if (no) return this.refuse(no); this.sfx.play('hammer'); this.panel = 'home'; this.hud(); }
  takeDown(): void { if (recycle(this.w, this.chosen)) { this.sfx.play('splinter'); this.panel = 'home'; } this.hud(); }
  /** Throw the whole world away and choose a side again. */
  restart(): void {
    keep.drop(KEY);
    this.stopped = true;
    location.reload();
  }
  private refuse(no: Refusal | 'form'): void { this.sfx.play('hit_armour', 0, 0.7); this.say(`no.${no}`, 'bad', { wins: BALANCE.titanWins }, 2.6); }

  // ── Mouse, thumbs and keys ───────────────────────────────────────────────────────────────────────────────────
  private listen(): void {
    const o = { signal: this.off.signal }, c = this.over;
    c.addEventListener('pointerdown', e => { if (e.button) return; for (const t of this.touches.values()) t.moved = true; c.setPointerCapture?.(e.pointerId); const p = this.at(e); this.touches.set(e.pointerId, { ...p, x0: p.x, y0: p.y, moved: this.touches.size > 0 }); this.spread = this.apart(); }, o);
    c.addEventListener('pointermove', e => {
      const p = this.at(e), t = this.touches.get(e.pointerId);
      if (!t) { if (this.phase === 'land') this.view.hoverLand = this.landAt(p.x, p.y); return; }
      const dx = p.x - t.x, dy = p.y - t.y;
      t.x = p.x;
      t.y = p.y;
      if (Math.hypot(p.x - t.x0, p.y - t.y0) > 12) t.moved = true;
      if (this.touches.size === 2) { const s = this.apart(); if (this.spread) this.view.pinch(s / this.spread); this.spread = s; } else if (t.moved && this.phase === 'play') this.view.drag(dx, dy);
    }, o);
    const up = (e: PointerEvent) => { const t = this.touches.get(e.pointerId); this.touches.delete(e.pointerId); this.spread = 0; if (t && !t.moved && e.type === 'pointerup') this.tap(t.x, t.y); };
    c.addEventListener('pointerup', up, o);
    c.addEventListener('pointercancel', up, o);
    c.addEventListener('wheel', e => { e.preventDefault(); this.view.pinch(e.deltaY < 0 ? 1.1 : 1 / 1.1); }, { ...o, passive: false });
    // Also when only the page changes, as when the consent bar goes away.
    const size = new ResizeObserver(() => { if (this.phase !== 'load') this.view.resize(); });
    size.observe(c);
    this.off.signal.addEventListener('abort', () => size.disconnect());
    addEventListener('keydown', e => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.code);
      if (!e.repeat) this.key(e);
    }, o);
    addEventListener('keyup', e => this.keys.delete(e.code), o);
    addEventListener('blur', () => { this.keys.clear(); this.write(); }, o);
    document.addEventListener('visibilitychange', () => { this.keys.clear(); if (document.hidden) { this.hiddenAt = Date.now(); this.write(); } else this.woke(); }, o);
    addEventListener('pagehide', () => this.write(), o);
    addEventListener('focus', () => { if (this.phase !== 'load' && !keep.mine(KEY)) location.reload(); }, o);
  }
  /** The war's keys where they mean the same: Esc closes, E uses, M is the map, K your powers, X turns you. */
  private key(e: KeyboardEvent): void {
    const c = e.code;
    if (this.phase === 'land' && c === 'Escape') return this.backToSides();
    if (this.phase !== 'play') return;
    if (this.on.plateOpen()) { if (c === 'Escape' || c === 'KeyK') this.on.closePlate(); return; }
    if (this.w.draft) return;
    if (c === 'Escape') { if (this.panel === 'home' && !this.map) this.on.onPowers(); else this.back(); }
    else if (c === 'KeyK') this.on.onPowers();
    else if (c === 'KeyM') this.toggleMap();
    else if (c === 'KeyX') this.grow();
    else if (c === 'Space') { if (!(e.target instanceof HTMLButtonElement)) { e.preventDefault(); this.grow(); } }
    else if (c === 'KeyE' && !this.on.press()) this.useHere();
  }
  /** Your own building you stand at, as if you had tapped it; again, and it is put away. */
  private useHere(): void {
    if (this.panel !== 'home') return this.back();
    const h = hero(this.w), gap = (b: Building) => Math.hypot(b.x - h!.x, b.y - h!.y) - (BUILDINGS[b.kind].size * TILE) / 2;
    if (!h || this.map || this.w.raids.some(r => r.by === ME)) return;
    const b = this.w.buildings.filter(x => x.owner === ME && x.hp > 0 && gap(x) < 4).sort((x, y) => gap(x) - gap(y))[0];
    if (b) { this.chosen = b.id; this.panel = 'building'; this.hud(); }
  }
  /** A tab or an installed app that slept through the night: the same as coming back to the page. */
  private woke(): void {
    if (this.phase !== 'load' && !keep.mine(KEY)) { location.reload(); return; }
    const gone = (Date.now() - this.hiddenAt) / 1000;
    if (this.phase !== 'play' || !this.hiddenAt || gone < 300 || this.w.draft) return;
    this.drain();
    const r = away(this.w, gone);
    this.panel = 'home';
    this.placing = null;
    this.write();
    this.collect(!!r);
    this.hud();
    if (r) this.on.onAway(r);
    void this.meet(true);
  }
  private at(e: PointerEvent): { x: number; y: number } { const r = this.over.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private apart(): number { const [a, b] = [...this.touches.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; }
  private steer(): void {
    const k = (...c: string[]) => (c.some(x => this.keys.has(x)) ? 1 : 0), x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), y = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), l = Math.hypot(x, y) || 1;
    // Up the screen is away from the camera, which looks down the diagonal of the land.
    this.w.steer = { x: ((x - y) * 0.7071) / l, y: ((-x - y) * 0.7071) / l };
  }

  private landAt(px: number, py: number): number {
    const p = this.view.ground(px, py);
    let best = -1, d = 24;
    for (const l of this.phase === 'land' ? freeLands(this.w) : this.w.lands) { const q = Math.hypot(l.x - p.x, l.y - p.y); if (q < d) { d = q; best = l.id; } }
    return best;
  }
  /** The building drawn under this point: its middle on the screen, not its feet, is what people tap. */
  private buildingAt(px: number, py: number): Building | undefined {
    let best: Building | undefined, d = 1;
    for (const b of this.w.buildings) {
      if (b.hp <= 0) continue;
      const size = BUILDINGS[b.kind].size, c = this.view.screen(b.x, size * 0.6, b.y), e = this.view.screen(b.x + size * TILE * 0.42, size * 0.6, b.y - size * TILE * 0.42), r = Math.max(24, Math.abs(e.x - c.x)), q = Math.hypot(c.x - px, c.y - py) / r;
      if (q < d) { d = q; best = b; }
    }
    return best;
  }
  private tap(px: number, py: number): void {
    const p = this.view.ground(px, py);
    if (this.phase === 'land') { const l = this.landAt(px, py); if (l >= 0) this.settleOn(l); return; }
    if (this.phase !== 'play' || this.w.draft) return;
    if (this.placing) {
      const l = this.w.lands[baseOf(this.w, ME)!.land], size = BUILDINGS[this.placing.kind].size, at = snap(l, size, p.x, p.y), same = Math.hypot(at.x - this.placing.x, at.y - this.placing.y) < size * TILE * 0.5;
      if (same) this.put(); else { Object.assign(this.placing, at); this.hud(); }
      return;
    }
    if (this.map || this.panel === 'attack') {
      const base = this.w.bases.find(b => b.land === this.landAt(px, py));
      if (base && base.id !== ME) this.attack(base.id); else { this.map = false; this.panel = 'home'; this.hud(); }
      return;
    }
    const b = this.buildingAt(px, py);
    if (b?.owner === ME && !this.w.raids.some(r => r.by === ME)) { this.chosen = b.id; this.panel = 'building'; this.hud(); return; }
    if (b && b.owner !== ME && !this.w.raids.some(r => r.by === ME)) return this.attack(b.owner);
    if (this.panel === 'building') { this.panel = 'home'; this.hud(); }
    this.view.recentre();
    this.view.tapped(p.x, p.y);
    this.w.goal = p;
  }

  // ── What the page shows ──────────────────────────────────────────────────────────────────────────────────────
  private hud(): void {
    this.hudAt = this.real;
    if (this.notice && this.notice.until < this.real) this.notice = null;
    const w = this.w, me = baseOf(w, ME), side = me?.side ?? this.side, money = me?.salvage ?? 0, room = me ? army(w, ME) : { used: 0, room: 0 }, heart = me && heartOf(w, ME);
    const raiding = w.raids.find(r => r.by === ME)?.on ?? null, b = this.panel === 'building' ? w.buildings.find(x => x.id === this.chosen) : undefined;
    if (this.panel === 'building' && !b) this.panel = 'home';
    const { hint, pulse } = me ? this.guide(me, raiding) : { hint: null, pulse: null };
    const link = linkToday(), level = heart?.level;
    this.on.onHud({
      war: { came: link.came, pay: link.paid || BASE_PAY[isBaseLevel(level) ? level - 1 : 0], paid: link.paid !== null },
      phase: this.phase, side, panel: this.panel, salvage: Math.floor(money), used: room.used, room: room.room, heart: heart ? heart.hp / heart.max : 1, wins: w.wins, raiding, raided: w.raids.some(r => r.on === ME), guard: !w.units.some(u => u.owner === ME && u.kind !== 'hero' && u.order !== 'guard'),
      form: { share: Math.max(0, Math.min(1, 1 - (w.formReadyAt - w.time) / BALANCE.formWait)), ready: w.formReadyAt <= w.time && !w.formUntil && !!hero(w), left: Math.max(0, Math.ceil(w.formUntil - w.time)) },
      build: kindsOf(side).filter(k => BUILDINGS[k].job !== 'heart').map(kind => ({ kind, cost: BUILDINGS[kind].cost, have: w.buildings.filter(x => x.owner === ME && x.kind === kind).length, poor: money < BUILDINGS[kind].cost })),
      units: [BUILDINGS[kindFor(side, 'small')].makes!, BUILDINGS[kindFor(side, 'big')].makes!, TITAN[side]].map(kind => this.unitCard(kind, side, money, room)),
      foes: w.bases.filter(x => x.id !== ME).map(x => ({ id: x.id, side: x.side, level: x.level, shield: Math.max(0, Math.ceil(x.shieldUntil - w.time)), real: !!x.copy, revenge: this.raiders.has(x.id) })).sort((x, y) => +y.real - +x.real || x.level - y.level),
      online: !w.wins || !this.on.online.open ? 'later' : this.on.online.me ? 'on' : 'off',
      chosen: b ? { kind: b.kind, level: b.level, cost: upgradeCost(b), poor: money < upgradeCost(b), top: b.level >= BALANCE.maxLevel, busy: b.doneAt > w.time, heart: BUILDINGS[b.kind].job === 'heart' } : null,
      placing: this.placing ? { kind: this.placing.kind, ok: !canPlace(w, ME, this.placing.kind, this.placing.x, this.placing.y) } : null,
      draft: w.draft, mutations: me?.mutations ?? {}, combos: combosOf(me?.mutations ?? {}), notice: this.notice, hint, pulse, map: this.map, free: this.phase === 'land' ? freeLands(w).map(l => l.id) : [],
    });
  }
  private unitCard(kind: UnitKind, side: Side, money: number, room: { used: number; room: number }): UnitCard {
    const w = this.w, d = UNITS[kind], jobs = w.jobs.filter(j => j.owner === ME && j.kind === kind), next = jobs[0];
    const no: Refusal | null = kind === TITAN[side] && w.wins < BALANCE.titanWins ? 'wins' : !makerOf(w, ME, kind) ? 'maker' : money < d.cost ? 'poor' : room.used + d.room * d.batch > room.room ? 'army' : null;
    return { kind, cost: d.cost, have: w.units.filter(u => u.owner === ME && u.kind === kind && !u.mini).length, making: jobs.length * d.batch, share: next ? Math.max(0, Math.min(1, 1 - (next.doneAt - w.time) / next.time)) : 0, no };
  }

  /** The next thing to do for somebody who has never played: until the first won raid every step is pointed at. */
  private guide(me: Base, raiding: string | null): { hint: string | null; pulse: string | null } {
    const w = this.w, p = this.panel, say = (hint: string | null, pulse: string | null = null) => ({ hint: hint && `frontier.guide.${hint}`, pulse });
    const have = (job: 'mine' | 'small' | 'gun') => w.buildings.filter(b => b.owner === ME && b.kind === kindFor(me.side, job)).length;
    if (p === 'place') return say('put', 'put');
    if (p === 'building' || this.map) return say(this.map ? 'map' : null);
    const ready = w.formReadyAt <= w.time && !w.formUntil && !!hero(w), form = p === 'home' ? 'form' : 'back';
    const small = BUILDINGS[kindFor(me.side, 'small')].makes!, d = UNITS[small];
    // Everybody fell and the fight goes on: whoever hatches now runs after you.
    if (raiding && !army(w, ME).used && makerOf(w, ME, small)) return p === 'army' ? say(me.salvage < d.cost ? 'save' : 'more', `card-${small}`) : say('more', p === 'home' ? 'army' : 'back');
    if (raiding) return ready ? say('form', form) : say(w.wins < 2 ? 'fight' : null);
    if (w.raids.some(x => x.on === ME)) return ready ? say('form', form) : say('defend');
    if (p === 'attack') {
      if (!w.units.some(u => u.owner === ME && u.kind !== 'hero')) return say('first', 'back');
      const f = w.bases.filter(b => b.id !== ME && b.shieldUntil <= w.time && !b.beaten).sort((a, b) => a.level - b.level)[0];
      return w.wins > 2 || !f ? say(null) : say('foe', `card-${f.id}`);
    }
    const need = (job: 'mine' | 'small' | 'gun', hint: string) => {
      if (p === 'build') return me.salvage < BUILDINGS[kindFor(me.side, job)].cost ? say('save') : say(`${hint}Card`, `card-${kindFor(me.side, job)}`);
      return say(hint, p === 'home' ? 'build' : 'back');
    };
    if (!have('mine')) return need('mine', 'mine');
    if (!have('small')) return need('small', 'small');
    const n = army(w, ME).used, want = w.wins ? 4 : 8;
    if (n < want) {
      if (!makerOf(w, ME, small)) return say('soon');
      if (p === 'army') return me.salvage < d.cost ? say('save') : say('units', `card-${small}`);
      return say('army', p === 'home' ? 'army' : 'back');
    }
    if (w.wins && !have('gun')) return need('gun', 'gun');
    if (w.jobs.some(j => j.owner === ME) && !w.wins) return say('hatching');
    if (w.wins > 2) return say(null);
    return say('attack', p === 'home' ? 'attack' : 'back');
  }

  // ── Saved in this browser ────────────────────────────────────────────────────────────────────────────────────
  private read(): ReturnType<typeof load> {
    keep.claim(KEY);
    let old: ReturnType<typeof load> = null;
    try { old = load(JSON.parse(keep.read(KEY) ?? 'null')); } catch { /* not even JSON */ }
    if (!old) keep.putAside(KEY); // a base we cannot read is never written over without a copy
    return old;
  }
  private write(): void {
    this.savedAt = this.real;
    if (this.stopped || this.phase !== 'play' || !keep.mine(KEY)) return; // never over what another page has built since
    keep.write(KEY, JSON.stringify(save(this.w, Date.now())));
  }

  /** For the browser tests and for taking pictures: let time pass, then draw once. */
  readonly debug = {
    world: () => this.w,
    run: (secs: number, auto = true) => { for (let t = 0; t < secs; t += STEP) { if (this.w.draft && !auto) break; step(this.w, STEP); if (this.w.events.length > 200) this.drain(); } this.drain(); this.hud(); },
    draw: (dt = 0.05) => { this.look(); this.view.draw(this.w, dt); this.hud(); return this.view.counts(); },
    hold: (on: boolean) => { cancelAnimationFrame(this.raf); if (!on) { this.last = performance.now(); const loop = (now: number) => { this.raf = requestAnimationFrame(loop); this.frame(Math.min(0.25, (now - this.last) / 1000)); this.last = now; }; this.raf = requestAnimationFrame(loop); } },
    land: (id: number) => this.settleOn(id),
    meet: () => this.meet(true),
    screen: (x: number, y: number) => this.view.screen(x, 0, y),
  };
}
