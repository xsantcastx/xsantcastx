/**
 * stash-ui.ts — your stash beside the Bag (sim/stash.ts): one page of grid at a time under Diablo II's stash tabs, so it
 * never scrolls. The Bag's own drag, cards and item squares do the rest (bag-ui.ts); this draws the page and its tabs.
 */
import { STASH_PAGES, type StashOp } from '../sim/stash';
import { itemDef } from '../sim/items';
import type { KitLine } from '../sim/kits';
import type { BagCell } from './bag-ui';
import type { Translate } from './social';

export interface StashView {
  /** False once you walk out of Haven. */
  open: boolean;
  cols: number;
  rows: number;
  pages: BagCell[][];
  /** Scrap for the next page, or null when you have them all. */
  next: number | null;
  scrap: number;
  /** Your saved kits (sim/kits.ts), null for an empty one; missing when the server has none. */
  kits?: ({ lines: KitLine[]; on: boolean } | null)[];
}

/** Put an item's square where it lies in a grid of --cell squares, turned or not. */
export function layAt(b: HTMLElement, it: BagCell): void {
  const [w, h] = it.rot ? [it.h, it.w] : [it.w, it.h];
  b.style.left = `calc(var(--cell) * ${it.x})`; b.style.top = `calc(var(--cell) * ${it.y})`;
  b.style.width = `calc(var(--cell) * ${w})`; b.style.height = `calc(var(--cell) * ${h})`;
  if (it.rot) { b.classList.add('wf-b-rot'); b.style.setProperty('--iw', `calc(var(--cell) * ${it.w * 0.94})`); b.style.setProperty('--ih', `calc(var(--cell) * ${it.h * 0.94})`); }
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls; e.textContent = text;
  parent.appendChild(e);
  return e;
};

export class StashPage {
  readonly panel: HTMLElement;
  readonly grid: HTMLElement;
  /** The page on show. */
  page = 0;
  private readonly tabs: HTMLElement;
  /** Your saved kits stand where the page does. */
  private readonly kits: HTMLElement;
  private readonly safe: HTMLElement;
  kitsOn = false;
  /** "Store loot" was pressed: say what it leaves you, until you do something else. */
  kept = false;
  /** The kit whose Save was pressed once: the next press writes over it. */
  private over = -1;
  private view: StashView | null = null;
  /** A page just bought: shown as soon as it is there. */
  private want = 0;
  /** The first press on the page for sale says what it costs, the second buys it: no single click spends Scrap. */
  private armed = false;

  constructor(stage: HTMLElement, private readonly t: Translate, private readonly touch: boolean, private readonly square: (parent: HTMLElement, it: BagCell) => HTMLElement, private readonly op: (op: StashOp) => boolean, private readonly face: (parent: HTMLElement, id: string) => void) {
    this.panel = make('div', 'wf-b-panel wf-b-stash', stage);
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', t('warfare.stash.title'));
    this.panel.dataset['testid'] = 'wf-stash';
    make('h2', 'wf-b-plaque', this.panel, t('warfare.stash.title'));
    this.tabs = make('div', 'wf-b-stabs', this.panel);
    this.grid = make('div', 'wf-b-grid', this.panel);
    this.grid.dataset['zone'] = 'stash';
    this.kits = make('div', 'wf-b-kits', this.panel);
    this.safe = make('p', 'wf-b-safe', this.panel);
  }

  render(v: StashView): void {
    this.view = v;
    if (!v.kits) this.kitsOn = false;
    this.panel.classList.toggle('wf-b-kitting', this.kitsOn);
    this.panel.style.setProperty('--rows', String(v.rows));
    const lack = this.kitsOn && v.kits!.some(k => k?.lines.some(l => l.lack));
    this.safe.classList.toggle('wf-b-c-poor', lack);
    this.safe.textContent = this.t(lack ? 'warfare.kit.missing' : this.kitsOn ? 'warfare.kit.hint' : this.kept ? 'warfare.stash.kept' : 'warfare.stash.safe');
    if (this.kitsOn) { this.drawKits(v.kits!); return; }
    if (this.want && v.pages[this.want]) { this.page = this.want; this.want = 0; }
    this.page = Math.min(this.page, v.pages.length - 1);
    this.drawTabs(v);
    this.grid.style.setProperty('--cols', String(v.cols));
    this.grid.style.setProperty('--rows', String(v.rows));
    this.grid.replaceChildren(...Array.from({ length: v.cols * v.rows }, () => { const c = document.createElement('div'); c.className = 'wf-b-cell'; return c; }));
    if (v.pages.every(p => !p.length)) make('div', 'wf-b-empty', this.grid, this.t(`warfare.stash.empty.${this.touch ? 'tap' : 'click'}`));
    for (const it of v.pages[this.page]) {
      const b = this.square(this.grid, it);
      layAt(b, it);
      b.dataset['from'] = 'stash';
    }
  }

  get hasKits(): boolean { return !!this.view?.kits; }

  showKits(on: boolean): void { this.kitsOn = on; this.over = -1; }

