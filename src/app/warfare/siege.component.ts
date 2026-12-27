/**
 * siege.component.ts: the Long Night (Zombies vs Humans) on the page (rules: sim/siege.ts, words: client/siege-view.ts). Before dusk one
 * button: be the first zombie. After the night the result: who won, who lasted longest, and when the next one starts.
 */
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { TranslationService } from '../translation.service';
import { ICONS } from './client/icons';
import type { SiegeScreen } from './client/siege-view';
import type { SiegeOp } from './sim/siege';

@Component({
  selector: 'app-warfare-siege',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './siege.component.css',
  template: `
    @let v = view();
    @if (v.phase === 'ready') {
      <button type="button" class="g-eager" [class.g-touch]="touch()" data-testid="wf-eager" [attr.aria-pressed]="v.eager" (click)="act()({ op: 'siege', do: 'first', on: !v.eager })">
        {{ t(v.eager ? 'warfare.siege.eagerOn' : 'warfare.siege.eager') }}
      </button>
    } @else {
      <section class="g-result" [class.g-lost]="!v.won" role="dialog" aria-modal="false" [attr.aria-label]="t('warfare.siege.result')" data-testid="wf-result" [attr.data-win]="v.win">
        <h2>{{ t(v.win === 'humans' ? 'warfare.siege.humansWin' : 'warfare.siege.deadWin') }}</h2>
        <p class="g-sub">{{ t(v.won ? 'warfare.siege.won' : 'warfare.siege.lost') }}</p>
        @if (v.pay.scrap) {
          <p class="g-pay" data-testid="wf-pay">
            <span><img src="/assets/warfare/icons/scrap.webp" alt=""><b>+{{ v.pay.scrap.toLocaleString() }}</b> {{ t('warfare.item.scrap') }}</span>
            <span><svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.stronger" /></svg><b>+{{ v.pay.xp.toLocaleString() }}</b> {{ t('warfare.place.xp') }}</span>
          </p>
        }
        <table>
          <tr><th></th><th>{{ t('warfare.siege.col.lived') }}</th><th>{{ t('warfare.siege.col.dead') }}</th><th>{{ t('warfare.siege.col.turned') }}</th></tr>
          @for (r of v.rows; track r[0]) {
            <tr [class.you]="r[0] === 'me'"><td>{{ r[0] === 'me' && $last && v.place > v.rows.length ? v.place : $index + 1 }}. {{ r[0] === 'me' ? t('warfare.you') : r[1] }}</td><td>{{ clock(r[2]) }}</td><td>{{ r[3] }}</td><td>{{ r[4] }}</td></tr>
          }
        </table>
        <div class="g-foot">
          <button type="button" data-testid="wf-home" (click)="leave.emit()">{{ t('warfare.place.home') }}</button>
          @if (v.alone) { <button type="button" class="g-go" data-testid="wf-again" (click)="act()({ op: 'siege', do: 'again' })">{{ t('warfare.siege.playAgain', { s: v.next }) }}</button> }
          @else { <p role="status">{{ t('warfare.siege.next', { s: v.next }) }}</p> }
        </div>
      </section>
    }
  `,
})
export class WarfareSiegeComponent {
  private readonly i18n = inject(TranslationService);
  readonly view = input.required<SiegeScreen>();
  readonly icons = ICONS;
  readonly touch = input(false);
  readonly act = input.required<(op: SiegeOp) => void>();
  /** Back to Haven. */
  readonly leave = output();
  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
  clock(s: number): string { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
}
