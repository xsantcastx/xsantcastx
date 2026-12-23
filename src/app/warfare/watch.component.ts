/**
 * watch.component.ts: Haven's war screen, full size (sim/warscreen.ts, client/watch.ts). The war of a minute ago with
 * one plate over it (what this is) and one under it (who it is on, the next one, the last hour, the way out). With
 * nobody to follow it shows the last hour on war paper (sim/recap.ts). Nothing scrolls.
 */
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslationService } from '../translation.service';
import { metres } from './client/game';
import type { WatchView } from './client/watch';
import { GUN_TIERS } from './sim/guns';
import type { RecapView } from './sim/recap';

@Component({
  selector: 'app-warfare-watch',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './watch.component.css',
  template: `
    @let v = view();
    <div class="s-glass" aria-hidden="true"></div>
    <div class="s-top">
      <h2>{{ t('warfare.screen.title') }}</h2>
      <p>@if (!paper()) { <i aria-hidden="true"></i> }{{ t(paper() ? 'warfare.recap.title' : 'warfare.screen.late') }}</p>
    </div>

    @if (!paper()) {
      <ul class="s-lines" aria-live="polite">
        @for (l of v.lines; track $index) { <li><b>{{ l.by }}</b> {{ t('warfare.feed.killed') }} <b>{{ l.who }}</b>@if (l.how) { · {{ t('warfare.item.' + l.how) }} }</li> }
      </ul>
    } @else if (v.recap; as r) {
      <section class="s-paper" data-testid="wf-recap" [attr.aria-label]="t('warfare.recap.title')">
        <div class="s-sheet" aria-hidden="true" [style.background-image]="sheet()"></div>
        <div>
          <h3>{{ t('warfare.recap.top') }}</h3>
          @for (k of r.top; track k[0]) {
            <p class="s-row" [class.you]="k[0] === 'me'"><span>{{ $index + 1 }}. {{ k[1] }}</span><i></i><b>{{ k[2] }}</b></p>
          } @empty { <p class="s-dim">{{ t('warfare.recap.noKills') }}</p> }
          @if (r.me.place > r.top.length) { <p class="s-row you"><span>{{ r.me.place }}. {{ t('warfare.you') }}</span><i></i><b>{{ r.me.kills }}</b></p> }
        </div>
        <div>
          <h3>{{ t('warfare.recap.count', { n: r.mins }) }}</h3>
          <p class="s-row"><span>{{ t('warfare.recap.fallen') }}</span><i></i><b>{{ r.fallen.toLocaleString() }}</b></p>
          <p class="s-row"><span>{{ t('warfare.recap.dead') }}</span><i></i><b>{{ r.dead.toLocaleString() }}</b></p>
          @if (r.gun; as g) { <p class="s-row"><span>{{ t('warfare.gun.' + g.weapon) }}</span><i></i><b>{{ t('warfare.recap.kills', { n: g.kills }) }}</b></p> }
          @if (r.far; as f) {
            <p class="s-row"><span>{{ t('warfare.recap.far') }}</span><i></i><b>{{ metres(f.m) }} m</b></p>
            <p class="s-dim">{{ f.name }} → {{ f.of }}, {{ t('warfare.gun.' + f.weapon) }}</p>
          }
        </div>
        <div class="s-news">
          <h3>{{ t('warfare.recap.news') }}</h3>
          @for (s of r.stories; track $index) {
            <p [class.you]="s.id === 'me'">{{ story(s) }} <span>{{ t('warfare.recap.ago', { n: ago(s.ago) }) }}</span></p>
          } @empty { <p class="s-dim">{{ t('warfare.recap.noNews') }}</p> }
        </div>
      </section>
    }

    <div class="s-bar" data-testid="wf-watch" [attr.data-on]="v.on?.kind ?? ''">
      <div class="s-who">
        @if (v.on; as on) {
          <span>{{ t('warfare.screen.kind.' + on.kind) }}</span>
          <b data-testid="wf-watch-name">{{ on.kind === 'king' ? t('warfare.screen.king') : on.name }}</b>
          @if (on.pay) { <em><img src="/assets/warfare/icons/scrap.webp" alt="">{{ on.pay.toLocaleString() }}</em> }
        } @else {
          <p data-testid="wf-watch-quiet">{{ v.wait ? t('warfare.screen.wait', { s: v.wait }) : t(v.yours ? 'warfare.screen.yours' : 'warfare.screen.quiet') }}</p>
        }
      </div>
      @if (v.on) {
        <button type="button" data-testid="wf-watch-hour" [attr.aria-pressed]="hour()" (click)="hour.set(!hour())">{{ t(hour() ? 'warfare.screen.live' : 'warfare.recap.title') }}</button>
        <button type="button" data-testid="wf-watch-next" [disabled]="v.of < 2" (click)="hour.set(false); next.emit()">{{ t('warfare.screen.next') }}@if (!touch()) { <kbd>N</kbd> }</button>
      }
      <button type="button" data-testid="wf-watch-leave" (click)="leave.emit()">{{ t('warfare.screen.leave') }}@if (!touch()) { <kbd>E</kbd> }</button>
    </div>
  `,
})
export class WarfareWatchComponent {
  private readonly i18n = inject(TranslationService);
  readonly view = input.required<WatchView>();
  readonly touch = input(false);
  /** The war paper's painted layers (client/grime.ts). */
  readonly sheet = input('');
  readonly next = output();
  readonly leave = output();
  /** The last hour was asked for; with nobody to follow it shows by itself. */
  readonly hour = signal(false);
  readonly paper = computed(() => this.hour() || !this.view().on);
  readonly metres = metres;

  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
  ago(s: number): number { return Math.max(1, Math.round(s / 60)); }
  story(s: RecapView['stories'][number]): string {
    const what = s.kind === 'point' ? this.t(`warfare.point.${s.what}`) : s.kind === 'gun' ? s.what || this.t(`warfare.gun.${s.weapon}`) : '';
    return this.t(`warfare.recap.story.${s.kind}`, { who: s.who, of: s.of ?? '', what, n: (s.n ?? 0).toLocaleString(), tier: s.kind === 'gun' ? this.t(`warfare.tier.${GUN_TIERS[s.n ?? 0].id}`) : '' });
  }
}
