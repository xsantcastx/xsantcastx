/**
 * travel-cover.component.ts — the one picture between two places, and over the first load of the page: where you are
 * going, what you do there, and how far it is (client/kept.ts counts the files). warfare.component.ts says when.
 */
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslationService } from '../translation.service';
import type { Place } from './sim/places';

/** How long the cover takes to come and to go (ms). */
export const COVER_MS = 260;
export const coverPicture = (p: Place): string => `/assets/warfare/ui/mode-${p}.webp`;

@Component({
  selector: 'app-warfare-travel-cover',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status', '[class.out]': 'out()' },
  template: `
    @if (place(); as p) {
      <img [src]="picture(p)" alt="" decoding="async">
      <div>
        <small>{{ t('warfare.place.way') }}</small>
        <h2>{{ t('warfare.place.' + p) }}</h2>
        <p>{{ t('warfare.place.' + p + '.does') }}</p>
      </div>
    } @else { <div><p>{{ t('warfare.loading') }}</p></div> }
    <i aria-hidden="true"><b [style.transform]="'scaleX(' + share() + ')'"></b></i>
  `,
  styles: `
    :host { position: absolute; inset: 0; z-index: 30; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: clamp(10px, 3vh, 22px);
      padding: 16px max(16px, env(safe-area-inset-right)) max(clamp(18px, 7vh, 56px), env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
      background: rgb(5 5 7); text-align: center; cursor: default; animation: wf-cover 260ms ease-out; transition: opacity 260ms ease-in; }
    :host(.out) { opacity: 0; pointer-events: none; }
    @keyframes wf-cover { from { opacity: 0; } }
    img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    /* Dark iron rises over the foot of the picture, so the words read on any of them. */
    :host::before { content: ''; position: absolute; inset: 0; z-index: 1; background: linear-gradient(180deg, rgb(5 5 7 / 0.35), rgb(5 5 7 / 0.1) 35%, rgb(8 6 5 / 0.88) 72%, rgb(8 6 5 / 0.97)); }
    div, i { position: relative; z-index: 2; max-width: 100%; }
    small { display: block; color: rgb(214 198 168); font: 600 clamp(15px, 2.6vh, 18px) var(--wf-serif); text-shadow: 0 1px 3px rgb(0 0 0); }
    h2 { margin: 2px 0 6px; color: rgb(240 214 160); font: 700 clamp(28px, 8vh, 54px) / 1.1 var(--wf-display); text-shadow: 0 2px 0 rgb(0 0 0), 0 0 24px rgb(0 0 0 / 0.8); }
    p { margin: 0; color: var(--wf-bone); font: 600 clamp(17px, 3.4vh, 22px) / 1.25 var(--wf-serif); text-shadow: 0 1px 2px rgb(0 0 0); text-wrap: balance; }
    i { flex: none; width: min(420px, 82%); height: 14px; padding: 4px; box-sizing: border-box; background: rgb(8 6 5); box-shadow: var(--wf-rim); }
    b { display: block; height: 100%; background: linear-gradient(180deg, rgb(255 170 84), rgb(196 74 20)); transform-origin: left; transition: transform 300ms ease-out; }
    @media (prefers-reduced-motion: reduce) { :host { animation: none; } b { transition: none; } }
  `,
})
export class WarfareTravelCoverComponent {
  private readonly i18n = inject(TranslationService);
  /** Null until the browser has read the address. */
  readonly place = input<Place | null>(null);
  readonly out = input(false);
  /** 0 to 1. */
  readonly share = input(0);
  readonly picture = coverPicture;
  t(key: string): string { return this.i18n.translate(key); }
}
