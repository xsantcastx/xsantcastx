/**
 * gunsmith.component.ts: the gun screen (owner's reference, 2026-12-24: Modern Warfare's gunsmith). Your gun side on in
 * the armoury with its attachments on it, a label at every mount, its level top left, and bottom left the stat bars with
 * the rounds beside them. White is the bare gun; green is what its attachments add, red what they cost. Point at an
 * attachment and the bars show the change before you make it; one click fits it. The fight goes on behind; nothing scrolls.
 */
import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, input, NgZone, output, signal, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '../translation.service';
import type { WarfareGame } from './client/game';
import type { GunShot } from './client/gun-portrait';
import type { Does, GunMount, GunOption, GunView } from './client/gun-view';
import { barFill, GUN_BARS, type GunBar, type GunNumbers } from './sim/gun-bars';
import { GUN_NAME_MAX } from './sim/guns';
import type { Mount } from './sim/items';
import { WARFARE_GUNSMITH_I18N } from './warfare-gunsmith.i18n';

/** Screen sizes: a desktop, a phone on its side, a phone upright. */
type Shape = 'wide' | 'short' | 'tall';
interface Rect { x: number; y: number; w: number; h: number }
interface Label extends GunMount { x: number; y: number; w: number }

@Component({
  selector: 'app-warfare-gunsmith',
  standalone: true,
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './gunsmith.component.css',
  host: { role: 'dialog', 'data-testid': 'wf-gunsmith', '[attr.aria-label]': "t('warfare.smith.title')", '[class]': 'shape()', '(click)': 'pick.set(null)' },
  template: `
    <canvas #room class="g-room" aria-hidden="true"></canvas>
    <div class="g-shade" aria-hidden="true"></div>
    @if (view(); as v) {
      <canvas #gun class="g-gun" data-testid="wf-smith-gun" role="img" [attr.aria-label]="t('warfare.gun.' + v.weapon)" [class.ready]="shot()"
        [style.left.px]="frame().x" [style.top.px]="frame().y" [style.width.px]="frame().w" [style.height.px]="frame().h"></canvas>

      <header class="g-head">
        <p><b>{{ t('warfare.kind.' + v.weapon) }}</b>@if (v.name) { <span>{{ model(v) }}</span> }</p>
        @if (naming()) {
          <form class="g-form" (submit)="$event.preventDefault(); saveName(box.value)" (click)="$event.stopPropagation()">
            <input #box data-testid="wf-smith-name-box" type="text" [attr.maxlength]="max" autocomplete="off" spellcheck="false" enterkeyhint="done" [value]="v.name ?? ''" [placeholder]="model(v)" [attr.aria-label]="t('warfare.smith.nameBox')"
              (keydown)="$event.stopPropagation()" (keydown.escape)="naming.set(false)">
            <button type="submit" data-testid="wf-smith-name-save">{{ t('warfare.smith.save') }}</button>
          </form>
        } @else {
          <h2 [style.font-size.px]="titleSize(v.name ?? model(v))">{{ v.name ?? model(v) }}</h2>
          <p class="g-level" data-testid="wf-smith-level">{{ t('warfare.smith.level', { n: v.tier + 1 }) }}<i> {{ t('warfare.smith.of', { n: v.tiers }) }}</i>
            <button type="button" class="g-name" data-testid="wf-smith-name" (click)="naming.set(true)"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 14l1-4 8-8 3 3-8 8z"/></svg>{{ t(v.name ? 'warfare.smith.rename' : 'warfare.smith.name') }}</button></p>
        }
      </header>
      <button type="button" class="g-x" data-testid="wf-smith-close" [attr.aria-label]="t('warfare.smith.close')" (click)="leave.emit()"></button>

      @for (l of labels(); track l.mount) {
        <button type="button" class="g-label" [class.on]="l.att" [class.tight]="l.w < 116" [style.width.px]="l.w" [class.open]="pick() === l.mount" [style.left.px]="l.x" [style.top.px]="l.y" [attr.data-testid]="'wf-smith-' + l.mount"
          [attr.aria-expanded]="pick() === l.mount" (click)="toggle($event, l.mount)">
          @if (l.att) {
            <span class="g-icon"><img [src]="icon(l.att)" alt="" decoding="async"></span>
            <span class="g-words"><b>{{ t('warfare.item.' + l.att) }}</b><em>{{ t('warfare.mount.' + l.mount) }}</em></span>
          } @else { <span class="g-plus" aria-hidden="true"></span><span class="g-words"><em>{{ t('warfare.mount.' + l.mount) }}</em></span> }
        </button>
      }

      @if (picked(); as p) {
        <div class="g-pick" data-testid="wf-smith-pick" [style.left.px]="menu().x" [style.top.px]="menu().y" [style.width.px]="menu().w" [class.two]="menu().two" (click)="$event.stopPropagation()">
          <h3>{{ t('warfare.mount.' + p.mount) }}</h3>
          <div class="g-rows">
          @if (p.att; as a) {
            <button type="button" class="g-row off" data-testid="wf-smith-off" (click)="takeOff(p)" (pointerenter)="look(p, null)" (pointerleave)="unlook()" (focus)="look(p, null)" (blur)="unlook()">
              <img [src]="icon(a)" alt="" decoding="async"><span><b>{{ t('warfare.item.' + a) }}</b><ng-container *ngTemplateOutlet="what; context: { $implicit: p.does }" /></span><em>{{ t('warfare.smith.takeOff') }}</em>
            </button>
          }
          @for (o of mine(); track o.id) {
            <button type="button" class="g-row" [attr.data-testid]="'wf-smith-fit-' + o.id" (click)="fit(o)" (pointerenter)="look(p, o.id)" (pointerleave)="unlook()" (focus)="look(p, o.id)" (blur)="unlook()">
              <img [src]="icon(o.id)" alt="" decoding="async"><span><b>{{ t('warfare.item.' + o.id) }}</b><ng-container *ngTemplateOutlet="what; context: { $implicit: o.does }" /></span>
            </button>
          }
          </div>
          @if (missing().length) {
            <p>{{ t(mine().length || p.att ? 'warfare.smith.more' : 'warfare.smith.found') }}</p>
            <div class="g-more">
              @for (o of missing(); track o.id) {
                <button type="button" [attr.data-testid]="'wf-smith-miss-' + o.id" [attr.aria-label]="t('warfare.item.' + o.id)" [attr.aria-pressed]="asked() === o" (click)="look(p, o.id); asked.set(o)" (pointerenter)="look(p, o.id); asked.set(o)" (pointerleave)="unlook()" (focus)="look(p, o.id); asked.set(o)" (blur)="unlook()"><img [src]="icon(o.id)" alt="" decoding="async"></button>
              }
            </div>
          }
          <p role="status" class="g-says" [class.bad]="full()">
            @if (full()) { {{ t('warfare.smith.full') }} } @else if (asked(); as o) { <b>{{ t('warfare.item.' + o.id) }}</b><ng-container *ngTemplateOutlet="what; context: { $implicit: o.does }" /> } @else if (missing().length) { {{ t(touch() ? 'warfare.smith.tap' : 'warfare.smith.point') }} }
          </p>
        </div>
      }

      <ng-template #what let-does><small class="g-does">@for (d of $any(does); track d.what) { <i [class.up]="d.up">{{ d.up ? '+' : '−' }} {{ word(d) }}</i> }</small></ng-template>

      <section class="g-stats">
        @if (v.hand !== null) {
          <button type="button" class="g-box" data-testid="wf-smith-record" (click)="record.emit(v.hand)"><img src="/assets/warfare/icons/dog_tags.webp" alt="" decoding="async"><span><b>{{ v.name ?? model(v) }}</b><em>{{ t('warfare.tier.' + v.tierId) }} · {{ t('warfare.smith.record') }}</em></span></button>
        }
        <p class="g-mods" data-testid="wf-smith-mods">{{ t('warfare.smith.mods') }}: <span aria-hidden="true">@for (m of v.mounts; track m.mount; let i = $index) { <i [class.on]="i < v.fitted"></i> }</span> <b>{{ v.fitted }}</b> / {{ v.mounts.length }}</p>
        <div class="g-table">
          <dl>
            @for (b of bars(); track b.id) {
              <div class="g-bar" [attr.data-testid]="'wf-bar-' + b.id" [title]="b.says">
                <dt>{{ t('warfare.smith.bar.' + b.id) }}</dt>
                <dd><i class="base" [style.width.%]="b.low"></i><i [class]="b.up ? 'up' : 'down'" [style.left.%]="b.low" [style.width.%]="b.gap"></i><span class="g-sr">{{ b.says }}</span></dd>
              </div>
            }
          </dl>
          <div class="g-ammo">
            <span>{{ t('warfare.smith.rounds') }}</span><strong data-testid="wf-smith-rounds">{{ v.ammo }}</strong>
            <span>{{ t('warfare.smith.reserve') }}</span><b>{{ v.reserve }}</b>
          </div>
          <img class="g-round" [src]="icon(v.ammoId)" alt="" decoding="async">
        </div>
      </section>

      <div class="g-right">
        @if (v.hand !== null) {
          <button type="button" class="g-box" data-testid="wf-smith-skin" (click)="skins.emit(v.hand)"><span><b>{{ t('warfare.smith.finish') }}</b><em>{{ skinName(v) }}</em></span><i class="g-chip" [style.background-color]="v.skin.color ?? '#5b544a'" [style.background-image]="game().skinArt(v.skin.id)"></i></button>
        }
        @if (v.guns.length > 1) {
          <div class="g-guns">
            @for (g of v.guns; track g.uid) {
              <button type="button" [attr.aria-pressed]="g.uid === v.uid" [attr.aria-label]="t('warfare.gun.' + g.weapon)" [attr.data-testid]="'wf-smith-gun-' + g.weapon" (click)="other.emit(g.uid)"><img [src]="icon(g.weapon)" alt="" decoding="async"></button>
            }
          </div>
        }
      </div>
    }
  `,
})
export class WarfareGunsmithComponent {
  private readonly i18n = inject(TranslationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly game = input.required<WarfareGame>();
  readonly uid = input.required<number>();
  readonly touch = input(false);
  readonly leave = output();
  /** Another of your guns was chosen. */
  readonly other = output<number>();
  /** Open the Locker at this hand's war record, or its skins. */
  readonly record = output<0 | 1>();
  readonly skins = output<0 | 1>();

  readonly view = signal<GunView | null>(null, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  readonly shot = signal<GunShot | null>(null);
  readonly pick = signal<Mount | null>(null);
  readonly full = signal(false);
  /** The part you don't have that you are asking about. */
  readonly asked = signal<GunOption | null>(null);
  readonly naming = signal(false);
  readonly max = GUN_NAME_MAX;
  /** The numbers of the change you are pointing at. */
  private readonly trial = signal<GunNumbers | null>(null);
  private readonly size = signal({ w: 0, h: 0 });
  private readonly roomCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('room');
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');
  private readonly gunCanvas = viewChild<ElementRef<HTMLCanvasElement>>('gun');
  readonly shape = computed<Shape>(() => { const { w, h } = this.size(); return w < 700 && h > w ? 'tall' : h > 520 && w >= 1100 ? 'wide' : 'short'; });

  /** Where the gun's picture goes: clear of the title above it and the bars below. */
  readonly frame = computed<Rect>(() => {
    const { w, h } = this.size();
    const s = this.shape();
    const r = s === 'wide' ? { x: w * 0.08, y: h * 0.2, w: w * 0.86, h: h * 0.47 } : s === 'short' ? { x: w * 0.14, y: 54, w: w * 0.74, h: h - 54 - 146 } : { x: 14, y: h * 0.25, w: w - 28, h: h * 0.25 };
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) };
  });

