/**
 * frontier.component.ts — Your Base, in the open land west of Haven: pick who helps you, tap a spot, build it up and
 * attack the neighbours.
 *
 * The war's page (warfare.component.ts) shows it while you are here and takes it away when you leave; the base has a
 * save of its own. Its iron, stone and lettering are the war's: the CSS reads that page's variables. The game runs outside Angular (client/game.ts) and hands this component one plain object to draw: big picture buttons, one row of
 * them at a time, and one line that says what to do next.
 */
import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, NgZone, output, signal, viewChild } from '@angular/core';
import { LazyFirestoreService } from '../../shared/lazy-firestore.service';
import { TranslationService } from '../../translation.service';
import { cornerUrl, ironUrl } from '../client/grime';
import { readSoundSettings } from '../client/sound';
import { FrontierGame, type Hud } from './client/game';
import { Online, playerId, type Visit } from './client/online';
import { MARKS, SIGNS, TINT } from './client/signs';
import { FRONTIER_I18N } from './frontier.i18n';
import type { AwayReport } from './sim/frontier';
import { BALANCE, BUILDINGS, type BuildingKind, has, kindFor, type Mutation, type Side, SIDES, TITAN, type UnitKind } from './sim/kit';

@Component({
  selector: 'app-frontier',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './frontier.component.html',
  styleUrl: './frontier.component.css',
})
export class FrontierComponent {
  private readonly i18n = inject(TranslationService);
  private readonly zone = inject(NgZone);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly gl = viewChild.required<ElementRef<HTMLCanvasElement>>('gl');
  private readonly over = viewChild.required<ElementRef<HTMLCanvasElement>>('over');
  /** Back to Haven. */
  readonly leave = output();
  readonly hud = signal<Hud | null>(null);
  readonly pics = signal<Record<string, string>>({});
  readonly loaded = signal(0);
  readonly broken = signal(false);
  readonly away = signal<AwayReport | null>(null);
  /** Players who raided your base's copy while you were away. */
  readonly visits = signal<Visit[]>([]);
  readonly held = computed(() => this.visits().filter(v => !v.won).length);
  readonly guardPay = BALANCE.guardPay;
  /** The plate about real players, and what it is doing. */
  readonly net = signal<null | 'ask' | 'busy' | 'failed'>(null);
  readonly mine = signal(false);
  readonly sure = signal(false);
  readonly muted = signal(false);
  readonly touch = signal(false);
  readonly sides = SIDES;
  readonly signs = SIGNS;
  readonly marks = MARKS;
  readonly tint = TINT;
  readonly titanWins = BALANCE.titanWins;
  readonly buildings = BUILDINGS;
  /** The powers you hold, strongest first. */
  readonly powers = computed(() => { const m = this.hud()?.mutations ?? {}; return (Object.keys(m) as Mutation[]).filter(k => has(m, k)).sort((a, b) => has(m, b) - has(m, a)); });
  /** "Frozen Exploding Giant Monsters": the army's name is what is in it. Spanish puts the noun first. */
  readonly armyName = computed(() => {
    const h = this.hud();
    if (!h) return '';
    const noun = this.t(`frontier.noun.${h.side}`), top = this.powers().slice(0, 3).map(p => this.t(`frontier.mut.${p}`));
    return this.i18n.getCurrentLanguage() === 'es' ? [noun, ...top.map(plural)].join(' ') : [...top, noun].join(' ');
  });
  readonly online = new Online(inject(LazyFirestoreService));
  game: FrontierGame | null = null;

