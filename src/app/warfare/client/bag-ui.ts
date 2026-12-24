/**
 * bag-ui.ts — the Bag screen: plain DOM over the world (like chat-ui.ts), opened with B, Tab or I, or the
 * phone's Bag button. The fight goes on behind it.
 *
 * Layout after Diablo II's inventory and Escape from Tarkov's stash (owner's D2R reference): the body
 * slots on the left as a paper doll, the three gun slots under it with their five attachment sockets,
 * the bag grid on the right, and what lies on the ground at your feet under the grid.
 *
 * One plain action each ("for dummies"): drag to move, R turns, drop on a body slot to wear or hold,
 * drop an attachment on a gun to fit it, drag a fitted one off its socket to take it off, drag out of
 * the window to drop it, right-click (long-press on a phone) to use, fit or take. A hover card shows
 * what it is, its numbers, where it is found and what it is for.
 * The sim decides everything (sim/bag.ts applyBagOp); this only draws and sends BagOps.
 */
import { BLIND_S, BURN_EVERY_S } from '../sim/arms';
import type { BagOp } from '../sim/bag';
import type { Inventory } from '../sim/inventory';
import { type EquipSlot, fits, gunStats, type ItemDef, itemDef, ITEMS, type Mount, MOUNTS, mountsOf, type Rarity } from '../sim/items';
import { WEAPONS } from '../sim/rules';
import { skinDef } from '../sim/skins';
import { STASH, stashable } from '../sim/stash';
import { bagArtVars, loadStonePhoto } from './bag-art';
import { finishSwatch } from './fx/gun-finish';
import { gunGlow } from './gun-style';
import type { Translate } from './social';
import { layAt, StashPage, type StashView } from './stash-ui';

export interface BagCell {
  uid: number; id: string; qty: number; x: number; y: number; w: number; h: number; rot: boolean;
  /** Guns: serial, rounds loaded, fitted attachments by mount. */
  serial?: string; ammo?: number; atts?: Partial<Record<Mount, string>>;
  /** Guns: every kill this gun has made (its war record). */
  kills?: number;
  /** Guns: the skin it wears (sim/skins.ts), none for factory. */
  skin?: string;
  /** Guns: what its owner calls it. */
  name?: string;
}
export interface BagPile { pile: number; of?: string; items: BagCell[] }
export interface BagView {
  cols: number; rows: number; items: BagCell[]; equip: Partial<Record<EquipSlot, BagCell>>;
  ground: BagPile[]; scrap: number; armour: number; armourMax: number; using: string | null; alive: boolean;
  /** Which hand slot is drawn: 0 = Gun I, 1 = the sidearm. */
  hand?: 0 | 1;
}

export interface BagHost {
  view(): BagView;
  /** Bumps whenever the view would change (bag, body, ground nearby). */
  rev(): string;
  /** Worn armour now and its cap: refilled every frame without redrawing the Bag (it regenerates). */
  armour?(): { n: number; max: number };
  op(op: BagOp): boolean;
  /** Mags' side of the counter while you trade with her (the D2 vendor screen). */
  shop?(): VendorView;
  /** Buy or sell with Mags: the same ops as `op`, counted as trade (news, save). */
  trade?(op: BagOp): boolean;
  /** Your stash, while you stand at it in Haven. */
  stash?(): StashView;
  /** The I / II tabs: take that gun in hand (D2's weapon swap). */
  hand?(i: 0 | 1): void;
  /** Look at a gun you wear, on the gun screen (gunsmith.component.ts). */
  inspect?(uid: number): void;
}

/** What the vendor panel shows: her stock, your Scrap and what she pays for each thing in your bag. */
export interface VendorView {
  scrap: number;
  /** Close enough to deal: anywhere inside Haven. */
  open: boolean;
  offers: readonly { id: string; qty: number; price: number }[];
  sells: readonly { uid: number; price: number }[];
}

/** Columns of Mags' grid: the same width as your bag, like a D2 vendor's page. */
const VENDOR_COLS = 10;

export const RARITY_COLOR: Readonly<Record<Rarity, string>> = {
  common: '#b8ae9a', uncommon: '#7fbf6a', rare: '#7fb2ff', epic: '#b884ff', legendary: '#ffb23f',
};

/**
 * Paper doll after Diablo II: Resurrected's inventory (owner's reference): the two weapons as tall
 * columns left and right under I / II tabs, helmet top centre, armour under it, belt under that,
 * gloves bottom-left, boots bottom-right, the two "ring" wells either side of the belt (sidearm and
 * backpack). Our extra clothing layers sit in two narrow bands between the weapons and the centre.
 * Units are cells: [x, y, w, h].
 */
