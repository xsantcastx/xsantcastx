/**
 * zombie-maker.component.ts: make your own zombie. It walks on the spot and turns, big; beside it six tabs and, under the
 * open one, a picture of every part and a patch of every colour. One tap puts it on and keeps it (client/zombie-closet.ts).
 * No words to read, no numbers, nothing scrolls: a child of ten should be done in four taps.
 */
import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input, NgZone, output, signal, viewChild } from '@angular/core';
import { TranslationService } from '../translation.service';
import type { WarfareGame } from './client/game';
import { BANNER_MARKS } from './client/icons';
import { LOOK_COLOURS } from './client/models';
import { savedLook, saveLook } from './client/zombie-closet';
import type { Closeup } from './client/zombie-portrait';
import { cleanLook, DEFAULT_LOOK, LOOK_PARTS, type LookSlot, lookKey, randomLook, type ZombieLook } from './sim/zombie-look';

type Shape = 'wide' | 'short' | 'tall';
/** 24x24 signs, mostly Material Design Icons (Apache 2.0); the horns are ours. */
const TABS: readonly { id: string; slots: readonly LookSlot[]; sign: string }[] = [
  { id: 'body', slots: ['body'], sign: 'M12,2A2,2 0 0,1 14,4A2,2 0 0,1 12,6A2,2 0 0,1 10,4A2,2 0 0,1 12,2M10.5,7H13.5A2,2 0 0,1 15.5,9V14.5H14V22H10V14.5H8.5V9A2,2 0 0,1 10.5,7Z' },
  { id: 'head', slots: ['head', 'eyes'], sign: BANNER_MARKS['skull'] },
  { id: 'arms', slots: ['arms'], sign: 'M13,24C9.74,24 6.81,22 5.6,19L2.57,11.37C2.26,10.58 3,9.79 3.81,10.05L4.6,10.31C5.16,10.5 5.62,10.92 5.84,11.47L7.25,15H8V3.25A1.25,1.25 0 0,1 9.25,2A1.25,1.25 0 0,1 10.5,3.25V12H11.5V1.25A1.25,1.25 0 0,1 12.75,0A1.25,1.25 0 0,1 14,1.25V12H15V2.75A1.25,1.25 0 0,1 16.25,1.5A1.25,1.25 0 0,1 17.5,2.75V12H18.5V5.75A1.25,1.25 0 0,1 19.75,4.5A1.25,1.25 0 0,1 21,5.75V16A8,8 0 0,1 13,24Z' },
  { id: 'extras', slots: ['growth', 'glow'], sign: 'M9 21C8 17 5 16 3 12C1 8 2 5 4 2C4 7 6 9 9 10.5C11 9.7 13 9.7 15 10.5C18 9 20 7 20 2C22 5 23 8 21 12C19 16 16 17 15 21Z' },
  { id: 'skin', slots: ['skin', 'gore'], sign: 'M12,20A6,6 0 0,1 6,14C6,10 12,3.25 12,3.25C12,3.25 18,10 18,14A6,6 0 0,1 12,20Z' },
  { id: 'clothes', slots: ['top', 'legs'], sign: 'M16,21H8A1,1 0 0,1 7,20V12.07L5.7,13.07C5.31,13.46 4.68,13.46 4.29,13.07L1.46,10.29C1.07,9.9 1.07,9.27 1.46,8.88L7.34,3H9C9.29,4.8 10.4,6.37 12,7.25C13.6,6.37 14.71,4.8 15,3H16.66L22.54,8.88C22.93,9.27 22.93,9.9 22.54,10.29L19.71,13.12C19.32,13.5 18.69,13.5 18.3,13.12L17,12.12V20A1,1 0 0,1 16,21' },
];
/** Parts shown as a photograph of themselves; the rest are colours. */
const PICTURED: readonly LookSlot[] = ['body', 'head', 'arms', 'growth', 'gore'];
const PIC = 256;
/** What the pictures wear: a bare back for what grows from it, pale cloth for blood to show on. */
const POSE: Partial<Record<LookSlot, Partial<ZombieLook>>> = { growth: { top: 'bare' }, gore: { skin: 'bone', top: 'cream', legs: 'white' } };
/** How far each picture is turned: what grows from the back is seen from behind. */
const TURN: Readonly<Record<string, number>> = { body: -0.45, head: -0.5, arms: 0.5, growth: -0.7, spines: 2.2, crest: -1.1, wings: 2.15, gore: -0.3 };
/** The pictures, kept for the visit: they never change. */
const album = signal<Readonly<Record<string, string>>>({});

const FRAME_MS = 40, SPIN = 0.5;

