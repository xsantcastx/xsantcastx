/**
 * market.component.ts — the Exchange, where the Broker stands in Haven (sim/exchange.ts): Buy, Sell and My offers.
 *
 * A Diablo II vendor page crossed with the Grand Exchange: squares to pick from on the left, the one you picked with
 * its price and one plain button on the right. Nothing scrolls: more than a page of squares turns pages.
 */
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import type { BagOp } from './sim/bag';
import { TranslationService } from '../translation.service';
import { GOODS_KINDS, type GoodsKind, type MarketCell, type MarketView, stepPrice, youGet } from './client/market-view';

export type MarketTab = 'buy' | 'sell' | 'mine';
export const MARKET_TABS: readonly MarketTab[] = ['buy', 'sell', 'mine'];

@Component({
  selector: 'app-warfare-market',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './market.component.css',
  template: `
    @let v = view();
    @let c = picked();
    <section class="m-list" data-testid="wf-market">
      <header>
        @if (tab() !== 'mine') {
          <div class="m-kinds" role="group" [attr.aria-label]="t('warfare.market.show')">
            <button type="button" [attr.aria-pressed]="!kind()" (click)="show(null)">{{ t('warfare.market.kind.all') }}</button>
            @for (k of kinds; track k) { <button type="button" [attr.aria-pressed]="kind() === k" [attr.data-testid]="'wf-market-' + k" (click)="show(k)">{{ t('warfare.market.kind.' + k) }}</button> }
          </div>
        } @else {
          <h3>{{ t('warfare.market.slots', { n: v.mine.length, most: v.most }) }}</h3>
        }
        <p class="m-purse"><span>{{ t('warfare.shop.scrap') }}</span> <img src="/assets/warfare/icons/scrap.webp" alt=""><b data-testid="wf-market-scrap">{{ v.scrap.toLocaleString() }}</b></p>
      </header>

      <div class="m-grid">
        @for (g of shown(); track g.key) {
          <button type="button" class="m-cell" [class.on]="g.key === c?.key" [class.none]="tab() === 'buy' && !g.offer" [style.--rar]="g.color"
            [attr.aria-pressed]="g.key === c?.key" [attr.data-testid]="'wf-cell-' + g.key" (click)="pick(g.key)">
            <img [src]="g.pic" alt="" decoding="async">
            <b>{{ g.called ? '“' + g.called + '”' : t(g.name) }}</b>
            <span>{{ priceOn(g) }}</span>
          </button>
        } @empty { <p class="m-empty">{{ t('warfare.market.none.' + tab()) }}</p> }
        @for (i of blanks(); track i) { <i class="m-cell" aria-hidden="true"></i> }
      </div>

      @if (tab() !== 'mine' && pages() > 1) {
        <footer>
          <button type="button" [disabled]="!at()" [attr.aria-label]="t('warfare.market.prev')" data-testid="wf-market-prev" (click)="turn(-1)">‹</button>
          <span>{{ at() + 1 }} / {{ pages() }}</span>
          <button type="button" [disabled]="at() >= pages() - 1" [attr.aria-label]="t('warfare.market.next')" data-testid="wf-market-next" (click)="turn(1)">›</button>
        </footer>
      }
    </section>

    <aside class="m-deal" data-testid="wf-deal">
      @if (v.closed) {
        <p class="m-says bad">{{ t('warfare.market.closed.' + v.closed) }}</p>
      } @else {
        @if (v.box.length) {
          <div class="m-box">
            @for (b of v.box.slice(0, 4); track b.n) { <span [title]="t(b.name)"><img [src]="b.pic" alt="">@if (b.scrap) { {{ b.scrap.toLocaleString() }} }</span> }
            <button type="button" class="m-go" data-testid="wf-collect" (click)="collect()">{{ t('warfare.market.collect', { n: v.box.length }) }}</button>
          </div>
        }
        @if (c) {
          <div class="m-head" [style.--rar]="c.color">
            <img [src]="c.pic" alt="">
            <div>
              <h3>{{ t(c.name) }}</h3>
              <p>{{ about(c) }}</p>
            </div>
          </div>
          <p class="m-usual">{{ t('warfare.market.usual', { n: c.guide.toLocaleString() }) }}@if (v.paid[c.id]; as p) { <span> · {{ t('warfare.market.paid', { list: list(p) }) }}</span> }</p>

          @switch (tab()) {
            @case ('buy') {
              @if (c.offer; as o) {
                <button type="button" class="m-go big" data-testid="wf-market-buy" [disabled]="v.scrap < o.price" (click)="buy(c)">{{ t('warfare.market.buy', { n: o.price.toLocaleString() }) }}</button>
              }
              <div class="m-price">
                <span>{{ t(c.offer ? 'warfare.market.less' : 'warfare.market.order') }}</span>
                <button type="button" [disabled]="price() <= c.low" [attr.aria-label]="t('warfare.market.lower')" (click)="step(-1)">−</button>
                <b data-testid="wf-market-price">{{ price().toLocaleString() }}</b>
                <button type="button" [disabled]="price() >= top(c)" [attr.aria-label]="t('warfare.market.higher')" (click)="step(1)">+</button>
              </div>
              <button type="button" class="m-go" data-testid="wf-market-order" [disabled]="v.scrap < price() || full()" (click)="order(c)">{{ t('warfare.market.place', { n: price().toLocaleString() }) }}</button>
            }
            @case ('sell') {
              <div class="m-price">
                <span>{{ t('warfare.market.ask') }}</span>
                <button type="button" [disabled]="price() <= c.low" [attr.aria-label]="t('warfare.market.lower')" (click)="step(-1)">−</button>
                <b data-testid="wf-market-price">{{ price().toLocaleString() }}</b>
                <button type="button" [disabled]="price() >= c.high" [attr.aria-label]="t('warfare.market.higher')" (click)="step(1)">+</button>
              </div>
              <p class="m-usual">{{ t('warfare.market.get', { n: get(price()).toLocaleString() }) }}</p>
              <button type="button" class="m-go big" data-testid="wf-market-sell" [disabled]="full()" (click)="sell(c)">{{ t('warfare.market.sell') }}</button>
            }
            @case ('mine') {
              <button type="button" class="m-go big" data-testid="wf-market-back" (click)="back(c)">{{ t('warfare.market.back') }}</button>
            }
          }
        }
        <p class="m-says" role="status" data-testid="wf-broker-says" [class.bad]="says()?.bad">{{ says() ? t(says()!.key, says()!.vars) : full() && tab() !== 'mine' ? t('warfare.market.full') : '' }}</p>
      }
    </aside>
  `,
})
export class WarfareMarketComponent {
  private readonly i18n = inject(TranslationService);
  readonly view = input.required<MarketView>();
  readonly tab = input.required<MarketTab>();
  /** Does it, and says whether the Broker took it (online: whether it was sent). */
  readonly act = input.required<(op: BagOp) => boolean>();

