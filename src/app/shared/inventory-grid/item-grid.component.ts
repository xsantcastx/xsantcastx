/**
 * item-grid.component.ts — one D2 / PoE2 grid: the satchel, or a Vault tab (docs/design/inventory-grid.md §3).
 *
 * Draws a GridView (inventory-grid.ts): the empty cells, each piece at its cell covering its footprint, a pile's count.
 * Every piece is a drag source (item-drag.service.ts) and the grid is a drop target: while something is over it, the
 * cells it would cover light up (brass when it fits, berry when it does not). A drop of a grid piece or a worn piece
 * is handled here (InventoryService.moveTo / unequipTo); anything else (a shop's offer, later) goes to `extraDrop`.
 *
 * Hover (a mouse) shows the item card; a click or a tap SELECTS the piece (tap-to-move, owner 2026-10-26: highlighted,
 * then a tap on a cell, the Vault, a well or the belt moves it; a tap on it again lets go) and opens its options card;
 * a right-click opens the card only; a mouse drag still drags; a long-press still picks it up.
 */
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnChanges, Output, inject } from '@angular/core';
import { InventoryService, type GridMoveResult } from '../rpg/inventory.service';
import { dropCell, dropFits, type ContainerId, type GridView, type Piece } from '../rpg/inventory-grid';
import { DropTargetDirective } from './drop-target.directive';
import { ItemDragService, type DragHeld, type DropTarget } from './item-drag.service';
import { SocketingService, type SocketDrop } from '../enchanting/socketing.service';
import { isRuneStack } from '../rune-forge/rune-stack';
import { PAGE_COLS, onPage } from './grid-pages';

/** How a piece looks (the host knows the art and names). */
export interface PieceLook { name: string; art: string; mark: string; tone: string | null; item?: import('../rpg/item.model').GameItem }

export interface GridPick { piece: Piece; el: HTMLElement; ev: Event }