  /** One row a kit: its pictures (red: you no longer have it), Save, and the one big button. */
  private drawKits(kits: NonNullable<StashView['kits']>): void {
    const t = this.t;
    this.kits.replaceChildren();
    const button = (row: HTMLElement, cls: string, text: string, id: string, press: () => void) => {
      const b = make('button', `wf-b-btn ${cls}`, row, text);
      b.type = 'button';
      b.dataset['testid'] = id;
      b.addEventListener('click', press);
    };
    kits.forEach((kit, n) => {
      const row = make('div', 'wf-b-kit', this.kits);
      row.dataset['testid'] = `wf-kit-${n + 1}`;
      const pics = make('div', 'wf-b-kpics', row);
      const lines = [...kit?.lines ?? []].sort((a, b) => Number(b.lack) - Number(a.lack));
      // A long gun is as wide as two. What has no room is a number at the end; what you lack comes first, so it is seen.
      const wide = (id: string) => (itemDef(id)!.w >= 3 && itemDef(id)!.gun ? 2 : 1), all = lines.reduce((sum, l) => sum + wide(l.id), 0);
      let room = all > KIT_PICS ? KIT_PICS - 1 : KIT_PICS, shown = 0;
      for (const l of lines) {
        if (wide(l.id) > room) break;
        room -= wide(l.id); shown++;
        const p = make('div', `wf-b-kpic${l.lack ? ' wf-b-lack' : ''}${wide(l.id) > 1 ? ' wf-b-kwide' : ''}`, pics), name = t(`warfare.item.${l.id}`);
        p.dataset['id'] = l.id;
        p.title = l.lack ? t('warfare.kit.lack', { name }) : name;
        this.face(p, l.id);
        if (l.qty > 1) make('span', 'wf-b-qty', p, String(l.qty));
      }
      if (shown < lines.length) make('div', 'wf-b-kpic wf-b-kmore', pics, `+${lines.length - shown}`);
      const foot = make('div', 'wf-b-kfoot', row);
      make('span', 'wf-b-kname', foot, t('warfare.kit.name', { n: n + 1 }));
      const save = () => { this.over = -1; this.op({ op: 'kitSave', n }); };
      if (!kit) { button(foot, 'wf-b-kwear', t('warfare.kit.saveNow'), `wf-kit-save-${n + 1}`, save); return; }
      button(foot, 'wf-b-ksave', t(this.over === n ? 'warfare.kit.replace' : 'warfare.kit.save'), `wf-kit-save-${n + 1}`, () => { if (this.over === n) { save(); return; } this.over = n; this.drawKits(kits); });
      button(foot, `wf-b-kwear${kit.on ? ' on' : ''}`, t(kit.on ? 'warfare.kit.on' : 'warfare.kit.wear'), `wf-kit-wear-${n + 1}`, () => { this.over = -1; this.op({ op: 'kitWear', n }); });
    });
  }

  private drawTabs(v: StashView): void {
    const t = this.t;
    this.tabs.replaceChildren();
    v.pages.forEach((_, i) => {
      const b = make('button', `wf-b-btn wf-b-stab${i === this.page ? ' on' : ''}`, this.tabs, String(i + 1));
      b.type = 'button';
      b.dataset['page'] = String(i);
      b.setAttribute('aria-label', t('warfare.stash.page', { n: i + 1 }));
      b.setAttribute('aria-pressed', String(i === this.page));
      b.addEventListener('click', () => this.show(i));
    });
    if (v.next !== null && v.pages.length < STASH_PAGES) {
      const poor = v.scrap < v.next;
      const b = make('button', `wf-b-btn wf-b-stab wf-b-snew${poor ? ' wf-b-c-poor' : ''}`, this.tabs, this.armed ? t('warfare.stash.buyNow', { n: v.next.toLocaleString() }) : t('warfare.stash.more'));
      b.type = 'button';
      b.title = t('warfare.stash.buy', { n: v.next.toLocaleString() });
      b.setAttribute('aria-label', b.title);
      b.setAttribute('aria-disabled', String(poor));
      b.dataset['testid'] = 'wf-stash-buy';
      b.addEventListener('click', () => {
        if (!this.armed) { this.armed = true; this.drawTabs(v); return; }
        this.armed = false;
        this.want = v.pages.length;
        if (poor || !this.op({ op: 'stashPage' })) {
          this.want = 0;
          b.classList.remove('wf-b-shake'); void b.offsetWidth; b.classList.add('wf-b-shake');
        }
      });
    }
    if (this.armed) return; // a phone has no room for both
    const sort = make('button', 'wf-b-btn wf-b-stab wf-b-sort', this.tabs, t('warfare.stash.sort'));
    sort.type = 'button';
    sort.dataset['testid'] = 'wf-stash-sort';
    sort.addEventListener('click', () => this.op({ op: 'stashSort' }));
  }

  /** Turn to a page (also by dragging an item over its tab). */
  show(page: number): void {
    if (!this.view || page === this.page || !this.view.pages[page]) return;
    this.page = page;
    this.armed = false;
    this.render(this.view);
  }

  find(uid: number): BagCell | undefined { return this.view?.pages.flat().find(i => i.uid === uid); }
}

/** Pictures on a kit's one line: what a phone shows at a size you can tell apart. */
const KIT_PICS = 9;
