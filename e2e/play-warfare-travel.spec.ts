/**
 * play-warfare-travel.spec.ts — the trip itself: one cover from the press to standing there, nothing of the last place
 * left behind after many trips, a second press or Back does no harm, and a road that is closed ends in Haven with a line.
 */
import { type CDPSession, expect, type Page, test } from '@playwright/test';

const cover = (page: Page) => page.getByTestId('wf-loading');
const travel = (page: Page, to: string) => page.evaluate(p => (window as unknown as { __warfare: { travel(to: string): void } }).__warfare.travel(p), to);
const inWar = (page: Page) => page.waitForFunction(() => '__warfare' in window, undefined, { timeout: 90_000 });
const there = async (page: Page, to: string) => {
  await expect(page).toHaveURL(to === 'war' ? /\/play\/warfare$/ : new RegExp(`mode=${to === 'siege' ? 'zombies' : to}`), { timeout: 30_000 });
  if (to === 'base') await expect(page.getByTestId('fr-exit')).toBeAttached({ timeout: 90_000 }); else await inWar(page);
  await expect(cover(page)).toHaveCount(0, { timeout: 90_000 });
};
const home = async (page: Page) => {
  if (page.url().includes('mode=base')) await page.getByTestId('fr-exit').click({ timeout: 60_000 }); else await travel(page, 'war');
  await there(page, 'war');
};

test.use({ viewport: { width: 360, height: 240 } }); // software WebGL is slow at full size
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
  await page.goto('/play/warfare');
  await inWar(page);
  await expect(cover(page)).toHaveCount(0, { timeout: 90_000 });
});

/** How many of these are alive after the garbage is out. */
async function alive(cdp: CDPSession, name: string): Promise<number> {
  const proto = await cdp.send('Runtime.evaluate', { expression: `${name}.prototype` });
  const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto.result.objectId!, objectGroup: 'count' });
  const n = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId!, functionDeclaration: 'function () { return this.length; }', returnByValue: true });
  await cdp.send('Runtime.releaseObjectGroup', { objectGroup: 'count' });
  return n.result.value as number;
}

test('trip after trip leaves nothing behind', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'counts through the Chrome debugger');
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const count = async () => {
    await page.mouse.click(180, 120); // a tap wakes the sound
    await page.waitForTimeout(1500);
    const live = { contexts: await alive(cdp, 'WebGL2RenderingContext'), sound: await alive(cdp, 'AudioContext'), canvases: await alive(cdp, 'HTMLCanvasElement') };
    const { metrics } = await cdp.send('Performance.getMetrics'), of = (k: string) => metrics.find(m => m.name === k)!.value;
    return { ...live, listeners: of('JSEventListeners'), heap: of('JSHeapUsedSize') / 1e6 };
  };
  const round = async () => { for (const to of ['raid', 'siege', 'base']) { await travel(page, to); await there(page, to); await home(page); } };
  await round(); // the first round fills what is kept on purpose (client/kept.ts)
  const before = await count();
  await round();
  const after = await count();
  expect(after.contexts).toBe(1);
  expect(after.sound).toBeLessThanOrEqual(1);
  expect(after.canvases).toBeLessThanOrEqual(before.canvases + 12); // what bots wear and sell differs from visit to visit
  expect(after.listeners).toBeLessThanOrEqual(before.listeners + 12);
  expect(after.heap).toBeLessThan(before.heap + 12);
  expect(await page.locator('canvas.wf-canvas').count()).toBe(2);
  expect(errors).toEqual([]);
});

test('two presses are one trip, and Back and Forward come back to a place that works', async ({ page }) => {
  test.setTimeout(300_000);
  await travel(page, 'raid');
  await travel(page, 'siege');
  await expect(cover(page)).toContainText('The Raid');
  await there(page, 'raid');
  await page.evaluate(() => history.pushState(null, '', '/play/warfare'));
  await page.goBack();
  await page.goForward();
  await there(page, 'war');
  await page.goBack();
  await there(page, 'raid');
  expect(await page.locator('canvas.wf-canvas').count()).toBe(2);
});

test('a road that is closed ends in Haven with a line, and opens again later', async ({ page }) => {
  test.setTimeout(300_000);
  // First its page is lost, then one of its models.
  for (const lost of ['**/*.js', '**/env/sandbags_curved.glb']) {
    await page.route(lost, r => r.abort());
    await travel(page, 'base');
    await expect(page.getByTestId('wf-lost')).toContainText('Your Base', { timeout: 90_000 });
    await there(page, 'war');
    await page.unroute(lost);
  }
  await travel(page, 'base');
  await there(page, 'base');
});

test('the cover fits every screen', async ({ page }) => {
  test.setTimeout(120_000);
  // A fresh page with slow files, so that it stays up long enough to look at.
  await page.route('**/*.glb', async r => { await new Promise(f => setTimeout(f, 8000)); await r.continue().catch(() => undefined); });
  await page.goto('/play/warfare?mode=zombies');
  await expect(cover(page)).toContainText('The Long Night');
  for (const [width, height] of [[320, 568], [390, 844], [667, 375], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    expect(await cover(page).evaluate(c => [...c.querySelectorAll('h2, p, i, small')].filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight || e.scrollWidth > e.clientWidth + 1; }).map(e => e.tagName)), `${width}x${height}`).toEqual([]);
  }
});
