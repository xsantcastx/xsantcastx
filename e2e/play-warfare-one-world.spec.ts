/**
 * play-warfare-one-world.spec.ts — one game, not two (docs/warfare/design/one-world.md): Play asks nothing and puts you in
 * Haven, four gates there lead to the other places, each has a way home, a reload stays where you are, and it is one
 * soldier who keeps everything, also somebody who played before the gates were there.
 */
import { devices, expect, type Page, test } from '@playwright/test';
import { belongings, call, home, IN_URL, inHaven, OLD, oldPlayer, quick, saved, there, through, TRIPS } from './play-warfare-places';

const slow = { timeout: 30_000 };
test.use({ viewport: { width: 640, height: 400 } });
const errorsOn = (page: Page) => { const list: string[] = []; page.on('pageerror', e => list.push(e.message)); return list; };
const base = (page: Page) => page.evaluate(() => {
  const w = (window as unknown as { __frontier: { world(): { wins: number; bases: { id: string; mutations: object }[]; buildings: { owner: string; kind: string; level: number }[] } } }).__frontier.world();
  return { wins: w.wins, powers: w.bases.find(b => b.id === 'me')?.mutations, stands: w.buildings.filter(b => b.owner === 'me').map(b => `${b.kind} ${b.level}`).sort() };
});

test('a newcomer presses Play once and stands in Haven, asked nothing', async ({ page }) => {
  test.setTimeout(120_000);
  await quick(page);
  await page.goto('/play');
  const play = page.locator('a[href^="/play/warfare"]');
  await expect(play).toHaveCount(1); // one game, one button
  await play.click();
  await inHaven(page);
  await expect(page.locator('app-warfare [role=dialog]:visible')).toHaveCount(0);
  await expect(page.locator('app-frontier')).toHaveCount(0);
  await expect(page.getByTestId('wf-menu')).toBeVisible();
});

for (const to of TRIPS) test(`through the gate to ${to}, a reload stays there, and home again`, async ({ page }) => {
  test.setTimeout(240_000);
  const errors = errorsOn(page);
  await quick(page);
  await page.goto('/play/warfare');
  await inHaven(page);
  await through(page, to);
  // The world you left is put away: only this one's canvases are on the page.
  await expect(page.locator('app-warfare > .wf-root > canvas')).toHaveCount(2);
  await page.reload();
  await there(page, to);
  await home(page, to);
  await expect(page.locator('app-frontier')).toHaveCount(0);
  await expect(page.locator('app-warfare canvas.wf-canvas')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('the result of a battle leads back to Haven too', async ({ page }) => {
  test.setTimeout(150_000);
  await quick(page);
  await page.goto('/play/warfare?mode=battle');
  await there(page, 'battle');
  await page.evaluate(() => { const h = (window as unknown as { __warfare: { battleJump(to: string): void } }).__warfare; h.battleJump('fight'); });
  await expect(page.getByTestId('wf-score')).toBeVisible(slow);
  await page.evaluate(() => { const h = (window as unknown as { __warfare: { battleJump(to: string): void } }).__warfare; h.battleJump('win'); });
  await expect(page.getByTestId('wf-result')).toBeVisible(slow);
  await page.getByTestId('wf-home').click();
  await inHaven(page);
});

test('one soldier on all four trips: Scrap, bag and skills come home each time', async ({ page }) => {
  test.setTimeout(420_000);
  const errors = errorsOn(page);
  await quick(page);
  await page.goto('/play/warfare');
  await inHaven(page);
  await page.evaluate(() => {
    const h = (window as unknown as { __warfare: { give(id: string, n: number): number; purse(n: number): void; skill(id: string): void } }).__warfare;
    h.give('medkit', 1); h.give('suppressor', 1); h.purse(321); h.skill('wolf.form');
  });
  let before = null as Awaited<ReturnType<typeof saved>>;
  for (const to of TRIPS) {
    await through(page, to);
    const now = await saved(page); // written down on the way out
    if (before) expect(belongings(now), `before ${to}`).toEqual(belongings(before));
    else {
      expect(belongings(now).items).toEqual(expect.arrayContaining(['medkit:1', 'suppressor:1']));
      expect(belongings(now).got).toContain('wolf.form');
      expect(now!.scrap).toBe(321);
    }
    before = now;
    await home(page, to);
    expect((await call(page, h => h.state())).scrap, `after ${to}`).toBeGreaterThanOrEqual(before!.scrap);
  }
  await page.reload();
  await inHaven(page);
  expect(belongings(await saved(page))).toEqual(belongings(before));
  expect(errors).toEqual([]);
});

test('somebody who played before the gates has their soldier, their gun and their base', async ({ page }) => {
  test.setTimeout(300_000);
  await quick(page);
  await oldPlayer(page);
  await page.goto('/play/warfare');
  await inHaven(page);
  const h = await page.evaluate(() => {
    const w = (window as unknown as { __warfare: { state(): { scrap: number }; skills(): { got: string[] }; brought(): string[]; bag(): { items: { id: string }[] } } }).__warfare;
    return { scrap: w.state().scrap, got: w.skills().got, on: w.brought(), bag: w.bag().items.map(i => i.id) };
  });
  expect([0, 40, 60, 80]).toContain(h.scrap - OLD.profile.scrap); // the day's pay from their base may be in already (sim/basepay.ts)
  expect(h.got).toEqual(OLD.profile.skills!.got);
  expect(h.on).toEqual(Object.values(OLD.build.atts).sort());
  expect(h.bag).toEqual(expect.arrayContaining(['medkit', 'thermal']));

  await through(page, 'base');
  await expect(page.getByTestId('fr-purse')).toBeVisible(slow); // their base, not the choice of a new one
  const mine = OLD.frontier.w as unknown as { wins: number; bases: { id: string; mutations: object }[]; buildings: { owner: string; kind: string; level: number }[] };
  expect(await base(page)).toEqual({
    wins: mine.wins, powers: mine.bases.find(b => b.id === 'me')!.mutations,
    stands: mine.buildings.filter(b => b.owner === 'me').map(b => `${b.kind} ${b.level}`).sort(),
  });
  await home(page, 'base');
  expect(belongings(await saved(page))).toEqual(belongings(OLD.profile));

  // The night starts with a copy of their gun.
  await through(page, 'siege');
  expect(await page.evaluate(() => (window as unknown as { __warfare: { brought(): string[] } }).__warfare.brought())).toEqual(expect.arrayContaining(Object.values(OLD.build.atts)));
  await home(page, 'siege');
  const last = await saved(page);
  expect(belongings(last)).toEqual(belongings(OLD.profile));
  expect(last!.scrap).toBeGreaterThanOrEqual(OLD.profile.scrap);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('xw.build')!))).toEqual(OLD.build);
});

