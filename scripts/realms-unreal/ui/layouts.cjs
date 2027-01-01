/**
 * layouts.cjs: where every window's pieces sit at 1920x1080, measured in the running game and not read off a document.
 *
 *   npm run build && node scripts/serve-preview.js dist/xsantcastx/browser 4188 &
 *   BASE=http://localhost:4188 node scripts/realms-unreal/ui/layouts.cjs <out dir> [screen ...]
 *
 * Writes <out>/layouts/<screen>.json (and a .png of what was measured) and <out>/style.json (colours, lettering).
 * Every number is a real pixel of a 1920x1080 screen. `at` is x, y, width, height inside the parent piece; a root piece
 * is given from its `anchor` (0..1 across and down the screen, as Unreal's canvas panel has it) instead.
 */
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { chromium } = require('playwright');
if (!process.argv[2]) { console.error('usage: node layouts.cjs <out dir> [screen ...]'); process.exit(2); }
const OUT = join(resolve(process.argv[2]), 'layouts');
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4188';
const W = 1920, H = 1080;
// A save from an older era is wiped on load, so the made-up one has to carry today's.
const ERA = +/INVENTORY_ERA = (\d+)/.exec(readFileSync(join(__dirname, '../../../src/app/shared/rpg/inventory.model.ts'), 'utf8'))[1];

/** screen: [address, key to press, what to click] */
const SCREENS = {
  hud: [''], inventory: ['', 'i'], character: ['', 'c'], 'skill-book': ['', 'k'], map: ['', 'm'], menu: ['', 'Escape'], bestiary: ['', 'b'],
  ...Object.fromEntries(['vault', 'market', 'shop', 'crafting', 'enchanting', 'quests', 'skills', 'gambler', 'codex', 'account', 'reels', 'arena', 'trials', 'sanctum'].map(s => [s, [`&at=${s}`]])),
  'item-card': ['', 'i', '.ig-piece'],
};

// A Keeper with a few things on and in the bag, so no window is measured empty.
function seed(ERA) {
  const set = (k, v) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const at = '2026-10-01T00:00:00.000Z';
  const thing = (i, def, name, rarity, slotId) => ({ id: 'w' + i, definitionId: def, kind: 'instance', category: 'artifacts', tags: ['artifact'], rarity, soulbound: false, acquiredAt: at, revision: { hlc: 300 + i, deviceId: 'e2e', sequence: 1 }, source: 'inventory', name, type: 'artifact', stats: { ward: 2, strike: 4 }, sellValue: 900, econ: 3, itemLevel: 20, location: slotId ? { kind: 'equipped', slotId } : { kind: 'bag' } });
  const stacks = Object.entries({ 'cinder-ore': 24, 'minor-health-potion': 5, 'minor-mana-potion': 3, 'ember-residue': 6, nightbloom: 7, thornroot: 4 });
  const gear = [['unique-sextons-lost-cowl', "Sexton's Lost Cowl", 'legendary', 'head'], ['set-ossuary-hauberk', 'Ossuary Hauberk', 'legendary', 'chest'], ['eclipse-longblade', 'Eclipse Longblade', 'epic', 'weapon'], ['set-ossuary-bulwark', 'Ossuary Bulwark', 'legendary', 'off-hand'], ['set-ossuary-boots', 'Ossuary Boots', 'legendary', 'feet'], ['unique-seamstitch-grips', 'Seamstitch Grips', 'legendary', 'hands'], ['aurumleaf-pendant', 'Aurumleaf Pendant', 'rare', 'trinket'], ['solstice-greaves', 'Solstice Greaves', 'rare', 'legs'], ['unique-hammer-first-watch', 'Hammer of the First Watch', 'legendary'], ['set-lamplighter-coat', "Lamplighter's Coat", 'legendary'], ['unique-worldsplitter', 'Worldsplitter', 'mythic']];
  localStorage.clear();
  set('eclipse-lobby', 'skip'); set('eclipse-onboarding', { done: true, lastStep: 5, at }); set('xsantcastx_consent', 'denied'); set('eclipse-td', '1'); set('preferred-language', 'en'); set('godforge-realm-era', String(ERA));
  sessionStorage.setItem('visit-counted', '1');
  set('godforge-inventory', { version: 2, records: [...stacks.map(([k], i) => ({ id: 'stack:' + k, definitionId: k, kind: 'stack', category: 'materials', tags: ['material', k], soulbound: false, acquiredAt: at, revision: { hlc: i + 1, deviceId: 'e2e', sequence: i + 1 }, source: 'inventory', stackKey: k, location: { kind: 'bag' } })), ...gear.map((g, i) => thing(i, ...g))], tombstones: [], stackOps: stacks.map(([k, q], i) => ({ id: 'seed:' + k, stackKey: k, kind: 'grant', quantity: q, hlc: i + 1, deviceId: 'e2e', sequence: i + 1 })), goldFromSales: 0, sold: 0, hlc: 900, legacyBackup: null, era: ERA });
  set('godforge-keeper-look', { version: 1, made: true, prompted: true, name: 'Keeper', vocation: 'warlock', skin: 2, hair: 'cropped', updatedAt: 1, tree: { spent: {}, free: ['bone-spear', 'raise-skeleton', 'aura-siphon'], at: 1 } });
}

