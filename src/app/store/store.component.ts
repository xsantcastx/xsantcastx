/**
 * store.component.ts — `/`, the front door: the owner's streams, videos and apps in the "Esports" villain look
 * (owner's pick, 2026-12-28). Spanish first, English behind a button (home.i18n.ts).
 *
 * The live badge and the videos come from the `channelApi` function (channel.ts). Until it answers, or if it never
 * does, the badge makes no claim and the video section stays out of the page. YouTube loads only when a video is
 * played, and Twitch opens on its own site.
 */
import {
  ChangeDetectionStrategy, Component, DOCUMENT, ElementRef, OnDestroy, PLATFORM_ID, ViewEncapsulation,
  afterNextRender, computed, inject, signal, viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { DomSanitizer } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { TranslationService } from '../translation.service';
import { ChannelVideo, TIKTOK_URL, TWITCH_URL, YOUTUBE_URL, fetchChannel } from './channel';
import { HOME_TEXT, HomeLang, PROJECTS_ES } from './home.i18n';
import { PROJECTS, StoreProject, projectUrl } from './projects.data';
import { CrontaMockComponent, StoreCtaComponent, StoreFooterComponent } from './store-parts';

const LANG_KEY = 'xsantcastx-home-lang';
/** Coming back to the tab asks again, but not more often than this. */
const RECHECK_MS = 2 * 60_000;

@Component({
  selector: 'app-store',
  standalone: true,
  imports: [RouterLink, StoreCtaComponent, StoreFooterComponent, CrontaMockComponent],
  templateUrl: './store.component.html',
  styleUrls: ['./store.css', './home.css'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StoreComponent implements OnDestroy {
  private readonly doc = inject(DOCUMENT);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly translation = inject(TranslationService);
  /** The prerendered page already played the entrance; Angular's first render of the same page must not replay it. */
  readonly skipIntro = isPlatformBrowser(inject(PLATFORM_ID)) && !inject(Router).navigated;

  readonly projects = PROJECTS;
  readonly url = projectUrl;
  readonly twitch = TWITCH_URL;

  readonly lang = signal<HomeLang>('es');
  readonly t = computed(() => HOME_TEXT[this.lang()]);
  readonly live = signal<boolean | null>(null);
  readonly videos = signal<readonly ChannelVideo[]>([]);
  readonly playing = signal<ChannelVideo | null>(null);
  readonly playerUrl = computed(() => {
    const v = this.playing();
    return v && this.sanitizer.bypassSecurityTrustResourceUrl(`https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&rel=0`);
  });
  readonly socials = computed(() => [
    { name: 'Twitch', url: TWITCH_URL, text: this.t().twitch, face: 'villain' },
    { name: 'YouTube', url: YOUTUBE_URL, text: this.t().youtube, face: 'villainess' },
    { name: 'TikTok', url: TIKTOK_URL, text: this.t().tiktok, face: 'villain' },
  ]);

  private readonly root = viewChild.required<ElementRef<HTMLElement>>('root');
  private readonly player = viewChild.required<ElementRef<HTMLDialogElement>>('player');
  private readonly listeners = new AbortController();
  private checkedAt = 0;

  constructor() {
    this.setLang('es');
    afterNextRender(() => {
      if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
      else window.scrollTo(0, 0);
      this.setLang(this.savedLang());
      void this.check();
      const { signal: until } = this.listeners;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && Date.now() - this.checkedAt > RECHECK_MS) void this.check();
      }, { signal: until });
      // The two faces lean towards the mouse (home.css reads --px and --py).
      const el = this.root().nativeElement;
      el.addEventListener('pointermove', e => {
        el.style.setProperty('--px', (e.clientX / innerWidth - 0.5).toFixed(3));
        el.style.setProperty('--py', (e.clientY / innerHeight - 0.5).toFixed(3));
      }, { signal: until, passive: true });
    });
  }

  ngOnDestroy(): void {
    this.listeners.abort();
    this.translation.pageLanguage.set(null);
    this.doc.documentElement.lang = this.translation.getCurrentLanguage();
  }

  face(name: string): string {
    return `/assets/brand/villain/${name}${this.live() ? '-live' : ''}.svg`;
  }

  pitch(p: StoreProject): string {
    return (this.lang() === 'es' && PROJECTS_ES[p.id]?.pitch) || p.pitch;
  }

  cta(p: StoreProject): string {
    return (this.lang() === 'es' && PROJECTS_ES[p.id]?.cta) || p.cta.label;
  }

  date(v: ChannelVideo): string {
    return new Date(v.published).toLocaleDateString(this.lang(), { day: 'numeric', month: 'long' });
  }

  switchLang(): void {
    const next = this.lang() === 'es' ? 'en' : 'es';
    this.setLang(next);
    try { localStorage.setItem(LANG_KEY, next); } catch { /* private mode: the choice lasts for this visit */ }
  }

  /** Plays in the page; a ctrl-click or a middle click still opens YouTube through the link. */
  play(event: MouseEvent, v: ChannelVideo): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    this.playing.set(v);
    this.player().nativeElement.showModal();
  }

  private setLang(lang: HomeLang): void {
    this.lang.set(lang);
    this.translation.pageLanguage.set(lang);
    this.doc.documentElement.lang = lang;
  }

  private savedLang(): HomeLang {
    try { return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'es'; } catch { return 'es'; }
  }

  private async check(): Promise<void> {
    this.checkedAt = Date.now();
    const state = await fetchChannel();
    this.live.set(state?.live ?? null);
    if (state) this.videos.set(state.videos);
  }
}
