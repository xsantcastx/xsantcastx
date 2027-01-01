/**
 * skills-panel.component.ts — all eight skills, for dummies.
 *
 * One card per skill. Each card answers three questions and nothing else:
 * how good am I (the big number and the bar), what do I get next (one line),
 * and how do I train it (one line). The whole unlock table hides behind
 * Details. In the world it opens as the 'skills' panel; it is standalone, so
 * any page can drop `<app-skills-panel>` in as well.
 */
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';

import { TranslationService } from '../../translation.service';
import { ActivityProgressionGateway } from '../activity/activity-progression.gateway';
import { formatXp, levelProgressPct, miningLevelView, type MiningLevelView } from '../activity/mining-level';
import { CraftingService } from '../crafting/crafting.service';
import { artFor } from '../art/art';
import type { ActivityLedger } from '../activity/activity.model';
import { BASALT_SEAMWORKS_HREF } from '../narrative/chapter.model';
import { ROOTGLASS_CANOPY_HREF } from '../activity/foraging.model';
import { MERIDIAN_ORRERY_HREF } from '../activity/prospecting.model';
import { SKILLS, skillXp, type SkillDef, type SkillId } from './skill.model';
import { SKILL_UNLOCKS, nextUnlock, unlockText, type SkillUnlock } from './skill-unlocks';
import { titleFor, titleText } from './skill-titles';
import { SKILL_TITLES_I18N } from './skill-titles.i18n';
import { foundInPlaces } from '../world/found-in';
import { foundInWorld } from '../world/found-in.data';
import { DelveMissionChipComponent } from '../npc/delve-mission-chip.component';
import { LedgerCatchComponent } from '../fishing/ledger-catch.component';
import { FISHING_I18N } from '../fishing/fishing.i18n';

/** Skills with a place to train them get one obvious button there. */
const GO: Partial<Record<SkillId, { href: string; key: string }>> = {
  mining: { href: BASALT_SEAMWORKS_HREF, key: 'work.tile.go' },
  foraging: { href: ROOTGLASS_CANOPY_HREF, key: 'work.tile.goCanopy' },
  prospecting: { href: MERIDIAN_ORRERY_HREF, key: 'work.tile.goOrrery' },
};

interface SkillCard {
  def: SkillDef;
  view: MiningLevelView;
  pct: number;
  /** "1.2M / 1.3M XP to level 101", K/M-formatted so a card past 99 stays one line. */
  toNext: string | null;
  /** The skill's title past 99 ("Seam-Sage"), or null below 100. */
  title: string | null;
  /** Translated "what's next" line, or null at the end of the table. */
  next: string | null;
  /** `where` is the "Found in" line for a gathering row, derived from world data. */
  rows: ReadonlyArray<{ level: number; text: string; earned: boolean; where: string | null }>;
  go: { href: string; key: string } | null;
}

