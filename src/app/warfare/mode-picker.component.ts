/**
 * mode-picker.component.ts: what you are about to play, asked once as you press play. Four pictures, one tap: the war,
 * a night of Zombies vs Humans (sim/siege.ts), a battle for the zones (sim/battle.ts) or the Raid (sim/raid.ts). The one you played last is lit.
 * A link can skip it (`?mode=war`, `?mode=zombies`, `?mode=battle`, `?mode=raid`), and choosing writes that into the address, so a reload stays where you were.
 */
import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslationService } from '../translation.service';

export type Mode = 'war' | 'siege' | 'battle' | 'raid';
const IN_URL: Readonly<Record<Mode, string>> = { war: 'war', siege: 'zombies', battle: 'battle', raid: 'raid' };
const KEY = 'xw.mode';

/** What the address asks for; null: ask. Scripts that drive the page land in the war, as they always have, unless they say. */
export function modeFromUrl(): Mode | null {
  const at = new URLSearchParams(location.search), q = at.get('mode');
  if (at.has('party')) return 'war'; // a friend's invite link: straight to them
  const asked = (Object.keys(IN_URL) as Mode[]).find(m => IN_URL[m] === q);
  return asked ?? (navigator.webdriver && !q ? 'war' : null);
}
export function keepMode(mode: Mode): void {
  history.replaceState(history.state, '', `${location.pathname}?mode=${IN_URL[mode]}`);
  try { localStorage.setItem(KEY, mode); } catch { /* storage blocked: asked without a hint next time */ }
}
/** Start the page again with the question: the world, its sounds and its line to the server go with the old one. */
export function askMode(): void { location.assign(`${location.pathname}?mode=pick`); }

@Component({
  selector: 'app-warfare-mode-picker',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './mode-picker.component.css',
  template: `
    <h1>{{ t('warfare.mode.title') }}</h1>
    <div class="m-cards">
      @for (m of modes; track m) {
        <button type="button" class="m-card" [class.last]="m === last" [attr.data-testid]="'wf-mode-' + m" (click)="pick.emit(m)">
          <img [src]="'/assets/warfare/ui/mode-' + m + '.webp'" alt="" width="960" height="600">
          <span class="m-text">
            <b>{{ t('warfare.mode.' + m) }}</b>
            <span>{{ t('warfare.mode.' + m + '.does') }}</span>
            <em>{{ t('warfare.mode.' + m + '.how') }}</em>
          </span>
        </button>
      }
    </div>
    <a routerLink="/play">{{ t('warfare.menu.library') }}</a>
  `,
})
export class WarfareModePickerComponent {
  private readonly i18n = inject(TranslationService);
  readonly pick = output<Mode>();
  readonly modes: readonly Mode[] = ['war', 'siege', 'battle', 'raid'];
  readonly last: Mode;

  constructor() {
    let kept: string | null = null;
    try { kept = localStorage.getItem(KEY); } catch { /* storage blocked */ }
    this.last = this.modes.find(m => m === kept) ?? 'war';
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => host.nativeElement.querySelector<HTMLElement>('.m-card.last')?.focus({ preventScroll: true }));
  }
  t(key: string): string { return this.i18n.translate(key); }
}
