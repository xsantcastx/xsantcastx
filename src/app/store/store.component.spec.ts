import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideLocationMocks } from '@angular/common/testing';

import { TranslationService } from '../translation.service';
import { ChannelState } from './channel';
import { PROJECTS_ES } from './home.i18n';
import { StoreComponent } from './store.component';
import { ProjectDetailComponent } from './project-detail.component';
import { PROJECTS, projectById } from './projects.data';
import { ActivatedRoute } from '@angular/router';

describe('StoreComponent (the front door)', () => {
  const recap = { id: 'aaaaaaaaaaa', title: 'Ranked de Valorant', published: '2027-01-02T20:00:00Z', short: false };
  const clip = { id: 'bbbbbbbbbbb', title: 'Menudo susto', published: '2027-01-02T21:00:00Z', short: true };

  /** Renders the page with `channelApi` answering `state` (null: it cannot be reached). */
  async function create(state: ChannelState | null) {
    localStorage.removeItem('xsantcastx-home-lang');
    const asked = spyOn(window, 'fetch').and.callFake(async () => {
      if (!state) throw new TypeError('offline');
      return new Response(JSON.stringify(state));
    });
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideLocationMocks()] });
    const fixture = TestBed.createComponent(StoreComponent);
    fixture.detectChanges();
    await new Promise(r => setTimeout(r, 20));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, cmp: fixture.componentInstance, asked, status: () => el.querySelector('.home-status')!.textContent!.trim() };
  }

  it('is in Spanish, with one h1 and a card per project', async () => {
    const { el } = await create({ live: false, videos: [] });
    expect(document.documentElement.lang).toBe('es');
    expect(el.querySelectorAll('h1').length).toBe(1);
    expect(el.querySelectorAll('.home-apps li').length).toBe(PROJECTS.length);
    for (const p of PROJECTS) expect(PROJECTS_ES[p.id]).withContext(p.id).toBeDefined();
  });

  it('switches to English and remembers it', async () => {
    const { fixture, el } = await create({ live: false, videos: [] });
    (el.querySelector('.home-lang') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('h1')!.textContent).toBe('One more round?');
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('xsantcastx-home-lang')).toBe('en');
    // The shared cookie banner follows this page's language, and goes back to the saved one elsewhere.
    const shared = TestBed.inject(TranslationService);
    expect(shared.translate('cookies.deny')).toBe('Essential Only');
    (el.querySelector('.home-lang') as HTMLButtonElement).click();
    expect(shared.translate('cookies.deny')).toBe('Solo esenciales');
    fixture.destroy();
    expect(shared.pageLanguage()).toBeNull();
    localStorage.removeItem('xsantcastx-home-lang');
  });

  it('says live only when Twitch says so, and claims nothing when it cannot ask', async () => {
    const on = await create({ live: true, videos: [] });
    expect(on.status()).toBe('En directo ahora');
    expect(on.el.querySelector('.home-him img')!.getAttribute('src')).toContain('villain-live.svg');
    TestBed.resetTestingModule();
    on.asked.and.callFake(async () => { throw new TypeError('offline'); });
    const fixture = TestBed.configureTestingModule({ providers: [provideRouter([]), provideLocationMocks()] }).createComponent(StoreComponent);
    fixture.detectChanges();
    await new Promise(r => setTimeout(r, 20));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.home-status')!.textContent!.trim()).toBe('Directo casi cada día');
    expect(el.querySelector('#videos')).toBeNull();
  });

  it('shows videos only when there are some, and loads YouTube only on play', async () => {
    const { fixture, el, cmp } = await create({ live: false, videos: [recap, clip, { ...clip, id: '"><script>' }] });
    expect(el.querySelectorAll('.home-videos li').length).toBe(2); // a malformed id never reaches the page
    expect(el.querySelector('iframe')).toBeNull();
    (el.querySelector('.home-videos a') as HTMLAnchorElement).click();
    fixture.detectChanges();
    expect(el.querySelector('iframe')!.src).toBe('https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&rel=0');
    (el.querySelector('.home-player button') as HTMLButtonElement).click();
    await new Promise(r => setTimeout(r, 20));
    fixture.detectChanges();
    expect(cmp.playing()).toBeNull();
    expect(el.querySelector('iframe')).toBeNull();
  });

  it('downloads Decanter in the same tab, opens cronta.app outside and the RPG at /play/realms', async () => {
    const { el } = await create({ live: false, videos: [] });
    const cta = (name: string) => Array.from(el.querySelectorAll('.home-apps li'))
      .find(li => li.querySelector('h3')!.textContent!.trim() === name)!.querySelector('a.btn-primary') as HTMLAnchorElement;
    const dl = cta('Decanter');
    expect(dl.getAttribute('href')).toContain('https://github.com/xsantcastx/decanter-releases/releases/download/');
    expect(dl.hasAttribute('download')).toBeTrue();
    expect(dl.getAttribute('target')).toBeNull();
    expect(cta('Cronta').getAttribute('href')).toBe('https://cronta.app');
    expect(cta('Cronta').getAttribute('rel')).toBe('noopener');
    expect(cta('Eclipse Realms').getAttribute('href')).toBe('/play/realms');
    // The only GitHub link is the public downloads repo (never a code repo).
    expect(el.querySelector('a[href*="github"]:not([href^="https://github.com/xsantcastx/decanter-releases/releases/download/"])')).toBeNull();
  });
});

describe('ProjectDetailComponent', () => {
  for (const project of PROJECTS) {
    it(`renders ${project.id} in its own skin with 3-5 things you can do`, () => {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]), provideLocationMocks(),
          { provide: ActivatedRoute, useValue: { snapshot: { data: { projectId: project.id } } } },
        ],
      });
      const fixture = TestBed.createComponent(ProjectDetailComponent);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.store')?.getAttribute('data-skin')).toBe(projectById(project.id)!.skin);
      expect(el.querySelector('h1')?.textContent).toContain(project.name);
      const items = el.querySelectorAll('.checks li').length;
      expect(items).toBeGreaterThanOrEqual(3);
      expect(items).toBeLessThanOrEqual(5);
    });
  }
});