/** Runs in the page: the pieces a person can see, as a tree of boxes. */
function measure({ W, H }) {
  const r1 = n => Math.round(n * 10) / 10;
  const clear = c => !c || c === 'transparent' || /(, |\/ )0\)$/.test(c);
  const picture = v => { const m = /url\("?([^")]+)/.exec(v || ''); return m ? m[1].replace(/^https?:\/\/[^/]+\//, '').replace(/^data:.*/, 'drawn in code') : null; };
  const shown = (e, c, r) => r.width >= 2 && r.height >= 2 && c.visibility !== 'hidden' && +c.opacity > .05 && r.right > 0 && r.bottom > 0 && r.left < W && r.top < H;
  function piece(e, out, origin) {
    const c = getComputedStyle(e), r = e.getBoundingClientRect();
    if (c.display === 'none' || e.matches('script,style,link,template')) return;
    let into = out, from = origin;
    const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim();
    const border = picture(c.borderImageSource), back = picture(c.backgroundImage), press = e.matches('button,a[href],input,select,textarea,[role=button],[role=tab]');
    const img = e.matches('img') ? picture(`url("${e.currentSrc || e.src}")`) : null;
    if (shown(e, c, r) && (own || border || back || img || press || e.matches('canvas,svg') || !clear(c.backgroundColor) || c.backgroundImage !== 'none')) {
      const z = e.currentCSSZoom || 1, data = [...e.attributes].find(a => a.name.startsWith('data-') && !/^data-(tip|engine|nosnippet)/.test(a.name));
      const cls = [...e.classList].filter(k => !k.startsWith('ng-')).join('.');
      const p = { name: data ? `${data.name.slice(5)}${data.value ? '=' + data.value : ''}` : cls || e.localName, kind: press ? 'button' : img ? 'picture' : border ? 'frame' : e.matches('canvas,svg') ? 'drawing' : own ? 'text' : 'box',
        at: [r.left - from.x, r.top - from.y, r.width, r.height].map(r1) };
      if (data && cls) p.class = cls;
      if (img || back) p.picture = img || back;
      if (border) p.frame = { picture: border, slice: c.borderImageSlice, width: c.borderImageWidth.split(' ').map(v => /px/.test(v) ? r1(parseFloat(v) * z) + 'px' : v).join(' '), outset: c.borderImageOutset.split(' ').map(v => /px/.test(v) ? r1(parseFloat(v) * z) + 'px' : v).join(' '), repeat: c.borderImageRepeat };
      if (!clear(c.backgroundColor)) p.fill = c.backgroundColor;
      if (own) { p.text = own.replace(/\s+/g, ' ').slice(0, 160); p.type = { font: c.fontFamily.split(',')[0].replaceAll('"', ''), px: r1(parseFloat(c.fontSize) * z), weight: +c.fontWeight, colour: c.color, align: c.textAlign.replace('start', 'left') }; }
      if (press && !own) { const say = e.getAttribute('aria-label') || e.title; if (say) p.says = say; }
      out.push(p); p.inside = []; into = p.inside; from = { x: r.left, y: r.top };
    }
    const first = into.length;
    if (!e.matches('svg,select')) for (const k of e.children) piece(k, into, from);
    // A bare wrapper round several pieces (an orb's ring, liquid and glass) is a group, unless it is just the whole screen.
    if (into === out && out.length - first > 1 && e.classList.length && r.width > 1 && r.height > 1 && (r.width < W * .95 || r.height < H * .9)) {
      const kids = out.splice(first), [dx, dy] = [r.left - origin.x, r.top - origin.y];
      for (const k of kids) { k.at[0] = r1(k.at[0] - dx); k.at[1] = r1(k.at[1] - dy); }
      out.push({ name: [...e.classList].filter(k => !k.startsWith('ng-')).join('.') || e.localName, kind: 'group', at: [dx, dy, r.width, r.height].map(r1), inside: kids });
      return;
    }
    const last = into !== out ? out[out.length - 1] : null;
    if (last && !last.inside.length) delete last.inside;
  }
  const game = document.querySelector('.stage') || document.querySelector('.viewport');
  const roots = [];
  for (const k of game.children) piece(k, roots, { x: 0, y: 0 });
  const windows = [...document.querySelectorAll('.cdk-overlay-container > *')].filter(e => !game.contains(e));
  for (const k of windows) piece(k, roots, { x: 0, y: 0 });
  return roots.filter(p => p.kind !== 'drawing').map(p => {
    const [x, y, w, h] = p.at, side = (a, s, all) => s > all * .9 ? .5 : a + s / 2 < all * .36 ? 0 : a + s / 2 > all * .64 ? 1 : .5;
    const ax = side(x, w, W), ay = side(y, h, H);
    return { ...p, at: undefined, anchor: [ax, ay], alignment: [ax, ay], offset: [x + w * ax - W * ax, y + h * ay - H * ay].map(r1), size: [w, h] };
  });
}

