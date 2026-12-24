/**
 * skill-ui.ts — the skill tree's screen (sim/skill-tree.ts, sim/skills.ts): the whole web fits the window, spread wide or
 * tall to fill it, and a wheel, a pinch or a tap goes closer. Drag to look around. Nothing scrolls.
 *
 * A mouse shows what a skill does as it passes over, with the way there lit, and a click takes it. A finger's tap picks
 * one, and its card at the foot has the one button. Built with SVG and plain DOM outside Angular, and only loaded when
 * the screen is first opened. Online the war goes on behind it; against bots it waits (client/game.ts).
 *
 * Whoever has not chosen anything yet is asked one thing first: how do you want to play? Two pages of six cards, creatures
 * and fighters (sim/builds.ts), one press, and the points spend themselves from then on. The web is behind it for whoever wants to build their own.
 */
import { BUILD_IDS, type BuildId, BUILDS } from '../sim/builds';
import { FORM_IDS, type Fx, HUB, type Road, ROADS, SKILLS, type SkillNode, type Stat, STATS, TREE_R, WHEELS } from '../sim/skill-tree';
import { isLoose, levelAt, LEVELS, MAX_LEVEL, planFor, type SkillBook, suggest, sumOf, wayTo } from '../sim/skills';
import { SKILL_MARKS, STAT_MARKS } from './skill-icons';

export type SkillOp = { op: 'skill'; id: string } | { op: 'unskill'; id: string | null } | { op: 'build'; id: BuildId } | { op: 'again' };
interface Host {
  t: (key: string, vars?: Record<string, string | number>) => string;
  touch: boolean;
  /** The war goes on behind the screen (online). */
  live: boolean;
  /** Zombies vs Humans, which has no creatures: only the fighters' page. */
  siege: boolean;
  act: (op: SkillOp) => void;
  close: () => void;
}

/** Sizes in tree units: a step, a big one, a rule-changer, a creature, the middle. */
const SIZE = { small: 30, big: 46, key: 58, form: 52, hub: 62 } as const;
/** The creatures stand close round the middle: what hangs on each is a size smaller. */
const CLOSE = { small: 26, key: 38 } as const;
const sizeOf = (n: SkillNode): number => (n.form && n.kind !== 'form' ? CLOSE[n.kind as keyof typeof CLOSE] : SIZE[n.kind]);
/** A road is called what the ready-made style that walks it is called. */
const STYLE_OF = Object.fromEntries(BUILD_IDS.filter(id => !BUILDS[id].form).map(id => [BUILDS[id].road, id])) as Record<Road, BuildId>;
/** How far the whole tree reaches from the middle, and the creatures with all that hangs on them. */
const REACH = TREE_R + SIZE.key + 26, DEN = 310;
/** From this many screen pixels to a unit each creature has its name under it. */
const NAMED = 0.42;
/** How far the wheels are spread to fill a wide or a tall window. */
const SPREAD = 1.75;
/** With a mouse there is room down the left side for your level and what it all adds up to. */
const MARGIN = 290;
/** A finger lands within this many pixels of what it wants; steps smaller than this on screen are zoomed to first. */
const FINGER = 28, READABLE = 15;
/** As close as it goes: screen pixels to a unit. */
const CLOSEST = 1.3;
const EMPTY: SkillBook = { xp: 0, got: [] };

/** Rule-changers of the creatures that borrow another skill's sign. */
const SAME: Readonly<Record<string, string>> = { ghoulApex: 'butcher', bruteApex: 'burst', batApex: 'leech', machineApex: 'storm' };

