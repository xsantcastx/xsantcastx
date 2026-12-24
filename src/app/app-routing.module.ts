import { NgModule, inject } from '@angular/core';
import { Route, Router, RouterModule, Routes } from '@angular/router';
import { CANONICAL_REDIRECTS } from './shared/canonical-routes';
import { SITE_URL } from './seo.service';
import { stayInGameGuard } from './play/stay-in-game.guard';
import { PROJECTS, projectJsonLd, storeJsonLd, STORE_TITLE, STORE_DESCRIPTION } from './store/projects.data';
import { decanterGamesJsonLd } from './store/decanter-games.seo';
import { GTA6_DESCRIPTION, GTA6_PATH, GTA6_TITLE, gta6JsonLd } from './store/gta6-mac.seo';

/**
 * Eclipse Realms. Served at /play/realms, and at /play whenever the URL carries a query: every
 * existing deep link into the RPG (`/play?at=vault`, the 301s in firebase.json, the redirect table)
 * is `/play?…`, so those keep opening the game directly. Bare `/play` is the games library.
 */
const REALMS_ROUTE: Route = {
      // The game. `/world` and the retired pages redirect here, and Hosting 301s them.
      // Prerendered (prerender-routes.txt) so crawlers get the title, the
      // description, the JSON-LD and the <noscript> intro; the game itself only
      // starts in the browser (afterNextRender).
      // The shell shows the title / character list first and mounts the world (SideScrollerComponent) on Enter.
      loadComponent: () => import('./play/lobby/play-shell.component').then(m => m.PlayShellComponent),
      // Nothing in the game navigates away from it (see the guard's header).
      canDeactivate: [stayInGameGuard],
      title: 'Eclipse Realms — a pixel-art online RPG',
      data: {
        description: 'Eclipse Realms is a pixel-art online RPG you play in your browser: a Tibia-like world of hand-made maps and dark dungeons, Diablo-like loot with rolled affixes, four callings, parties and trading with other Keepers. Free to play, nothing to install.',
        keywords: 'eclipse realms, pixel art rpg, online rpg, mmorpg, browser mmorpg, play in browser, tibia like, tibia-like mmorpg, diablo like loot, arpg, free online rpg, pixel mmorpg, top-down rpg, multiplayer rpg browser',
        ogImage: `${SITE_URL}/assets/og/og-godforge.jpg`,
        jsonLd: {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'WebSite',
              '@id': `${SITE_URL}/#website`,
              url: SITE_URL,
              name: 'Eclipse Realms',
              description: 'A pixel-art online RPG in the browser: a Tibia-like world, dark dungeons and Diablo-like loot.'
            },
            {
              '@type': 'WebPage',
              '@id': `${SITE_URL}/play`,
              url: `${SITE_URL}/play`,
              name: 'Eclipse Realms — a pixel-art online RPG',
              description: 'A pixel-art online RPG in your browser: a Tibia-like world, dark dungeons and Diablo-like loot. Warlock, Ashguard, Lanternwright or Thornstrider: choose your Keeper and set out from Ember Isle.',
              isPartOf: { '@id': `${SITE_URL}/#website` },
              primaryImageOfPage: { '@id': `${SITE_URL}/#gameimage` }
            },
            /*
             * The VideoGame node is the one that earns the game its place in an
             * "online RPG" / "browser MMORPG" result rather than a generic web-page one.
             *
             * WebSite and WebPage above describe a document. They say nothing
             * about what is on it, so the whole site read to a crawler as a
             * page that happens to mention runes. VideoGame is the type Google
             * actually understands for this, and the properties below are the
             * ones it reads: `genre` and `applicationCategory` place it in the
             * category, `playMode`/`gamePlatform`/`browserRequirements` say it
             * runs in the tab with nothing installed, and a zero-price Offer is
             * what makes "free" a machine-readable fact instead of a word in
             * the description.
             *
             * No `aggregateRating`. Google requires ratings to come from real
             * user reviews shown on the page, and inventing one is the fastest
             * route to a structured-data manual action.
             */
            {
              '@type': 'VideoGame',
              '@id': `${SITE_URL}/#game`,
              name: 'Eclipse Realms',
              alternateName: 'The Godforge',
              url: SITE_URL,
              description: 'A pixel-art online RPG played in the browser: one shared, Tibia-like world of hand-made maps, towns and dark dungeons, with Diablo-like loot, four callings (Warlock, Ashguard, Lanternwright, Thornstrider), parties and trading between Keepers.',
              genre: ['Role-Playing Game', 'MMORPG', 'Action RPG', 'Browser Game', 'Pixel Art'],
              gamePlatform: ['Web Browser', 'PC', 'Mobile Web'],
              applicationCategory: 'GameApplication',
              applicationSubCategory: 'Role-Playing Game',
              operatingSystem: 'Any',
              browserRequirements: 'Requires a modern web browser with JavaScript enabled. Nothing to install.',
              playMode: ['MultiPlayer', 'SinglePlayer'],
              inLanguage: ['en', 'es'],
              isAccessibleForFree: true,
              image: {
                '@type': 'ImageObject',
                '@id': `${SITE_URL}/#gameimage`,
                url: `${SITE_URL}/assets/og/og-godforge.jpg`,
                width: 1200,
                height: 630
              },
              offers: {
                '@type': 'Offer',
                price: '0',
                priceCurrency: 'USD',
                availability: 'https://schema.org/InStock',
                category: 'free'
              },
              author: { '@id': `${SITE_URL}/#person` },
              publisher: { '@id': `${SITE_URL}/#person` },
              isPartOf: { '@id': `${SITE_URL}/#website` }
            },
            {
              '@type': 'Person',
              '@id': `${SITE_URL}/#person`,
              name: 'xsantcastx',
              url: SITE_URL
            }
          ]
        }
      }
    };