  readonly kinds = GOODS_KINDS;
  readonly kind = signal<GoodsKind | null>(null);
  /** Squares on a page: as many as fit at full size, four rows of three on a phone's half of the screen at most. */
  private readonly small = typeof matchMedia !== 'undefined' && matchMedia('(max-height: 520px), (max-width: 900px)').matches;
  private readonly per = this.small ? 8 : 15;

  private readonly all = computed(() => {
    const v = this.view(), k = this.kind(), list = this.tab() === 'buy' ? v.stall : this.tab() === 'sell' ? v.goods : v.mine;
    return k && this.tab() !== 'mine' ? list.filter(c => c.kind === k) : list;
  });
  readonly pages = computed(() => Math.max(1, Math.ceil(this.all().length / this.per)));
  private readonly page = linkedSignal<unknown, number>({ source: () => [this.tab(), this.kind()], computation: () => 0 });
  readonly at = computed(() => Math.min(this.page(), this.pages() - 1));
  readonly shown = computed(() => this.all().slice(this.at() * this.per, (this.at() + 1) * this.per));

  /** Empty sockets fill the page out, as in a D2 stash: your six offers, or a whole page. */
  readonly blanks = computed(() => { const n = this.shown().length; return n ? Array.from({ length: Math.max(0, (this.tab() === 'mine' ? this.view().most : this.per) - n) }, (_, i) => i) : []; });

