/**
 * <app-station-tabs> — the row of tabs across the top of a station journal.
 *
 *   <app-station-tabs [tabs]="tabs" [(active)]="tab" />
 *   tabs: StationTab[] = [{ id: 'ready', label: 'Ready now', badge: 3 }, { id: 'weapon', label: 'Weapons' }]
 *
 * A tab with a `route` is a link (the Forge hub: Crafting · Enchanting · Runes
 * are three routes that read as one station); without one it is a button that
 * sets `active`. One row that scrolls sideways (snap) everywhere; in the world the chosen tab is lit wood, never the
 * primary's brass (ui-pass-3 §5: one brass per window, and it belongs to the action).
 */
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, inject, input, model, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface StationTab {
  id: string;
  label: string;
  /** Optional count shown as a small pill ("3 ready"). */
  badge?: number | null;
  /** When set the tab is a router link instead of a button. */
  route?: string;
}

@Component({
  selector: 'app-station-tabs',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (more()) { <button type="button" class="tabs__turn" tabindex="-1" aria-hidden="true" [disabled]="atStart()" (click)="turn(-1)">◀</button> }
    <nav #row class="tabs" (scroll)="measure()" role="tablist" [attr.aria-label]="label() || null">
      @for (tab of tabs(); track tab.id) {
        @if (tab.route) {
          <a class="tab" [routerLink]="tab.route" [class.is-on]="active() === tab.id"
             [attr.aria-current]="active() === tab.id ? 'page' : null">
            {{ tab.label }}
            @if (tab.badge) { <span class="tab__badge">{{ tab.badge }}</span> }
          </a>
        } @else {
          <button type="button" class="tab" role="tab" [class.is-on]="active() === tab.id" [attr.data-tab]="tab.id"
                  [attr.aria-selected]="active() === tab.id" (click)="pick(tab.id, $event)">
            {{ tab.label }}
            @if (tab.badge) { <span class="tab__badge">{{ tab.badge }}</span> }
          </button>
        }
      }
    </nav>
    @if (more()) { <button type="button" class="tabs__turn" data-tabs-next tabindex="-1" aria-hidden="true" [disabled]="atEnd()" (click)="turn(1)">▶</button> }
  `,
  styleUrls: ['./station-tokens.css', './station-tabs.component.css'],
})
export class StationTabsComponent {
  readonly tabs = input.required<readonly StationTab[]>();
  readonly active = model<string>('');
  /** Accessible name for the row ("Forge stations", "Recipe types"). */
  readonly label = input<string>('');

  /** More tabs than the row holds (a phone): an arrow at each end turns to the next ones, so nobody has to find the swipe. */
  private readonly row = viewChild.required<ElementRef<HTMLElement>>('row');
  readonly more = signal(false);
  readonly atStart = signal(true);
  readonly atEnd = signal(false);

  constructor() {
    const gone = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => this.measure());
      const el = this.row().nativeElement;
      ro.observe(el);
      for (const tab of Array.from(el.children)) ro.observe(tab);
      gone.onDestroy(() => ro.disconnect());
    });
  }
  measure(): void {
    const el = this.row().nativeElement;
    // Measured against the whole host, so the arrows taking their room can't make themselves come and go.
    this.more.set(el.scrollWidth > (el.parentElement?.clientWidth ?? el.clientWidth) + 2);
    this.atStart.set(el.scrollLeft <= 2);
    this.atEnd.set(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
  }
  turn(by: number): void {
    const el = this.row().nativeElement;
    el.scrollBy({ left: by * el.clientWidth * .8, behavior: 'instant' as ScrollBehavior });
  }

  /** Choose a tab and bring it fully into the row's view (a tab half under the row's edge reads as cut). */
  pick(id: string, ev: Event): void {
    this.active.set(id);
    const el = ev.currentTarget as HTMLElement | null;
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' as ScrollBehavior });
  }
}