const NS = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const k in at) e.setAttribute(k, String(at[k]));
  parent?.appendChild(e);
  return e;
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: Element, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  parent?.appendChild(e);
  return e;
}
const poly = (n: number, r: number, turn = 0): string => Array.from({ length: n }, (_, i) => { const a = turn + i * Math.PI * 2 / n; return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`; }).join(' ');
/** A star's outline: points at `r`, dents at `dent`. */
const star = (n: number, r: number, dent: number): string => Array.from({ length: n * 2 }, (_, i) => { const a = i * Math.PI / n - Math.PI / 2, q = i % 2 ? dent : r; return `${(Math.cos(a) * q).toFixed(1)},${(Math.sin(a) * q).toFixed(1)}`; }).join(' ');

interface View { x: number; y: number; s: number }

export class SkillTreeScreen {
  private readonly world: SVGGElement;
  private readonly back: SVGGElement;
  private readonly lines: SVGGElement;
  private readonly names: SVGGElement;
  private readonly stage: SVGSVGElement;
  private readonly nodes = new Map<string, SVGGElement>();
  private readonly ties: { a: string; b: string; bed: SVGPathElement; run: SVGPathElement }[] = [];
  private readonly at = new Map<string, [number, number]>();
  private readonly title: HTMLElement;
  private readonly level: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly next: HTMLElement;
  private readonly points: HTMLElement;
  private readonly sums: HTMLElement;
  private readonly card: HTMLElement;
  private readonly pick: HTMLButtonElement;
  private readonly old: HTMLButtonElement;
  private readonly whole: HTMLButtonElement;
  private readonly den: HTMLButtonElement;
  private readonly labels: SVGGElement;
  private readonly grid: HTMLElement;
  private readonly tabs: HTMLButtonElement[] = [];
  private readonly reset: HTMLButtonElement;
  private readonly go: HTMLButtonElement;
  private readonly builds: HTMLElement;
  private readonly away: HTMLElement;
  private readonly war: HTMLElement;
  private readonly cards = new Map<BuildId, HTMLButtonElement>();
  private book: SkillBook = EMPTY;
  private safe = false;
  private seen: SkillBook | null = null;
  private chosen: string | null = null;
  private view: View = { x: 0, y: 0, s: 1 };
  private fit: View = { x: 0, y: 0, s: 1 };
  private w = 0;
  private h = 0;
  private flight = 0;
  private sureUntil = 0;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private readonly watch: ResizeObserver;

  constructor(private readonly root: HTMLElement, private readonly host: Host) {
    const { t } = host;
    root.replaceChildren();
    root.classList.toggle('wf-t-touch', host.touch);
    this.stage = svg('svg', { class: 'wf-t-stage', role: 'group', 'aria-label': t('warfare.skills.title') }, root);
    const defs = svg('defs', {}, this.stage);
    const face = svg('radialGradient', { id: 'wf-t-face', cx: '0.5', cy: '0.35', r: '0.75' }, defs);
    for (const [o, c] of [['0', '#3a322a'], ['0.6', '#1c1714'], ['1', '#0b0908']]) svg('stop', { offset: o, 'stop-color': c }, face);
    const rim = svg('linearGradient', { id: 'wf-t-rim', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    for (const [o, c] of [['0', '#a08a64'], ['0.5', '#5d4c36'], ['1', '#2a2119']]) svg('stop', { offset: o, 'stop-color': c }, rim);
    const gold = svg('linearGradient', { id: 'wf-t-gold', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    for (const [o, c] of [['0', '#ffe9ae'], ['0.5', '#e0a63c'], ['1', '#7c4c14']]) svg('stop', { offset: o, 'stop-color': c }, gold);
    for (const road of ROADS) {
      const glow = svg('radialGradient', { id: `wf-t-glow-${road}` }, defs);
      for (const [o, a] of [['0', 0.3], ['0.55', 0.12], ['1', 0]]) svg('stop', { offset: o, style: `stop-color: var(--wf-t-${road}); stop-opacity: ${a}` }, glow);
    }
    this.world = svg('g', {}, this.stage);
    this.back = svg('g', { 'aria-hidden': 'true' }, this.world);
    this.lines = svg('g', { 'aria-hidden': 'true' }, this.world);
    for (const n of SKILLS.values()) for (const to of n.links) if (n.id < to) {
      const road = n.road ?? SKILLS.get(to)!.road ?? 'eye';
      this.ties.push({ a: n.id, b: to, bed: svg('path', { class: 'wf-t-bed' }, this.lines), run: svg('path', { class: 'wf-t-tie', style: `--c: var(--wf-t-${road})` }, this.lines) });
    }
    this.names = svg('g', { 'aria-hidden': 'true' }, this.world);
    const all = svg('g', {}, this.world);
    for (const n of SKILLS.values()) this.nodes.set(n.id, this.paint(n, all));
    this.labels = svg('g', { 'aria-hidden': 'true', class: 'wf-t-names' }, this.world);

    const head = el('div', 'wf-t-head', root);
    this.title = el('h2', 'wf-t-title', head, t('warfare.skills.title'));
    this.level = el('b', 'wf-t-level', head);
    this.level.dataset['testid'] = 'wf-skill-level';
    this.bar = el('i', '', el('span', 'wf-t-bar', head));
    this.next = el('span', 'wf-t-next', head);
    this.points = el('strong', 'wf-t-points', head);
    this.points.dataset['testid'] = 'wf-skill-points';
    this.war = el('p', 'wf-t-war', head, t('warfare.skills.war'));
    this.war.hidden = true;
    const shut = el('button', 'wf-l-x wf-t-x', root);
    shut.type = 'button'; shut.dataset['testid'] = 'wf-skills-close';
    shut.setAttribute('aria-label', t('warfare.skills.close'));
    shut.addEventListener('click', () => host.close());
    this.sums = el('div', 'wf-t-sums', root);
    const foot = el('div', 'wf-t-foot', root);
    const button = (key: string, id: string, act: () => void): HTMLButtonElement => {
      const b = el('button', 'wf-btn', foot, t(`warfare.${key.includes('.') ? key : `skills.${key}`}`));
      b.type = 'button'; b.dataset['testid'] = id;
      b.addEventListener('click', act);
      return b;
    };
    this.whole = button('whole', 'wf-skills-whole', () => { if (host.touch) this.show(null); this.fly(this.fit); });
    this.den = button('den', 'wf-skills-den', () => this.fly(this.close()));
    // Out of the corner with the other buttons, which is over the tree: under your points, or beside the way out on a phone.
    (host.touch ? root : head).append(this.den);
    this.den.classList.add('wf-t-den');
    this.reset = button('reset', 'wf-skills-reset', () => this.startOver());
    this.pick = button('pick', 'wf-skills-pick', () => { const id = suggest(this.book.got); if (id) { this.host.act({ op: 'skill', id }); this.show(host.touch ? null : id); } });
    this.pick.classList.add('wf-t-main');
    button('builds.open', 'wf-skills-builds', () => this.choose(true));
    this.go = button('builds.go', 'wf-skills-go', () => host.close());
    this.go.classList.add('wf-t-main');
    el('p', 'wf-t-credit', root, t('warfare.skills.credit'));
    this.card = el('div', 'wf-t-card', root);
    this.card.dataset['testid'] = 'wf-skill-card';
    this.card.setAttribute('role', 'status');
    this.card.hidden = true;
    this.builds = el('div', 'wf-t-builds', root);
    this.builds.dataset['testid'] = 'wf-builds';
    el('h2', 'wf-t-title', this.builds, t('warfare.builds.title'));
    el('p', '', this.builds, t('warfare.builds.sub'));
    const tabs = el('div', 'wf-t-tabs', this.builds);
    tabs.setAttribute('role', 'tablist');
    tabs.hidden = host.siege;
    for (const page of [0, 1]) {
      const b = el('button', 'wf-btn', tabs, t(`warfare.builds.page${page}`));
      b.type = 'button'; b.dataset['testid'] = `wf-builds-page${page}`; b.setAttribute('role', 'tab');
      b.addEventListener('click', () => this.turnTo(page));
      this.tabs.push(b);
    }
    this.grid = el('div', 'wf-t-grid', this.builds);
    for (const id of BUILD_IDS) {
      const b = el('button', 'wf-t-build', this.grid), { road, form } = BUILDS[id], key = [...SKILLS.values()].find(n => n.road === road && n.kind === 'key')!;
      b.type = 'button'; b.dataset['testid'] = `wf-build-${id}`; b.dataset['yours'] = t('warfare.builds.yours');
      b.style.setProperty('--c', `var(--wf-t-${road})`);
      svg('path', { d: SKILL_MARKS[form ?? key.name!] }, svg('svg', { viewBox: '0 0 512 512', 'aria-hidden': 'true' }, b));
      el('b', '', b, t(`warfare.build.${id}`));
      el('span', '', b, t(`warfare.build.${id}.what`));
      b.addEventListener('click', () => { if (this.book.build !== id) host.act({ op: 'build', id }); this.choose(false); });
      this.cards.set(id, b);
    }
    this.away = el('p', 'wf-t-away', this.builds, t('warfare.builds.away'));
    const row = el('div', 'wf-t-more', this.builds);
    this.old = el('button', 'wf-btn wf-t-main', row, t('warfare.builds.again'));
    this.old.type = 'button'; this.old.dataset['testid'] = 'wf-builds-again';
    this.old.addEventListener('click', () => { host.act({ op: 'again' }); this.choose(false); });
    const own = el('button', 'wf-btn', row, t('warfare.builds.own'));
    own.type = 'button'; own.dataset['testid'] = 'wf-builds-own';
    own.addEventListener('click', () => this.choose(false));
    this.listen();
    this.watch = new ResizeObserver(() => this.lay());
    this.watch.observe(root);
    this.lay();
  }

  stop(): void { this.watch.disconnect(); cancelAnimationFrame(this.flight); }

  /** The screen has just come up: the whole tree, nothing picked; the ready-made builds first if you have nothing yet. */
  opened(book: SkillBook | undefined): void { if (book) this.book = book; this.show(null); this.lay(); this.choose(!book?.build && !book?.again && !book?.got.length); }

  /** The ready-made builds, over the tree or away: the page yours is on, or the creatures. */
  private choose(open: boolean): void {
    this.builds.hidden = !open;
    this.root.classList.toggle('wf-t-choosing', open);
    if (open) this.turnTo(this.host.siege || this.book.build && !BUILDS[this.book.build].form ? 1 : 0);
  }

  /** Page 0 is the creatures, page 1 the fighters. */
  private turnTo(page: number): void {
    this.tabs.forEach((b, i) => { b.setAttribute('aria-selected', String(i === page)); b.classList.toggle('wf-t-main', i === page); });
    for (const [id, c] of this.cards) c.hidden = !BUILDS[id].form === !page;
  }

  /** Every frame while it is open; it only touches the page when something changed. */
  update(book: SkillBook | undefined, safe: boolean): void {
    const b = book ?? EMPTY;
    if (this.sureUntil && performance.now() > this.sureUntil) { this.sureUntil = 0; this.reset.textContent = this.host.t('warfare.skills.reset'); }
    if (this.seen && b.xp === this.seen.xp && b.got === this.seen.got && b.build === this.seen.build && b.again === this.seen.again && b.last === this.seen.last && safe === this.safe) return;
    const was = this.seen ? new Set(this.seen.got) : null;
    this.book = this.seen = b; this.safe = safe;
    const { t } = this.host, auto = !!b.build || !!b.again, name = b.build ? t(`warfare.build.${b.build}`) : b.again ? t('warfare.builds.old') : '', left = this.left, level = levelAt(b.xp), to = LEVELS[level], from = LEVELS[level - 1];
    this.level.textContent = (name && this.host.touch ? `${name} · ` : '') + t('warfare.skills.level', { n: level });
    this.bar.style.width = `${to === undefined ? 100 : ((b.xp - from) / (to - from)) * 100}%`;
    this.next.textContent = level >= MAX_LEVEL ? t('warfare.skills.top') : t(to - b.xp === 1 ? 'warfare.skills.next1' : 'warfare.skills.next', { n: to - b.xp, to: level + 1 });
    this.points.textContent = auto ? t(b.again ? 'warfare.builds.autoOld' : 'warfare.builds.auto') : left === 1 ? t('warfare.skills.point') : left ? t('warfare.skills.points', { n: left }) : t('warfare.skills.none');
    this.points.classList.toggle('none', !left);
    this.points.classList.toggle('auto', auto);
    this.pick.hidden = auto || !left || !suggest(b.got);
    this.go.hidden = !auto;
    this.title.textContent = name || t('warfare.skills.title');
    this.war.hidden = safe || !this.host.live;
    this.away.hidden = safe || !b.got.length;
    for (const [id, c] of this.cards) c.setAttribute('aria-pressed', String(id === b.build));
    const plan = new Set(auto ? planFor(b) : []);
    this.old.hidden = !b.last || !!b.again;
    this.reset.hidden = auto || !safe || !b.got.length;
    const got = new Set([HUB, ...b.got]);
    for (const [id, g] of this.nodes) {
      const n = SKILLS.get(id)!, on = got.has(id);
      g.classList.toggle('got', on);
      g.classList.toggle('plan', !on && plan.has(id));
      g.classList.toggle('next', !on && left > 0 && n.links.some(l => got.has(l)));
      if (was && on && id !== HUB && !was.has(id)) { g.classList.remove('new'); void g.getBoundingClientRect(); g.classList.add('new'); }
      g.setAttribute('aria-pressed', String(on));
    }
    for (const k of this.ties) {
      k.run.classList.toggle('got', got.has(k.a) && got.has(k.b));
      k.run.classList.toggle('plan', (plan.has(k.a) || got.has(k.a)) && (plan.has(k.b) || got.has(k.b)));
    }
    this.fillSums();
    this.ring();
    this.show(this.chosen);
  }

  private get left(): number { return levelAt(this.book.xp) - 1 - this.book.got.length; }

  // ── Drawing ──────────────────────────────────────────────────────────────

  private paint(n: SkillNode, parent: Element): SVGGElement {
    const r = sizeOf(n), g = svg('g', { class: `wf-t-n wf-t-${n.kind}${n.form ? ' wf-t-beast' : ''}`, 'data-testid': `wf-skill-${n.id}`, style: `--c: var(--wf-t-${n.form ? 'form' : n.road ?? 'side'})` }, parent);
    if (n.kind !== 'hub') { g.setAttribute('role', 'button'); g.setAttribute('tabindex', '0'); g.setAttribute('aria-label', [n.name ? this.host.t(`warfare.skill.${n.name}`) : '', ...this.says(n.fx).map(l => l.text)].filter(Boolean).join('. ')); }
    svg('circle', { class: 'wf-t-halo', r: r + 16 }, g);
    if (n.kind === 'big') svg('polygon', { class: 'wf-t-frame', points: star(8, r + 13, r + 2) }, g);
    if (n.kind === 'key') { svg('polygon', { class: 'wf-t-frame', points: star(12, r + (n.form ? 11 : 20), r + 3) }, g); svg('polygon', { class: 'wf-t-frame', points: poly(8, r + 7, Math.PI / 8) }, g); }
    if (n.kind === 'form') svg('polygon', { class: 'wf-t-frame', points: star(16, r + 13, r + 5) }, g); // iron teeth, like the orbs
    if (n.kind === 'hub') svg('polygon', { class: 'wf-t-frame', points: star(6, r + 26, r + 2) }, g);
    svg('circle', { class: 'wf-t-rim', r }, g);
    svg('circle', { class: 'wf-t-face', r: r - (n.kind === 'small' ? 5 : 7) }, g);
    const first = Object.keys(n.fx)[0] ?? 'dmg', size = r * (n.kind === 'small' ? 1.12 : n.kind === 'form' ? 1.36 : 1.22);
    const sign = n.kind === 'hub' ? SKILL_MARKS['haven'] : n.name ? SKILL_MARKS[SAME[n.name] ?? n.name] : STAT_MARKS[first];
    svg('path', { class: 'wf-t-sign', d: sign, transform: `translate(${-size / 2} ${-size / 2}) scale(${size / 512})` }, g);
    return g;
  }

  /** Where everything goes for a window this wide and this tall. */
  private lay(): void {
    const w = this.root.clientWidth, h = this.root.clientHeight;
    if (!w || !h) return;
    const whole = !this.w || this.view.s <= this.fit.s * 1.01;
    this.w = w; this.h = h;
    // Room for the frame, the way up and the buttons along the edge.
    const side = 26, top = w < h ? 100 : 26, foot = w < h ? 92 : 26, left = !this.host.touch && w > 900 ? MARGIN : side, iw = w - left - side, ih = h - top - foot;
    const kx = Math.min(SPREAD, Math.max(1, iw / ih)), ky = Math.min(SPREAD, Math.max(1, ih / iw));
    const mid = (at: readonly [number, number]): [number, number] => [at[0] * kx, at[1] * ky];
    for (const n of SKILLS.values()) {
      const [x, y] = mid(n.at), p: [number, number] = [x + n.off[0], y + n.off[1]];
      this.at.set(n.id, p);
      this.nodes.get(n.id)!.setAttribute('transform', `translate(${p[0]} ${p[1]})`);
    }
    for (const k of this.ties) {
      const a = SKILLS.get(k.a)!, b = SKILLS.get(k.b)!, [x1, y1] = this.at.get(k.a)!, [x2, y2] = this.at.get(k.b)!;
      const r = Math.hypot(...a.off), wheel = r > 0 && a.at[0] === b.at[0] && a.at[1] === b.at[1];
      const d = `M${x1} ${y1}` + (wheel ? `A${r} ${r} 0 0 ${a.off[0] * b.off[1] - a.off[1] * b.off[0] > 0 ? 1 : 0} ${x2} ${y2}` : `L${x2} ${y2}`);
      k.bed.setAttribute('d', d); k.run.setAttribute('d', d);
    }
    const s = Math.min(iw / (2 * REACH * kx), ih / (2 * REACH * ky));
    this.back.replaceChildren(); this.names.replaceChildren();
    for (let i = 1; i <= 3; i++) svg('ellipse', { class: 'wf-t-orbit', rx: [340, 655, 1010][i - 1] * kx, ry: [340, 655, 1010][i - 1] * ky }, this.back);
    ROADS.forEach((road, i) => {
      const dir = (i * 60 - 90) * Math.PI / 180, far = (r: number, turn = 0) => mid([Math.cos(dir + turn) * r, Math.sin(dir + turn) * r]);
      const [gx, gy] = far(600), key = [...SKILLS.values()].find(n => n.road === road && n.kind === 'key')!;
      svg('circle', { cx: gx, cy: gy, r: 430, fill: `url(#wf-t-glow-${road})` }, this.back);
      const [sx, sy] = far(735, -0.05), size = 150;
      svg('path', { class: 'wf-t-crest', d: SKILL_MARKS[key.name!], style: `--c: var(--wf-t-${road})`, transform: `translate(${sx - size / 2} ${sy - size / 2}) scale(${size / 512})` }, this.back);
      const [tx, ty] = far(905, 0.25);
      const big = Math.max(56, 12.5 / s), name = svg('text', { class: 'wf-t-road', 'font-size': big, x: tx, y: ty, 'text-anchor': 'middle', style: `--c: var(--wf-t-${road})` }, this.names);
      // Two short lines rather than a long one, and never past the frame.
      const [one, ...more] = this.host.t(`warfare.build.${STYLE_OF[road]}`).split(' '), lines = [one, more.join(' ')].filter(Boolean).map((text, k) => {
        const line = svg('tspan', { x: tx, dy: k ? big : 0 }, name);
        line.textContent = text;
        return line;
      });
      const half = Math.max(...lines.map(l => l.getComputedTextLength())) / 2, midX = (side - left) / 2 / s, room = w / 2 / s - side / s - half;
      const x = Math.min(midX + room, Math.max(midX - room, tx));
      for (const l of lines) l.setAttribute('x', String(x));
    });
    this.labels.replaceChildren();
    for (const f of FORM_IDS) {
      const [x, y] = this.at.get(`${f}.form`)!;
      // Two stand side by side over and under the middle: their names run outwards, or they meet.
      const out = Math.abs(y) > 1 ? Math.sign(x) : 0;
      svg('text', { x: x - out * SIZE.form * 0.8, y: y + SIZE.form + 12, 'text-anchor': ['end', 'middle', 'start'][out + 1] }, this.labels).textContent = this.host.t(`warfare.skill.${f}`);
    }
    for (const q of WHEELS) {
      const [x, y] = mid(q.at);
      svg('circle', { class: 'wf-t-wheel', cx: x, cy: y, r: q.r + 18 }, this.back);
      svg('circle', { class: 'wf-t-wheel in', cx: x, cy: y, r: q.r - 40 }, this.back);
    }
    this.fit = { x: (side - left) / 2 / s, y: (foot - top) / 2 / s, s };
    this.look(whole ? this.fit : this.view);
    this.show(this.chosen);
  }

  /** Close enough for the six creatures round the middle to fill the free part of the window. */
  private close(): View {
    // As much room as the whole tree has: `fit` already leaves out the frame and the buttons.
    const s = Math.min(CLOSEST, this.fit.s * REACH / DEN);
    return { x: this.fit.x * this.fit.s / s, y: this.fit.y * this.fit.s / s, s };
  }

  /** Look at (x, y) in tree units, `s` screen pixels to a unit, never past the edge. */
  private look(v: View): void {
    const s = Math.min(CLOSEST, Math.max(this.fit.s, v.s)), part = 1 - this.fit.s / s;
    const mx = this.w / 2 / this.fit.s * part, my = this.h / 2 / this.fit.s * part;
    this.view = { s, x: Math.min(this.fit.x + mx, Math.max(this.fit.x - mx, v.x)), y: Math.min(this.fit.y + my, Math.max(this.fit.y - my, v.y)) };
    this.world.setAttribute('transform', `translate(${this.w / 2 - this.view.x * s} ${this.h / 2 - this.view.y * s}) scale(${s})`);
    this.whole.hidden = s <= this.fit.s * 1.01;
    this.den.hidden = !this.whole.hidden;
    this.labels.classList.toggle('on', s >= NAMED);
    if (!this.host.touch && this.chosen) this.place(this.chosen);
    this.ring();
  }

  /** By thumb, from afar: the halo of a step you can take grows to a ring some 30 pixels wide (the creatures are big and bright already); close up it is itself again. */
  private ring(): void {
    const { s } = this.view, far = this.host.touch && s < READABLE / SIZE.small * 0.7;
    this.root.classList.toggle('wf-t-far', far);
    this.root.style.setProperty('--wf-t-ring', String(3 / s));
    for (const [id, g] of this.nodes) {
      const own = sizeOf(SKILLS.get(id)!) + 16, r = String(far && !SKILLS.get(id)!.form && g.classList.contains('next') ? Math.max(own, 14 / s) : own), halo = g.firstElementChild!;
      if (halo.getAttribute('r') !== r) halo.setAttribute('r', r);
    }
  }

  private fly(to: View): void {
    cancelAnimationFrame(this.flight);
    const from = { ...this.view }, start = performance.now(), ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 260;
    const go = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start) / ms)), e = 1 - (1 - k) ** 3;
      this.look({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, s: from.s * (to.s / from.s) ** e });
      if (k < 1) this.flight = requestAnimationFrame(go);
    };
    this.flight = requestAnimationFrame(go);
  }

  /** Closer or further, with what is under (px, py) staying there. */
  private zoom(by: number, px: number, py: number): void {
    const { x, y, s } = this.view, next = Math.min(CLOSEST, Math.max(this.fit.s, s * by)), ox = px - this.w / 2, oy = py - this.h / 2;
    this.look({ s: next, x: x + ox / s - ox / next, y: y + oy / s - oy / next });
  }

  // ── What it says ─────────────────────────────────────────────────────────

  private says(fx: Fx): { text: string; bad: boolean }[] {
    return STATS.filter(k => fx[k]).map((k: Stat) => { const v = fx[k]!; return { text: this.host.t(`warfare.fx.${k}${v < 0 ? '.less' : ''}`, { n: Math.abs(Math.round(v * 10) / 10) }), bad: v < 0 }; });
  }

  private fillSums(): void {
    this.sums.replaceChildren();
    const has = this.says(sumOf(this.book.got));
    this.sums.hidden = !has.length;
    el('h3', '', this.sums, this.host.t('warfare.skills.have'));
    for (const l of has) el('p', l.bad ? 'bad' : '', this.sums, l.text);
    el('p', 'kept', this.sums, this.host.t('warfare.skills.kept'));
  }

  /** What pressing skill `id` would do now. */
  private deed(id: string): { text: string; op: SkillOp | null } {
    const { t } = this.host, got = this.book.got;
    if (got.includes(id)) {
      if (!this.safe) return { text: t('warfare.skills.backHaven'), op: null };
      return isLoose(got, id) ? { text: t('warfare.skills.back'), op: { op: 'unskill', id } } : { text: t('warfare.skills.holds'), op: null };
    }
    const n = wayTo(got, id).length;
    if (n > this.left) return { text: t('warfare.skills.needs', { n, have: this.left }), op: null };
    return { text: n === 1 ? t('warfare.skills.learn') : t('warfare.skills.learnWay', { n }), op: { op: 'skill', id } };
  }

  /** Pick a skill: its card, and the way to it lit. Null puts it all away. */
  private show(id: string | null): void {
    if (id === HUB) id = null;
    this.chosen = id;
    this.root.classList.toggle('wf-t-picked', !!id);
    const way = new Set(id ? wayTo(this.book.got, id) : []), got = new Set([HUB, ...this.book.got]);
    for (const [k, g] of this.nodes) { g.classList.toggle('way', way.has(k)); g.classList.toggle('sel', k === id); }
    for (const k of this.ties) k.run.classList.toggle('way', (way.has(k.a) && (way.has(k.b) || got.has(k.b))) || (way.has(k.b) && got.has(k.a)));
    this.card.hidden = !id;
    if (!id) return;
    const n = SKILLS.get(id)!, deed = this.deed(id), text = el('div', 'wf-t-what'), lines = this.says(n.fx);
    this.card.replaceChildren(text);
    this.card.className = `wf-t-card wf-t-${n.kind}${n.form ? ' wf-t-beast' : ''}`;
    if (n.name) el('b', '', text, this.host.t(`warfare.skill.${n.name}`));
    for (const l of lines.filter(q => !q.bad)) el('p', '', text, l.text);
    if (n.kind === 'form') el('p', 'keys', text, this.host.t(this.host.touch ? 'warfare.form.keysTouch' : 'warfare.form.keys', { hit: this.host.t(`warfare.form.${n.form}.hit`), move: this.host.t(`warfare.form.${n.form}.move`) }));
    for (const l of lines.filter(q => q.bad)) el('p', 'bad', text, `${this.host.t('warfare.skills.price')}: ${l.text.charAt(0).toLowerCase()}${l.text.slice(1)}`);
    if (this.host.touch && deed.op) {
      const b = el('button', 'wf-btn wf-t-main', this.card, deed.text);
      b.type = 'button'; b.dataset['testid'] = 'wf-skill-do';
      // Done with this one: the card goes, and the buttons it stood on come back.
      b.addEventListener('click', () => { this.host.act(deed.op!); this.show(null); });
    } else el('em', deed.op ? 'can' : '', this.card, deed.text);
    if (!this.host.touch) this.place(id);
  }

  /** With a mouse the card stands beside its skill, on the side with room. */
  private place(id: string): void {
    const [x, y] = this.at.get(id)!, { s } = this.view, px = this.w / 2 + (x - this.view.x) * s, py = this.h / 2 + (y - this.view.y) * s;
    const gap = (sizeOf(SKILLS.get(id)!) + 26) * s, cw = this.card.offsetWidth, ch = this.card.offsetHeight;
    this.card.style.left = `${px + gap + cw < this.w - 8 ? px + gap : Math.max(8, px - gap - cw)}px`;
    this.card.style.top = `${Math.min(this.h - ch - 8, Math.max(8, py - ch / 2))}px`;
  }

  /** Every point back: asked twice, on the same button. */
  private startOver(): void {
    if (!this.sureUntil) { this.sureUntil = performance.now() + 4000; this.reset.textContent = this.host.t('warfare.skills.sure'); return; }
    this.sureUntil = 0;
    this.reset.textContent = this.host.t('warfare.skills.reset');
    this.host.act({ op: 'unskill', id: null });
  }

  // ── Hands ────────────────────────────────────────────────────────────────

  /** The skill nearest (px, py), if it is within reach of a pointer there. */
  private under(px: number, py: number, slack: number): string | null {
    const { x, y, s } = this.view;
    let best: string | null = null, least = Infinity;
    for (const [id, [nx, ny]] of this.at) {
      const d = Math.hypot(this.w / 2 + (nx - x) * s - px, this.h / 2 + (ny - y) * s - py) - sizeOf(SKILLS.get(id)!) * s;
      if (d < least && d <= slack) { least = d; best = id; }
    }
    return best;
  }

  private press(id: string): void {
    const { op } = this.deed(id);
    this.show(id);
    if (op) this.host.act(op);
  }

  private listen(): void {
    const c = this.stage, here = (e: PointerEvent | WheelEvent) => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    c.addEventListener('wheel', e => { e.preventDefault(); const p = here(e); cancelAnimationFrame(this.flight); this.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), p.x, p.y); }, { passive: false });
    c.addEventListener('pointerdown', e => {
      if (e.button) return;
      cancelAnimationFrame(this.flight);
      c.setPointerCapture(e.pointerId);
      const p = here(e);
      this.fingers.set(e.pointerId, p);
      this.drag = { ...p, moved: this.fingers.size > 1 };
    });
    c.addEventListener('pointermove', e => {
      const p = here(e), was = this.fingers.get(e.pointerId);
      if (!was) { if (e.pointerType === 'mouse') this.hover(this.under(p.x, p.y, 3)); return; }
      if (this.fingers.size === 2) {
        const other = [...this.fingers].find(([id]) => id !== e.pointerId)![1];
        this.zoom(Math.hypot(p.x - other.x, p.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y)), (p.x + other.x) / 2, (p.y + other.y) / 2);
      } else if (this.drag && (this.drag.moved || Math.hypot(p.x - this.drag.x, p.y - this.drag.y) > 7)) {
        this.drag.moved = true;
        this.look({ ...this.view, x: this.view.x - (p.x - was.x) / this.view.s, y: this.view.y - (p.y - was.y) / this.view.s });
      }
      this.fingers.set(e.pointerId, p);
    });
    const up = (e: PointerEvent) => {
      if (!this.fingers.delete(e.pointerId) || this.fingers.size) return;
      const tap = this.drag && !this.drag.moved && e.type === 'pointerup', p = here(e);
      this.drag = null;
      if (!tap) return;
      if (e.pointerType === 'mouse') { const id = this.under(p.x, p.y, 3); if (id && id !== HUB) this.press(id); return; }
      const id = this.under(p.x, p.y, FINGER), s = READABLE / SIZE.small;
      this.show(id);
      // Too small to choose by thumb: come closer first, to where it was tapped.
      if (this.view.s < s * 0.99) { const [x, y] = id ? this.at.get(id)! : [this.view.x + (p.x - this.w / 2) / this.view.s, this.view.y + (p.y - this.h / 2) / this.view.s]; this.fly({ x, y, s }); }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    for (const [id, g] of this.nodes) {
      if (id === HUB) continue;
      g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.press(id); } });
      g.addEventListener('focus', () => { if (g.matches(':focus-visible')) this.show(id); });
    }
  }

  private hover(id: string | null): void {
    this.stage.style.cursor = id && id !== HUB ? 'pointer' : '';
    if ((id === HUB ? null : id) !== this.chosen) this.show(id);
  }
}