  private readonly key = signal('');
  readonly picked = computed<MarketCell | undefined>(() => this.shown().find(c => c.key === this.key()) ?? this.shown()[0]);
  /** Starts at the usual price for each thing you pick, or one step under the one on the stall. */
  readonly price = linkedSignal<string, number>({
    source: () => `${this.tab()}:${this.picked()?.key}`,
    computation: () => { const c = this.picked(); return !c ? 0 : c.offer && this.tab() === 'buy' ? Math.max(c.low, Math.min(this.top(c), c.guide)) : c.guide; },
  });
  readonly full = computed(() => this.view().mine.length >= this.view().most);
  readonly says = linkedSignal<unknown, { key: string; vars: Record<string, string>; bad: boolean } | null>({ source: () => this.tab(), computation: () => null });
  readonly get = youGet;

  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }

  show(k: GoodsKind | null): void { this.kind.set(k); this.says.set(null); }
  turn(by: number): void { this.page.set(this.at() + by); }
  pick(key: string): void { this.key.set(key); this.says.set(null); }
  step(dir: 1 | -1): void {
    const c = this.picked();
    if (c) this.price.set(Math.min(this.tab() === 'buy' ? this.top(c) : c.high, stepPrice(c, this.price(), dir)));
  }
  /** An order never bids what the stall already asks: that is what Buy is for. */
  top(c: MarketCell): number { return c.offer ? Math.max(c.low, Math.min(c.high, c.offer.price - 1)) : c.high; }

  priceOn(g: MarketCell): string {
    const o = g.offer;
    if (!o) return this.tab() === 'buy' ? this.t('warfare.market.noneNow') : `~ ${g.guide.toLocaleString()}`;
    return this.tab() === 'mine' ? this.t(o.side === 'sell' ? 'warfare.market.selling' : 'warfare.market.wanting', { n: o.price.toLocaleString() }) : o.price.toLocaleString();
  }

  /** One line on the thing: who sells it, and what sets this gun apart. */
  about(c: MarketCell): string {
    const o = c.offer, parts = [
      this.tab() === 'buy' ? o ? this.t(o.bot ? 'warfare.market.bot' : 'warfare.market.by', { name: o.name }) : this.t('warfare.market.nobody') : '',
      c.called ? `“${c.called}”` : '',
      c.tier ? this.t(`warfare.tier.${c.tier}`) : '',
      c.kills ? this.t('warfare.feed.gunKills', { n: c.kills }) : '',
      c.skin ? this.t(`warfare.skin.${c.skin}`) : '',
      ...c.atts.map(a => this.t(`warfare.item.${a}`)),
    ];
    return parts.filter(Boolean).join(' · ');
  }
  list(paid: readonly number[]): string { return paid.slice(-4).map(n => n.toLocaleString()).join(', '); }

  private do(op: BagOp, key: string, c?: MarketCell, n?: number): void {
    const ok = this.act()(op);
    this.says.set({ key: ok ? key : 'warfare.market.says.no', vars: { what: c ? this.t(c.name) : '', n: n?.toLocaleString() ?? '' }, bad: !ok });
  }
  buy(c: MarketCell): void { this.do({ op: 'xbuy', n: c.offer!.n }, 'warfare.market.says.bought', c, c.offer!.price); }
  order(c: MarketCell): void { this.do({ op: 'xwish', id: c.id, price: this.price() }, 'warfare.market.says.ordered', c, this.price()); }
  sell(c: MarketCell): void { this.do({ op: 'xsell', ...c.mine!, price: this.price() }, 'warfare.market.says.listed', c, this.price()); }
  back(c: MarketCell): void { this.do({ op: 'xback', n: c.offer!.n }, 'warfare.market.says.back', c); }
  collect(): void { this.do({ op: 'xcollect' }, 'warfare.market.says.collected'); }
}