(async () => {
  const names = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(SCREENS);
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let bad = 0, hud = new Set();
  const one = async name => {
    const [query, key, click] = SCREENS[name];
    const ctx = await b.newContext({ viewport: { width: W, height: H }, reducedMotion: 'reduce' }), p = await ctx.newPage();
    try {
      await p.goto(`${BASE}/robots.txt`); await p.evaluate(seed, ERA);
      await p.goto(`${BASE}/play?td=1&hour=12${query}`, { timeout: 60000 });
      await p.locator('.viewport canvas').first().waitFor({ timeout: 45000 }); await p.waitForTimeout(+process.env.WAIT || 8000);
      if (key) { await p.evaluate(() => document.querySelector('.viewport canvas').focus()); await p.keyboard.press(key); await p.waitForTimeout(2500); }
      if (click) { await p.locator(click).first().click({ timeout: 5000 }); await p.waitForTimeout(800); }
      const roots = await p.evaluate(measure, { W, H });
      // A window's file holds the window, not the HUD behind it (that is hud.json).
      if (name === 'hud') hud = new Set(roots.map(x => x.name)); else if (hud.size) for (let i = roots.length; i--;) if (hud.has(roots[i].name)) roots.splice(i, 1);
      const count = l => l.reduce((n, x) => n + 1 + count(x.inside || []), 0);
      writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ screen: [W, H], name, pieces: roots }, null, 1));
      await p.screenshot({ path: join(OUT, `${name}.png`), timeout: 60000 });
      console.log(name, roots.length, 'roots', count(roots), 'pieces:', roots.map(r => r.name).join(' | ').slice(0, 260));
      if (name === 'hud') writeFileSync(join(OUT, '../style.json'), JSON.stringify(await p.evaluate(() => {
        const s = getComputedStyle(document.documentElement), probe = document.body.appendChild(document.createElement('i')), colours = {};
        for (const k of [...document.styleSheets].flatMap(x => { try { return [...x.cssRules]; } catch { return []; } }).filter(r => r.selectorText === ':root').flatMap(r => [...r.style])) {
          if (!k.startsWith('--cozy-')) continue;
          const v = s.getPropertyValue(k).trim(); probe.style.color = ''; probe.style.color = v;
          if (probe.style.color) { const c = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number); if (c.length >= 3) colours[k.slice(7)] = '#' + c.slice(0, 3).map(n => Math.round(n).toString(16).padStart(2, '0')).join('').toUpperCase(); }
        }
        probe.remove(); return { colours, lettering: { titlesButtonsNames: 'Cinzel', everythingElse: 'Alegreya' } };
      }), null, 1));
    } catch (e) { bad++; console.log('FAILED', name, e.message.split('\n')[0]); }
    await ctx.close();
  };
  await one('hud');
  names.splice(0, names.length, ...names.filter(n => n !== 'hud'));
  for (let i = 0; i < names.length; i += 3) await Promise.all(names.slice(i, i + 3).map(one));
  await b.close(); process.exit(bad ? 1 : 0);
})();
