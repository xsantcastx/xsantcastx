/**
 * warfare.component.ts — `/play/warfare`: drop straight into the Ashfall war zone.
 *
 * You always begin in Haven, whose gates lead to the other places (sim/places.ts), with the Ridgeback rifle and the Warden pistol. The world is the shared simulation in sim/ (the multiplayer server will run the same
 * code); this component only turns keys, mouse and thumbs into a SoldierInput and draws what the
 * sim says (a Three.js scene, a 2D canvas for sight and sticks, DOM HUD plates), outside Angular's change detection.
 * Esc (or the Locker button) opens the Locker: loadout, skins and your ledger stats, with the war zone still
 * running behind it. The Locker and the phone buttons are plain DOM so they are real, focusable, ≥ 44 px buttons.
 */
import { BANNER_MARKS, FORM_MOVE_MARKS, ICONS } from './client/icons';
import type { FormId } from './sim/skill-tree';
import type { Stance } from './sim/rules';
import { bagArtVars, loadStonePhoto } from './client/bag-art';
import { gunGlow } from './client/gun-style';
import { cornerUrl, ironUrl, paperBloodUrl, paperUrl, wearUrl } from './client/grime';
import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, Injector, NgZone, signal, viewChild, viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslationService } from '../translation.service';
import { WARFARE_I18N } from './warfare.i18n';
import { WARFARE_NEWS_I18N } from './warfare-news.i18n';
import { WARFARE_PLACES_I18N } from './warfare-places.i18n';
import { WARFARE_HOME_I18N } from './warfare-home.i18n';
import { WARFARE_BATTLE_I18N } from './warfare-battle.i18n';
import { WarfareBattleComponent } from './battle.component';
import type { BattleScreen } from './client/battle-view';
import type { BattleOp } from './sim/battle';
import { WARFARE_ITEMS_I18N } from './warfare-items.i18n';
import { WARFARE_SKILLS_I18N } from './warfare-skills.i18n';
import { posterAmounts } from './client/bounty-view';
import { posterFee } from './sim/bounty';
import { SKINS } from './sim/skins';
import { MARKET_TABS, type MarketTab, WarfareMarketComponent } from './market.component';
import { WarfareGunsmithComponent } from './gunsmith.component';
import { WarfareZombieMakerComponent } from './zombie-maker.component';
import { WARFARE_ZOMBIE_I18N } from './warfare-zombie.i18n';
import { WarfareWatchComponent } from './watch.component';
import type { WatchView } from './client/watch';
import type { PetView } from './client/market-view';
import type { BagOp } from './sim/bag';
import { SEASON_POINTS } from './sim/season';
import { clock, metres, WarfareGame, type LockerView, type WarPage } from './client/game';
import type { SiegeOp } from './sim/siege';
import type { ArenaView } from './client/arena-view';
import { WarfareArenaComponent } from './arena.component';
import type { ArenaOp } from './sim/arena';
import { FrontierComponent } from './frontier/frontier.component';
import { speakers } from './client/speakers';
import type { HomeView } from './client/home';
import { followTrip, keepPlace, placeFromUrl, sawPlace } from './client/travel';
import { type Mode, type Place, type Trip, TRIPS } from './sim/places';
import type { MateCall } from './client/mates';
import { WarfareMateChipComponent } from './mate-chip.component';
import { COVER_MS, coverPicture, WarfareTravelCoverComponent } from './travel-cover.component';
import { WarfareWorldMapComponent, type Whereabouts } from './world-map.component';
import { WarfareSiegeComponent } from './siege.component';
import type { SiegeScreen } from './client/siege-view';
import type { RaidOp } from './sim/raid';
import type { RaidScreen } from './client/raid-view';
import { WarfareRaidComponent } from './raid.component';
import { paintBanner } from './client/war-art';

export type LockerTab = 'loadout' | 'today' | 'war' | 'bounties' | 'skins' | 'pets' | 'stats' | 'front' | 'exchange';

/**
 * A browser only turns the first finger's tap into a click. With one thumb on the move stick, every button
 * under the other thumb (Reload, Swap, Heal, Bag…) did nothing, so that tap is clicked here.
 */
