/**
 * play-warfare-stash.spec.ts — the stash in Haven: E opens it beside the Bag, one click moves a thing across, and what
 * lies in it is still yours after closing the page and after dying. A saved kit goes on in one click. It never scrolls on a phone.
 */
import { expect, type Page, test } from '@playwright/test';

interface Hooks {
  state(): { scrap: number; alive: boolean };
  give(id: string, n?: number): number;
  goStash(): void;
  stageDuel(): void;
  scrap(n: number): void;
  stash(): { open: boolean; pages: { id: string; qty: number; x: number; y: number }[][] };
  bag(): { items: { id: string; qty: number }[] };
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const ready = (page: Page) => page.waitForFunction(() => 'goStash' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
const stored = (page: Page) => call(page, h => h.stash().pages.map(p => p.map(i => i.id).sort()));
const start = async (page: Page) => {
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
  await page.goto('/play/warfare');
  await ready(page);
};
const open = async (page: Page) => {
  await call(page, h => h.goStash());
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('wf-stash')).toBeVisible(slow);
};
const mine = (page: Page, id: string) => page.getByTestId('wf-bag').locator(`.wf-b-grid .wf-b-item[data-id="${id}"]`);
const kept = (page: Page, id: string) => page.getByTestId('wf-stash').locator(`.wf-b-item[data-id="${id}"]`);
// Small, so software WebGL (CI, sandboxes) keeps the war near real time.
test.use({ viewport: { width: 640, height: 400 } });
const slow = { timeout: 30_000 };

test('store loot, take it back, buy a page, and keep it all through a reload and a death', async ({ page }) => {
  test.setTimeout(180_000);
  await start(page);
  await call(page, h => { h.give('suppressor'); h.give('plate_carrier'); h.scrap(300); });
  await open(page);

  // One click each way.
  await mine(page, 'suppressor').click();
  await expect(kept(page, 'suppressor')).toBeVisible();
  await expect(mine(page, 'suppressor')).toHaveCount(0);
  await kept(page, 'suppressor').click();
  await expect(mine(page, 'suppressor')).toBeVisible();

  // Dragged to a cell of its own.
  const box = (await page.getByTestId('wf-stash').locator('.wf-b-grid').boundingBox())!, from = (await mine(page, 'suppressor').boundingBox())!;
  await page.mouse.move(from.x + 6, from.y + 6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.75, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => call(page, h => h.stash().pages[0].map(i => [i.id, i.x, i.y]))).toEqual([['suppressor', 4, 4]]);

  // Everything else in one press; your rounds and bandages stay with you.
  await page.getByTestId('wf-stash-all').click();
  await expect.poll(() => stored(page)).toEqual([['plate_carrier', 'suppressor'], []]);
  expect(await call(page, h => h.bag().items.some(i => i.id === 'ammo_rifle') && h.bag().items.some(i => i.id === 'bandage'))).toBe(true);

  await page.getByTestId('wf-stash-buy').click();
  await expect(page.getByTestId('wf-scrap')).toHaveText('300'); // the first click only says the price
  await page.getByTestId('wf-stash-buy').click();
  await expect(page.getByTestId('wf-scrap')).toHaveText('50');
  await expect(page.getByTestId('wf-stash').locator('[data-page="2"]')).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await ready(page);
  expect(await stored(page)).toEqual([['plate_carrier', 'suppressor'], [], []]);

  await call(page, h => h.stageDuel());
  await expect.poll(() => call(page, h => h.state().alive), slow).toBe(false);
  await page.reload();
  await ready(page);
  expect(await stored(page)).toEqual([['plate_carrier', 'suppressor'], [], []]);
  await open(page);
  await kept(page, 'plate_carrier').click();
  await expect(kept(page, 'plate_carrier')).toHaveCount(0);
});

test('save a kit, die, and put it on again in one click', async ({ page }) => {
  test.setTimeout(180_000);
  await start(page);
  await call(page, h => { h.give('plate_carrier'); h.give('helmet_combat'); h.give('plate_carrier'); });
  await open(page);
  // Out of the stash onto a bare body: one plate worn, the other one stays in.
  await page.getByTestId('wf-stash-all').click();
  await kept(page, 'plate_carrier').first().click();
  await kept(page, 'helmet_combat').click();
  await expect.poll(() => stored(page)).toEqual([['plate_carrier'], []]);
  await page.getByTestId('wf-kits-open').click();
  await page.getByTestId('wf-kit-save-1').click();
  await expect(page.getByTestId('wf-kit-wear-1')).toHaveText('On');
  await call(page, h => h.stageDuel());
  await expect.poll(() => call(page, h => h.state().alive), slow).toBe(false);
  await page.reload();
  await ready(page);
  await open(page);
  await page.getByTestId('wf-kits-open').click();
  await expect(page.getByTestId('wf-kit-1').locator('.wf-b-lack')).toHaveAttribute('data-id', 'helmet_combat');
  await page.getByTestId('wf-kit-wear-1').click();
  await expect(page.getByTestId('wf-kit-wear-1')).toHaveText('On');
  await expect.poll(() => call(page, h => h.stash().pages.flat().some(i => i.id === 'plate_carrier'))).toBe(false);
  // Saving over a kit asks first.
  await page.getByTestId('wf-kit-save-1').click();
  await expect(page.getByTestId('wf-kit-save-1')).toHaveText('Replace?');
  await page.getByTestId('wf-kit-save-1').click();
  await expect(page.getByTestId('wf-kit-1').locator('.wf-b-lack')).toHaveCount(0);
});

for (const [width, height] of [[750, 342], [390, 664], [360, 600]] as const) test(`the stash fits a ${width} x ${height} phone without scrolling`, async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await start(page);
  await call(page, h => { h.scrap(5000); h.give('red_dot'); });
  await open(page);
  // A tap asks, the next one buys: with four pages, a price and Sort the row is at its longest.
  for (let n = 3; n <= 4; n++) {
    await page.getByTestId('wf-stash-buy').tap();
    await page.getByTestId('wf-stash-buy').tap();
    await expect(page.getByTestId('wf-stash').locator('[data-page]')).toHaveCount(n);
  }
  await page.getByTestId('wf-stash').locator('[data-page="0"]').tap();
  await mine(page, 'red_dot').tap();
  await expect(kept(page, 'red_dot')).toBeVisible();
  const cut = () => page.evaluate(() => {
    const stage = document.querySelector('.wf-b-stage')!, bad: string[] = [];
    if (stage.scrollHeight > stage.clientHeight + 1 || getComputedStyle(stage).overflowY !== 'hidden') bad.push('scrolls');
    for (const p of document.querySelectorAll('.wf-b-stash, .wf-b-main')) for (const e of [p, ...p.querySelectorAll('button')]) {
      if (!(e as HTMLElement).offsetParent && e.tagName === 'BUTTON') continue; // the page behind the kits
      const r = e.getBoundingClientRect(), q = p.getBoundingClientRect();
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push(`off screen: ${e.className}`);
      if (e.tagName === 'BUTTON' && !e.classList.contains('wf-b-close') && (r.right > q.right - 8 || r.width < 44 || r.height < 44)) bad.push(`small or cut: ${e.textContent}`);
    }
    for (const k of document.querySelectorAll('.wf-b-kit')) if (k.scrollHeight > k.clientHeight + 1 || k.scrollWidth > k.clientWidth + 20) bad.push(`kit cut: ${k.scrollWidth}x${k.scrollHeight} in ${k.clientWidth}x${k.clientHeight}`);
    return bad;
  });
  expect(await cut()).toEqual([]);
  await page.getByTestId('wf-kits-open').tap();
  await page.getByTestId('wf-kit-save-1').tap();
  await expect(page.getByTestId('wf-kit-wear-1')).toBeVisible();
  expect(await cut()).toEqual([]);
  await context.close();
});