@Component({
  selector: 'app-warfare-zombie-maker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './zombie-maker.component.css',
  host: { role: 'dialog', 'aria-modal': 'true', 'data-testid': 'wf-zombie-maker', '[attr.aria-label]': "t('warfare.zombie.title')", '[class]': 'shape()' },
  template: `
    <div #stage class="z-stage" (pointerdown)="grab($event)" (pointermove)="drag($event)" (pointerup)="held = null" (pointercancel)="held = null">
      <h2>{{ t('warfare.zombie.title') }}</h2>
      <canvas #cv data-testid="wf-zombie-live" role="img" [attr.aria-label]="t('warfare.zombie.title')" [class.ready]="ready()"></canvas>
    </div>
    <div class="z-panel">
      <div class="z-tabs" role="tablist">
        @for (k of tabs; track k.id) {
          <button type="button" role="tab" [attr.aria-selected]="tab() === k.id" aria-controls="wf-zombie-tiles" [attr.data-testid]="'wf-zombie-tab-' + k.id" (click)="tab.set(k.id)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="k.sign" /></svg><span>{{ t('warfare.zombie.tab.' + k.id) }}</span>
          </button>
        }
      </div>
      <div [class]="'z-tiles ' + tab()" id="wf-zombie-tiles" role="tabpanel" [attr.aria-label]="t('warfare.zombie.tab.' + tab())">
        @for (g of open(); track g.slot) {
          <section class="z-group" [class.pics]="g.pics" [attr.data-n]="g.tiles.length" role="group" [attr.aria-label]="t('warfare.zombie.slot.' + g.slot)">
            @if (open().length > 1) { <h3>{{ t('warfare.zombie.slot.' + g.slot) }}</h3> }
            <div class="z-grid">
              @for (o of g.tiles; track o.id) {
                <button type="button" class="z-tile" [attr.aria-pressed]="look()[g.slot] === o.id" [attr.aria-label]="t('warfare.zombie.of.' + o.id)" [attr.data-testid]="'wf-zombie-' + g.slot + '-' + o.id" (click)="put(g.slot, o.id)">
                  @if (g.pics) { @if (album()[g.slot + '.' + o.id]; as pic) { <img [src]="pic" alt="" draggable="false"> } }
                  @else { <i [class]="g.slot" [class.off]="!o.color" [style.--c]="o.color ?? null"></i> }
                  <svg class="z-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M21,7L9,19L3.5,13.5L4.91,12.09L9,16.17L19.59,5.59L21,7Z" /></svg>
                </button>
              }
            </div>
          </section>
        }
      </div>
      <div class="z-foot">
        <button type="button" class="z-big" data-testid="wf-zombie-random" (click)="surprise()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5,3H19A2,2 0 0,1 21,5V19A2,2 0 0,1 19,21H5A2,2 0 0,1 3,19V5A2,2 0 0,1 5,3M7,5A2,2 0 0,0 5,7A2,2 0 0,0 7,9A2,2 0 0,0 9,7A2,2 0 0,0 7,5M17,15A2,2 0 0,0 15,17A2,2 0 0,0 17,19A2,2 0 0,0 19,17A2,2 0 0,0 17,15M17,5A2,2 0 0,0 15,7A2,2 0 0,0 17,9A2,2 0 0,0 19,7A2,2 0 0,0 17,5M12,10A2,2 0 0,0 10,12A2,2 0 0,0 12,14A2,2 0 0,0 14,12A2,2 0 0,0 12,10M7,15A2,2 0 0,0 5,17A2,2 0 0,0 7,19A2,2 0 0,0 9,17A2,2 0 0,0 7,15Z" /></svg>{{ t('warfare.zombie.random') }}
        </button>
        <button type="button" class="z-big go" data-testid="wf-zombie-done" (click)="leave.emit()">{{ t('warfare.zombie.done') }}</button>
      </div>
    </div>
  `,
})
export class WarfareZombieMakerComponent {
  private readonly i18n = inject(TranslationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly game = input.required<WarfareGame>();
  readonly touch = input(false);
  readonly leave = output();

  readonly tabs = TABS;
  readonly album = album.asReadonly();
  readonly look = signal<ZombieLook>(savedLook());
  readonly tab = signal(TABS[0].id);
  readonly ready = signal(false);
  private readonly size = signal({ w: 0, h: 0 });
  readonly shape = computed<Shape>(() => { const { w, h } = this.size(); return w < 700 && h > w ? 'tall' : h > 520 ? 'wide' : 'short'; });
  readonly open = computed(() => TABS.find(k => k.id === this.tab())!.slots.map(slot => {
    const colours = (LOOK_COLOURS as Partial<Record<LookSlot, Record<string, number>>>)[slot];
    const tiles = LOOK_PARTS[slot].map(id => ({ id: id as string, color: colours?.[id] ? `#${colours[id].toString(16).padStart(6, '0')}` : undefined }));
    return { slot, pics: PICTURED.includes(slot), tiles };
  }));

  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  /** Where it is turned to, where it should turn to by itself, and where the finger that holds it was. */
  private turn = -0.45;
  private toward: number | null = null;
  private calm = 0;
  held: number | null = null;

  constructor() {
    const destroy = inject(DestroyRef), zone = inject(NgZone);
    let gone = false;
    destroy.onDestroy(() => { gone = true; });
    afterNextRender(() => {
      const el = this.host.nativeElement;
      const measure = () => this.size.set({ w: el.clientWidth, h: el.clientHeight });
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      destroy.onDestroy(() => ro.disconnect());
      el.querySelector<HTMLElement>('[role=tab]')?.focus({ preventScroll: true });
      zone.runOutsideAngular(() => void this.film(() => gone));
    });
  }

  /** Draw it over and over, and between two pictures of it one of a part, until the screen closes. */
  private async film(gone: () => boolean): Promise<void> {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, cv = this.canvas().nativeElement, g = cv.getContext('2d')!;
    let time = 0.6, last = performance.now(), drawn = '', at = 0;
    while (!gone()) {
      const from = performance.now(), dt = Math.min(0.2, (from - last) / 1000);
      last = from;
      if (!document.hidden) {
        if (!still) time += dt;
        this.spin(dt, still);
        const box = this.stage().nativeElement, dots = Math.min(this.touch() ? 1.5 : 2, devicePixelRatio || 1);
        const k = dots * Math.min(1, 900 / (Math.max(box.clientWidth, box.clientHeight) * dots || 1));
        const w = Math.round(box.clientWidth * k), h = Math.round(box.clientHeight * k), look = this.look();
        const key = `${lookKey(look)}:${w}x${h}:${this.turn.toFixed(3)}:${time}`;
        try {
          // Standing still it is drawn when something changes, and twice a second for a new look whose files are on their way.
          if (w > 1 && h > 1 && (key !== drawn || from - at > 500)) {
            const shot = await this.game().zombieShot(look, w, h, this.turn, time);
            if (gone()) return;
            if (shot) {
              if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
              g.clearRect(0, 0, w, h);
              g.drawImage(shot, 0, 0);
              drawn = key; at = from;
              this.ready.set(true);
            }
          }
          if (this.ready()) await this.photograph();
        } catch { /* one bad picture is one bad picture: the next may be fine */ }
      }
      const spent = performance.now() - from;
      await new Promise(r => setTimeout(r, Math.max(FRAME_MS - spent, spent * 0.4, 8)));
    }
  }

  /** Take the next picture that is missing: the open tab's first. */
  private async photograph(): Promise<void> {
    const have = album(), order = [...this.open().map(g => g.slot), ...PICTURED].filter(s => PICTURED.includes(s));
    for (const slot of order) for (const id of LOOK_PARTS[slot]) {
      const key = `${slot}.${id}`;
      if (have[key]) continue;
      const look = cleanLook({ ...DEFAULT_LOOK, ...POSE[slot], [slot]: id });
      const cv = await this.game().zombieShot(look, PIC, PIC, TURN[id] ?? TURN[slot], 0.6, slot as Closeup);
      if (cv) album.update(a => ({ ...a, [key]: cv.toDataURL('image/webp', 0.9) }));
      return;
    }
  }

  private spin(dt: number, still: boolean): void {
    if (this.held !== null) return;
    if (this.toward !== null) {
      const by = Math.atan2(Math.sin(this.toward - this.turn), Math.cos(this.toward - this.turn));
      this.turn += still ? by : by * Math.min(1, dt * 7);
      if (Math.abs(by) < 0.03) this.toward = null;
    } else if (this.calm > 0) this.calm -= dt;
    else if (!still) this.turn += dt * SPIN;
  }
  /** Show the side that just changed, and hold there a moment. */
  private show(turn: number): void { this.toward = turn; this.calm = 1.6; }

  grab(e: PointerEvent): void { this.held = e.clientX; this.toward = null; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
  drag(e: PointerEvent): void {
    if (this.held === null) return;
    this.turn += (e.clientX - this.held) * 0.012;
    this.held = e.clientX;
    this.calm = 1.6;
  }

  put(slot: LookSlot, id: string): void {
    this.wear(cleanLook({ ...this.look(), [slot]: id }));
    if (slot === 'growth' || slot === 'head' || slot === 'eyes') this.show(TURN[id] ?? -0.45);
  }
  surprise(): void { this.wear(randomLook()); this.show(-0.45); }
  private wear(look: ZombieLook): void { this.look.set(look); saveLook(look); }

  t(key: string): string { return this.i18n.translate(key); }
}