@Component({
  selector: 'app-skills-panel',
  standalone: true,
  imports: [RouterLink, DelveMissionChipComponent, LedgerCatchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="sk" aria-labelledby="sk-title">
      <!-- Named by its host (the place head, the Character tab): the heading stays for screen readers. -->
      <h2 id="sk-title" class="sk__title visually-hidden">{{ t('skills.title') }}</h2>
      <p class="sk__lead">{{ t('skills.lead') }}</p>
      <app-delve-mission-chip class="sk__mission"></app-delve-mission-chip>
      <!-- The Lodge Warden's daily fish (Fishing, Phase 6). -->
      <app-ledger-catch class="sk__mission"></app-ledger-catch>

      <ul class="sk__grid">
        @for (card of cards; track card.def.id) {
          <li class="sk__card">
            <div class="sk__head">
              @if (art(card.def.artId); as a) {
                <img class="sk__mark" [src]="a.src" [attr.srcset]="a.srcset" sizes="40px"
                     alt="" width="40" height="40" loading="lazy" decoding="async">
              }
              <div class="sk__named">
                <h3 class="sk__name">{{ t(card.def.labelKey) }}</h3>
                @if (card.title; as title) { <span class="sk__epithet">{{ title }}</span> }
              </div>
              <span class="sk__lvl" [attr.aria-label]="t('skills.levelLabel', { n: card.view.level })">{{ card.view.level }}</span>
            </div>

            <div class="sk__bar" role="progressbar"
                 aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="card.pct"
                 [attr.aria-label]="t('hub.skills.barLabel', { name: t(card.def.labelKey) })">
              <span class="sk__fill" [style.width.%]="card.pct"></span>
            </div>
            @if (card.toNext; as toNext) { <p class="sk__tonext">{{ toNext }}</p> }

            <p class="sk__next">
              @if (card.next; as next) { {{ next }} } @else { {{ t('skills.allDone') }} }
            </p>

            <details class="sk__details">
              <summary>{{ t('skills.details') }}</summary>
              <p class="sk__open">{{ t(card.def.labelKey) }} · {{ card.view.level }}</p>
              <p class="sk__hint">{{ t(card.def.hintKey) }}</p>
              @if (card.go; as go) {
                <a class="sk__go" [routerLink]="go.href">{{ t(go.key) }}</a>
              }
              <p class="sk__xp">{{ t('skills.xpTotal', { xp: xp(card.view.xp) }) }}</p>
              <ol class="sk__table">
                @for (row of card.rows; track $index) {
                  <li class="sk__row" [class.sk__row--earned]="row.earned">
                    <span class="sk__row-lvl">{{ row.level }}</span>
                    <span class="sk__row-text">{{ row.text }}
                      @if (row.where; as where) {
                        <span class="sk__row-where">{{ t('skills.foundIn', { where }) }}</span>
                      }
                    </span>
                  </li>
                }
              </ol>
            </details>
          </li>
        }
      </ul>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .sk__title { margin: 0 0 0.25rem; font: 700 1.15rem/1.2 var(--font-lore); color: var(--gf-ink); }
    .sk__lead { margin: 0 0 1rem; color: var(--gf-dim); }

    .sk__grid {
      list-style: none; margin: 0; padding: 0;
      display: grid; gap: 10px;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    }
    .sk__card {
      display: flex; flex-direction: column; gap: 8px;
      padding: 0.9rem;
      border: 1px solid var(--gf-edge-strong);
      border-radius: var(--gf-radius);
      background: var(--gf-panel);
    }
    .sk__head { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; align-items: center; gap: 10px; }
    .sk__mark { object-fit: contain; filter: drop-shadow(0 1px 3px rgba(0,0,0,.6)); }
    .sk__name {
      margin: 0;
      font: 700 12px/1.1 var(--cozy-font-read);
      letter-spacing: 0.12em; text-transform: uppercase;
      color: var(--gf-ink);
    }
    .sk__named { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .sk__epithet { color: var(--gf-accent-text); font-size: 0.74rem; line-height: 1.2; overflow-wrap: anywhere; }
    .sk__tonext { margin: -2px 0 0; color: var(--gf-faint); font-size: 0.72rem; font-variant-numeric: tabular-nums; }
    .sk__lvl {
      font: 700 30px/1 var(--font-game);
      color: var(--gf-accent-text);
      font-variant-numeric: tabular-nums;
    }

    .sk__bar { height: 8px; border-radius: 99px; background: rgba(0,0,0,.45); overflow: hidden; }
    .sk__fill {
      display: block; height: 100%; border-radius: inherit;
      background: linear-gradient(90deg, var(--forge-ember), var(--gf-accent));
      transition: width .4s ease;
    }

    .sk__next { margin: 0; color: var(--gf-ink); font-size: 0.85rem; line-height: 1.35; }
    .sk__hint { margin: 0; color: var(--gf-dim); font-size: 0.78rem; line-height: 1.35; }

    .sk__go {
      align-self: flex-start;
      min-height: 44px; display: inline-flex; align-items: center;
      padding: 0 14px;
      border: 1px solid var(--gf-accent);
      border-radius: var(--gf-radius-sm);
      color: var(--gf-accent-text); text-decoration: none;
      font: 700 11px/1 var(--cozy-font-read);
      letter-spacing: 0.1em; text-transform: uppercase;
    }
    .sk__go:focus-visible { outline: 2px solid var(--gf-accent-text); outline-offset: 2px; }
    .sk__details summary {
      min-height: 44px; display: flex; align-items: center;
      cursor: pointer; color: var(--gf-accent-text);
      font: 700 11px/1 var(--cozy-font-read);
      letter-spacing: 0.1em; text-transform: uppercase;
    }
    .sk__details summary:focus-visible { outline: 2px solid var(--gf-accent-text); outline-offset: 2px; }
    .sk__xp { margin: 0 0 0.4rem; color: var(--gf-faint); font-size: 0.72rem; font-variant-numeric: tabular-nums; }
    .sk__table { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    .sk__row { display: grid; grid-template-columns: 2.4em minmax(0, 1fr); gap: 8px; font-size: 0.76rem; color: var(--gf-faint); }
    .sk__row--earned { color: var(--gf-ink); }
    .sk__mission { margin: 0 0 1rem; }
    .sk__row-where { display: block; color: var(--gf-faint); font-size: 0.7rem; }
    .sk__row-lvl { font-variant-numeric: tabular-nums; text-align: right; color: var(--gf-dim); }
    .sk__row--earned .sk__row-lvl { color: var(--gf-accent-text); }

    /* In the world nothing scrolls: nine small cards, and a card opens over them as a page of its own. */
    .sk__open { display: none; }
    :host-context(.place) .sk { position: relative; }
    :host-context(.place) .sk__lead { display: none; }
    :host-context(.place) .sk__mission { margin: 0 0 8px; }
    :host-context(.place) .sk__grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    :host-context(.place) .sk__card { position: relative; gap: 4px; padding: 8px 10px; border: 0; background: var(--cozy-well); box-shadow: 0 0 0 1px var(--cozy-wood-0), inset 0 0 0 1px var(--cozy-wood-3); }
    :host-context(.place) .sk__card:hover { box-shadow: 0 0 0 1px var(--cozy-wood-0), inset 0 0 0 1px var(--cozy-brass); }
    :host-context(.place) .sk__name { font: 600 16px/1.1 var(--font-pixel); letter-spacing: .02em; text-transform: none; color: var(--cozy-glow); }
    :host-context(.place) .sk__lvl { font-size: 24px; color: var(--cozy-cream); }
    :host-context(.place) .sk__bar { box-shadow: 0 0 0 1px var(--cozy-wood-3); }
    :host-context(.place) :is(.sk__next, .sk__tonext) { font-size: 14px; line-height: 1.25; }
    :host-context(.place) .sk__next { min-height: 2.5em; }
    :host-context(.place) .sk__tonext { margin: 0; color: var(--cozy-ink-soft); }
    :host-context(.place) .sk__details > summary { position: absolute; inset: 0; min-height: 44px; font-size: 0; list-style: none; }
    :host-context(.place) .sk__card:has(.sk__details[open]) { position: static; }
    :host-context(.place) .sk__details[open] { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; align-items: start; gap: 8px; padding: 14px 16px; background: var(--cozy-plate); box-shadow: 0 0 0 1px var(--cozy-wood-0), inset 0 0 0 1px var(--cozy-brass-lo); }
    :host-context(.place) .sk__details[open] > summary { inset: 8px 8px auto auto; width: 44px; height: 44px; justify-content: center; }
    :host-context(.place) .sk__details[open] > summary::before { content: ''; width: 28px; height: 28px; background: url('/assets/realms/ui/close.webp') center / 100% no-repeat; }
    :host-context(.place) .sk__open { display: block; margin: 0; font: 600 20px/1.2 var(--font-pixel); color: var(--cozy-glow); }
    :host-context(.place) :is(.sk__hint, .sk__xp) { margin: 0; font-size: 15px; color: var(--cozy-cream); }
    :host-context(.place) .sk__go { border: 0; background: var(--cozy-go); color: var(--cozy-glow); box-shadow: var(--cozy-go-rim); font: 600 14px/1 var(--font-pixel); letter-spacing: .03em; text-transform: none; }
    :host-context(.place) .sk__table { grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 4px 16px; width: 100%; }
    :host-context(.place) .sk__row { font-size: 14px; line-height: 1.25; }
    :host-context(.place) .sk__row-where { font-size: 13px; }
    @media (min-width: 901px) and (max-height: 900px) {
      :host-context(.place) .sk__grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      :host-context(.place) .sk__tonext { display: none; }
      :host-context(.place) .sk__head { grid-template-columns: 32px minmax(0, 1fr) auto; gap: 8px; }
      :host-context(.place) .sk__mark { width: 32px; height: 32px; }
      :host-context(.place) .sk__name { font-size: 14px; }
    }
    @media (max-width: 900px) {
      :host-context(.place) .sk__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
      :host-context(.place) .sk__card { min-height: 52px; padding: 5px 8px; }
      :host-context(.place) .sk__head { grid-template-columns: 28px minmax(0, 1fr) auto; gap: 6px; }
      :host-context(.place) .sk__mark { width: 28px; height: 28px; }
      :host-context(.place) .sk__name { font-size: 13px; }
      :host-context(.place) .sk__lvl { font-size: 18px; }
      :host-context(.place) :is(.sk__next, .sk__tonext) { display: none; }
      :host-context(.place) .sk__mission { margin-bottom: 6px; }
    }
    @media (max-width: 480px) {
      :host-context(.place) .sk__card { min-height: 46px; padding-block: 3px; }
      :host-context(.place) .sk__grid { gap: 4px; }
      :host-context(.place) .sk__name { font-size: 12px; letter-spacing: 0; }
      :host-context(.place) .sk__lvl { font-size: 16px; }
      :host-context(.place) .sk__mark { width: 24px; height: 24px; }
      :host-context(.place) .sk__head { grid-template-columns: 24px minmax(0, 1fr) auto; }
    }
    @media (max-height: 500px) and (orientation: landscape) {
      :host-context(.place) .sk { display: grid; grid-template-columns: 1fr 1fr; gap: 0 8px; align-items: start; }
      :host-context(.place) .sk__grid { grid-column: 1 / -1; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
      :host-context(.place) .sk__card { min-height: 46px; padding-block: 3px; }
      :host-context(.place) .sk__name { font-size: 12px; letter-spacing: 0; }
    }

    @media (prefers-reduced-motion: reduce) { .sk__fill { transition: none; } }
  `],
})
export class SkillsPanelComponent implements OnInit {
  private readonly activity = inject(ActivityProgressionGateway);
  private readonly crafting = inject(CraftingService);
  private readonly i18n = inject(TranslationService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  cards: SkillCard[] = [];

  ngOnInit(): void {
    // Fishing's words (its name, hint and unlock rows) live in its lazy table.
    this.i18n.register(FISHING_I18N);
    // The titles past 99 and the "XP to level" line (skill-titles.i18n.ts).
    this.i18n.register(SKILL_TITLES_I18N);
    this.activity.init();
    this.crafting.init();
    this.activity.snapshot$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(snap => this.build(snap));
    this.crafting.snapshot$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.build(this.activity.snapshot));
  }

  t(key: string, vars?: Record<string, string | number>): string {
    return this.i18n.translate(key, vars);
  }

  art(id: string) { return artFor(id); }

  xp(n: number): string { return formatXp(n); }

  private build(snap: ActivityLedger): void {
    const bench = this.crafting.snapshot.xp;
    this.cards = SKILLS.map(def => {
      const xp = skillXp(snap.progress, def.id, def.id === 'smithing' ? bench : 0);
      const view = miningLevelView(xp);
      const upcoming = nextUnlock(def.id, xp);
      return {
        def,
        view,
        pct: levelProgressPct(view),
        toNext: view.next == null ? null : this.t('skills.toNext', { into: formatXp(view.into), span: formatXp(view.span), level: view.level + 1 }),
        title: this.titleOf(def.id, view.level),
        next: upcoming ? this.t('skills.next', { what: this.text(upcoming.unlocks[0]), level: upcoming.level }) : null,
        rows: SKILL_UNLOCKS[def.id].map(u => ({
          level: u.level,
          text: this.text(u),
          earned: u.level <= view.level,
          where: u.kind === 'node' ? foundInPlaces(foundInWorld(u.materialId)) : null,
        })),
        go: GO[def.id] ?? null,
      };
    });
    this.cdr.markForCheck();
  }

  private titleOf(id: SkillId, level: number): string | null {
    const title = titleFor(id, level);
    return title ? titleText(title, (key, vars) => this.t(key, vars)) : null;
  }

  private text(u: SkillUnlock): string {
    return unlockText(u, (key, vars) => this.t(key, vars));
  }
}