  constructor() {
    this.i18n.register(FRONTIER_I18N);
    afterNextRender(() => {
      void document.fonts?.load('700 14px Cinzel');
      this.muted.set(readSoundSettings().muted);
      this.touch.set(matchMedia('(pointer: coarse)').matches);
      this.host.style.setProperty('--wf-iron-tex', `url(${ironUrl()})`);
      this.host.style.setProperty('--wf-corner', `url(${cornerUrl()})`);
      this.zone.runOutsideAngular(() => {
        try {
          this.game = new FrontierGame(this.gl().nativeElement, this.over().nativeElement, {
            t: k => this.t(k), name: id => this.name(id), online: this.online, touch: this.touch(),
            onHud: h => this.hud.set(h), onAway: r => this.away.set(r), onVisits: v => this.visits.set(v), onLoad: s => this.loaded.set(s), onPictures: p => this.pics.set(p),
            plateOpen: () => this.plateOpen(), closePlate: () => this.closePlate(), onPowers: () => this.mine.set(true), press: () => this.press(),
          });
          (window as unknown as Record<string, unknown>)['__frontier'] = this.game.debug;
          this.game.start().catch(err => this.fail(err));
        } catch (err) { this.fail(err); }
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.game?.stop();
      if (typeof document === 'undefined') return;
      delete (window as unknown as Record<string, unknown>)['__frontier'];
    });
  }
  private plateOpen(): boolean { return !!this.away() || !!this.visits().length || !!this.net() || this.mine(); }
  /** Esc: whatever lies on top goes first. */
  closePlate(): void {
    if (this.away() || this.visits().length) { this.away.set(null); this.visits.set([]); }
    else if (this.net()) this.net.set(null);
    else if (this.sure()) this.sure.set(false);
    else this.mine.set(false);
  }
  /** The button that glows, for the E key. */
  private press(): boolean { const b = this.host.querySelector<HTMLElement>('button.pulse'); b?.click(); return !!b; }
  private fail(err: unknown): void { console.error('[frontier] could not start', err); this.broken.set(true); }

  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
  /** Bots have names. A player's base gets one made up from their id, the same on every screen: nobody's own name is shown. */
  name(id: string): string {
    if (!id.startsWith('p:')) return this.t(`frontier.name.${id}`);
    let h = 7;
    for (const c of id) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
    return this.t('frontier.player', { a: this.t(`frontier.player.a${h % 12}`), b: this.t(`frontier.player.b${Math.floor(h / 12) % 12}`) });
  }
  myName(): string { return this.name(playerId(this.online.me ?? '')); }
  names(v: Visit[]): string { return [...new Set(v.map(x => this.name(x.id)))].slice(0, 3).join(', '); }
  async connect(on: boolean): Promise<void> {
    this.net.set('busy');
    const ok = on ? await this.game!.goOnline() : (await this.game!.goOffline()) ? 'on' : 'failed';
    this.net.set(ok === 'failed' ? 'failed' : 'ask');
  }
  pic(k: BuildingKind | UnitKind): string { return this.pics()[k] ?? ''; }
  heart(s: Side): string { return this.pic(kindFor(s, 'heart')); }
  titan(s: Side): UnitKind { return TITAN[s]; }
  maker(k: UnitKind): string { return this.t('frontier.b.' + (Object.keys(BUILDINGS) as BuildingKind[]).find(b => BUILDINGS[b].makes === k)); }
  /** A neighbour's level as a word. */
  hard(level: number): string { return this.t(`frontier.hard.${Math.min(4, level)}`); }
  times(n: number): number[] { return Array.from({ length: Math.min(3, n) }, (_, i) => i); }
  clock(s: number): string { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  power(m: Mutation): number { return has(this.hud()?.mutations ?? {}, m); }
  sound(): void {
    const s = { ...readSoundSettings(), muted: !this.muted() };
    if (!s.muted && !s.volume) s.volume = 0.7; // the war's slider was left at nothing
    this.muted.set(s.muted);
    try { localStorage.setItem('xw.sound', JSON.stringify(s)); } catch { /* storage is off */ }
  }
}

/** Spanish adjectives after a plural noun. */
const plural = (s: string): string => (s === 'No muerto' ? 'no muertos' : `${s.toLowerCase()}${/[aeiou]$/i.test(s) ? 's' : 'es'}`);