const DOLL: Readonly<Partial<Record<EquipSlot, readonly [number, number, number, number]>>> = {
  // Owner (2026-12-19): equipped guns lie horizontal, in wide wells either side of the helmet, under D2R's I / II tabs.
  gun1: [0, 0.55, 3.6, 1.95], gun2: [6.4, 0.55, 3.6, 1.95],
  head: [4, 0.15, 2, 2], vest: [4, 2.35, 2, 3], belt: [4, 5.55, 2, 1],
  hands: [0, 5.35, 2, 1.2], feet: [8, 5.35, 2, 1.2],
  // The two things a key uses, either side of the vest: a blade lies along its well like the guns do.
  melee: [0, 4.15, 2.3, 1.1], throwable: [8.8, 4.15, 1.2, 1.1],
  sidearm: [2.2, 5.55, 1.6, 1], back: [6.2, 5.55, 1.6, 1],
  eyes: [6.4, 2.85, 1.2, 1.2],
  shoulders: [0, 2.85, 1.2, 1.2], arms: [1.3, 2.85, 1.2, 1.2], torso: [2.6, 2.85, 1.2, 1.2], face: [2.4, 4.2, 1.2, 1.15],
  cape: [7.6, 2.85, 1.2, 1.2], legs: [6.4, 4.2, 1.2, 1.15],
  knees: [8.8, 2.85, 1.2, 1.2],
};
/** Layers D2R has no slot for: their wells show only when worn, or while you carry something they take. */
const EXTRA: ReadonlySet<EquipSlot> = new Set(['shoulders', 'arms', 'torso', 'face', 'cape', 'legs', 'knees']);
const DOLL_H = 6.6;
/** Below this height (px) the inventory lies on its side, like the CSS's phone rules. */
const SHORT_H = 520;
/** Narrower than this, Mags' page and the bag cannot stand side by side. */
const NARROW_W = 600;
/** Rows her goods fill, for sizing the cells on a phone. */
const VENDOR_ROWS = 6;
/** The faint silhouette an empty well shows: the plainest thing that goes there. */
const SIL: Readonly<Partial<Record<EquipSlot, string>>> = {
  gun1: 'ridgeback', gun2: 'ridgeback', sidearm: 'warden', head: 'helmet_combat', vest: 'plate_carrier', belt: 'belt_rig',
  hands: 'gloves_tactical', feet: 'boots_combat', back: 'backpack_assault', eyes: 'goggles', torso: 'jacket_field',
  legs: 'trousers_cargo', knees: 'knee_pads', face: 'mask_shemagh', shoulders: 'gravewarden_pauldrons', arms: 'gravewarden_arms', cape: 'gravewarden_cape',
  melee: 'knife', throwable: 'frag',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

/** Item icons rendered by the Forge (src/assets/warfare/items.json), when they exist. */
let icons: Record<string, string> | null = null;
let iconsReady: Promise<void> | null = null;
function loadIcons(): Promise<void> {
  if (iconsReady) return iconsReady;
  icons = {};
  iconsReady = fetch('/assets/warfare/items.json').then(r => (r.ok ? r.json() : null)).then((m: Record<string, { icon?: string }> | null) => {
    if (!m) return;
    for (const [id, v] of Object.entries(m)) if (v?.icon) icons![id] = v.icon.startsWith('/') ? v.icon : `/${v.icon}`;
  }).catch(() => undefined);
  return iconsReady;
}

interface Drag {
  /** What was pressed: a tap that never moved shows its card on phones. */
  tgt: HTMLElement;
  cell: BagCell; from: 'bag' | 'slot' | 'ground' | 'mount' | 'stash'; pile?: number; slot?: EquipSlot; mount?: Mount; gunUid?: number;
  rot: boolean; gx: number; gy: number; ghost: HTMLElement; moved: boolean; sx: number; sy: number; pointer: number;
}

/** What the quick action (right-click, or hold on phones) does with this item where it lies: see `quick`. */
function quickAction(d: ItemDef, from: string): 'take' | 'detach' | 'use' | 'fit' | 'wear' | 'hold' | null {
  if (from === 'ground') return 'take';
  if (from === 'stash') return null; // one click takes it out: stashLine says so
  if (from === 'mount') return 'detach';
  if (d.med) return 'use';
  if (d.attachment) return 'fit';
  if (from !== 'bag') return null;
  return d.gun || d.melee || d.throwable ? 'hold' : d.gear && d.slot ? 'wear' : null;
}

export class BagPanel {
  private readonly panel: HTMLElement;
  private readonly doll: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly groundPanel: HTMLElement;
  private readonly ground: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly card: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly vendorPanel: HTMLElement;
  private readonly vendor: HTMLElement;
  private trading = false;
  private readonly stash: StashPage;
  private stashing = false;
  private shopView: VendorView | null = null;
  /** Phones: the first tap on a vendor item shows its card, the second buys it. */
  private armed = '';
  private opened = false;
  private painted = false;
  private drawn = '';
  private cell = 56;
  private view: BagView | null = null;
  private drag: Drag | null = null;
  private press = 0;

  constructor(private readonly root: HTMLElement, private readonly host: BagHost, private readonly t: Translate, private readonly touch: boolean) {
    void loadIcons().then(() => { this.drawn = ''; this.update(); });
    root.replaceChildren();
    this.toggle = el('button', 'wf-btn wf-b-toggle', root, t('warfare.bag.button'));
    this.toggle.type = 'button';
    this.toggle.dataset['testid'] = 'wf-bag-toggle';
    this.toggle.addEventListener('click', () => this.setOpen(!this.opened));
    const stage = el('div', 'wf-b-stage', root);

    // Trading with Mags: her goods on the left, your bag on the right (Diablo II's vendor screen).
    this.vendorPanel = el('div', 'wf-b-panel wf-b-vendor', stage);
    this.vendorPanel.setAttribute('role', 'dialog');
    this.vendorPanel.setAttribute('aria-label', t('warfare.shop.title'));
    this.vendorPanel.dataset['testid'] = 'wf-shop';
    el('h2', 'wf-b-plaque', this.vendorPanel, t('warfare.shop.title'));
    this.vendor = el('div', 'wf-b-grid wf-b-vgrid', this.vendorPanel);
    this.vendor.dataset['zone'] = 'vendor';
    this.vendorPanel.addEventListener('contextmenu', e => e.preventDefault());
    this.vendorPanel.addEventListener('pointerdown', e => this.buyAt(e));
    this.vendorPanel.addEventListener('pointerover', e => this.hover(e));
    this.vendorPanel.addEventListener('pointerout', () => { if (!this.drag && !this.touch) this.card.classList.remove('wf-b-card-on'); });

    this.stash = new StashPage(stage, t, touch, (p, it) => this.itemBox(p, it), op => this.act(op), (p, id) => this.face(p, id, 1));

    // What lies at your feet: its own framed panel left of the inventory (where D2R puts the stash).
    this.groundPanel = el('div', 'wf-b-panel wf-b-groundp', stage);
    el('div', 'wf-b-plaque wf-b-plaque-s', this.groundPanel, t('warfare.bag.ground'));
    this.ground = el('div', 'wf-b-ground', this.groundPanel);

    this.panel = el('div', 'wf-b-panel wf-b-main', stage);
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', t('warfare.bag.title'));
    this.panel.dataset['testid'] = 'wf-bag';
    el('h2', 'wf-b-plaque', this.panel, t('warfare.bag.title'));
    const close = el('button', 'wf-b-close', this.panel, '✕');
    close.type = 'button';
    close.setAttribute('aria-label', t('warfare.bag.close'));
    close.addEventListener('click', () => this.setOpen(false));
    const inner = el('div', 'wf-b-inner', this.panel);
    this.doll = el('div', 'wf-b-doll', inner);
    this.doll.addEventListener('pointerdown', e => {
      const tab = (e.target as HTMLElement).closest<HTMLElement>('[data-hand]');
      if (!tab) return;
      e.preventDefault();
      this.host.hand?.(Number(tab.dataset['hand']) as 0 | 1);
      this.drawn = '';
      window.setTimeout(() => this.update(), 120);
    });
    this.grid = el('div', 'wf-b-grid', inner);
    this.grid.dataset['zone'] = 'grid';
    this.foot = el('div', 'wf-b-foot', this.panel);
    this.card = el('div', 'wf-b-card', root);
    this.card.setAttribute('role', 'tooltip');
    for (const p of [this.panel, this.groundPanel, this.stash.panel]) {
      p.addEventListener('contextmenu', e => e.preventDefault());
      p.addEventListener('pointerdown', e => this.down(e));
      p.addEventListener('pointerover', e => this.hover(e));
      p.addEventListener('pointerout', () => { if (!this.drag && !this.touch) this.card.classList.remove('wf-b-card-on'); });
    }
    window.addEventListener('pointermove', this.moveFn);
    window.addEventListener('pointerup', this.upFn);
    window.addEventListener('pointercancel', this.cancelFn);
    this.setOpen(false);
  }

  get isOpen(): boolean { return this.opened; }

  setOpen(on: boolean): void {
    if (!on) { clearTimeout(this.press); this.cancelDrag(); } // closing mid-drag puts nothing down
    // The painted stone, iron and leather are made the first time the inventory opens, not at load.
    if (on && !this.painted) {
      this.painted = true;
      void loadStonePhoto().then(() => { for (const [k, v] of Object.entries(bagArtVars())) this.root.style.setProperty(k, v); });
    }
    this.opened = on;
    if (!on) { this.trading = this.stashing = false; this.armed = ''; }
    this.root.classList.toggle('wf-b-open', on);
    this.beside();
    this.toggle.setAttribute('aria-expanded', String(on));
    this.card.classList.remove('wf-b-card-on');
    this.drawn = '';
    if (on) this.update();
  }

  /** Talk to Mags: the Bag opens with her goods beside it. */
  openTrade(): void {
    this.trading = !!this.host.shop;
    this.stashing = false;
    this.setOpen(true);
  }

  /** Your stash: the Bag opens with it alongside, where Mags' goods would be. */
  openStash(): void {
    this.stashing = !!this.host.stash;
    this.stash.showKits(false);
    this.trading = false;
    this.setOpen(true);
  }

  get isStashing(): boolean { return this.stashing; }

  /** Both use the same room beside the Bag; wf-b-stashing says which of the two pages stands there. */
  private beside(): void {
    this.root.classList.toggle('wf-b-trading', this.trading || this.stashing);
    this.root.classList.toggle('wf-b-stashing', this.stashing);
  }

  /** Do it and draw what came of it. */
  private act(op: BagOp): boolean {
    this.stash.kept = op.op === 'stashAll';
    const ok = this.host.op(op);
    this.card.classList.remove('wf-b-card-on');
    this.drawn = '';
    this.update();
    return ok;
  }

  get isTrading(): boolean { return this.trading; }

  /** R while dragging turns the item. Returns true when the key was used. */
  key(code: string): boolean {
    if (code === 'KeyR' && this.drag) { this.drag.rot = !this.drag.rot; this.sizeGhost(); return true; }
    return false;
  }

  /** Each frame: redraw only when the bag or the ground nearby changed. */
  update(): void {
    if (!this.opened || this.drag) return;
    // Walk out of Haven and Mags stops trading: back to the plain Bag.
    if (this.trading && !this.host.shop!().open) { this.trading = false; this.beside(); this.drawn = ''; }
    if (this.stashing && !this.host.stash!().open) { this.stashing = false; this.beside(); this.drawn = ''; }
    const rev = this.host.rev();
    if (rev === this.drawn) { this.refreshArmour(); return; }
    this.drawn = rev;
    this.view = this.host.view();
    this.render(this.view);
  }

  private armourEl: HTMLElement | null = null;
  private armourShown = '';
  private refreshArmour(): void {
    const a = this.host.armour?.();
    if (!a || !this.armourEl) return;
    const txt = `${Math.round(a.n)} / ${a.max}`;
    if (txt === this.armourShown) return;
    this.armourShown = txt;
    this.armourEl.textContent = this.t('warfare.bag.armour', { n: txt });
  }

  dispose(): void {
    window.removeEventListener('pointermove', this.moveFn);
    window.removeEventListener('pointerup', this.upFn);
    window.removeEventListener('pointercancel', this.cancelFn);
    this.cancelDrag();
  }

  // ── Drawing ────────────────────────────────────────────────────────────

  private render(v: BagView): void {
    const t = this.t;
    // One cell size for doll and grid, as big as the screen allows (D2R's cells are ~58 px at 1080p).
    // On a short screen (a phone on its side) the body and the grid stand side by side instead of stacked.
    // Trading puts Mags' page beside yours (D2); a phone has no room for the body too, so there it is only
    // her goods and your bag: side by side on its side, one above the other upright.
    // Loot at your feet counts as a second page too: on a phone it stands beside your bag instead of under it,
    // so nothing scrolls (the owner's "why do I have to scroll down?").
    const loot = v.ground.length > 0 && !this.trading && !this.stashing;
    const high = this.root.clientHeight || innerHeight, short = high <= SHORT_H, two = this.trading || this.stashing || loot;
    const small = two && (short || innerWidth < NARROW_W), upright = small && !short;
    this.root.classList.toggle('wf-b-looting', loot);
    this.root.classList.toggle('wf-b-wide', small || (short && !two));
    this.root.classList.toggle('wf-b-small', small);
    this.root.classList.toggle('wf-b-upright', upright);
    const fit = small && this.stashing ? Math.floor(upright ? (high - 300) / (STASH.rows + v.rows) : Math.min((high - 168) / STASH.rows, (high - 144) / v.rows))
      : small ? Math.floor(upright ? (high - 230) / (VENDOR_ROWS + v.rows) : (high - 130) / Math.max(VENDOR_ROWS, v.rows))
      : short ? Math.floor((high - 150) / (Math.max(DOLL_H, v.rows) + 0.7)) : Math.floor((high - 300) / (DOLL_H + 0.6 + v.rows));
    const across = upright ? Math.floor((innerWidth - 66) / 10.5) : small ? Math.floor((innerWidth - 130) / 21)
      : two ? Math.floor((innerWidth - (innerWidth > 900 ? 560 : 92)) / 20.8) : Math.floor((innerWidth - (short ? 70 : 40)) / (short ? 21.2 : 10.6));
    this.cell = Math.max(two ? 20 : short ? 18 : this.touch ? 26 : 30, Math.min(58, fit, across));
    this.root.style.setProperty('--cell', `${this.cell}px`);

    this.doll.replaceChildren();
    for (const [slot, box] of Object.entries(DOLL) as [EquipSlot, readonly [number, number, number, number]][]) {
      this.slotBox(this.doll, slot, v.equip[slot], box);
    }
    // I / II tabs over the weapon columns, lit on the gun in hand (D2R's weapon swap tabs).
    for (const [slot, x] of [['gun1', 0], ['gun2', 8]] as const) {
      const tabs = el('div', 'wf-b-tabs', this.doll);
      tabs.style.left = `calc(var(--cell) * ${x})`;
      const inHand = v.hand === 1 ? 1 : 0;
      for (const [i, label] of [[0, 'I'], [1, 'II']] as const) {
        const tab = el('span', `wf-b-tab${inHand === i ? ' on' : ''}${inHand === i && slot === (i ? 'gun2' : 'gun1') ? ' wf-b-inhand' : ''}`, tabs, label);
        tab.dataset['hand'] = String(i);
        tab.setAttribute('role', 'button');
        tab.setAttribute('aria-pressed', String(inHand === i));
      }
    }

    this.grid.replaceChildren();
    this.grid.style.setProperty('--cols', String(v.cols));
    this.grid.style.setProperty('--rows', String(v.rows));
    for (let y = 0; y < v.rows; y++) for (let x = 0; x < v.cols; x++) {
      const c = el('div', 'wf-b-cell', this.grid);
      c.dataset['x'] = String(x); c.dataset['y'] = String(y);
    }
    const guns = (['gun1', 'gun2', 'sidearm'] as const).map(k => v.equip[k]).filter((g): g is BagCell => !!g && !!itemDef(g.id)?.gun);
    for (const it of v.items) {
      const b = this.itemBox(this.grid, it);
      // D2R paints items you can't use red: here, attachments and ammo that fit none of your guns.
      if (guns.length && !usable(it.id, guns)) b.classList.add('wf-b-nofit');
      layAt(b, it);
      b.dataset['from'] = 'bag';
      if (itemDef(it.id)?.gun) b.dataset['gun'] = String(it.uid);
    }

    this.ground.replaceChildren();
    this.groundPanel.classList.toggle('wf-b-has', v.ground.length > 0);
    // One pile at a time, so the panel never scrolls: nearest first, arrows to the others (Fortnite's loot list).
    const at = Math.max(0, v.ground.findIndex(p => p.pile === this.pileShown));
    const p0 = v.ground[at];
    this.pileShown = p0?.pile ?? -1;
    let nav: HTMLElement | null = null;
    if (v.ground.length > 1) {
      nav = el('div', 'wf-b-pnav', this.ground);
      const step = (dir: number, label: string, key: string) => {
        const b = el('button', 'wf-b-pstep', nav!, label);
        b.type = 'button';
        b.setAttribute('aria-label', t(key));
        b.dataset['testid'] = `wf-pile-${dir > 0 ? 'next' : 'prev'}`;
        b.addEventListener('click', () => { this.pileShown = v.ground[(at + dir + v.ground.length) % v.ground.length].pile; this.drawn = ''; this.update(); });
      };
      step(-1, '◀', 'warfare.bag.pilePrev');
      el('span', 'wf-b-pcount', nav, t('warfare.bag.pileOf', { n: at + 1, of: v.ground.length }));
      step(1, '▶', 'warfare.bag.pileNext');
      nav.title = t('warfare.bag.pileOf', { n: at + 1, of: v.ground.length });
    }
    for (const p of p0 ? [p0] : []) {
      const row = el('div', 'wf-b-pile', this.ground);
      if (p.of) el('span', 'wf-b-pile-of', row, t('warfare.loot.bagOf', { name: p.of }));
      const items = el('div', 'wf-b-pile-items', row);
      for (const it of p.items) {
        const b = this.itemBox(items, it, true);
        b.dataset['from'] = 'ground';
        b.dataset['pile'] = String(p.pile);
      }
      // A dead soldier's bag is a lot: one click takes what you need (a loot filter), the rest is one click each.
      const need = p.items.filter(it => wanted(it, v, guns)).map(it => it.uid);
      if (!need.length) continue;
      // With arrows, the button stands between them (one row, so a phone on its side has room for it).
      const all = el('button', 'wf-b-btn wf-b-takeall', row, t(need.length === p.items.length ? 'warfare.bag.takeAll' : 'warfare.bag.takeNeed'));
      all.type = 'button';
      all.dataset['testid'] = 'wf-take-all';
      if (nav) { nav.querySelector('.wf-b-pcount')?.remove(); nav.insertBefore(all, nav.lastChild); }
      all.addEventListener('click', () => {
        if (need.length === p.items.length) { this.take(p.pile); return; }
        // One move at a time, under the server's ten bag moves a second.
        const next = () => {
          const uid = need.shift();
          if (uid === undefined || !this.opened) return;
          this.host.op({ op: 'take', pile: p.pile, uid });
          this.drawn = ''; this.update();
          if (need.length) window.setTimeout(next, 130);
        };
        next();
      });
    }

    if (this.trading) this.renderVendor();
    if (this.stashing) this.stash.render(this.host.stash!());

    this.foot.replaceChildren();
    if (this.stashing) {
      if (this.stash.hasKits) {
        const kits = el('button', `wf-b-btn wf-b-store wf-b-kitsb${this.stash.kitsOn ? ' on' : ''}`, this.foot, t('warfare.kit.title'));
        kits.type = 'button';
        kits.dataset['testid'] = 'wf-kits-open';
        kits.setAttribute('aria-pressed', String(this.stash.kitsOn));
        kits.addEventListener('click', () => { this.stash.showKits(!this.stash.kitsOn); this.drawn = ''; this.update(); });
      }
      const all = el('button', 'wf-b-btn wf-b-store', this.foot, t('warfare.stash.all'));
      all.type = 'button';
      all.dataset['testid'] = 'wf-stash-all';
      all.addEventListener('click', () => { if (!this.act({ op: 'stashAll' })) this.shake(this.foot.querySelector('[data-testid="wf-stash-all"]')); });
    }
    // The way to the gun screen, in words (a click on the gun does the same). It opens on the gun in hand.
    const held = (v.hand === 1 && v.equip.sidearm) || v.equip.gun1 || v.equip.gun2 || v.equip.sidearm;
    if (held && !v.using && !this.trading && !this.stashing && this.host.inspect) {
      const go = el('button', 'wf-b-btn wf-b-smith', this.foot, t('warfare.bag.customize'));
      go.type = 'button';
      go.dataset['testid'] = 'wf-b-smith';
      go.addEventListener('click', () => { this.card.classList.remove('wf-b-card-on'); this.host.inspect!(held.uid); });
    }
    const gold = el('div', 'wf-b-gold', this.foot);
    el('span', 'wf-b-coin', gold);
    el('span', 'wf-b-scrap', gold, v.scrap.toLocaleString()).dataset['testid'] = 'wf-scrap';
    gold.title = t('warfare.bag.scrap', { n: v.scrap });
    this.armourShown = `${Math.round(v.armour)} / ${v.armourMax}`;
    const arm = this.armourEl = el('div', 'wf-b-armour', this.foot, t('warfare.bag.armour', { n: this.armourShown }));
    arm.title = t('warfare.bag.armour', { n: '' });
    if (v.using) el('div', 'wf-b-using', this.foot, t('warfare.bag.using', { name: t(`warfare.item.${v.using}`) }));
    // At Mags' counter, the red things (no gun you carry takes them) go in one click, like a junk sale.
    const sv = this.trading ? this.shopView : null;
    const red = sv ? v.items.filter(i => guns.length && !usable(i.id, guns)).map(i => sv.sells.find(x => x.uid === i.uid)).filter((x): x is { uid: number; price: number } => !!x) : [];
    if (red.length) {
      const sell = el('button', 'wf-b-btn wf-b-sellred', this.foot, t('warfare.shop.sellRed', { n: red.reduce((a, x) => a + x.price, 0) }));
      sell.type = 'button';
      sell.dataset['testid'] = 'wf-sell-red';
      sell.addEventListener('click', () => this.sellAll(red.map(x => x.uid)));
    }
    this.noteEl = el('div', 'wf-b-note', this.foot);
    this.noteEl.setAttribute('role', 'status');
    // A redraw (the fit itself redraws the Bag) keeps the line up until its two seconds are over.
    if (Date.now() < this.noteUntil) this.showNote();
  }

  private noteEl: HTMLElement | null = null;
  private noteTimer = 0;
  /** One short line over the foot (a full bag), gone after two seconds. */
  private noteText = '';
  private noteGood = false;
  private noteUntil = 0;
  private note(text: string, good = false): void {
    this.noteText = text; this.noteGood = good; this.noteUntil = Date.now() + 2000;
    this.showNote();
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.noteEl?.classList.remove('wf-b-note-on'), 2000);
  }
  private showNote(): void {
    const n = this.noteEl;
    if (!n) return;
    n.textContent = this.noteText;
    n.classList.toggle('wf-b-note-good', this.noteGood);
    n.classList.add('wf-b-note-on');
  }

  /** Sell several things, paced under the server's ten bag moves a second. */
  private sellAll(uids: number[]): void {
    const next = () => {
      const uid = uids.shift();
      if (uid === undefined || !this.trading) return;
      this.host.trade?.({ op: 'sell', uid });
      this.drawn = '';
      this.update();
      if (uids.length) window.setTimeout(next, 130);
    };
    next();
  }

  /** Take from the ground; when nothing fits, say so instead of doing nothing. */
  private take(pile: number, uid?: number): void {
    if (!this.host.op(uid === undefined ? { op: 'take', pile } : { op: 'take', pile, uid })) this.note(this.t('warfare.bag.full'));
    this.drawn = '';
    this.update();
  }

  /** Mags' goods packed into her grid at their real sizes; what you can't afford sits on red, as in D2. */
  private renderVendor(): void {
    const v = this.shopView = this.host.shop!();
    this.vendor.replaceChildren();
    const used: boolean[][] = [];
    const free = (x: number, y: number, w: number, h: number) => {
      if (x + w > VENDOR_COLS) return false;
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (used[j]?.[i]) return false;
      return true;
    };
    let rows = 0;
    for (const o of v.offers) {
      const d = itemDef(o.id);
      if (!d) continue;
      let x = 0, y = 0;
      while (!free(x, y, d.w, d.h)) { x++; if (x >= VENDOR_COLS) { x = 0; y++; } }
      for (let j = y; j < y + d.h; j++) for (let i = x; i < x + d.w; i++) (used[j] ??= [])[i] = true;
      rows = Math.max(rows, y + d.h);
      const b = el('div', `wf-b-item wf-b-r-${d.rarity}`, this.vendor);
      b.dataset['buy'] = o.id;
      b.dataset['testid'] = `wf-buy-${o.id}`;
      b.setAttribute('role', 'button');
      b.setAttribute('aria-label', `${this.t(`warfare.item.${o.id}`)} · ${this.t('warfare.shop.price', { n: o.price })}`);
      const poor = !v.open || v.scrap < o.price;
      b.setAttribute('aria-disabled', String(poor));
      if (poor) b.classList.add('wf-b-nofit');
      b.style.setProperty('--rar', RARITY_COLOR[d.rarity]);
      b.style.left = `calc(var(--cell) * ${x})`; b.style.top = `calc(var(--cell) * ${y})`;
      b.style.width = `calc(var(--cell) * ${d.w})`; b.style.height = `calc(var(--cell) * ${d.h})`;
      this.face(b, o.id, d.w);
      if (o.qty > 1) el('span', 'wf-b-qty', b, String(o.qty));
    }
    // As tall as body + bag beside it, so the two pages stand level (D2's vendor page is 10 x 10).
    const bag = this.view?.rows ?? 4, small = this.root.classList.contains('wf-b-small');
    const tall = this.root.classList.contains('wf-b-upright') ? rows : Math.max(rows, small ? bag : Math.floor(DOLL_H + 0.3 + bag));
    this.vendor.style.setProperty('--cols', String(VENDOR_COLS));
    this.vendor.style.setProperty('--rows', String(tall));
    this.vendor.replaceChildren(...Array.from({ length: VENDOR_COLS * tall }, () => { const c = document.createElement('div'); c.className = 'wf-b-cell'; return c; }), ...Array.from(this.vendor.children));
  }

  /** Click (or tap twice on a phone) a vendor item to buy it. */
  private buyAt(e: PointerEvent): void {
    const tgt = (e.target as HTMLElement).closest<HTMLElement>('[data-buy]');
    if (!tgt || !this.host.trade) return;
    e.preventDefault();
    const id = tgt.dataset['buy']!;
    if (this.touch && this.armed !== id) { this.armed = id; this.showCard(tgt); return; }
    this.armed = '';
    const poor = tgt.getAttribute('aria-disabled') === 'true';
    if (poor || !this.host.trade({ op: 'buy', id })) {
      tgt.classList.remove('wf-b-shake'); void tgt.offsetWidth; tgt.classList.add('wf-b-shake');
      this.note(this.t(poor ? 'warfare.shop.poor' : 'warfare.bag.full'));
      return;
    }
    this.card.classList.remove('wf-b-card-on');
    this.drawn = '';
    this.update();
  }

  private slotBox(parent: HTMLElement, slot: EquipSlot, it: BagCell | undefined, [x, y, w, h]: readonly [number, number, number, number]): void {
    const s = el('div', `wf-b-slot wf-b-slot-${slot}${EXTRA.has(slot) && !it ? ' wf-b-extra' : ''}`, parent);
    s.dataset['slot'] = slot;
    s.style.left = `calc(var(--cell) * ${x})`;
    s.style.top = `calc(var(--cell) * ${y})`;
    s.style.width = `calc(var(--cell) * ${w})`;
    s.style.height = `calc(var(--cell) * ${h})`;
    s.title = this.t(`warfare.slot.${slot}`);
    const gun = slot === 'gun1' || slot === 'gun2' || slot === 'sidearm';
    if (!it) {
      el('span', 'wf-b-slot-l', s, this.t(`warfare.slot.${slot}`));
      const sil = SIL[slot] && icons?.[SIL[slot]!];
      if (sil) {
        const img = el('img', 'wf-b-sil', s);
        img.src = sil; img.alt = ''; img.draggable = false;
      }
    } else {
      const b = this.itemBox(s, it);
      b.dataset['from'] = 'slot';
      b.dataset['slot'] = slot;
      if (it.serial) b.dataset['gun'] = String(it.uid);
    }
    // Sockets on a gun, D2R-style: holes over the weapon, filled with what is fitted.
    if (gun && it) {
      const weapon = itemDef(it.id)?.gun?.weapon;
      const socks = el('div', 'wf-b-socks wf-b-socks-s', s);
      for (const m of weapon ? mountsOf(weapon) : MOUNTS) {
        const k = el('div', 'wf-b-sock', socks);
        k.title = this.t(`warfare.mount.${m}`);
        k.dataset['mount'] = m;
        k.dataset['gun'] = String(it.uid);
        const att = it.atts?.[m];
        if (att) {
          k.dataset['att'] = att;
          k.style.setProperty('--rar', RARITY_COLOR[itemDef(att)?.rarity ?? 'common']);
          this.face(k, att, 1);
        }
      }
    }
  }

  /** One item: rarity-tinted cell, icon (or its name), stack count; legendary items glow. */
  private itemBox(parent: HTMLElement, it: BagCell, small = false): HTMLElement {
    const d = itemDef(it.id);
    const b = el('div', `wf-b-item wf-b-r-${d?.rarity ?? 'common'}${small ? ' wf-b-item-s' : ''}`, parent);
    b.dataset['uid'] = String(it.uid);
    b.dataset['id'] = it.id;
    b.style.setProperty('--rar', RARITY_COLOR[d?.rarity ?? 'common']);
    // On the ground: packed into a grid (CSS grid-auto-flow: dense), so a dead soldier's whole bag fits without scrolling.
    if (small) { b.style.gridColumn = `span ${Math.min(it.w, 4)}`; b.style.gridRow = `span ${Math.min(it.h, 3)}`; }
    this.face(b, it.id, it.w);
    this.paint(b, it.skin);
    if (it.qty > 1) el('span', 'wf-b-qty', b, String(it.qty));
    return b;
  }

  private face(b: HTMLElement, id: string, w: number): void {
    const src = icons?.[id] ?? icons?.[itemDef(id)?.id ?? ''];
    if (src) {
      const img = el('img', 'wf-b-icon', b);
      img.src = src; img.alt = this.t(`warfare.item.${itemDef(id)?.id ?? id}`); img.draggable = false;
    } else el('span', `wf-b-name${w <= 1 ? ' wf-b-name-s' : ''}`, b, this.t(`warfare.item.${itemDef(id)?.id ?? id}`));
  }

  /** A painted gun's picture wears its skin, pattern and all; one that glows also shines and twinkles. */
  private paint(b: HTMLElement, skin: string | undefined): void {
    const def = skinDef(skin), img = b.querySelector<HTMLImageElement>('img.wf-b-icon');
    if (!def || !img) return;
    const glow = gunGlow(def.id);
    b.classList.add('wf-b-skinned');
    b.style.cssText += `;--gs-skin:${def.color};${glow ?? ''}`;
    for (const cls of glow ? ['gs-coat', 'gs-shine'] : ['gs-coat']) el('i', `wf-b-icon ${cls}`, b).style.maskImage = `url("${img.src}")`;
    const coat = def.pattern && b.querySelector<HTMLElement>('.gs-coat');
    if (coat) { coat.classList.add('pat'); coat.style.backgroundImage = finishSwatch(def); }
    if (glow) { b.classList.add('gs-glows'); el('i', 'gs-stars', b); }
  }

  // ── Hover card ─────────────────────────────────────────────────────────

  private hover(e: PointerEvent): void {
    if (this.drag) return;
    const tgt = (e.target as HTMLElement).closest<HTMLElement>('[data-uid], [data-att], [data-buy]');
    if (!tgt) { this.card.classList.remove('wf-b-card-on'); return; }
    if (!this.touch) this.showCard(tgt); // on phones a tap shows it (upFn, buyAt)
  }

  private showCard(tgt: HTMLElement): void {
    const buy = tgt.dataset['buy'];
    const id = buy ?? tgt.dataset['id'] ?? tgt.dataset['att']!;
    const cell = buy ? undefined : this.find(Number(tgt.dataset['uid']));
    this.fillCard(id, cell, tgt.dataset['from'] ?? 'mount');
    if (this.stashing && cell) this.stashLine(cell, tgt.dataset['from']);
    if (this.trading) this.priceLine(buy, cell, tgt.dataset['from']);
    const r = tgt.getBoundingClientRect();
    if (buy) {
      // Mags' goods: the card stands to the right of the item, over her panel's edge, never on your bag.
      this.card.classList.add('wf-b-card-on');
      const cw = this.card.offsetWidth, ch = this.card.offsetHeight;
      this.card.style.left = `${Math.max(6, Math.min(innerWidth - cw - 6, r.right + 14))}px`;
      this.card.style.top = `${Math.max(6, Math.min(innerHeight - ch - 6, r.top + r.height / 2 - ch / 2))}px`;
      return;
    }
    // D2R places the card beside the item, on whichever side has room, kept on screen.
    this.card.classList.add('wf-b-card-on');
    const cw = this.card.offsetWidth, ch = this.card.offsetHeight;
    // Never over the panel or its side pillar: the card stands clear to the left of the whole frame.
    const main = this.root.querySelector('.wf-b-main')?.getBoundingClientRect();
    const edge = main && tgt.closest('.wf-b-main') ? Math.min(r.left, main.left - PILLAR_W) : r.left;
    const x = edge - cw - 14 >= 6 ? edge - cw - 14 : Math.min(innerWidth - cw - 6, (main?.right ?? r.right) + 14);
    this.card.style.left = `${x}px`;
    if (this.touch) {
      // Over the panel, above or below the item, never on it.
      this.card.style.left = `${Math.max(6, Math.min(innerWidth - cw - 6, r.left + r.width / 2 - cw / 2))}px`;
      this.card.style.top = `${r.top - ch - 10 >= 6 ? r.top - ch - 10 : Math.min(innerHeight - ch - 6, r.bottom + 10)}px`;
      return;
    }
    this.card.style.top = `${Math.max(6, Math.min(innerHeight - ch - 6, r.top + r.height / 2 - ch / 2))}px`;
  }

  private side: HTMLElement | null = null;
  /** The ground pile the panel shows (one at a time). */
  private pileShown = -1;

  private fillCard(id: string, cell: BagCell | undefined, from: string): void {
    const t = this.t, d = itemDef(id);
    this.card.replaceChildren();
    if (!d) return;
    this.card.style.setProperty('--rar', RARITY_COLOR[d.rarity]);
    el('div', 'wf-b-c-name', this.card, (cell?.name ?? t(`warfare.item.${d.id}`)) + (cell && cell.qty > 1 ? ` x${cell.qty}` : ''));
    el('div', 'wf-b-c-rar', this.card, `${t(`warfare.rarity.${d.rarity}`)} · ${t('warfare.bag.size', { w: d.w, h: d.h })}`);
    const lines = el('ul', 'wf-b-c-lines', this.card);
    const line = (s: string, cls = '') => el('li', cls, lines, s);
    const skin = skinDef(cell?.skin);
    if (skin) line(t('warfare.istat.skin', { v: skin.id.startsWith('day-') ? t('warfare.skin.day') : t(`warfare.skin.${skin.id}`), r: t(`warfare.rarity.${skin.rarity}`) })).style.color = RARITY_COLOR[skin.rarity];
    if (cell?.kills !== undefined) line(t('warfare.istat.kills', { v: cell.kills.toLocaleString() }), 'wf-b-c-kills');
    for (const s of statLines(d, t, cell)) line(s);
    // The rest of the card: one block, so a short screen can stand it beside the numbers.
    const side = this.side = el('div', 'wf-b-c-side', this.card);
    if (from === 'bag' || from === 'ground' || !cell) this.compare(d, cell);
    el('div', 'wf-b-c-found', side, t('warfare.bag.found', { v: t(`warfare.found.${d.found}`) }));
    el('div', 'wf-b-c-use', side, t(`warfare.use.${d.use}`));
    const act = this.trading ? null : quickAction(d, from); // trading, the card's last line is the price
    // A part none of your guns takes says so, instead of promising a fit that then does nothing.
    const guns = this.carried();
    if (act === 'fit' && guns.length && !usable(d.id, guns)) { el('div', 'wf-b-c-act wf-b-c-poor', side, t('warfare.bag.noFit')); return; }
    if (act) el('div', 'wf-b-c-act', side, t(this.touch ? 'warfare.bag.hold' : 'warfare.bag.rightClick', { act: t(`warfare.bag.act.${act}`) }));
  }

  /**
   * Diablo IV's comparison: a gun, a piece of gear or a blade you could take shows, under its own numbers,
   * how it stands against what you carry in the slot it would go to (green better, red worse).
   */
  private compare(d: ItemDef, cell: BagCell | undefined): void {
    const v = this.view, t = this.t;
    if (!v || !d.slot || d.attachment) return;
    const slot: EquipSlot | undefined = d.gun ? (d.slot === 'sidearm' ? 'sidearm' : v.equip.gun2 ? 'gun1' : 'gun2') : (d.gear || d.melee) ? d.slot as EquipSlot : undefined;
    if (!slot) return;
    const worn = v.equip[slot];
    const box = el('div', 'wf-b-c-cmp', this.side ?? this.card);
    if (!worn) { el('div', 'wf-b-c-cmp-h', box, t('warfare.cmp.empty', { slot: t(`warfare.slot.${slot}`) })); return; }
    const w = itemDef(worn.id);
    if (!w) return;
    const rows = compareRows(d, cell, w, worn);
    if (!rows.length) return;
    el('div', 'wf-b-c-cmp-h', box, t('warfare.cmp.vs', { name: t(`warfare.item.${w.id}`) }));
    for (const [key, diff, digits, lowBetter] of rows) {
      if (Math.abs(diff) < 10 ** -digits / 2) continue;
      const good = lowBetter ? diff < 0 : diff > 0;
      el('div', `wf-b-c-d ${good ? 'wf-b-c-up' : 'wf-b-c-down'}`, box, `${good ? '▲' : '▼'} ${t(`warfare.cmp.${key}`)} ${diff > 0 ? '+' : '−'}${Math.abs(diff).toFixed(digits)}`);
    }
    if (box.childElementCount === 1) el('div', 'wf-b-c-d', box, t('warfare.cmp.same'));
  }

  /** At the stash: what one click does with it. */
  private stashLine(cell: BagCell, from: string | undefined): void {
    const act = from === 'stash' ? 'take' : from === 'bag' && stashable(cell.id) ? 'put' : null;
    if (act) el('div', 'wf-b-c-act', this.side ?? this.card, this.t(`warfare.stash.${this.touch ? 'tap' : 'click'}.${act}`));
  }

  private shake(b: Element | null): void {
    if (!(b instanceof HTMLElement)) return;
    b.classList.remove('wf-b-shake'); void b.offsetWidth; b.classList.add('wf-b-shake');
  }

  /** D2's last card line at a vendor: what it costs, or what she pays for yours. */
  private priceLine(buy: string | undefined, cell: BagCell | undefined, from: string | undefined): void {
    const v = this.shopView, t = this.t;
    if (!v) return;
    if (buy) {
      const o = v.offers.find(x => x.id === buy);
      if (!o) return;
      el('div', `wf-b-c-cost${v.scrap < o.price ? ' wf-b-c-poor' : ''}`, this.side ?? this.card, t('warfare.shop.cost', { n: o.price }));
      el('div', 'wf-b-c-act', this.side ?? this.card, t(this.touch ? 'warfare.shop.tapBuy' : 'warfare.shop.clickBuy'));
      return;
    }
    if (!cell || from !== 'bag') return;
    const price = v.sells.find(x => x.uid === cell.uid)?.price ?? 0;
    el('div', `wf-b-c-cost${price ? '' : ' wf-b-c-poor'}`, this.card, price ? t('warfare.shop.value', { n: price }) : t('warfare.shop.noSale'));
    if (price) el('div', 'wf-b-c-act', this.side ?? this.card, t(this.touch ? 'warfare.shop.tapSell' : 'warfare.shop.clickSell'));
  }

  private find(uid: number): BagCell | undefined {
    const v = this.view;
    if (!v || !Number.isFinite(uid)) return undefined;
    return v.items.find(i => i.uid === uid) ?? Object.values(v.equip).find(i => i?.uid === uid) ?? v.ground.flatMap(p => p.items).find(i => i.uid === uid) ?? (this.stashing ? this.stash.find(uid) : undefined);
  }

  // ── Dragging ───────────────────────────────────────────────────────────

  private down(e: PointerEvent): void {
    if (this.drag) return; // a second finger while one is dragging
    const tgt = (e.target as HTMLElement).closest<HTMLElement>('[data-uid], [data-att]');
    if (!tgt) return;
    e.preventDefault();
    const gunUid = tgt.dataset['gun'] ? Number(tgt.dataset['gun']) : undefined;
    let cell: BagCell | undefined;
    let from: Drag['from'];
    if (tgt.dataset['att'] && !tgt.dataset['uid']) {
      const att = tgt.dataset['att']!;
      const d = itemDef(att)!;
      cell = { uid: -1, id: att, qty: 1, x: 0, y: 0, w: d.w, h: d.h, rot: false };
      from = 'mount';
    } else {
      cell = this.find(Number(tgt.dataset['uid']));
      from = (tgt.dataset['from'] as Drag['from']) ?? 'bag';
    }
    if (!cell) return;
    if (e.button === 2) { this.quick(cell, from, tgt); return; }
    // Ctrl + click: drop it at your feet (quick drop).
    if (e.ctrlKey && from === 'bag' && !this.trading && !this.stashing) { this.host.op({ op: 'drop', uid: cell.uid }); this.drawn = ''; this.update(); return; }
    const r = tgt.getBoundingClientRect();
    // The ghost lives on <body> (outside the component's styles), so it carries its own.
    const ghost = el('div', 'wf-b-ghost', document.body);
    Object.assign(ghost.style, {
      position: 'fixed', zIndex: '60', pointerEvents: 'none', display: 'grid', placeItems: 'center', opacity: '0.85',
      background: 'rgba(10,12,30,0.55)', outline: `1px solid ${RARITY_COLOR[itemDef(cell.id)?.rarity ?? 'common']}`,
      color: '#e8dcc4', font: '600 13px Alegreya, Georgia, serif', textAlign: 'center', boxSizing: 'border-box',
      filter: 'drop-shadow(0 6px 10px rgba(0,0,0,0.9))',
    });
    this.face(ghost, cell.id, cell.w);
    const gi = ghost.querySelector('img');
    if (gi) Object.assign(gi.style, { width: '100%', height: '100%', objectFit: 'contain' });
    this.drag = {
      cell, from, pile: tgt.dataset['pile'] ? Number(tgt.dataset['pile']) : undefined, slot: tgt.dataset['slot'] as EquipSlot | undefined,
      mount: tgt.dataset['mount'] as Mount | undefined, gunUid, rot: cell.rot,
      gx: from === 'bag' || from === 'stash' ? Math.floor((e.clientX - r.left) / this.cell) : 0, gy: from === 'bag' || from === 'stash' ? Math.floor((e.clientY - r.top) / this.cell) : 0,
      ghost, tgt, moved: false, sx: e.clientX, sy: e.clientY, pointer: e.pointerId,
    };
    this.sizeGhost();
    this.placeGhost(e.clientX, e.clientY);
    this.root.classList.toggle('wf-b-dragatt', !!itemDef(cell.id)?.attachment);
    const wear = itemDef(cell.id)?.gear ? itemDef(cell.id)?.slot : undefined;
    if (wear) { this.root.classList.add('wf-b-draggear'); this.doll.querySelector(`[data-slot="${wear}"]`)?.classList.add('wf-b-target'); }
    this.card.classList.remove('wf-b-card-on');
    // Phones: holding still is the right-click.
    if (this.touch) {
      clearTimeout(this.press);
      this.press = window.setTimeout(() => {
        const d = this.drag;
        if (d && !d.moved) { this.cancelDrag(); if (this.stashing && tgt.isConnected) this.showCard(tgt); else this.quick(d.cell, d.from, tgt); }
      }, 480);
    }
  }

  private readonly moveFn = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 6) d.moved = true;
    this.placeGhost(e.clientX, e.clientY);
    // Over another page's tab: that page opens, to put it down there.
    if (this.stashing && d.moved) { const tab = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-page]'); if (tab) this.stash.show(Number(tab.dataset['page'])); }
  };

  /** The browser took the pointer (a scroll, a call): the item goes back where it was. */
  private readonly cancelFn = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.pointer) return;
    clearTimeout(this.press);
    this.cancelDrag();
  };

  private readonly upFn = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    clearTimeout(this.press);
    this.cancelDrag();
    if (!d.moved) {
      // At Mags' counter one click sells it (a phone taps twice: the first shows what she pays).
      if (this.trading && d.from === 'bag' && this.host.trade) {
        const key = `sell:${d.cell.uid}`;
        if (this.touch && this.armed !== key) { this.armed = key; if (d.tgt.isConnected) this.showCard(d.tgt); return; }
        this.armed = '';
        this.card.classList.remove('wf-b-card-on');
        if (!this.host.trade({ op: 'sell', uid: d.cell.uid })) d.tgt.classList.add('wf-b-shake');
        this.drawn = '';
        this.update();
        return;
      }
      // At the stash one click (or tap) moves it across, either way.
      if (this.stashing && (d.from === 'stash' || d.from === 'bag')) {
        const { uid } = d.cell;
        if (!this.act(d.from === 'stash' ? { op: 'unstash', uid } : { op: 'stash', uid, page: this.stash.page })) this.shake(this.root.querySelector(`.wf-b-grid [data-uid="${uid}"]`));
        return;
      }
      // Quick loot: one click (or tap) on something on the ground puts it in your bag.
      if (d.from === 'ground' && d.pile !== undefined) {
        this.card.classList.remove('wf-b-card-on');
        this.take(d.pile, d.cell.uid);
        return;
      }
      // A gun you wear: one click opens it on the gun screen.
      if (!this.trading && d.from === 'slot' && itemDef(d.cell.id)?.gun && this.host.inspect) {
        this.card.classList.remove('wf-b-card-on');
        this.host.inspect(d.cell.uid);
        return;
      }
      if (this.touch && d.tgt.isConnected) this.showCard(d.tgt);
      return;
    }
    const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    this.dropAt(d, under, e.clientX, e.clientY);
    this.drawn = '';
    this.update();
  };

  private cancelDrag(): void {
    this.root.classList.remove('wf-b-dragatt', 'wf-b-draggear');
    this.doll.querySelectorAll('.wf-b-target').forEach(e => e.classList.remove('wf-b-target'));
    this.drag?.ghost.remove();
    this.drag = null;
  }

  private sizeGhost(): void {
    const d = this.drag!;
    const [w, h] = d.rot ? [d.cell.h, d.cell.w] : [d.cell.w, d.cell.h];
    d.ghost.style.width = `${w * this.cell}px`;
    d.ghost.style.height = `${h * this.cell}px`;
  }

  private placeGhost(x: number, y: number): void {
    const d = this.drag!;
    d.ghost.style.left = `${x - (d.gx + 0.5) * this.cell}px`;
    d.ghost.style.top = `${y - (d.gy + 0.5) * this.cell}px`;
  }

  private dropAt(d: Drag, under: HTMLElement | null, cx: number, cy: number): void {
    const op = (o: BagOp) => this.host.op(o);
    const slotEl = under?.closest<HTMLElement>('[data-slot]');
    const gunEl = under?.closest<HTMLElement>('[data-gun]');
    // Anywhere on the inventory panel keeps it; the ground panel or the world drops it.
    const inPanel = !!under?.closest('.wf-b-main');
    const def = itemDef(d.cell.id);

    // Onto Mags' panel while trading: sold (D2's vendor takes what you drop on her page).
    if (this.trading && under?.closest('.wf-b-vendor')) {
      if (d.from === 'bag') this.host.trade?.({ op: 'sell', uid: d.cell.uid });
      return;
    }
    if (d.from === 'stash') { this.outOfStash(d, under, slotEl, gunEl, cx, cy); return; }
    const page = this.stashing && d.from !== 'mount' && d.from !== 'ground' ? under?.closest('.wf-b-stash') : null;
    if (page) {
      const tab = under!.closest<HTMLElement>('[data-page]');
      op({ op: 'stash', uid: d.cell.uid, page: tab ? Number(tab.dataset['page']) : this.stash.page, ...(under!.closest('[data-zone="stash"]') ? { ...this.cellAt(this.stash.grid, d, cx, cy), rot: d.rot } : {}) });
      return;
    }
    if (d.from === 'mount') {
      // Off a socket: into the bag (anywhere on the panel).
      if (d.gunUid !== undefined && d.mount && inPanel) op({ op: 'detach', gun: d.gunUid, mount: d.mount });
      return;
    }
    if (d.from === 'ground') {
      if (!inPanel || d.pile === undefined) return;
      if (!op({ op: 'take', pile: d.pile, uid: d.cell.uid })) { this.note(this.t('warfare.bag.full')); return; }
      if (slotEl) op({ op: 'equip', uid: d.cell.uid, slot: slotEl.dataset['slot'] as EquipSlot });
      return;
    }
    // An attachment onto a gun (in a body slot or in the bag).
    if (def?.attachment && gunEl) { this.attach(d.cell.uid, d.cell.id, Number(gunEl.dataset['gun'])); return; }
    if (slotEl && slotEl.dataset['slot'] !== d.slot) { op({ op: 'equip', uid: d.cell.uid, slot: slotEl.dataset['slot'] as EquipSlot }); return; }
    if (under?.closest('[data-zone="grid"]')) {
      op({ op: 'move', uid: d.cell.uid, ...this.cellAt(this.grid, d, cx, cy), rot: d.rot });
      return;
    }
    if (!inPanel) op({ op: 'drop', uid: d.cell.uid });
  }

  /** The cell of a grid that the dragged item's corner is over. */
  private cellAt(grid: HTMLElement, d: Drag, cx: number, cy: number): { x: number; y: number } {
    const r = grid.getBoundingClientRect();
    return { x: Math.floor((cx - r.left) / this.cell) - d.gx, y: Math.floor((cy - r.top) / this.cell) - d.gy };
  }

  /** Dragged out of the stash: about on its page, into the bag, onto the body or a gun. Anywhere else it stays. */
  private outOfStash(d: Drag, under: HTMLElement | null, slotEl: HTMLElement | null | undefined, gunEl: HTMLElement | null | undefined, cx: number, cy: number): void {
    const { uid } = d.cell, op = (o: BagOp) => this.host.op(o);
    if (under?.closest('[data-zone="stash"]')) { op({ op: 'stashMove', uid, page: this.stash.page, ...this.cellAt(this.stash.grid, d, cx, cy), rot: d.rot }); return; }
    if (!under?.closest('.wf-b-main')) return;
    const fit = !!itemDef(d.cell.id)?.attachment && !!gunEl;
    if (under.closest('[data-zone="grid"]') && !fit) { op({ op: 'unstash', uid, ...this.cellAt(this.grid, d, cx, cy), rot: d.rot }); return; }
    if (!op({ op: 'unstash', uid })) return;
    if (fit) op({ op: 'attach', uid, gun: Number(gunEl!.dataset['gun']) });
    else if (slotEl) op({ op: 'equip', uid, slot: slotEl.dataset['slot'] as EquipSlot });
  }

  /** Right-click / long-press: the obvious action for that item. */
  /** The guns you carry (hands and sidearm). */
  private carried(): BagCell[] {
    const e = this.view?.equip;
    return e ? [e.gun1, e.sidearm, e.gun2].filter((g): g is BagCell => !!g) : [];
  }

  /** Fit a part on a gun, saying what happened: "Suppressor fitted", or why it can't go on. */
  private attach(uid: number, id: string, gunUid: number): void {
    const gun = this.carried().find(g => g.uid === gunUid) ?? this.view?.items.find(g => g.uid === gunUid);
    const part = this.t(`warfare.item.${itemDef(id)?.id ?? id}`);
    if (!gun || !fitsGun(id, gun)) { this.note(this.t('warfare.bag.noFitThis', { part })); return; }
    if (!this.host.op({ op: 'attach', uid, gun: gunUid })) { this.note(this.t('warfare.bag.noFitThis', { part })); return; }
    this.note(this.t('warfare.bag.fitted', { part }), true);
  }

  private quick(cell: BagCell, from: Drag['from'], tgt: HTMLElement): void {
    const d = itemDef(cell.id);
    const op = (o: BagOp) => this.host.op(o);
    if (from === 'stash') op({ op: 'unstash', uid: cell.uid });
    else if (from === 'ground') { this.take(Number(tgt.dataset['pile']), cell.uid); return; }
    else if (from === 'mount') { const g = tgt.dataset['gun']; if (g) op({ op: 'detach', gun: Number(g), mount: tgt.dataset['mount'] as Mount }); }
    else if (d?.med) op({ op: 'use', uid: cell.uid });
    else if (d?.attachment) {
      const v = this.view!;
      const target = [v.equip.gun1, v.equip.sidearm, v.equip.gun2].find(g => g && fitsGun(cell.id, g));
      if (target) this.attach(cell.uid, cell.id, target.uid);
      else this.note(this.t('warfare.bag.noFit'));
    } else if (d?.gun && from === 'bag') op({ op: 'equip', uid: cell.uid, slot: d.slot === 'sidearm' ? 'sidearm' : this.view?.equip.gun2 ? 'gun1' : 'gun2' });
    else if ((d?.gear || d?.melee || d?.throwable) && d.slot && from === 'bag') op({ op: 'equip', uid: cell.uid, slot: d.slot as EquipSlot });
    this.drawn = '';
    this.update();
  }
}