test('old links still lead somewhere: the Frontier is your base, the question is Haven', async ({ page }) => {
  test.setTimeout(150_000);
  await quick(page);
  await page.goto('/play/warfare/frontier');
  await there(page, 'base');
  await page.goto('/play/warfare?mode=pick');
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
  await page.waitForFunction(() => 'state' in ((window as unknown as { __warfare?: object }).__warfare ?? {}));
  expect((await call(page, h => h.state())).inSafe).toBe(true);
  await expect(page.locator('app-warfare [role=dialog]:visible')).toHaveCount(0);
});

for (const [name, viewport] of [['upright', { width: 360, height: 600 }], ['on its side', { width: 667, height: 375 }]] as const) {
  test.describe(`phone ${name}`, () => {
    const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
    test.use({ ...phone, viewport });
    for (const to of TRIPS) test(`a tap on the words at the gate leads to ${to}, a tap leads home`, async ({ page }) => {
      test.setTimeout(180_000);
      await quick(page);
      await page.goto('/play/warfare');
      await inHaven(page);
      await page.evaluate(t => (window as unknown as { __warfare: { goGate(t: string): void } }).__warfare.goGate(t), to);
      await expect.poll(() => call(page, h => h.prompts().length), slow).toBeGreaterThan(0);
      await page.waitForTimeout(500); // the camera has settled on the gate
      const p = (await call(page, h => h.prompts()))[0], at = { x: (p.x0 + p.x1) / 2, y: (p.y0 + p.y1) / 2 };
      expect(p.y1 - p.y0).toBeGreaterThanOrEqual(44);
      expect(p.x0 >= 0 && p.y0 >= 0 && p.x1 <= viewport.width && p.y1 <= viewport.height, JSON.stringify(p)).toBe(true);
      expect(await page.evaluate(q => document.elementFromPoint(q.x, q.y)?.tagName, at), 'nothing lies over the words').toBe('CANVAS');
      await page.touchscreen.tap(at.x, at.y);
      await there(page, to);
      // Home is one of the things on the screen, big enough for a thumb. In a round it is in the Locker.
      if (to === 'siege' || to === 'battle') await page.getByTestId('wf-menu').tap();
      const back = page.getByTestId({ raid: 'wf-home', siege: 'wf-leave', battle: 'wf-leave', base: 'fr-exit' }[to]);
      await expect(back).toBeVisible();
      const b = (await back.boundingBox())!;
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(43.5);
      expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= viewport.width + 0.5 && b.y + b.height <= viewport.height + 0.5, JSON.stringify(b)).toBe(true);
      await back.tap();
      await inHaven(page);
      expect(page.url()).not.toContain(IN_URL[to]);
    });
  });
}
