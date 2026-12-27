/**
 * play-warfare-loop.spec.ts — the loop that makes Warfare playable: the first-steps guide moves on by doing, H heals,
 * loot sells to Mags for Scrap that buys rounds, and all of it is still yours after closing the page; a death
 * leaves your bag out there and puts you back in Haven.
 */
import { expect, type Page, test } from '@playwright/test';

interface Hooks {
  state(): { x: number; y: number; hp: number; scrap: number; alive: boolean; zombieKills: number; inSafe: boolean; risen: boolean };
  guide(): string | null;
  give(id: string, n?: number): number;
  kills(n: number): void;
  hurt(n: number): void;
  teleport(x: number, y: number): void;
  stageZombie(): void;
  stageDuel(): void;
  stageBounty(): void;
  setClock(phase: number): void;
  infect(): void;
  piles(): { of: string | null }[];
  addWalker(x: number, y: number): void;
  dress(ids: string[]): void;
  screenOf(x: number, y: number): { x: number; y: number };
  zombie(): { x: number; y: number } | null;
  bag(): { items: { id: string; qty: number }[] };
  thrown(): { live: string[]; hand: string | null; blind: number };
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const ready = (page: Page) => page.waitForFunction(() => 'guide' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
// Small, so software WebGL (CI, sandboxes) keeps the war near real time.
test.use({ viewport: { width: 640, height: 400 } });
const slow = { timeout: 30_000 }; // the 3D front runs in software in CI

test('earn, heal, trade with Mags, and keep it after a reload', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/warfare');
  await ready(page);
  expect(await call(page, h => h.guide())).toBe('move');
  await call(page, h => h.stageZombie()); // out in the war
  await expect.poll(() => call(page, h => h.guide()), slow).toBe('kill');

  // Two tiles from Mags, in Haven, with something to sell and a wound.
  await call(page, h => { const s = h.state(); h.teleport(s.x - 640 + 96, s.y + 96); h.give('scrap', 40); h.give('suppressor', 1); h.give('medkit', 1); });
  await expect.poll(() => call(page, h => h.state().scrap), slow).toBe(40); // banked by walking in
  await call(page, h => h.hurt(60));
  await page.keyboard.press('KeyH');
  await expect.poll(() => call(page, h => h.bag().items.some(i => i.id === 'medkit')), slow).toBe(false);

  // Mags' goods open beside the Bag (D2's vendor screen): one click on yours sells it, one click on hers buys.
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('wf-shop')).toBeVisible();
  await page.locator('.wf-b-grid:not(.wf-b-vgrid) .wf-b-item[data-id="suppressor"]').click();
  await expect(page.getByTestId('wf-scrap')).toHaveText('100');
  await page.getByTestId('wf-buy-ammo_shell').click();
  await expect(page.getByTestId('wf-scrap')).toHaveText('80');
  await expect(page.getByTestId('wf-buy-hornet')).toHaveAttribute('aria-disabled', 'true');

  await page.reload();
  await ready(page);
  expect(await call(page, h => h.state().scrap)).toBe(80);
  expect(await call(page, h => h.bag().items.some(i => i.id === 'ammo_shell'))).toBe(true);
});

test('a gun skin is bought with kills, goes on the gun, and is still there after a reload', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/warfare');
  await ready(page);
  await call(page, h => h.kills(60));
  await page.getByTestId('wf-menu').click();
  await page.getByTestId('wf-tab-skins').click();
  await expect(page.getByTestId('wf-skin-moss')).toBeDisabled(); // Ash comes first
  await page.getByTestId('wf-skin-ash').click();
  await expect(page.getByTestId('wf-skin-kills')).toHaveText('35');
  await expect(page.getByTestId('wf-skin-ash')).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await ready(page);
  await page.getByTestId('wf-menu').click();
  await page.getByTestId('wf-tab-skins').click();
  await expect(page.getByTestId('wf-skin-ash')).toHaveAttribute('aria-pressed', 'true');
});

test('a death leaves your bag behind, and the zombie minute can be given up', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/warfare');
  await ready(page);
  await call(page, h => { h.setClock(600); h.give('medkit', 1); h.stageDuel(); });
  await expect.poll(() => call(page, h => h.state().alive), slow).toBe(false);
  expect(await call(page, h => h.piles().filter(p => p.of === 'me').length)).toBe(1);
  await expect.poll(() => call(page, h => h.state().alive && h.state().inSafe), slow).toBe(true);
  expect(await call(page, h => h.bag().items.some(i => i.id === 'medkit'))).toBe(false);

  await call(page, h => h.infect());
  expect(await call(page, h => h.state().risen)).toBe(true);
  await page.keyboard.down('KeyE');
  await expect.poll(() => call(page, h => h.state().risen), slow).toBe(false);
  await page.keyboard.up('KeyE');
});