/** Attachments and ammo are usable when they fit one of the guns carried; everything else always is. */
/** How far the gothic pillar stands out to the left of the panel (warfare.component.css .wf-b-main::after). */
const PILLAR_W = 100;

function usable(id: string, guns: BagCell[]): boolean {
  const d = itemDef(id);
  if (d?.attachment) return guns.some(g => fitsGun(id, g));
  if (d?.kind === 'ammo') return guns.some(g => `ammo_${WEAPONS[itemDef(g.id)!.gun!.weapon].calibre}` === d.id);
  return true;
}

/**
 * What "Take what you need" picks up from a pile: rounds, meds, grenades and Scrap; attachments one of your
 * guns takes; a gun or gear only for an empty slot, or gear with more armour or bag rows than what you wear.
 */
export function wanted(it: BagCell, v: BagView, guns: BagCell[]): boolean {
  const d = itemDef(it.id);
  if (!d) return false;
  if (d.kind === 'ammo' || d.kind === 'attachment') return !guns.length || usable(it.id, guns);
  if (d.gun) return d.slot === 'sidearm' ? !v.equip.sidearm : !v.equip.gun1 || !v.equip.gun2;
  if ((d.gear || d.melee) && d.slot) {
    const worn = v.equip[d.slot as EquipSlot], w = worn && itemDef(worn.id);
    if (!w) return true;
    return (d.gear?.armour ?? 0) > (w.gear?.armour ?? 0) || (d.gear?.bagRows ?? 0) > (w.gear?.bagRows ?? 0);
  }
  return true; // meds, grenades, valuables, sacks
}

