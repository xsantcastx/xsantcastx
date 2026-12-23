/**
 * play-warfare-fun.spec.ts — growing in a life: a new rank offers three powers you can take with a key, a click or a
 * thumb without anything in the way, and a horde says it is coming.
 */
import { devices, expect, type Page, test } from '@playwright/test';

interface Hooks {
  grow(points: number): void;
  growth(): { rank: number; perks: string[]; offer: string[] };
  stageHorde(): void;
  hordes(): { left: number; n: number }[];
  stageZombie(): void;
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const enter = async (page: Page) => {
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'growth' in ((window as unknown as { __warfare?: object }).__warfare ?? {}));
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
};
/** Anything of the HUD lying over a card, or a card too small for a thumb. */
const trouble = (page: Page) => page.evaluate(() => {
  const box = (e: Element) => e.getBoundingClientRect(), bad: string[] = [];
  const others = [...document.querySelectorAll('.wf-btn, .wf-h-orb, .wf-h-notes > *')].filter(e => box(e).width && getComputedStyle(e).visibility !== 'hidden');
  for (const card of document.querySelectorAll('.wf-r-card')) {
    const a = box(card);
    if (a.height < 44 || a.width < 44) bad.push('small');
    if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) bad.push('off screen');
    if (card.scrollWidth > card.clientWidth + 1 || card.scrollHeight > card.clientHeight + 1) bad.push('text cut');
    // Your own soldier stands in the middle, head to feet.
    if (a.left < innerWidth / 2 + 14 && a.right > innerWidth / 2 - 14 && a.top < innerHeight / 2 + 4 && a.bottom > innerHeight / 2 - 58) bad.push('over the soldier');
    for (const o of others) { const b = box(o); if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`over ${o.getAttribute('class')}`); }
  }
  return bad;
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1000, height: 520 } });
  test('a new rank offers three powers; the key and the click take one, and a horde is announced', async ({ page }) => {
    test.setTimeout(150_000);
    await enter(page);
    const cards = page.getByTestId('wf-rank').getByRole('button');
    await expect(cards).toHaveCount(0);
    await call(page, h => { h.stageHorde(); h.grow(10); });
    await expect(cards).toHaveCount(3);
    await expect.poll(() => call(page, h => h.hordes().length), { timeout: 20_000 }).toBe(1);
    await expect(page.locator('.wf-h-kill')).toContainText('horde');
    await call(page, h => h.stageZombie()); // away from them
    expect(await trouble(page)).toEqual([]);
    const { offer } = await call(page, h => h.growth());
    await page.keyboard.press('Digit5', { delay: 60 });
    await expect.poll(() => call(page, h => h.growth().perks)).toEqual([offer[1]]);
    // Two ranks came at once: a second choice is waiting.
    await expect(cards).toHaveCount(3);
    await cards.first().dispatchEvent('click');
    await expect.poll(() => call(page, h => h.growth().perks.length)).toBe(2);
    await expect(cards).toHaveCount(0);
  });
});

const { defaultBrowserType: _, ...phone } = devices['iPhone 13 landscape'];
for (const [name, viewport] of [['on its side', { width: 750, height: 342 }], ['small and on its side', { width: 667, height: 375 }], ['upright', { width: 390, height: 664 }], ['upright and short', { width: 360, height: 600 }]] as const) {
  test.describe(`phone ${name}`, () => {
    test.use({ ...phone, viewport, deviceScaleFactor: 1 });
    test('the powers are clear of every button and a tap takes one', async ({ page }) => {
      test.setTimeout(150_000);
      await enter(page);
      await call(page, h => { h.stageZombie(); h.grow(4); });
      const cards = page.getByTestId('wf-rank').getByRole('button');
      await expect(cards).toHaveCount(3);
      await page.waitForTimeout(600);
      expect(await trouble(page)).toEqual([]);
      const b = (await cards.nth(2).boundingBox())!;
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await expect.poll(() => call(page, h => h.growth().perks.length)).toBe(1);
      await expect(cards).toHaveCount(0);
    });
  });
}