@Component({
  selector: 'app-item-grid',
  standalone: true,
  imports: [DropTargetDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ig" role="grid" [attr.aria-label]="label" [attr.data-grid]="container" [attr.data-cols]="view.w" [attr.data-rows]="view.h"
         [attr.data-page]="page" [style.--cols]="shownCols" [style.--rows]="view.h" [appDropTarget]="target"
         (pointerdown)="swipeStart($event)" (pointerup)="swipeEnd($event)" (pointercancel)="swipe = null">
      @for (c of cells; track c) { <span class="ig-cell" aria-hidden="true"></span> }
      @if (preview; as pv) {
        <i class="ig-preview" [class.is-ok]="pv.ok" [style.--x]="pv.x" [style.--y]="pv.y" [style.--w]="pv.w" [style.--h]="pv.h" aria-hidden="true"></i>
      }
      @for (p of shownPieces; track p.key) {
        @let look = lookOf(p);
        <button type="button" class="ig-piece pocket" role="gridcell" [attr.data-piece]="p.key" [attr.data-cell]="p.cell" [attr.data-ids]="p.ids.join(',') || null"
                [attr.data-stack]="p.stackKey ?? null" [attr.data-qty]="p.qty" [attr.data-w]="p.w" [attr.data-h]="p.h"
                [class.is-held]="heldKey === p.key && !selecting" [class.is-sel]="heldKey === p.key && selecting" [attr.aria-pressed]="heldKey === p.key && selecting ? true : null" [class.is-new]="newKeys.has(p.key)" [class.is-picked]="pickedKey === p.key"
                [style.--x]="p.cell % view.w - colOff" [style.--y]="row(p.cell)" [style.--w]="p.w" [style.--h]="p.h" [style.--rim]="look.tone"
                [attr.aria-label]="look.name + (p.qty > 1 ? ', ' + p.qty : '')"
                (pointerdown)="press($event, p, look)" (click)="tapPiece($event, p, look)"
                (contextmenu)="$event.preventDefault(); pick.emit({ piece: p, el: $any($event.currentTarget), ev: $event })"
                (pointerenter)="hover.emit({ piece: p, ev: $event })" (pointermove)="hoverMove.emit($event)" (pointerleave)="unhover.emit()">
          @if (look.art) { <img [src]="look.art" alt="" draggable="false"> } @else { <em>{{ look.mark }}</em> }
          @if (p.qty > 1) { <b class="ig-qty">{{ p.qty }}</b> }
        </button>
      }
    </div>
  `,
  styles: [`
    :host { display: block; --cell: clamp(24px, calc(100cqi / 10), 38px); }
    .ig {
      position: relative; display: grid; width: calc(var(--cols) * var(--cell)); height: calc(var(--rows) * var(--cell));
      grid-template-columns: repeat(var(--cols), var(--cell)); grid-auto-rows: var(--cell);
      background: var(--cozy-well); box-shadow: 0 0 0 1px var(--cozy-wood-3), 0 0 0 3px var(--cozy-wood-0), 0 0 0 4px color-mix(in srgb, var(--cozy-wood-hi) 35%, transparent);
      touch-action: pan-y; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    }
    /* Diablo II's grid: black cells ruled in dull bronze; a thing lies on midnight blue. */
    .ig-cell { border-right: 1px solid var(--ig-rule, color-mix(in srgb, var(--cozy-brass-lo) 55%, var(--cozy-wood-1))); border-bottom: 1px solid var(--ig-rule, color-mix(in srgb, var(--cozy-brass-lo) 55%, var(--cozy-wood-1))); }
    .ig-piece {
      position: absolute; left: calc(var(--x) * var(--cell)); top: calc(var(--y) * var(--cell));
      width: calc(var(--w) * var(--cell)); height: calc(var(--h) * var(--cell)); min-width: 0; min-height: 0; padding: 2px; margin: 0;
      display: grid; place-items: center; cursor: grab; font: inherit; color: var(--cozy-cream);
      /* The clear edge lets the ruled line show; the target stays a whole cell. */
      background: color-mix(in srgb, var(--cozy-mana-lo) 42%, var(--cozy-well)) padding-box; border: 0 solid transparent; border-width: 0 1px 1px 0;
      box-shadow: inset 0 -2px 0 0 color-mix(in srgb, var(--rim, transparent) 60%, transparent);
      -webkit-touch-callout: none;
    }
    .ig-piece:hover, .ig-piece:focus-visible, .ig-piece.is-picked { outline: 0; background: color-mix(in srgb, var(--cozy-leaf) 42%, var(--cozy-well)) padding-box; }
    .ig-piece img { width: 100%; height: 100%; object-fit: contain; image-rendering: auto; pointer-events: none; }
    .ig-piece em { font: 700 11px var(--cozy-font-read); font-style: normal; }
    .ig-piece.is-held { opacity: 0.35; }
    .ig-piece.is-sel { z-index: 3; outline: 3px solid var(--cozy-brass-hi); outline-offset: -3px; background: color-mix(in srgb, var(--cozy-brass-hi) 32%, var(--cozy-plate)); }
    .ig-piece.is-new { animation: igNew 1.2s steps(4) 2; }
    .ig-qty { position: absolute; right: 2px; bottom: 1px; font: 700 13px/1 var(--cozy-font-read); color: var(--cozy-cream); text-shadow: 0 0 2px var(--cozy-wood-0), 1px 1px 0 var(--cozy-wood-0), -1px -1px 0 var(--cozy-wood-0); pointer-events: none; }
    .ig-preview {
      position: absolute; left: calc(var(--x) * var(--cell)); top: calc(var(--y) * var(--cell)); z-index: 2; pointer-events: none;
      width: calc(var(--w) * var(--cell)); height: calc(var(--h) * var(--cell));
      background: color-mix(in srgb, var(--cozy-berry) 35%, transparent); outline: 2px solid var(--cozy-berry); outline-offset: -2px;
    }
    .ig-preview.is-ok { background: color-mix(in srgb, var(--cozy-brass-hi) 30%, transparent); outline-color: var(--cozy-brass-hi); }
    @keyframes igNew { 50% { background: color-mix(in srgb, var(--cozy-glow) 45%, var(--cozy-plate)); } }
    @media (prefers-reduced-motion: reduce) { .ig-piece.is-new { animation: none; outline: 2px solid var(--cozy-glow); } }
  `],
})
export class ItemGridComponent implements OnChanges {
  @Input({ required: true }) container!: ContainerId;
  @Input({ required: true }) view!: GridView;
  @Input({ required: true }) look!: (p: Piece) => PieceLook;
  @Input() label = '';
  /** Pieces just arrived (they glow twice). */
  @Input() newKeys: ReadonlySet<string> = new Set();
  @Input() pickedKey: string | null = null;
  /** May a grid drop here at all (a Vault tab only while standing at a Vault)? Defaults to yes. */
  @Input() accepts: ((held: DragHeld) => boolean) | null = null;
  /** A drop the grid does not handle itself (a shop's offer, later): the host's. */
  @Input() extraDrop: ((held: DragHeld, cell: number) => boolean) | null = null;
  @Output() readonly pick = new EventEmitter<GridPick>();
  @Output() readonly hover = new EventEmitter<{ piece: Piece; ev: PointerEvent }>();
  @Output() readonly hoverMove = new EventEmitter<PointerEvent>();
  @Output() readonly unhover = new EventEmitter<void>();
  /** Every drop's outcome, for the host's line ('ok', 'blocked', 'vault-closed', …). */
  @Output() readonly moved = new EventEmitter<{ result: GridMoveResult; held: DragHeld }>();
  /** A rune dropped onto a socketed item (set at an Enchanting Table, refused anywhere else): the host's line. */
  @Output() readonly socketed = new EventEmitter<SocketDrop>();
  /**
   * A phone's page (docs/design/ui-pass-3.md §A.3, grid-pages.ts): 0 draws columns 0–4, 1 draws 5–9 of the same grid;
   * null (the default) draws the whole grid. A piece's stored cell never changes.
   */
  @Input() page: number | null = null;
  /** A sideways swipe over the grid with nothing in hand: the host flips the page (+1 next, −1 back). */
  @Output() readonly flip = new EventEmitter<1 | -1>();

  private readonly inventory = inject(InventoryService);
  private readonly drag = inject(ItemDragService);
  private readonly socketing = inject(SocketingService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  cells: number[] = [];
  preview: { x: number; y: number; w: number; h: number; ok: boolean } | null = null;
  heldKey: string | null = null;
  selecting = false;

  readonly target: DropTarget = {
    accepts: held => (this.accepts ? this.accepts(held) : true) && (held.ref.kind !== 'shop' || !!this.extraDrop),
    over: (held, x, y) => { this.preview = this.socketPreview(held, x, y) ?? this.previewFor(held, x, y); this.cdr.markForCheck(); },
    leave: () => { this.preview = null; this.cdr.markForCheck(); },
    drop: (held, x, y) => {
      this.preview = null;
      // A rune onto an item under the pointer sets it into the item's next well (docs/design/runewords.md §3).
      const target = this.runeTarget(held, x, y);
      if (target) {
        const out = this.socketing.drop(target.ids[0], held.stackKey);
        this.socketed.emit(out);
        this.cdr.markForCheck();
        return out.code === 'ok';
      }
      const cell = this.cellFor(held, x, y);
      this.cdr.markForCheck();
      if (cell < 0) return false;
      const ref = held.ref;
      if (ref.kind === 'shop') return this.extraDrop?.(held, cell) ?? false;
      const result = ref.kind === 'slot' ? (this.container === 'b' ? this.inventory.unequipTo(ref.itemId, cell) : 'vault-closed') : this.inventory.moveTo(ref, { container: this.container, cell });
      this.moved.emit({ result, held });
      return result === 'ok';
    },
  };

  constructor() {
    this.drag.held$.pipe(takeUntilDestroyed()).subscribe(h => { this.heldKey = h?.pieceKey && h.from === this.container ? h.pieceKey : null; this.selecting = this.drag.selecting; this.cdr.markForCheck(); });
  }

  ngOnChanges(): void {
    const n = this.shownCols * this.view.h;
    if (this.cells.length !== n) this.cells = Array.from({ length: n }, (_, i) => i);
  }

  private get paged(): boolean { return this.page !== null && this.view.w > PAGE_COLS; }
  /** Columns drawn: a page's five, or the whole width. */
  get shownCols(): number { return this.paged ? PAGE_COLS : this.view.w; }
  /** The first stored column drawn. */
  get colOff(): number { return this.paged ? (this.page ?? 0) * PAGE_COLS : 0; }
  get shownPieces(): readonly Piece[] {
    if (!this.paged) return this.view.pieces;
    return this.view.pieces.filter(p => onPage(p.cell, p.w, this.page ?? 0, this.view.w));
  }

  /** A sideways swipe (nothing held, mostly horizontal, 40 px or more) flips the page. */
  swipe: { x: number; y: number; t: number } | null = null;
  swipeStart(ev: PointerEvent): void { this.swipe = this.paged && !this.drag.held ? { x: ev.clientX, y: ev.clientY, t: Date.now() } : null; }
  swipeEnd(ev: PointerEvent): void {
    const s = this.swipe;
    this.swipe = null;
    if (!s || this.drag.held || Date.now() - s.t > 900) return;
    const dx = ev.clientX - s.x, dy = ev.clientY - s.y;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) this.flip.emit(dx < 0 ? 1 : -1);
  }

  row(cell: number): number { return Math.floor(cell / this.view.w); }
  lookOf(p: Piece): PieceLook { return this.look(p); }

  /** A tap or a click: select the piece for tap-to-move (a second tap lets go), and tell the host (its card). */
  tapPiece(ev: MouseEvent, p: Piece, look: PieceLook): void {
    const el = ev.currentTarget as HTMLElement;
    this.drag.select(this.heldOf(p, look, 0, 0));
    this.pick.emit({ piece: p, el, ev });
  }

  private heldOf(p: Piece, look: PieceLook, grabDx: number, grabDy: number): DragHeld {
    const ref = p.kind === 'instance'
      ? { kind: 'instance' as const, ids: p.ids }
      : { kind: 'stack' as const, storeKey: p.storeKey!, qty: p.qty, pile: p.pile };
    return {
      ref, from: this.container, w: p.w, h: p.h, grabDx, grabDy, name: look.name, art: look.art, mark: look.mark, tone: look.tone,
      qty: p.qty, item: look.item, stackKey: p.stackKey, pieceKey: p.key,
    };
  }

  press(ev: PointerEvent, p: Piece, look: PieceLook): void {
    const box = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const cw = box.width / p.w, ch = box.height / p.h;
    const grabDx = Math.max(0, Math.min(p.w - 1, Math.floor((ev.clientX - box.left) / cw)));
    const grabDy = Math.max(0, Math.min(p.h - 1, Math.floor((ev.clientY - box.top) / ch)));
    const ref = p.kind === 'instance'
      ? { kind: 'instance' as const, ids: p.ids }
      : { kind: 'stack' as const, storeKey: p.storeKey!, qty: p.qty, pile: p.pile };
    this.drag.press(ev, {
      ref, from: this.container, w: p.w, h: p.h, grabDx, grabDy, name: look.name, art: look.art, mark: look.mark, tone: look.tone,
      qty: p.qty, item: look.item, stackKey: p.stackKey, pieceKey: p.key,
    });
  }

  /** The pointer's cell, from the grid's own box. */
  private pointerCell(x: number, y: number): number {
    const grid = this.host.nativeElement.querySelector('.ig') as HTMLElement | null;
    if (!grid) return -1;
    const r = grid.getBoundingClientRect();
    const cw = r.width / this.shownCols, ch = r.height / this.view.h;
    const col = Math.floor((x - r.left) / cw), row = Math.floor((y - r.top) / ch);
    if (col < 0 || row < 0 || col >= this.shownCols || row >= this.view.h) return -1;
    return row * this.view.w + col + this.colOff;
  }

  private cellFor(held: DragHeld, x: number, y: number): number {
    const at = this.pointerCell(x, y);
    if (at < 0) return -1;
    // A finger's tap names the cell it hit: the piece's top-left goes there (no grab offset: it was lifted).
    const touchHold = (this.drag.mode ?? this.drag.dropMode) === 'hold';
    return dropCell(this.view, at, held.w, held.h, touchHold ? 0 : held.grabDx, touchHold ? 0 : held.grabDy);
  }

  /** The item piece a held rune is over (not a rune pile, not itself), or null. */
  private runeTarget(held: DragHeld, x: number, y: number): Piece | null {
    if (held.ref.kind !== 'stack' || !isRuneStack(held.stackKey)) return null;
    const at = this.pointerCell(x, y);
    if (at < 0) return null;
    const col = at % this.view.w, row = this.row(at);
    return this.view.pieces.find(p => p.kind === 'instance' && p.ids.length === 1
      && col >= p.cell % this.view.w && col < p.cell % this.view.w + p.w && row >= this.row(p.cell) && row < this.row(p.cell) + p.h) ?? null;
  }

  private socketPreview(held: DragHeld, x: number, y: number) {
    const p = this.runeTarget(held, x, y);
    if (!p) return null;
    return { x: p.cell % this.view.w - this.colOff, y: this.row(p.cell), w: p.w, h: p.h, ok: this.socketing.accepts(p.ids[0], held.stackKey) && this.socketing.tableOpen };
  }

  private previewFor(held: DragHeld, x: number, y: number) {
    const cell = this.cellFor(held, x, y);
    if (cell < 0) return null;
    const ref = held.ref;
    const fits = dropFits(this.view, {
      key: held.from === this.container ? held.pieceKey ?? 'drag' : 'drag', kind: ref.kind === 'stack' ? 'stack' : 'instance',
      w: held.w, h: held.h, pileKey: null, qty: held.qty, stackKey: held.stackKey,
    }, cell);
    return { x: cell % this.view.w - this.colOff, y: this.row(cell), w: held.w, h: held.h, ok: !!fits };
  }
}