function secondThumb(e: PointerEvent): void {
  if (e.pointerType !== 'touch' || e.isPrimary) return;
  const button = (e.target as Element).closest?.('button');
  if (button?.contains(document.elementFromPoint(e.clientX, e.clientY))) button.click();
}

@Component({
  selector: 'app-warfare',
  standalone: true,
  imports: [RouterLink, WarfareArenaComponent, WarfareBattleComponent, WarfareGunsmithComponent, WarfareMarketComponent, WarfareMateChipComponent, FrontierComponent, WarfareRaidComponent, WarfareSiegeComponent, WarfareTravelCoverComponent, WarfareWatchComponent, WarfareWorldMapComponent, WarfareZombieMakerComponent],
  host: { '(document:keydown.m)': "place() === 'base' && openWorld()", '[class.wf-siege]': "mode() === 'siege' || mode() === 'battle'", '[class.wf-battle]': "mode() === 'battle'", '[class.wf-pit]': '!!arena()', '[class.wf-rail]': 'arena() && !arena()!.inside' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './warfare.component.html',
  styleUrls: ['./warfare.component.css', './warfare-skills.css', './warfare-home.css'],
})
export class WarfareComponent {
  private readonly i18n = inject(TranslationService);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly glCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('gl');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly hud = viewChild.required<ElementRef<HTMLElement>>('hud');
  private readonly chat = viewChild.required<ElementRef<HTMLElement>>('chat');
  private readonly bagHost = viewChild.required<ElementRef<HTMLElement>>('bag');
  private readonly cardsHost = viewChild.required<ElementRef<HTMLElement>>('cards');
  private readonly skillsHost = viewChild.required<ElementRef<HTMLElement>>('skills');
  private readonly levelHost = viewChild.required<ElementRef<HTMLButtonElement>>('level');
  private readonly beastHost = viewChild.required<ElementRef<HTMLElement>>('beastBtn');

  readonly started = signal(false);
  /** Where you are; null until the browser has read the address. */
  readonly place = signal<Place | null>(null);
  readonly mode = computed((): Mode | null => { const p = this.place(); return p === 'base' ? null : p; });
  /** One element for the trip under way: each gets canvases and HUD hosts of its own, because a 3D view gives its canvas up when it ends. */
  readonly trips = signal<readonly number[]>([0]);
  readonly siege = signal<SiegeScreen | null>(null);
  readonly battle = signal<BattleScreen | null>(null);
  /** The Raid: the choice before it or its result; null while you are in there. */
  readonly raid = signal<RaidScreen | null>(null);
  /** The night is over, or you are not on a raid: that page has the screen. */
  readonly ended = computed(() => (this.siege() ?? this.battle())?.phase === 'over' || !!this.raid());
  /** Back to Haven; out of a raid under way only after a second press, for it costs you what you found. */
  readonly goHome = (): void => {
    const stake = this.asking() ? null : this.game?.atStake;
    if (stake) this.asking.set(stake); else this.travel('war');
  };
  readonly asking = signal<'finds' | 'gear' | null>(null);
  /** The button that asked would keep the focus, and swallow the game's keys. */
  stay(): void { this.asking.set(null); (document.activeElement as HTMLElement | null)?.blur?.(); }
  /** The picture over the page while a place opens (travel-cover.component.ts); `out` as it fades. */
  readonly cover = signal<{ place: Place | null; out: boolean } | null>({ place: null, out: false });
  readonly far = signal(0);
  /** The place that would not open: said once you are safe in Haven. */
  readonly lost = signal<Place | null>(null);
  /** Under the cover: nothing else can be asked for. */
  private readonly covered = computed(() => !!this.cover() && !this.cover()!.out);
  private coverTimer = 0;
  private patience = 0;
  private gone = false;
  /** This browser gives us no 3D: say so instead of loading for ever. */
  readonly broken = signal(false);
  readonly menuOpen = signal(false);
  /** Lucky's screen, while you are at the Arena. */
  readonly arena = signal<ArenaView | null>(null);
  readonly battleOp = (op: BattleOp): void => { this.game?.bagOp(op); };
  readonly siegeOp = (op: SiegeOp): void => { this.game?.bagOp(op); };
  readonly raidOp = (op: RaidOp): void => { this.game?.bagOp(op); };
  readonly arenaOp = (op: ArenaOp): void => { this.game?.arena(op); };
  /** Standing at the war screen: what it shows. */
  readonly watch = signal<WatchView | null>(null);
  /** The gun on the gun screen (its item uid), or null. */
  readonly inspecting = signal<number | null>(null);
  /** The zombie maker is open, over the Locker or the street. */
  readonly making = signal(false);
  /** The World page is open: where you are on it. */
  readonly world = signal<Whereabouts | null>(null);
  readonly touch = signal(false);
  /** What the phone's throw button throws; null hides it. */
  readonly medicine = signal<{ id: string; qty: number; now: boolean } | null>(null);
  readonly throwable = signal<{ id: string; qty: number; next?: string } | null>(null);
  readonly icons = ICONS;
  /** The creature you are: its big move takes the throw button, and the gun's buttons go. */
  readonly beast = signal<{ id: FormId; moves: number; rest: number } | null>(null);
  readonly moveMarks = FORM_MOVE_MARKS;
  readonly skull = BANNER_MARKS['skull'];
  /** The stance button's figure: standing, half as tall, or lying down, as you are now. */
  readonly posture = signal<Stance>('stand');
  /** One of your party went to another place: the offer to go too. */
  readonly mate = signal<MateCall | null>(null);
  readonly goWith = (to: Place): void => { this.game?.travel(to); };
  /** Safe and online with room in the party: the Invite a friend button shows. */
  readonly canShare = signal(false);
  readonly figure = computed(() => ({ stand: null, crouch: 'translate(0 8.8) scale(1 .6)', prone: 'rotate(-90 12 12) translate(-7 0)' })[this.posture()]);
  readonly tab = signal<LockerTab>('loadout');
  /** Which gun the Locker's detail card shows (0 main, 1 secondary). */
  readonly pick = signal<0 | 1>(0);
  /** Stats: the rest of the numbers, behind More. */
  readonly more = signal(false);
  /** Front: whose name was tapped (Mute and Report show for them). */
  readonly openRow = signal<string | null>(null);
  /** War: the points, today's board, or the Hall of Fame. */
  readonly warPage = signal<WarPage>('points');
  readonly warPages: readonly WarPage[] = ['points', 'today', 'season', 'hall'];
  /** Bounties: the posters, or the Judge's price form. */
  readonly posting = signal(false);
  readonly view = signal<LockerView | null>(null);
  readonly volume = signal(70);
  readonly muted = signal(false);
  /** The war paper's painted layers (client/grime.ts), made the first time the Locker opens. */
  readonly paperBg = signal('');
  /** `glow`: its colours as CSS, for the skins that shine (null for plain paint). */
  readonly skins = SKINS.map(s => ({ ...s, glow: gunGlow(s.id) }));
  readonly tabs: readonly LockerTab[] = ['loadout', 'today', 'war', 'bounties', 'skins', 'pets', 'stats', 'front'];
  /** In the Raid, the Long Night or at the Front: the same book, with your soldier as they are at home. */
  readonly away = computed(() => this.mode() !== 'war');
  /** Whose skins, pets and record the pages show: yours here in the war, yours at home when away; null when nobody here knows. */
  readonly own = computed((): HomeView | LockerView | null => { const v = this.view(); return this.away() ? v?.home ?? null : v; });
  /** Away, these pages are only in Haven. */
  readonly needsHaven = computed(() => { const k = this.tab(); return this.away() && (['today', 'war', 'bounties'].includes(k) || (['skins', 'pets', 'stats'].includes(k) && !this.own())); });
  readonly places = TRIPS;
  /** At the Broker the tabs are his: Buy, Sell, My offers. */
  readonly marketTabs = MARKET_TABS;
  readonly marketTab = signal<MarketTab>('buy');
  readonly metres = metres;
  game: WarfareGame | null = null;
  private refresh = 0;
  private wornAt = -1;
  private readonly el = inject(ElementRef);

  constructor() {
    this.i18n.register(WARFARE_I18N);
    this.i18n.register(WARFARE_ITEMS_I18N);
    this.i18n.register(WARFARE_SKILLS_I18N);
    this.i18n.register(WARFARE_BATTLE_I18N);
    this.i18n.register(WARFARE_ZOMBIE_I18N);
    this.i18n.register(WARFARE_PLACES_I18N);
    this.i18n.register(WARFARE_HOME_I18N);
    this.i18n.register(WARFARE_NEWS_I18N);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.touch.set(matchMedia('(pointer: coarse)').matches);
      // Site chrome that docks around the game (the consent bar) dresses in Warfare iron while this is mounted.
      document.documentElement.classList.add('wf-on');
      // The HUD canvas draws in Cinzel and Alegreya: fetch both now so its first labels are not drawn in a fallback face.
      void document.fonts?.load('700 11px Cinzel');
      void document.fonts?.load('600 13px Alegreya');
      // The Locker wears the Bag's stone, iron frame and plaque (one look for every page).
      const host = this.el.nativeElement as HTMLElement;
      void loadStonePhoto().then(() => { for (const [k, v] of Object.entries(bagArtVars())) host.style.setProperty(k, v); });
      const to = placeFromUrl();
      this.cover.set({ place: to, out: false });
      if (to === 'base') void this.leaveFor(to); else this.enter(to);
      (this.el.nativeElement as HTMLElement).addEventListener('pointerup', secondThumb);
      // Back or Forward to another place on this same page.
      const step = () => { if (location.pathname.endsWith('/warfare')) this.travel(placeFromUrl()); };
      addEventListener('popstate', step);
      destroyRef.onDestroy(() => removeEventListener('popstate', step));
    });
    destroyRef.onDestroy(() => {
      this.gone = true;
      this.game?.stop();
      followTrip(null);
      clearTimeout(this.coverTimer);
      clearTimeout(this.patience);
      speakers.close();
      clearInterval(this.refresh);
      if (typeof document !== 'undefined') document.documentElement.classList.remove('wf-on');
    });
  }

  /** Through a gate, or home. One trip at a time: a second press while the cover is up does nothing. */
  travel(to: Place): void {
    if (this.covered() || to === this.place()) return;
    speakers.cross(to === 'war'); // first, so that it covers the change
    if (this.menuOpen()) this.toggleMenu();
    this.closeWorld();
    this.lost.set(null);
    this.far.set(0);
    clearTimeout(this.coverTimer);
    this.cover.set({ place: to, out: false });
    // This world is put away once the cover hides it.
    this.coverTimer = window.setTimeout(() => void this.leaveFor(to), COVER_MS + 40);
  }

  /** Your base's page is a file of its own: with it lost, nobody has left yet. */
  private async leaveFor(to: Place): Promise<void> {
    if (to === 'base') {
      const there = await import('./frontier/frontier.component').then(() => true, () => false);
      if (this.gone) return;
      if (!there) { this.lose(to); return; }
    }
    this.cross(to);
  }

  /** `to` will not open: back to Haven, or on in it, with a line that says so. */
  lose(to: Place): void {
    this.lost.set(to);
    if (this.game) { this.uncover(); keepPlace(this.place()!); return; }
    this.cover.set({ place: 'war', out: false });
    this.cross('war');
  }

  /** You stand there: the cover goes. */
  arrive(): void {
    clearTimeout(this.patience);
    followTrip(null);
    this.started.set(true);
    this.far.set(1);
    this.uncover();
    if (this.place() === 'war') for (const to of TRIPS) new Image().src = coverPicture(to); // there at once when a gate is pressed
  }
  private uncover(): void {
    this.cover.update(c => c && { ...c, out: true });
    clearTimeout(this.coverTimer);
    this.coverTimer = window.setTimeout(() => { this.cover.set(null); this.coverTimer = window.setTimeout(() => this.lost.set(null), 12_000); }, COVER_MS);
  }

  /** The trip got further; one that stops for too long is lost. (The war's places open by themselves: scene3d.ts READY_MAX_MS.) */
  further(share: number): void {
    this.far.set(share);
    clearTimeout(this.patience);
    if (this.place() === 'base') this.patience = window.setTimeout(() => this.lose('base'), 45_000);
  }

  /** This world is put away (its last word written down first) and the other one opens, on the same page. */
  private cross(to: Place): void {
    const from = this.place();
    this.game?.stop();
    this.game = null;
    this.started.set(false);
    for (const s of [this.siege, this.battle, this.raid, this.arena, this.watch, this.inspecting, this.mate, this.medicine, this.throwable, this.beast, this.view, this.asking]) s.set(null);
    this.making.set(false);
    this.canShare.set(false);
    this.posture.set('stand');
    this.tab.set('loadout');
    this.place.set(to);
    keepPlace(to);
    this.trips.update(([n]) => [n + 1]);
    afterNextRender(() => this.enter(to, from === 'war' ? null : from), { injector: this.injector });
  }

  /** Into the world of this place. Your base has a component of its own (frontier.component.ts), shown by the template. */
  private enter(place: Place, from: Trip | null = null): void {
    this.place.set(place);
    sawPlace(place);
    followTrip(place === 'base' ? null : share => this.far.set(share));
    if (place === 'base') { this.further(0); return; }
    if (this.game) return;
    const mode = place;
    this.zone.runOutsideAngular(() => {
      try {
        this.game = new WarfareGame(this.glCanvas().nativeElement, this.canvas().nativeElement, {
          mode, from,
          onTravel: to => this.zone.run(() => this.travel(to)),
          onBattle: v => this.zone.run(() => this.battle.set(v)),
          onSiege: v => this.zone.run(() => this.siege.set(v)),
          // Home or down with the Locker open: it makes way for the news.
          onRaid: v => this.zone.run(() => { this.raid.set(v); this.asking.set(null); if (v && this.menuOpen()) this.toggleMenu(); if (v) this.closeWorld(); }),
          t: (key, vars) => this.t(key, vars),
          touch: this.touch(),
          onMenu: () => this.zone.run(() => { if (!this.covered()) this.toggleMenu(); }),
          onWorld: () => this.zone.run(() => { if (!this.covered()) this.openWorld(); }),
          onReady: () => this.zone.run(() => this.arrive()),
          // On a phone the page waits out the tap that asked for it, or its click lands on whatever opens under the thumb.
          onMedicine: med => this.medicine.set(med),
          onThrowable: held => this.throwable.set(held),
          onStance: s => this.posture.set(s),
          onBeast: b => this.beast.set(b),
          onMate: m => this.zone.run(() => this.mate.set(m)),
          onCanShare: on => this.canShare.set(on),
          onJudge: () => setTimeout(() => this.zone.run(() => { this.tab.set('bounties'); if (!this.menuOpen()) this.toggleMenu(); }), this.touch() ? 300 : 0),
          onArena: v => this.arena.set(v),
          onWar: page => setTimeout(() => this.zone.run(() => { this.tab.set('war'); this.warPage.set(page); if (!this.menuOpen()) this.toggleMenu(); }), this.touch() ? 300 : 0),
          onBroker: () => setTimeout(() => this.zone.run(() => { this.tab.set('exchange'); this.marketTab.set('buy'); if (!this.menuOpen()) this.toggleMenu(); }), this.touch() ? 300 : 0),
          onInspect: uid => setTimeout(() => this.zone.run(() => this.inspecting.set(uid)), uid !== null && this.touch() ? 300 : 0),
          onZombieMaker: open => setTimeout(() => this.zone.run(() => { if (open) this.paint(); this.making.set(open); }), open && this.touch() ? 300 : 0),
          onWatch: v => this.zone.run(() => { if (v) this.paint(); this.watch.set(v); }),
          hud: this.hud().nativeElement,
          chat: this.chat().nativeElement,
          bag: this.bagHost().nativeElement,
          level: this.levelHost().nativeElement,
          cards: this.cardsHost().nativeElement,
          skills: this.skillsHost().nativeElement,
          beast: this.beastHost().nativeElement,
        });
        this.game.start();
      } catch (err) {
        console.error('[warfare] could not start', err);
        this.game?.stop();
        this.game = null;
        if (mode === 'war') this.zone.run(() => { this.broken.set(true); this.cover.set(null); }); else setTimeout(() => this.zone.run(() => this.lose(mode)));
      }
    });
    this.showSound();
  }

  t(key: string, vars?: Record<string, string | number>): string {
    return this.i18n.translate(key, vars);
  }

  /** From the Locker or the health orb to the skill tree; on a phone once the tap that asked is over. */
  openSkills(): void {
    if (this.menuOpen()) this.toggleMenu();
    setTimeout(() => this.game?.setSkills(true), this.touch() ? 300 : 0);
  }

  /** The World page, over whatever place you are in. The soldier stands still while you read it, as behind the Locker. */
  openWorld(): void {
    if (this.menuOpen()) this.toggleMenu();
    this.paint();
    this.game?.setMenu(true);
    this.world.set(this.game?.whereabouts() ?? { here: this.place() ?? 'war', out: false, to: null });
  }
  closeWorld(): void {
    if (!this.world()) return;
    this.world.set(null);
    this.game?.setMenu(false);
  }
  /** Pick a place and walk there: the arrow leads the way. */
  headFor(to: Place): void {
    this.game?.head(to);
    const v = this.game?.whereabouts();
    if (v?.to) this.closeWorld(); else if (v) this.world.set(v);
  }

  /** From the Locker to the gun screen, and back to a page of the Locker from it. */
  inspect(): void { this.toggleMenu(); this.game?.inspectHand(this.pick()); }
  leaveGun(tab?: LockerTab, hand: 0 | 1 = 0): void {
    this.game?.inspect(null);
    if (!tab) return;
    this.tab.set(tab);
    if (!this.menuOpen()) this.toggleMenu();
    this.pick.set(hand);
  }

  toggleMenu(): void {
    if (this.asking()) { this.stay(); return; } // Esc
    const open = !this.menuOpen();
    // His page is only open while you stand with him: Esc and the Locker button lead to your own.
    if (!open && this.tab() === 'exchange') setTimeout(() => this.tab.set('loadout'));
    this.menuOpen.set(open);
    this.game?.setMenu(open);
    clearInterval(this.refresh);
    this.judgeSays.set(null);
    if (!open) return;
    // The fight goes on behind the Locker, so its numbers refresh once a second while it is open.
    this.paint();
    const read = () => { this.view.set(this.game?.locker() ?? null); this.paintWear(); };
    read();
    this.pick.set(this.view()?.active ?? 0);
    this.refresh = this.zone.runOutsideAngular(() => window.setInterval(() => { this.zone.run(read); this.fitLocker(); }, 1000));
    this.zone.runOutsideAngular(() => { requestAnimationFrame(() => this.fitLocker()); setTimeout(() => this.fitLocker(), 250); });
  }

  /**
   * No screen scrolls (owner, 2026-12-23): the Locker's page is as tall as the window, and whatever a tab holds is
   * scaled down to fit inside it, like a game's UI scale, never pushed below the fold.
   */
  fitLocker(): void {
    const body = (this.el.nativeElement as HTMLElement).querySelector<HTMLElement>('.wf-l-body');
    if (!body) return;
    body.style.removeProperty('zoom');
    const z = Math.min(1, body.clientHeight / Math.max(1, body.scrollHeight), body.clientWidth / Math.max(1, body.scrollWidth));
    if (z < 0.999) body.style.setProperty('zoom', z.toFixed(3));
  }

  /** A tab changed: fit its page once it has drawn. */
  pickTab(k: LockerTab): void {
    this.tab.set(k);
    this.zone.runOutsideAngular(() => { requestAnimationFrame(() => this.fitLocker()); setTimeout(() => this.fitLocker(), 250); });
  }

  /** Iron, thorned corners and war paper: painted once in the browser, handed to CSS as images. */
  private paint(): void {
    if (this.paperBg()) return;
    const host = this.el.nativeElement as HTMLElement;
    host.style.setProperty('--wf-iron-tex', `url(${ironUrl()})`);
    host.style.setProperty('--wf-corner', `url(${cornerUrl()})`);
    this.paperBg.set(`url(${paperBloodUrl()}), url(${paperUrl()})`);
  }

  /** The Locker rusts and bloodies with the HUD the longer this life lasts. */
  private paintWear(): void {
    const n = this.view()?.wear ?? 0;
    if (n === this.wornAt) return;
    this.wornAt = n;
    const host = this.el.nativeElement as HTMLElement;
    host.style.setProperty('--wf-wear', n ? `url(${wearUrl(n)})` : 'none');
  }

  pct(n: number, of: number): string {
    return of ? `${Math.round((n / of) * 100)}%` : '–';
  }

  kd(kills: number, deaths: number): string {
    return deaths ? (kills / deaths).toFixed(2) : String(kills);
  }

  /** Shots a second, from the gun's interval. */
  rate(interval: number): string {
    return (1 / interval).toFixed(1);
  }

  /** Locker → Front tab: party and moderation actions, then the list redraws. */
  invite(id: string): void { this.game?.invite(id); this.view.set(this.game?.locker() ?? null); }
  mute(name: string, on: boolean): void { this.game?.mute(name, on); this.view.set(this.game?.locker() ?? null); }
  report(id: string): void { this.game?.report(id); }
  share(e: Event): void {
    (e.currentTarget as HTMLElement).blur(); // a focused button swallows the game's keys
    void this.game?.shareInvite();
  }
  leaveParty(): void { this.game?.leaveParty(); this.view.set(this.game?.locker() ?? null); }

  // ── The Judge's board ────────────────────────────────────────────────────
  readonly amounts = posterAmounts;
  readonly fee = posterFee;
  readonly target = signal('');
  readonly price = signal(0);
  /** What the Judge last said. */
  readonly judgeSays = signal<{ key: string; vars: Record<string, string | number>; bad: boolean } | null>(null);
  private readonly posters = viewChildren<ElementRef<HTMLCanvasElement>>('poster');
  private readonly judgeMap = viewChild<ElementRef<HTMLCanvasElement>>('judgeMap');
  private readonly drawn = new WeakMap<HTMLCanvasElement, string>();

  /** Posters and the map are painted when what they show has changed. */
  private readonly paintBoard = effect(() => {
    const b = this.view()?.bounties, game = this.game;
    if (!b || !game) return;
    this.posters().forEach((ref, i) => {
      const who = b.wanted[i], cv = ref.nativeElement;
      if (!who) return;
      const sig = `${who.id}:${who.pay}:${who.gun?.tier ?? ''}:${game.hasFace(who.id)}`;
      if (this.drawn.get(cv) === sig) return;
      this.drawn.set(cv, sig);
      game.poster(cv, who);
    });
    const map = this.judgeMap();
    if (map) game.bountyMap(map.nativeElement);
  });

  // ── The war for the city ─────────────────────────────────────────────────
  readonly clock = clock;
  private readonly warMap = viewChild<ElementRef<HTMLCanvasElement>>('warMap');
  private readonly flags = viewChildren<ElementRef<HTMLCanvasElement>>('flag');
  private readonly paintWar = effect(() => {
    const v = this.view()?.war, map = this.warMap();
    if (!v) return;
    if (map) this.game?.warMap(map.nativeElement);
    this.flags().forEach(ref => {
      const cv = ref.nativeElement, id = cv.dataset['banner'];
      if (!id || this.drawn.get(cv) === id) return;
      this.drawn.set(cv, id);
      paintBanner(cv, id);
    });
  });
  /** What earns season points, dearest first. */
  readonly deeds = Object.entries(SEASON_POINTS).sort((a, b) => b[1] - a[1]);
  days(s: number): number { return Math.max(1, Math.ceil(s / 86400)); }
  setWarPage(p: WarPage): void { this.warPage.set(p); this.pickTab('war'); }
  /** Pick a point and get out there: the arrow leads the way. */
  goTo(id: string, on: boolean): void {
    this.game?.goTo(id);
    if (on) this.toggleMenu(); else this.view.set(this.game?.locker() ?? null);
  }
  fly(id: string): void { this.game?.fly(id); this.view.set(this.game?.locker() ?? null); }
  wearDay(id: string): void { this.game?.wearDay(id); this.view.set(this.game?.locker() ?? null); }

  headNames(heads: readonly { name: string }[]): string { return heads.map(h => h.name).join(', '); }
  seconds(s: number): number { return Math.round(s); }
  /** The one picked, or whoever killed you most. */
  targetOf<T extends { id: string }>(list: readonly T[]): T { return list.find(s => s.id === this.target()) ?? list[0]; }
  payOf(scrap: number): number { const can = posterAmounts(scrap); return can.includes(this.price()) ? this.price() : can[0]; }

  turnIn(due: number): void {
    const ok = this.game?.trade({ op: 'turnin' }) ?? false;
    this.judgeSays.set(ok ? { key: 'warfare.bounty.says.paid', vars: { n: due.toLocaleString() }, bad: false } : { key: 'warfare.bounty.says.no', vars: {}, bad: true });
    this.view.set(this.game?.locker() ?? null);
  }

  rename(box: HTMLInputElement): void {
    this.game?.rename(box.value);
    this.view.set(this.game?.locker() ?? null);
    box.value = this.view()?.name ?? box.value;
  }

  /** Go after someone, and get out there: the arrow leads the way. */
  hunt(id: string, on: boolean): void {
    this.game?.hunt(id);
    if (on) this.toggleMenu(); else this.view.set(this.game?.locker() ?? null);
  }

  post(id: string, name: string, pay: number): void {
    const ok = this.game?.trade({ op: 'post', target: id, pay }) ?? false;
    this.judgeSays.set({ key: ok ? 'warfare.bounty.says.posted' : 'warfare.bounty.says.no', vars: { name, n: pay.toLocaleString() }, bad: !ok });
    this.view.set(this.game?.locker() ?? null);
  }

  /** A skin in the Skins tab: put it on the picked gun, buying it with that gun's kills when it is not yours yet. */
  skin(id: string): void {
    const g = this.game;
    if (!g) return;
    g.trade({ op: g.locker().skins[this.pick()].owned.includes(id) ? 'paint' : 'buySkin', hand: this.pick(), id });
    this.view.set(g.locker());
  }

  /** Pets: call this one, or send it home. */
  pet(p: PetView): void {
    this.game?.bagOp({ op: 'pet', id: p.on ? null : p.id });
    this.view.set(this.game?.locker() ?? null);
  }

  /** A deal at the Broker's. */
  readonly deal = (op: BagOp): boolean => {
    const ok = this.game?.trade(op) ?? false;
    this.view.set(this.game?.locker() ?? null);
    return ok;
  };

  /** Skip the first-steps guide, or start it again (and go and see it). */
  guide(on: boolean): void {
    this.game?.setGuide(on);
    this.toggleMenu();
  }

  heal(): void {
    this.game?.press('heal');
  }

  /** Locker footer: sound on/off and how loud. Moving the slider while muted turns the sound back on. */
  toggleSound(): void { this.game?.sound.set({ muted: !this.muted() }); this.showSound(); }
  setVolume(percent: number): void { this.game?.sound.set({ volume: percent / 100, muted: percent === 0 }); this.showSound(); }
  private showSound(): void {
    const s = this.game?.sound.settings;
    if (s) { this.volume.set(Math.round(s.volume * 100)); this.muted.set(s.muted); }
  }

  reload(): void {
    this.game?.press('reload');
  }

  stance(): void {
    this.game?.press('stance');
  }

  swap(): void {
    this.game?.press('swap');
  }

  nextWatch(): void { this.game?.nextWatch(); }
  stopWatch(): void { this.game?.stopWatch(); }

  toss(): void { this.game?.press('throw'); }
  nextThrow(): void { this.game?.press('nextThrow'); }
  hit(): void { this.game?.press('hit'); }

  /** Phone "Use": a tap opens or shuts the nearest door; held past a moment, it boards up instead. */
  useDown(): void {
    this.useTimer = setTimeout(() => { this.useTimer = null; this.useHeld = true; this.game?.holdUse(true); }, 300);
  }
  private useTimer: ReturnType<typeof setTimeout> | null = null;
  private useHeld = false;
  /** Asks whether the hold began, not how long it was: on a slow phone the timer runs late, and a press between the two did nothing. */
  useUp(): void {
    if (this.useTimer) { clearTimeout(this.useTimer); this.useTimer = null; this.game?.press('use'); }
    if (this.useHeld) { this.useHeld = false; this.game?.holdUse(false); }
  }
}
