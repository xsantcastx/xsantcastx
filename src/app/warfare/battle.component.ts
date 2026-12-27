/**
 * battle.component.ts: the Front (the zone battle) on the page (rules: sim/battle.ts, words: client/battle-view.ts). Before it starts,
 * which side; in the fight the score, and at most three big cards that say what a press does where you stand; then the
 * result. Everything is one press, and its key stands on it.
 */
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslationService } from '../translation.service';
import { type BattleCard, type BattleScreen } from './client/battle-view';
import { ICONS } from './client/icons';
import { type BattleOp, type OrderKind, SIDES } from './sim/battle';

export const ORDERS: readonly OrderKind[] = ['attack', 'follow', 'guard'];

@Component({
  selector: 'app-warfare-battle',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./siege.component.css', './battle.component.css'],
  host: { '[class.b-touch]': 'touch()', '[class.b-human]': "view().side !== 'hive'", '[class.b-robot]': "view().side === 'robots'" },
  template: `
    @let v = view();
    @if (v.phase === 'ready') {
      <section class="b-sides" role="group" [attr.aria-label]="t('warfare.battle.side')">
        <h2>{{ t('warfare.battle.side') }} <span>{{ v.left }}</span></h2>
        <div>
          @for (c of v.counts; track c[0]) {
            <button type="button" [class]="'b-side b-' + c[0]" [class.on]="c[0] === v.side" [attr.aria-pressed]="c[0] === v.side" [attr.data-testid]="'wf-side-' + c[0]" (click)="press({ op: 'battle', do: 'side', side: sides[$index] })">
              <b>{{ t('warfare.battle.' + c[0]) }}</b><span>{{ t('warfare.battle.' + c[0] + '.does') }}</span>
              @if (c[1] > 0) { <em>{{ t(c[0] === v.side ? c[1] > 1 ? 'warfare.battle.withYou' : 'warfare.battle.you' : 'warfare.battle.players', { n: c[0] === v.side ? c[1] - 1 : c[1] }) }}</em> }
            </button>
          }
        </div>
      </section>
    } @else if (v.phase === 'fight') {
      <div class="b-score" role="status" data-testid="wf-score" [attr.aria-label]="t('warfare.battle.score', { us: v.us, them: v.foes[0][1] + v.foes[1][1], time: v.left })">
        <b class="us">{{ v.us }}</b>
        <span class="b-pips">
          @for (p of v.pips; track p.id) { <i [class]="p.own ?? ''" [class.here]="p.here" [class.beat]="p.by"><u [class]="p.by ?? ''" [style.height.%]="p.by ? p.part * 10 : 0"></u></i> }
        </span>
        <span class="b-foes">@for (f of v.foes; track f[0]) { <b [class]="f[0]">{{ f[1] }}</b> }</span>
        <time>{{ v.left }}</time>
        <span class="b-power" data-testid="wf-power" [attr.aria-label]="t('warfare.battle.power', { n: v.power })"><svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.power" /></svg>{{ v.power }}</span>
      </div>
      <div class="b-hand">
        @if (orderShown(); as o) {
          <div class="b-orders" role="group" [attr.aria-label]="t('warfare.battle.orders')">
            @for (k of orders; track k) {
              <button type="button" [class.on]="k === o" [attr.aria-pressed]="k === o" [attr.data-testid]="'wf-order-' + k" (pointerdown)="$event.preventDefault()" (click)="press({ op: 'battle', do: 'order', order: k })">
                @if (!touch()) { <kbd>{{ $index + 7 }}</kbd> }{{ t('warfare.battle.order.' + k) }}
              </button>
            }
          </div>
        }
        @if (v.cards.length) {
          <div class="b-cards">
            @for (c of v.cards; track c.what) {
              <button type="button" class="b-card" [class.poor]="!c.can" [attr.aria-disabled]="!c.can" [attr.data-testid]="'wf-card-' + c.what" (pointerdown)="$event.preventDefault()" (click)="press(c.op, c.can)">
                @if (c.pic === 'boost') { <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.stronger" /></svg> } @else { <img [src]="'/assets/warfare/ui/build-' + c.pic + '.webp'" alt="" width="96" height="96"> }
                <b>{{ name(c) }}</b><span>{{ t('warfare.battle.does.' + c.what) }}</span>
                <em><svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.power" /></svg>{{ c.cost }}</em>
                @if (!touch()) { <kbd>{{ $index + 4 }}</kbd> }
              </button>
            }
          </div>
        }
      </div>
    } @else {
      <section class="g-result" [class.g-lost]="!v.won" role="dialog" aria-modal="false" [attr.aria-label]="t('warfare.siege.result')" data-testid="wf-result" [attr.data-win]="v.win ?? 'none'">
        <h2>{{ t(v.win ? 'warfare.battle.' + v.win + 'Win' : 'warfare.battle.draw') }}</h2>
        <p class="g-sub">{{ t(v.win ? v.won ? 'warfare.siege.won' : 'warfare.siege.lost' : 'warfare.battle.drawSub') }}</p>
        @if (v.pay.scrap) {
          <p class="g-pay" data-testid="wf-pay">
            <span><img src="/assets/warfare/icons/scrap.webp" alt=""><b>+{{ v.pay.scrap.toLocaleString() }}</b> {{ t('warfare.item.scrap') }}</span>
            <span><svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.stronger" /></svg><b>+{{ v.pay.xp.toLocaleString() }}</b> {{ t('warfare.place.xp') }}</span>
          </p>
        }
        <table>
          <tr><th></th><th>{{ t('warfare.battle.col.kills') }}</th><th>{{ t('warfare.battle.col.zones') }}</th><th>{{ t('warfare.battle.col.built') }}</th></tr>
          @for (r of v.rows; track r.row[0]) {
            <tr [class.you]="r.row[0] === 'me'"><td><i [class]="'dot ' + (r.row[2] === v.side ? 'us' : r.row[2])"></i>{{ r.place }}. {{ r.row[0] === 'me' ? t('warfare.you') : r.row[1] }}</td><td>{{ r.row[3] }}</td><td>{{ r.row[4] }}</td><td>{{ r.row[5] }}</td></tr>
          }
        </table>
        <div class="g-foot">
          <button type="button" data-testid="wf-home" (click)="leave.emit()">{{ t('warfare.place.home') }}</button>
          @if (v.alone) { <button type="button" class="g-go" data-testid="wf-again" (click)="press({ op: 'battle', do: 'again' })">{{ t('warfare.siege.playAgain', { s: v.next }) }}</button> }
          @else { <p role="status">{{ t('warfare.siege.next', { s: v.next }) }}</p> }
        </div>
      </section>
    }
  `,
})
export class WarfareBattleComponent {
  private readonly i18n = inject(TranslationService);
  readonly view = input.required<BattleScreen>();
  readonly touch = input(false);
  readonly act = input.required<(op: BattleOp) => void>();
  /** Back to Haven. */
  readonly leave = output();
  readonly icons = ICONS;
  readonly orders = ORDERS;
  readonly sides = SIDES;
  /** A robot on a phone has a soldier's buttons too: while there is something to build, the orders wait. */
  readonly orderShown = computed(() => { const v = this.view(); return v.phase === 'fight' && !(this.touch() && v.side === 'robots' && v.cards.length > 1) ? v.order : null; });
  /** A button that keeps the focus would swallow the game's keys. */
  press(op: BattleOp, can = true): void { (document.activeElement as HTMLElement | null)?.blur?.(); if (can) this.act()(op); }
  name(c: BattleCard): string { return c.what === 'better' ? this.t('warfare.battle.level', { what: this.t(`warfare.build.${c.pic}`), n: c.level }) : c.what === 'boost' ? this.t('warfare.battle.boost') : this.t(`warfare.build.${c.what}`); }
  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
}