function fitsGun(attId: string, gun: BagCell): boolean {
  const g = itemDef(gun.id)?.gun;
  return !!g && fits(attId, g.weapon);
}

/** The numbers a hover card shows for an item (guns with their fitted attachments). */
export function statLines(d: ItemDef, t: Translate, cell?: BagCell): string[] {
  const out: string[] = [];
  if (d.gun) {
    const w = WEAPONS[d.gun.weapon];
    const st = gunStats(d.gun.weapon, Object.values(cell?.atts ?? {}) as string[]);
    out.push(t('warfare.istat.damage', { v: w.pellets ? `${w.pellets} x ${w.damage}` : w.damage }));
    out.push(t('warfare.istat.rate', { v: (1 / w.interval).toFixed(1) }));
    out.push(t('warfare.istat.mag', { v: cell?.ammo !== undefined ? `${cell.ammo} / ${st.magazine}` : st.magazine }));
    out.push(t('warfare.istat.range', { v: Math.round(st.range / 16) }));
    out.push(t('warfare.istat.reload', { v: st.reloadS.toFixed(1) }));
    for (const m of MOUNTS) { const a = cell?.atts?.[m]; if (a) out.push(`${t(`warfare.mount.${m}`)}: ${t(`warfare.item.${a}`)}`); }
  }
  if (d.attachment) {
    const fx = d.attachment.fx;
    for (const k of ['spreadMul', 'rangeMul', 'reloadMul', 'noiseMul', 'handlingMul', 'viewMul'] as const) {
      const v = fx[k];
      if (v !== undefined) out.push(`${t(`warfare.fx.${k}`)} ${v < 1 ? '−' : '+'}${Math.round(Math.abs(1 - v) * 100)}%`);
    }
    if (fx.magPct) out.push(`${t('warfare.fx.magPct')} +${Math.round(fx.magPct * 100)}%`);
    if (fx.silenced) out.push(t('warfare.fx.silenced'));
    if (fx.light) out.push(t('warfare.fx.light'));
    if (fx.laser) out.push(t('warfare.fx.laser'));
    if (fx.heartbeat) out.push(t('warfare.fx.heartbeat'));
    out.push(t('warfare.bag.fits', { v: d.attachment.fits.map(c => t(`warfare.class.${c}`)).join(', ') }));
  }
  if (d.gear?.armour) out.push(t('warfare.istat.armour', { v: d.gear.armour }));
  if (d.gear?.bagRows) out.push(t('warfare.istat.rows', { v: d.gear.bagRows }));
  if (d.gear?.nightVision) out.push(t('warfare.fx.nightVision'));
  if (d.gear?.thermal) out.push(t('warfare.fx.thermal'));
  if (d.melee) {
    out.push(t('warfare.istat.damage', { v: d.melee.damage }));
    out.push(t('warfare.istat.swings', { v: (1 / d.melee.every).toFixed(1) }));
    out.push(t('warfare.istat.range', { v: (d.melee.reach / 16).toFixed(1) }));
    if (d.melee.sweep > 1) out.push(t('warfare.istat.sweep', { v: d.melee.sweep }));
  }
  if (d.throwable) {
    const { does, damage, radius, lasts, range } = d.throwable;
    if (does === 'blast') out.push(t('warfare.istat.damage', { v: damage }));
    if (does === 'fire') out.push(t('warfare.istat.burn', { v: damage / BURN_EVERY_S, s: lasts }));
    if (does === 'noise') out.push(t('warfare.istat.calls', { s: lasts }));
    if (does === 'smoke') out.push(t('warfare.istat.hides', { s: lasts }));
    if (does === 'flash') out.push(t('warfare.istat.blinds', { s: BLIND_S }));
    out.push(t('warfare.istat.around', { v: Math.round(radius / 16) }));
    out.push(t('warfare.istat.range', { v: Math.round(range / 16) }));
  }
  if (d.med && d.med.heal) out.push(t('warfare.istat.heal', { v: d.med.heal, s: d.med.useS }));
  if (d.scrap) out.push(t('warfare.istat.scrap', { v: d.scrap * (cell?.qty ?? 1) }));
  return out;
}

