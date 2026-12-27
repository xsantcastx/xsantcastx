/**
 * raid.component.ts: the Raid on the page (rules: sim/raid.ts, words: client/raid-view.ts). At the gate two buttons:
 * the free kit or your own gear. Afterwards what became of your finds, then home to Haven, or in again.
 */
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { TranslationService } from '../translation.service';
import type { RaidScreen } from './client/raid-view';
import type { RaidOp } from './sim/raid';

@Component({
  selector: 'app-warfare-raid',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './raid.component.css',
  template: `
    @let v = view();
    @if (v.phase === 'over') {
      <section class="r-plate" [class.r-lost]="!v.out" role="dialog" aria-modal="false" [attr.aria-label]="t('warfare.raid.result')" data-testid="wf-raid-result" [attr.data-out]="v.out">
        <h2>{{ t(v.out ? 'warfare.raid.home' : 'warfare.raid.lost') }}</h2>
        <p class="r-sub">
          @if (v.late) { {{ t('warfare.raid.lateWhy') }}. } @else if (v.by) { {{ t('warfare.dead.by', { name: v.by }) }}. }
          {{ t(!v.finds.length && !v.scrap ? 'warfare.raid.nothing' : v.out ? 'warfare.raid.kept' : 'warfare.raid.gone') }}
        </p>
        @if (v.scrap || v.xp) {
          <div class="r-pay">
            @if (v.scrap) { <p class="r-scrap" data-testid="wf-raid-scrap"><img src="/assets/warfare/icons/scrap.webp" alt=""><span>{{ v.out ? '+' : '' }}{{ v.scrap.toLocaleString() }} {{ t('warfare.item.scrap') }}</span></p> }
            @if (v.xp) { <p class="r-xp" data-testid="wf-raid-xp">{{ t('warfare.raid.xp', { n: v.xp.toLocaleString() }) }}</p> }
          </div>
        }
        @if (v.finds.length) {
          <ul>
            @for (f of v.finds; track $index) {
              <li [attr.data-to]="f.to" [attr.data-item]="f.id" [title]="t('warfare.item.' + f.id)">
                <span class="r-art"><img [src]="'/assets/warfare/icons/' + f.id + '.webp'" [alt]="t('warfare.item.' + f.id)">@if (f.qty > 1) { <b>×{{ f.qty }}</b> }</span>
                <span>{{ t('warfare.raid.to.' + f.to) }}</span>
              </li>
            }
            @if (v.more) { <li class="r-more"><span class="r-art"><b>+{{ v.more }}</b></span><span>{{ t('warfare.raid.more', { n: v.more }) }}</span></li> }
          </ul>
        }
        <p class="r-safe">{{ t(!v.own ? 'warfare.raid.safe' : v.out ? 'warfare.raid.safeOwn' : 'warfare.raid.lostOwn') }}</p>
        <div class="r-foot">
          <button type="button" class="r-go r-glow" data-testid="wf-home" (click)="leave.emit()">{{ t('warfare.place.home') }}</button>
          <button type="button" data-testid="wf-raid-again" (click)="act()({ op: 'raid', do: 'ready' })">{{ t('warfare.raid.again') }}</button>
        </div>
      </section>
    } @else {
      <section class="r-plate" role="dialog" aria-modal="false" [attr.aria-label]="t('warfare.place.raid')" data-testid="wf-raid-ready">
        <h2>{{ t('warfare.place.raid') }}</h2>
        @if (v.phase === 'wait') {
          <p class="r-sub" role="status">{{ v.text }}</p>
        } @else {
          <p class="r-sub">{{ t('warfare.raid.rule') }}</p>
          <div class="r-pick">
            <button type="button" class="r-go" data-testid="wf-raid-free" (click)="act()({ op: 'raid', do: 'go', own: false })">
              <b>{{ t('warfare.raid.free') }}</b><span>{{ t('warfare.raid.free.does') }}</span>
            </button>
            <button type="button" data-testid="wf-raid-own" (click)="act()({ op: 'raid', do: 'go', own: true })">
              <b>{{ t('warfare.raid.own') }}</b><span>{{ t('warfare.raid.own.does') }}</span>
              <span class="r-gun"><img [src]="'/assets/warfare/icons/' + v.gun + '.webp'" alt="">{{ t('warfare.raid.own.gun', { gun: t('warfare.gun.' + v.gun) }) }}</span>
            </button>
          </div>
        }
        <button type="button" class="r-change" data-testid="wf-home" (click)="leave.emit()">{{ t('warfare.place.home') }}</button>
      </section>
    }
  `,
})
export class WarfareRaidComponent {
  private readonly i18n = inject(TranslationService);
  readonly view = input.required<RaidScreen>();
  readonly act = input.required<(op: RaidOp) => void>();
  /** Back to Haven. */
  readonly leave = output();
  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
}
