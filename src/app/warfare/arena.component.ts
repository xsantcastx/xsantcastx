/**
 * arena.component.ts — Lucky's rail at the Haven Arena (sim/arena.ts): the two fighters and what they have left across
 * the top, and under the pit two big buttons to bet with and one to fight. One press is a bet; nothing scrolls.
 */
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslationService } from '../translation.service';
import type { ArenaView } from './client/arena-view';
import { ARENA, type ArenaOp, type Side } from './sim/arena';

@Component({
  selector: 'app-warfare-arena',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './arena.component.css',
  template: `
    @let v = view();
    <div class="a-top" data-testid="wf-arena" [attr.data-phase]="v.phase" [class.wait]="v.phase === 'idle'">
      @for (k of both; track k) {
        <div class="a-name" [class.blue]="k" [class.won]="v.winner === k">
          <b>{{ v.sides[k].names.join(' + ') || '–' }}</b>
          <span class="a-pips" [attr.aria-label]="t('warfare.arena.rounds', { n: v.sides[k].wins })">@for (n of pips; track n) { <i [class.on]="v.sides[k].wins > n"></i> }</span>
          <span class="a-life">@for (l of v.sides[k].left; track $index) { <i [style.--left]="l"></i> }</span>
        </div>
        @if (!k) {
          <div class="a-clock" role="timer"><strong data-testid="wf-arena-clock">{{ v.secs }}</strong><span>{{ t(v.phase === 'bets' ? 'warfare.arena.betting' : 'warfare.gun.' + v.gun) }}</span></div>
        }
      }
    </div>

    <p class="a-big" aria-live="polite" [class.count]="v.count" [class.blue]="!v.count && v.winner === 1">{{ v.count || shout() }}</p>

    @if (!v.inside) {
      <div class="a-bar">
        @for (k of both; track k) {
          <button type="button" class="a-bet" [class.blue]="k" [disabled]="!v.sides[k].chips[chip()]" [attr.data-testid]="'wf-arena-bet-' + k" (click)="bet(k)">
            <b>{{ v.sides[k].stake ? t('warfare.arena.yours', { n: v.sides[k].stake, back: v.sides[k].back }) : t('warfare.arena.bet', { n: chips[chip()], name: v.sides[k].names[0] }) }}</b>
            <span>{{ under(k) }}</span>
          </button>
          @if (!k) {
            <div class="a-chips" role="group" [attr.aria-label]="t('warfare.arena.howMuch')">
              @for (n of chips; track n; let i = $index) {
                <button type="button" [attr.aria-pressed]="chip() === i" [disabled]="v.scrap < n" [attr.data-testid]="'wf-arena-chip-' + n" (click)="chip.set(i)">{{ n }}</button>
              }
            </div>
          }
        }
        <p class="a-purse"><img src="/assets/warfare/icons/scrap.webp" alt=""><b data-testid="wf-arena-scrap">{{ v.scrap.toLocaleString() }}</b><span>{{ t('warfare.shop.scrap') }}</span></p>
        <div class="a-fight">
          @if (v.seated || v.queued) {
            <p data-testid="wf-arena-next">{{ t(v.seated ? 'warfare.arena.seated' : 'warfare.arena.queued') }}</p>
          } @else {
            <button type="button" class="a-go" data-testid="wf-arena-fight-1" (click)="act()({ op: 'arena', do: 'fight', size: 1 })"><b>{{ t('warfare.arena.fight1') }}</b><span>{{ v.prize ? t('warfare.arena.prize', { n: v.prize }) : t('warfare.arena.lent') }}</span></button>
            <button type="button" class="a-go" data-testid="wf-arena-fight-2" (click)="act()({ op: 'arena', do: 'fight', size: 2 })"><b>{{ v.join ? t('warfare.arena.join', { name: v.join }) : t('warfare.arena.fight2') }}</b><span>{{ t(v.join ? 'warfare.arena.fight2' : 'warfare.arena.party') }}</span></button>
          }
        </div>
        <button type="button" class="a-leave" data-testid="wf-arena-leave" (click)="act()({ op: 'arena', do: 'leave' })">{{ t('warfare.arena.leave') }}</button>
      </div>
    } @else if (v.phase === 'fight') {
      <button type="button" class="a-leave a-quit" data-testid="wf-arena-quit" (click)="act()({ op: 'arena', do: 'leave' })">{{ t('warfare.arena.quit') }}</button>
    }
  `,
})
export class WarfareArenaComponent {
  private readonly i18n = inject(TranslationService);
  readonly view = input.required<ArenaView>();
  readonly act = input.required<(op: ArenaOp) => void>();
  readonly both: readonly Side[] = [0, 1];
  readonly pips = Array.from({ length: ARENA.wins }, (_, i) => i);
  readonly chips = ARENA.chips;
  /** Which chip each press puts down; the second one, unless that is more than you have. */
  readonly chip = signal(1);

  /** The word in the middle of the pit: who took the round, who took the fight, and what it brought you. */
  readonly shout = computed(() => {
    const v = this.view(), k = v.winner;
    if (k === null) return v.returned?.moved && v.phase === 'bets' ? this.t('warfare.arena.moved', { n: v.returned.n }) : '';
    const s = v.sides[k], who = s.mine ? 'You' : s.names.length > 1 ? 'Both' : '';
    const said = this.t((v.over ? 'warfare.arena.wins' : 'warfare.arena.round') + who, { name: s.names.join(' + ') });
    return v.over && v.got ? `${said} · ${this.t('warfare.arena.got', { n: v.got })}` : said;
  });

  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
  bet(side: Side): void { this.act()({ op: 'arena', do: 'bet', side, pay: ARENA.chips[this.chip()] }); }

  /** Under the button: what one more press comes to, or why there is none. */
  under(k: Side): string {
    const v = this.view(), s = v.sides[k], next = s.chips[this.chip()], n = ARENA.chips[this.chip()];
    if (next) return this.t(s.stake ? 'warfare.arena.more' : 'warfare.arena.pays', { n, back: next });
    if (v.phase === 'fight' && v.returned && !v.returned.moved && v.returned.side === k) return this.t('warfare.arena.alone', { n: v.returned.n });
    if (v.phase !== 'bets') return this.t(v.phase === 'idle' ? 'warfare.arena.soon' : 'warfare.arena.closed');
    if (s.stake + n > ARENA.cap) return this.t('warfare.arena.most', { n: ARENA.cap });
    return this.t(v.scrap < n ? 'warfare.arena.poor' : 'warfare.arena.otherSide');
  }
}