/**
 * Bare `/play` shows the games library, except while Eclipse Realms is already open at `/play?…`:
 * closing a panel there drops `?at=` and leaves a bare `/play`, and that must keep the player in the
 * game, not swap the library in.
 */
function showLibrary(router: Router): boolean {
  const next = router.currentNavigation()?.extractedUrl;
  if (next && Object.keys(next.queryParams).length > 0) return false;
  const current = router.parseUrl(router.url);
  const currentPath = router.url.split(/[?#]/)[0];
  return !(currentPath === '/play' && Object.keys(current.queryParams).length > 0);
}

/**
 * The projects store is the front door (owner's decision, 2026-11-18): `/` is a
 * prerendered app-store page for xsantcastx's projects and `/apps/<id>` is a
 * detail page per project (store/projects.data.ts, one entry each). The games
 * live under `/play`: the games library at bare `/play` (2026-12-18), Eclipse
 * Realms at `/play/realms` and at any `/play?…` deep link (fully intact), and
 * XsantcastX Warfare at `/play/warfare`. Every other page that used to stand beside the
 * game is either an in-game panel (play/world/panel-registry.ts) or deleted, and
 * its old URL is a redirect into the world in CANONICAL_REDIRECTS. /admin is the
 * owner's dashboard. Anything unknown still lands in the game.
 */
export const APP_ROUTES: Routes = [
  {
      // The projects store: the front door. Standalone, lazy, prerendered.
      path: '',
      pathMatch: 'full',
      loadComponent: () => import('./store/store.component').then(m => m.StoreComponent),
      title: STORE_TITLE,
      data: { description: STORE_DESCRIPTION, jsonLd: storeJsonLd() }
    },
  // One detail route per project (so each prerenders with its own title, description and JSON-LD).
  ...PROJECTS.map(project => ({
      path: `apps/${project.id}`,
      loadComponent: () => import('./store/project-detail.component').then(m => m.ProjectDetailComponent),
      title: project.seo.title,
      data: {
        projectId: project.id,
        description: project.seo.description,
        ...(project.seo.ogImage ? { ogImage: project.seo.ogImage } : {}),
        jsonLd: projectJsonLd(project)
      }
    })),
  {
      // Which games work in Decanter, generated from its catalog (decanter-games.data.ts).
      path: 'apps/decanter/games',
      loadComponent: () => import('./store/decanter-games.component').then(m => m.DecanterGamesComponent),
      title: 'Which Windows games work on Mac with Decanter',
      data: {
        description: 'Tested Windows games for Decanter, the free Mac app: ratings from Platinum to Borked, what each was tested on, known issues, and which games can\'t run because of anti-cheat.',
        jsonLd: decanterGamesJsonLd(),
      }
    },
  {
      // GTA 6 on Mac: what Decanter is getting ready for (gta6-mac.seo.ts keeps it honest).
      path: GTA6_PATH,
      loadComponent: () => import('./store/gta6-mac.component').then(m => m.Gta6MacComponent),
      title: GTA6_TITLE,
      data: { description: GTA6_DESCRIPTION, jsonLd: gta6JsonLd() }
    },
  { path: 'home', redirectTo: '', pathMatch: 'full' },
  {
      // `/play` with no query: the studio's games library (Warfare design doc, 2026-12-18).
      path: 'play',
      pathMatch: 'full',
      canMatch: [() => showLibrary(inject(Router))],
      loadComponent: () => import('./games/games-library.component').then(m => m.GamesLibraryComponent),
      title: 'Games — Eclipse Realms and XsantcastX Warfare, free in your browser',
      data: {
        description: 'Free browser games from XsantcastX: Eclipse Realms, a pixel-art online RPG, and XsantcastX Warfare, a 24/7 top-down war zone with zombies. Nothing to install.',
      }
    },
  { path: 'play/realms', ...REALMS_ROUTE },
  {
      // XsantcastX Warfare: straight into the war zone. Its own lazy chunk; the canvas starts in the browser only.
      path: 'play/warfare',
      loadComponent: () => import('./warfare/warfare.component').then(m => m.WarfareComponent),
      title: 'XsantcastX Warfare — a free top-down war zone in your browser',
      data: {
        description: 'XsantcastX Warfare is a free 24/7 top-down shooter in your browser: drop into the ruined city of Ashfall, fight other soldiers and the walking dead, and bank your kills in a safe zone. Nothing to install.',
        keywords: 'xsantcastx warfare, browser shooter, top-down shooter, io game, zombie shooter, free online shooter, play in browser',
      }
    },
  {
      // The Frontier: build a base and raid the neighbours. Its own chunk and its own save, beside the war.
      path: 'play/warfare/frontier',
      loadComponent: () => import('./warfare/frontier/frontier.component').then(m => m.FrontierComponent),
      title: 'The Frontier — build a base and raid your neighbours, free in your browser',
      data: {
        description: 'The Frontier is a free base-building game from XsantcastX Warfare: be the humans, the hive or the machines, tap to build, grow an army, raid your neighbours and stack wild powers. Nothing to install.',
        keywords: 'base building game, browser strategy game, free strategy game, monster army, xsantcastx warfare',
      }
    },
  // Old deep links (`/play?at=…`, `/play?td=1`): the RPG, unchanged.
  { path: 'play', ...REALMS_ROUTE },
  {
      // Hidden owner-only dashboard. Not in the nav, not in prerender-routes.txt,
      // not in the sitemap, Disallow'd in robots.txt and noindex'd here — four
      // independent reasons it should never surface in search.
      //
      // loadChildren (not loadComponent) because admin.routes.ts calls
      // provideAuth(); importing that from this file would drag @firebase/auth
      // back into the eager bundle for every visitor.
      path: 'admin',
      loadChildren: () => import('./admin/admin.routes').then(m => m.ADMIN_ROUTES),
      title: 'Control Room — The Godforge',
      data: {
        noindex: true,
        description: 'Private dashboard.'
      }
    },
  ...CANONICAL_REDIRECTS,
  // Unknown URLs land in the game rather than on a page with no game on it.
  { path: '**', redirectTo: 'play' },
];

@NgModule({
  imports: [RouterModule.forRoot(APP_ROUTES)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