  /** A label by every mount, above the gun or below it, moved along until none covers another. */
  readonly labels = computed<Label[]>(() => {
    const v = this.view(), shot = this.shot(), f = this.frame(), shape = this.shape(), { w, h } = this.size();
    if (!v || !shot) return [];
    const wide = shape === 'wide', tall = wide ? 52 : shape === 'short' ? 44 : 64, gap = shape === 'tall' ? 4 : 8;
    const top = f.y + shot.box.y0 * f.h, bottom = f.y + shot.box.y1 * f.h;
    const row = (mounts: Mount[], y: number, from: number, to: number): Label[] => {
      const on = v.mounts.filter(m => mounts.includes(m.mount)), each = Math.floor((to - from + gap) / on.length) - gap;
      const list = on.map(m => ({ ...m, w: Math.min(each, shape === 'tall' ? 84 : m.att ? (wide ? 236 : 138) : wide ? 136 : 104), x: f.x + shot.at[m.mount].x * f.w - 24, y })).sort((a, b) => a.x - b.x);
      let x = from;
      for (const l of list) { l.x = Math.max(l.x, x); x = l.x + l.w + gap; }
      x = to;
      for (const l of [...list].reverse()) { l.x = Math.min(l.x, x - l.w); x = l.x - gap; }
      return list;
    };
    const over = Math.max(shape === 'tall' ? 102 : 6, top - tall - (wide ? 26 : 8));
    const under = Math.min(bottom + (wide ? 14 : 4), shape === 'short' ? h - 150 : shape === 'tall' ? h - 276 : h); // on a phone, clear of what is at the bottom
    // Beside the title the upper ones start after it, and beside the war record or the bars the lower ones start after those.
    return [
      ...row(['muzzle', 'barrel', 'side', 'optic'], over, shape === 'short' ? 222 : wide && over < 140 ? 400 : 8, over < 70 ? w - 80 : w - 8),
      ...row(['under', 'mag', 'grip', 'stock'], under, shape === 'short' ? 318 : wide && under + tall > h - 262 ? 360 : 8, w - 8),
    ];
  });
  readonly picked = computed(() => this.view()?.mounts.find(m => m.mount === this.pick()) ?? null);
  /** What fits there: the ones in your bag as rows, the others as a line of small pictures. */
  readonly mine = computed(() => this.picked()?.options.filter(o => o.uid !== null) ?? []);
  readonly missing = computed(() => this.picked()?.options.filter(o => o.uid === null) ?? []);
  /** The list opens by its label, inside the screen; in two columns when one would be too long. */
  readonly menu = computed(() => {
    const l = this.labels().find(x => x.mount === this.pick()), p = this.picked(), { w, h } = this.size();
    if (!l || !p) return { x: 0, y: 0, w: 0, two: false };
    const rows = this.mine().length + (p.att ? 1 : 0), more = this.missing().length;
    const long = (n: number, mw: number) => 62 + 50 * n + (more ? 26 + 46 * Math.ceil(more / Math.floor((mw - 16) / 46)) : 0);
    const two = long(rows, 300) > h - 16 && w > 640;
    const mw = Math.min(two ? 560 : 300, w - 16), mh = long(two ? Math.ceil(rows / 2) : rows, mw), below = l.y + 56;
    return { two, w: mw, x: Math.max(8, Math.min(w - mw - 8, l.x)), y: Math.max(8, Math.min(h - mh - 8, below)) };
  });