test('V hits a Walker with the blade in your bag, G throws a grenade that kills the next one', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('xw.guide', '7'));
  await page.goto('/play/warfare');
  await ready(page);
  await call(page, h => { h.stageZombie(); h.setClock(600); h.dress(['machete']); });
  await page.waitForTimeout(500); // the camera has come along
  const at = await call(page, h => { const z = h.zombie()!; return h.screenOf(z.x, z.y); });
  await page.mouse.move(at.x, at.y);
  await expect.poll(async () => { await page.keyboard.press('KeyV'); return call(page, h => h.state().zombieKills); }, slow).toBe(1);

  await call(page, h => h.stageZombie());
  // The camera leans with the mouse: point at the new one, or the grenade goes where the first one was drawn.
  const next = await call(page, h => { const z = h.zombie()!; return h.screenOf(z.x, z.y); });
  await page.mouse.move(next.x, next.y);
  await page.keyboard.press('KeyG');
  await expect.poll(() => call(page, h => h.state().zombieKills), slow).toBe(2);
});

test('T changes what G throws: smoke stands in the street, a flash you look at blinds you', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem('xw.guide', '7'));
  await page.goto('/play/warfare');
  await ready(page);
  await call(page, h => { h.stageBounty(); h.setClock(600); h.give('smoke', 1); h.give('flashbang', 1); });
  await page.waitForTimeout(500); // the camera has come along
  const me = await call(page, h => { const s = h.state(); return h.screenOf(s.x + 96, s.y); });
  await page.mouse.move(me.x, me.y);
  expect(await call(page, h => h.thrown().hand)).toBe('frag');
  const pick = async (id: string) => { while (await call(page, h => h.thrown().hand) !== id) { await page.keyboard.press('KeyT'); await page.waitForTimeout(300); } };
  await pick('flashbang');
  await page.keyboard.press('KeyG');
  await expect.poll(() => call(page, h => h.thrown().blind), slow).toBeGreaterThan(0);
  await pick('smoke');
  await page.keyboard.press('KeyG');
  await expect.poll(() => call(page, h => h.thrown().live), slow).toContain('smoke');
});

test('on a phone held sideways the whole Bag fits the screen, close button included', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => localStorage.setItem('xsantcastx_consent', 'denied'));
  await page.setViewportSize({ width: 750, height: 342 });
  await page.goto('/play/warfare');
  await ready(page);
  await page.getByTestId('wf-bag-toggle').click();
  const close = page.locator('.wf-b-close');
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.wf-b-slot-gun1')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.wf-b-main .wf-b-grid')).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(page.getByTestId('wf-bag')).toBeHidden();
});

for (const [how, width, height] of [['upright', 390, 664], ['sideways', 750, 342]] as const) {
  test(`trading with Mags fits a phone held ${how}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => localStorage.setItem('xsantcastx_consent', 'denied'));
    await page.setViewportSize({ width, height });
    await page.goto('/play/warfare');
    await ready(page);
    // Beside Mags, wherever in Haven this soldier woke up.
    await call(page, h => { h.teleport(1696, 1696); });
    await page.keyboard.press('KeyE');
    for (const on of ['.wf-b-close', '.wf-b-vgrid', '.wf-b-main .wf-b-grid', '.wf-b-gold']) await expect(page.locator(on)).toBeInViewport({ ratio: 1 });
  });
}

test('phone buttons: none covers another, all fit a thumb, and Hit turns to the Walker beside you', async ({ browser }) => {
  test.setTimeout(150_000);
  for (const size of [{ width: 390, height: 664 }, { width: 568, height: 320 }]) {
    const ctx = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('/play/warfare');
    await ready(page);
    await expect(page.getByTestId('wf-throw')).toBeVisible(slow);
    const boxes = await Promise.all((await page.locator('.wf-touch-btns button, [data-testid="wf-menu"]').all()).map(async b => (await b.boundingBox())!));
    expect(boxes).toHaveLength(8);
    boxes.push((await page.locator('.wf-h-chip').first().boundingBox())!); // the first steps, beside them
    for (const [i, b] of boxes.entries()) {
      if (i < 8) expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
      expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= size.width && b.y + b.height <= size.height).toBe(true);
      for (const o of boxes.slice(i + 1)) expect(b.x < o.x + o.width && o.x < b.x + b.width && b.y < o.y + o.height && o.y < b.y + b.height).toBe(false);
    }
    if (size.width === 390) {
      await call(page, h => { h.stageZombie(); h.dress(['fire_axe']); });
      const hit = (await page.getByTestId('wf-hit').boundingBox())!;
      await expect.poll(async () => { await page.touchscreen.tap(hit.x + 20, hit.y + 20); return call(page, h => h.state().zombieKills); }, slow).toBeGreaterThan(0);
    }
    await ctx.close();
  }
});

test('the Bag: the II tab takes the second gun in hand, Ctrl + click drops an item', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/warfare');
  await ready(page);
  await call(page, h => h.give('bandage', 1));
  await page.keyboard.press('KeyB');
  await page.locator('.wf-b-tab[data-hand="1"]').first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __warfare: { state(): { active?: number } } }).__warfare.state().active), slow).toBe(1);
  await page.locator('.wf-b-grid .wf-b-item[data-id="bandage"]').click({ modifiers: ['Control'] });
  await expect.poll(() => call(page, h => h.bag().items.some(i => i.id === 'bandage')), slow).toBe(false);
});
