/**
 * warfare.component.ts — `/play/warfare`: drop straight into the Ashfall war zone.
 *
 * No menus before the fight: the route spawns you in Haven with the Ridgeback rifle and the Warden
 * pistol. The world is the shared simulation in sim/ (the multiplayer server will run the same
 * code); this component only turns keys, mouse and thumbs into a SoldierInput and draws what the
 * sim says (a Three.js scene plus a 2D HUD canvas over it), outside Angular's change detection. The menu and the phone buttons are
 * plain DOM so they are real, focusable, ≥ 44 px buttons.
 */
import {
  afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, NgZone, signal, viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslationService } from '../translation.service';
import { WARFARE_I18N } from './warfare.i18n';
import { WarfareGame } from './client/game';

@Component({
  selector: 'app-warfare',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './warfare.component.html',
  styleUrl: './warfare.component.css',
})
export class WarfareComponent {
  private readonly i18n = inject(TranslationService);
  private readonly zone = inject(NgZone);
  private readonly glCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('gl');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');

  readonly started = signal(false);
  readonly menuOpen = signal(false);
  readonly touch = signal(false);
  private game: WarfareGame | null = null;

  constructor() {
    this.i18n.register(WARFARE_I18N);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.touch.set(matchMedia('(pointer: coarse)').matches);
      this.zone.runOutsideAngular(() => {
        this.game = new WarfareGame(this.glCanvas().nativeElement, this.canvas().nativeElement, {
          t: (key, vars) => this.t(key, vars),
          touch: this.touch(),
          onMenu: () => this.zone.run(() => this.menuOpen.update(v => !v)),
        });
        this.game.start();
      });
      this.started.set(true);
    });
    destroyRef.onDestroy(() => this.game?.stop());
  }

  t(key: string, vars?: Record<string, string | number>): string {
    return this.i18n.translate(key, vars);
  }

  toggleMenu(): void {
    this.menuOpen.update(v => !v);
  }

  reload(): void {
    this.game?.press('reload');
  }

  swap(): void {
    this.game?.press('swap');
  }
}