  /** White up to the worse of the two, then the difference: green for better, red for worse. */
  readonly bars = computed(() => {
    const v = this.view(), trial = this.trial();
    if (!v) return [];
    const from = trial ? v.now : v.bare, to = trial ?? v.now;
    return GUN_BARS.map(id => {
      const a = barFill(id, from[id]) * 100, b = barFill(id, to[id]) * 100;
      return { id, low: Math.min(a, b), gap: Math.abs(b - a), up: b >= a, says: this.says(id, to[id]) };
    });
  });

  constructor() {
    this.i18n.register(WARFARE_GUNSMITH_I18N);
    const destroy = inject(DestroyRef), zone = inject(NgZone);
    let gone = false, sharp: ReturnType<typeof setTimeout> | undefined;
    destroy.onDestroy(() => { gone = true; clearTimeout(sharp); });
    effect(() => { this.uid(); untracked(() => { this.pick.set(null); this.trial.set(null); this.naming.set(false); this.read(); }); });
    effect(() => { const el = this.box()?.nativeElement; el?.focus({ preventScroll: true }); el?.select(); });
    afterNextRender(() => {
      const el = this.host.nativeElement;
      const measure = () => this.size.set({ w: el.clientWidth, h: el.clientHeight });
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      const timer = zone.runOutsideAngular(() => setInterval(() => this.read(), 250));
      destroy.onDestroy(() => { ro.disconnect(); clearInterval(timer); });
      void this.game().gunRoom().then(cv => { if (cv && !gone) copy(cv, this.roomCanvas().nativeElement); });
      el.querySelector<HTMLElement>('.g-x')?.focus({ preventScroll: true });
    });
    // A new picture whenever the gun, what is on it, its skin or the screen's size changes; the last one asked for wins.
    let asked = '';
    effect(() => {
      const v = this.view(), f = this.frame();
      if (!v || f.w < 2) return;
      const key = `${v.uid}:${v.mounts.map(m => m.att).join()}:${v.skin.id}:${f.w}x${f.h}`;
      if (key === asked) return;
      asked = key;
      const dots = Math.min(2, devicePixelRatio || 1);
      void this.game().gunShot(v, Math.round(f.w * dots), Math.round(f.h * dots)).then(shot => {
        if (gone || !shot || asked !== key) return;
        this.shot.set(shot);
        const cv = this.gunCanvas()?.nativeElement;
        if (cv) copy(shot.cv, cv);
      });
    });
  }

