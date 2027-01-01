/**
 * hud-bar.component.ts — the desktop bottom bar (the owner's Diablo II: Resurrected reference: glass orbs in iron,
 * a stone shelf, two carved figures): the life orb
 * on the left, the mana orb on the right, and between them one framed panel with the XP strip along its top, a grid of
 * small menu buttons, the eight skill slots (two rows of four: 1–4 below, 5–8 above) and the potion belt.
 *
 * Phones keep their own touch layout (the HUD renders the old pieces there); this bar is for a keyboard and a mouse.
 * It owns no game state: it reads the HUD (`hud`) and calls its methods, so every cooldown, count and tooltip stays the
 * HUD's. The classes the specs know (.td-skills .td-skill .td-belt .td-pot .td-stone .td-dock [data-xp-bar]) are kept.
 * Keycaps come from the keymap (shared/keys), so a rebound key shows on its slot at once.
 */
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import type { SideScrollerComponent } from '../side-scroller.component';
import { glyphArt } from '../../shared/art/art';
import { DropTargetDirective } from '../../shared/inventory-grid/drop-target.directive';

const SLOTS_TOP = [5, 6, 7, 8], SLOTS_BOTTOM = [1, 2, 3, 4];

@Component({
  selector: 'app-hud-bar',
  standalone: true,
  imports: [DropTargetDirective],
  changeDetection: ChangeDetectionStrategy.Default,
  templateUrl: './hud-bar.component.html',
  styleUrls: ['./hud-bar.component.css'],
})
export class HudBarComponent {
  /** The play view: the bar reads its state and calls its methods. */
  @Input({ required: true }) hud!: SideScrollerComponent;
  readonly glyph = glyphArt;
  readonly rows: readonly (readonly number[])[] = [SLOTS_TOP, SLOTS_BOTTOM];

  /** The filled share of an orb, 0..1, in hundredths. */
  fill(now: number, max: number): number { return Math.max(0, Math.min(1, Math.round((now / Math.max(1, max)) * 100) / 100)); }
  /** The ability on a slot (1–8), if one is put there. */
  ability(n: number) { return this.hud.tdAbilities.find(a => a.key === String(n)) ?? null; }
  t(key: string, params?: Record<string, string | number>): string { return this.hud.t(key, params); }
}
