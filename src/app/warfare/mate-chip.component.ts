/** mate-chip.component.ts — "Ana went to the Raid", and one button that takes you there too (client/mates.ts). */
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { TranslationService } from '../translation.service';
import type { MateCall } from './client/mates';
import type { Place } from './sim/places';

@Component({
  selector: 'app-warfare-mate',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.m-page]': 'page()', '[class.m-battle]': 'battle()' },
  template: `
    <div class="m-chip" role="status" data-testid="wf-mate">
      <p>{{ t('warfare.mate.' + mate().place, { name: mate().name }) }}</p>
      <button type="button" data-testid="wf-mate-go" (click)="go.emit(mate().place)">{{ t('warfare.mate.go') }}</button>
    </div>
  `,
  styles: `
    :host { position: absolute; inset: 0; z-index: 4; pointer-events: none; font-family: var(--wf-serif); }
    .m-chip {
      position: absolute; left: 50%; top: calc(max(20px, env(safe-area-inset-top)) + 64px); transform: translateX(-50%); box-sizing: border-box; width: max-content; max-width: 440px; padding: 8px 8px 8px 16px;
      display: flex; align-items: center; gap: 14px; pointer-events: auto;
      background: var(--wf-iron-tex, none) center / 256px, linear-gradient(rgb(34 28 22 / 0.97), rgb(11 9 8 / 0.98)); background-blend-mode: soft-light, normal;
      border: 1px solid var(--wf-team); box-shadow: 0 6px 24px rgb(0 0 0 / 0.8);
    }
    p { margin: 0; font-size: 17px; line-height: 1.2; color: var(--wf-team); text-wrap: balance; overflow-wrap: anywhere; }
    button {
      flex: none; min-height: 48px; padding: 0 18px; cursor: pointer; color: rgb(255 236 200); border: 1px solid rgb(0 0 0); border-radius: 0; font: 700 15px/1.15 var(--wf-display);
      background: linear-gradient(rgb(150 74 24), rgb(84 34 10)); box-shadow: inset 0 1px 0 rgb(255 200 140 / 0.35), 0 2px 8px rgb(0 0 0 / 0.6); text-shadow: 0 1px 0 rgb(0 0 0);
    }
    /* Over the page of a raid, a night or a battle: along its top edge, off its buttons. */
    :host(.m-page) .m-chip { top: max(4px, env(safe-area-inset-top)); }
    /* At the Front the notice stands lower, under the score. */
    @media (min-width: 701px) and (min-height: 521px) { :host(.m-battle:not(.m-page)) .m-chip { top: 116px; } }
    @media (max-width: 700px), (max-height: 520px) {
      .m-chip { padding: 4px 4px 4px 10px; gap: 8px; }
      p { font-size: 15px; line-height: 1.1; }
      button { min-height: 44px; min-width: 44px; padding: 0 12px; font-size: 14px; }
    }
    /* Phone on its side: under the notice, between the buttons of both corners. */
    @media (max-height: 520px) { :host(:not(.m-page)) .m-chip { top: calc(max(8px, env(safe-area-inset-top)) + 54px); max-width: calc(100% - 424px); } }
    /* Phone upright: between the two orbs, at the Front under the score. */
    @media (max-width: 700px) and (min-height: 521px) {
      :host(:not(.m-page)) .m-chip { top: max(4px, env(safe-area-inset-top)); width: calc(100% - 192px); max-width: 220px; padding: 6px; flex-direction: column; gap: 5px; text-align: center; }
      :host(.m-battle:not(.m-page)) .m-chip { top: calc(max(4px, env(safe-area-inset-top)) + 88px); width: calc(100% - 216px); }
    }
    button:hover { color: rgb(255 246 226); }
    button:focus-visible { outline: 3px solid var(--wf-ember); outline-offset: 2px; }
  `,
})
export class WarfareMateChipComponent {
  private readonly i18n = inject(TranslationService);
  readonly mate = input.required<MateCall>();
  /** A page has the screen (the choice before a raid, a result); and you are at the Front. */
  readonly page = input(false);
  readonly battle = input(false);
  readonly go = output<Place>();
  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
}