  private read(): void {
    const v = this.game().gunView(this.uid());
    if (v) this.view.set(v); else this.leave.emit(); // sold, dropped or lost with your life
  }

  toggle(e: Event, m: Mount): void {
    e.stopPropagation();
    this.full.set(false);
    this.trial.set(null);
    this.asked.set(null);
    this.pick.set(this.pick() === m ? null : m);
  }
  look(p: GunMount, id: string | null): void { if (!this.touch()) this.trial.set(this.game().gunWith(this.uid(), p.mount, id)); }
  unlook(): void { this.trial.set(null); if (!this.touch()) this.asked.set(null); }

  fit(o: GunOption): void { if (o.uid !== null) this.change(this.game().bagOp({ op: 'attach', uid: o.uid, gun: this.uid() })); }
  takeOff(p: GunMount): void { this.change(this.game().bagOp({ op: 'detach', gun: this.uid(), mount: p.mount })); }
  private change(ok: boolean): void {
    this.full.set(!ok);
    this.trial.set(null);
    if (ok) this.pick.set(null);
    this.read();
  }

  saveName(raw: string): void {
    this.game().nameGun(this.uid(), raw);
    this.naming.set(false);
    this.read();
  }
  /** A long name in smaller letters, so that it never runs into the labels. */
  titleSize(name: string): number { const wide = this.shape() === 'wide'; return Math.max(15, Math.min(wide ? 44 : 21, (wide ? 345 : 190) / (0.76 * name.length))); }

  word(d: Does): string { return this.t(`warfare.smith.${(GUN_BARS as readonly string[]).includes(d.what) ? 'bar' : 'does'}.${d.what}`); }
  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
  /** The model's own name, without the kind of gun it is: the line above says that. */
  model(v: GunView): string { return v.weapon === 'mule12' ? 'Mule 12' : v.weapon[0].toUpperCase() + v.weapon.slice(1); }
  icon(id: string): string { return `/assets/warfare/icons/${id}.webp`; }
  skinName(v: GunView): string { return v.skin.id.startsWith('day-') ? this.t('warfare.fame.wonSkins') : this.t(`warfare.skin.${v.skin.id}`); }
  private says(id: GunBar, n: number): string {
    const v = id === 'damage' ? n : id === 'rate' ? n.toFixed(1) : id === 'range' || id === 'quiet' ? Math.round(n / 16) : id === 'accuracy' ? (n * 180 / Math.PI).toFixed(1) : n.toFixed(2);
    return this.t(`warfare.smith.n.${id}`, { v });
  }
}

function copy(from: HTMLCanvasElement, to: HTMLCanvasElement): void {
  to.width = from.width; to.height = from.height;
  to.getContext('2d')!.drawImage(from, 0, 0);
}
