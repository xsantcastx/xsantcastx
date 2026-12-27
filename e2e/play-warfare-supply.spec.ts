/**
 * play-warfare-supply.spec.ts — a supply drop played through: the plane is called, the crate comes down, holding the
 * use key opens it, the haul is in the bag and the mark is on you; the Locker's Today tab shows the three
 * challenges, and a finished one is still finished after a reload.
 */
import { expect, type Page, test } from '@playwright/test';

interface Hooks {
  stageSupply(lands: number, dx?: number): void;
  supply(): { drop: { solid: object | null } | null; mark: { id: string } | null; prying: number };
  goals(): { id: string; n: number; need: number }[];
  bag(): { items: object[] };
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const ready = (page: Page) => page.waitForFunction(() => 'goals' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
// Small, so software WebGL (CI, sandboxes) keeps the war near real time.
test.use({ viewport: { width: 640, height: 400 } });
const slow = { timeout: 30_000 };

test('a supply drop lands, is pried open with the use key, and marks you', async ({ page }) => {
  test.setTimeout(150_000);
  // A day whose hard challenge is the supply drop (sim/challenges.ts), at noon.
  await page.addInitScript(() => {
    localStorage.setItem('preferred-language', 'en');
    localStorage.setItem('xw.guide', '7'); // first steps done: they own the notice until then
    const real = Date.now, shift = 20811 * 86_400_000 + 43_200_000 - real();
    Date.now = () => real() + shift;
  });
  await page.goto('/play/warfare');
  await ready(page);
  const before = await call(page, h => h.bag().items.length);
  expect(await call(page, h => h.goals().map(g => g.id))).toContain('supply');
  await call(page, h => h.stageSupply(2, 1.1));
  await expect(page.locator('.wf-h-chip')).toContainText('Supply plane', slow);
  await expect.poll(() => call(page, h => !!h.supply().drop?.solid), slow).toBe(true);
  await page.keyboard.down('KeyE');
  await expect.poll(() => call(page, h => h.supply().mark?.id ?? null), slow).toBe('me');
  await page.keyboard.up('KeyE');
  expect(await call(page, h => h.supply().drop)).toBeNull();
  expect(await call(page, h => h.bag().items.length)).toBeGreaterThan(before);
  await expect(page.locator('.wf-h-chip')).toContainText('You carry the haul', slow);

  await page.getByTestId('wf-menu').click();
  await page.getByTestId('wf-tab-today').click();
  await expect(page.getByTestId('wf-goal-supply')).toContainText('Paid 75 Scrap');
  await expect(page.getByTestId('wf-next-supply')).toContainText('Next plane in');
  await page.reload();
  await ready(page);
  expect(await call(page, h => h.goals().find(g => g.id === 'supply')!.n)).toBe(1);
});