/** [stat, this minus worn, decimals, lower is better] for the comparison lines on a hover card. */
export function compareRows(d: ItemDef, cell: BagCell | undefined, w: ItemDef, worn: BagCell): [string, number, number, boolean][] {
  if (d.gun && w.gun) {
    const gs = (def: ItemDef, c?: BagCell) => {
      const g = WEAPONS[def.gun!.weapon], st = gunStats(def.gun!.weapon, Object.values(c?.atts ?? {}) as string[]);
      return { dps: (g.damage * (g.pellets || 1)) / g.interval, mag: st.magazine, range: st.range / 16, reload: st.reloadS };
    };
    const a = gs(d, cell), b = gs(w, worn);
    return [['dps', a.dps - b.dps, 0, false], ['mag', a.mag - b.mag, 0, false], ['range', a.range - b.range, 0, false], ['reload', a.reload - b.reload, 1, true]];
  }
  if (d.melee && w.melee) return [['damage', d.melee.damage - w.melee.damage, 0, false], ['swings', 1 / d.melee.every - 1 / w.melee.every, 1, false]];
  if (d.gear && w.gear) return [['armour', (d.gear.armour ?? 0) - (w.gear.armour ?? 0), 0, false], ['rows', (d.gear.bagRows ?? 0) - (w.gear.bagRows ?? 0), 0, false]];
  return [];
}

/** The view of a soldier's bag for this screen (sizes as the sim counts them). */
export function cellsOf(inv: Inventory, size: (uid: number) => [number, number], extra: (uid: number) => Partial<BagCell>): { items: BagCell[]; equip: Partial<Record<EquipSlot, BagCell>> } {
  const mk = (uid: number, x: number, y: number, rot: boolean): BagCell => {
    const it = inv.items.get(uid)!;
    const [w, h] = size(uid);
    return { uid, id: it.id, qty: it.qty, x, y, w, h, rot, ...extra(uid) };
  };
  const equip: Partial<Record<EquipSlot, BagCell>> = {};
  for (const [slot, uid] of Object.entries(inv.equip) as [EquipSlot, number][]) equip[slot] = mk(uid, 0, 0, false);
  return { items: inv.bag.map(p => mk(p.uid, p.x, p.y, p.rot)), equip };
}

