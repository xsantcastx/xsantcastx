/**
 * world-map.component.ts — the World page: the one world (sim/places.ts) as a painted map, with a picture, a name and
 * one line for each place, and where you are. From the Locker, or the M key while no sensor's map has it.
 *
 * It never takes you anywhere: a place you pick gets an arrow in the world (client/game.ts `head`), and you walk to its gate.
 * From another place the one thing to press is the way home.
 */
import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { TranslationService } from '../translation.service';
import { paperUrl } from './client/grime';
import { paintWorld, type Spots } from './client/world-map-art';
import type { Place } from './sim/places';

/** Where you are: a place, whether you are out in Ashfall, and the place your arrow leads to. */
export interface Whereabouts { here: Place; out: boolean; to: Place | null }

type Spot = keyof Spots;
/** The words beside each picture. The war's place is two on the map: Haven, and the city round it. */
const SPOTS: readonly { id: Spot; name: string; does: string }[] = [
  { id: 'battle', name: 'warfare.place.battle', does: 'warfare.place.battle.does' },
  { id: 'base', name: 'warfare.place.base', does: 'warfare.place.base.does' },
  { id: 'war', name: 'warfare.place.war', does: 'warfare.world.haven' },
  { id: 'ashfall', name: 'warfare.world.ashfall', does: 'warfare.world.ashfall.does' },
  { id: 'raid', name: 'warfare.place.raid', does: 'warfare.place.raid.does' },
  { id: 'siege', name: 'warfare.place.siege', does: 'warfare.place.siege.does' },
];
/** The keys that point at a place: it lies that way on the map. */
const WAYS: Readonly<Record<string, Spot>> = {
  ArrowUp: 'battle', KeyW: 'battle', ArrowDown: 'siege', KeyS: 'siege', ArrowLeft: 'base', KeyA: 'base', ArrowRight: 'raid', KeyD: 'raid',
};

@Component({
  selector: 'app-warfare-world',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './world-map.component.css',
  template: `
    @let v = view();
    <section class="o-page" role="dialog" aria-modal="true" tabindex="-1" [attr.aria-label]="t('warfare.world.title')" data-testid="wf-world">
      <h2>{{ t('warfare.world.title') }}</h2>
      <button type="button" class="o-x" [attr.aria-label]="t('warfare.locker.backTouch')" data-testid="wf-world-close" (click)="leave.emit()">✕</button>
      <div #map class="o-map" [style.background-image]="paper">
        <canvas #ground aria-hidden="true"></canvas>
        @for (s of spots; track s.id) {
          <button type="button" class="o-spot" [style.grid-area]="s.id" [class.here]="at() === s.id" [disabled]="!open(s.id)" [attr.aria-pressed]="open(s.id) ? v.to === s.id : null"
            [attr.data-spot]="s.id" [attr.data-testid]="'wf-world-' + s.id" (click)="go.emit($any(s.id))">
            @if (at() === s.id) { <em data-testid="wf-world-here">{{ t('warfare.world.here') }}</em> }
            <img [src]="'/assets/warfare/ui/place-' + s.id + '.webp'" alt="" decoding="async">
            <span><b>{{ t(s.name) }}</b><small>{{ t(s.does) }}</small></span>
          </button>
        }
      </div>
      @if (v.here === 'war') {
        <p class="o-say" role="status">{{ v.to ? t('warfare.world.going', { place: t('warfare.place.' + v.to) }) : t('warfare.world.tip') }}</p>
      } @else {
        <button type="button" class="o-home" data-testid="wf-world-home" (click)="home.emit()">{{ t('warfare.place.home') }}</button>
      }
    </section>
  `,
})
export class WarfareWorldMapComponent {
  private readonly i18n = inject(TranslationService);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly map = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly ground = viewChild.required<ElementRef<HTMLCanvasElement>>('ground');
  readonly view = input.required<Whereabouts>();
  /** An arrow to this place, or none when it had one. */
  readonly go = output<Place>();
  readonly home = output();
  readonly leave = output();
  readonly spots = SPOTS;
  readonly paper = `url(${paperUrl()})`;
  readonly at = computed((): Spot => { const v = this.view(); return v.here === 'war' && v.out ? 'ashfall' : v.here; });

  constructor() {
    const gone = inject(DestroyRef);
    effect(() => { this.view(); this.paint(); });
    // Before the game's own listeners: nothing typed here reaches the soldier behind it.
    const key = (e: KeyboardEvent) => this.key(e);
    window.addEventListener('keydown', key, true);
    gone.onDestroy(() => window.removeEventListener('keydown', key, true));
    afterNextRender(() => {
      this.el.nativeElement.querySelector<HTMLElement>('.o-page')?.focus();
      const see = new ResizeObserver(() => this.paint());
      see.observe(this.map().nativeElement);
      gone.onDestroy(() => see.disconnect());
    });
  }

  /** From Haven and Ashfall you can walk to any gate; Haven itself only from outside it. */
  open(id: Spot): boolean { const v = this.view(); return v.here === 'war' && id !== 'ashfall' && (id !== 'war' || v.out); }

  private key(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.code === 'Escape' || e.code === 'KeyM') { e.preventDefault(); if (!e.repeat) this.leave.emit(); return; }
    const all = Array.from(this.el.nativeElement.querySelectorAll<HTMLButtonElement>('button:enabled')), i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.code === 'Tab' ? all.at(e.shiftKey ? Math.max(i, 0) - 1 : (i + 1) % all.length) : WAYS[e.code] && all.find(b => b.dataset['spot'] === WAYS[e.code]);
    if (to) { e.preventDefault(); to.focus(); }
  }

  private paint(): void {
    const map = this.map().nativeElement, o = map.getBoundingClientRect(), at = {} as Record<Spot, { x: number; y: number; w: number; h: number }>;
    if (!o.width) return;
    for (const b of Array.from(map.querySelectorAll<HTMLElement>('.o-spot'))) { const q = b.getBoundingClientRect(); at[b.dataset['spot'] as Spot] = { x: q.x - o.x, y: q.y - o.y, w: q.width, h: q.height }; }
    if (at.siege) paintWorld(this.ground().nativeElement, o.width, o.height, at, this.view().to);
  }

  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
}
