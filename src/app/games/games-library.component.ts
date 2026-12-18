/**
 * games-library.component.ts — `/play`: the studio's games library (design doc, 2026-12-18).
 *
 * Two cards, one big button each. Eclipse Realms lives at /play/realms (and every old
 * `/play?…` deep link still opens it directly, see app-routing.module.ts); Warfare's button drops
 * you straight into the war zone at /play/warfare, no menus.
 */
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslationService } from '../translation.service';
import { GAMES_I18N } from './games.i18n';

@Component({
  selector: 'app-games-library',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './games-library.component.html',
  styleUrl: './games-library.component.css',
})
export class GamesLibraryComponent {
  private readonly i18n = inject(TranslationService);

  constructor() {
    this.i18n.register(GAMES_I18N);
  }

  t(key: string): string {
    return this.i18n.translate(key);
  }
}
