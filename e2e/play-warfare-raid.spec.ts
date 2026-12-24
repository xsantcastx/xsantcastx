/**
 * play-warfare-raid.spec.ts — the Raid from the question to going again: the free kit in and out with a find that is in
 * the stash back in the war, dying with your own things safe or gone, and every page of it fitting a phone.
 */
import { devices, expect, type Page, test } from '@playwright/test';

interface Hooks {
  raid(): { phase: string; until: number; time: number; finds: number; worth: number; own: boolean; outAt?: number };
  raidJump(to: 'exit' | 'late' | 'out' | 'dead'): void;
  give(id: string, n?: number): number;
  hurt(n: number): void;
  goStash(): void;
  stash(): { pages: { id: string }[][] };
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const profile = (page: Page) => page.evaluate(() => localStorage.getItem('xw.profile'));
/** What the saved soldier carries, whatever the order. */
const carried = async (page: Page) => ((JSON.parse((await profile(page)) ?? '{}') as { items?: { id: string; qty: number }[] }).items ?? []).map(i => `${i.id}:${i.qty}`).sort();
const settle = (page: Page) => page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
const loaded = async (page: Page) => {
  await page.waitForFunction(() => 'raid' in ((window as unknown as { __warfare?: object }).__warfare ?? {}), undefined, { timeout: 60_000 });
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
};
const enter = async (page: Page, mode = 'raid') => { await settle(page); await page.goto(`/play/warfare?mode=${mode}`); await loaded(page); };
const phase = (page: Page, is: string) => expect.poll(() => call(page, h => h.raid().phase), { timeout: 30_000 }).toBe(is);
const goIn = async (page: Page, how: 'free' | 'own') => {
  await page.getByTestId(`wf-raid-${how}`).click();
  await phase(page, 'in');
  await expect(page.getByTestId('wf-raid-ready')).toHaveCount(0);
};
/** Buttons too small, off the screen, cut off, or with something else on top of their middle; words too small to read. */
const trouble = (page: Page, inside: string) => page.evaluate(sel => {
  const bad: string[] = [], root = document.querySelector(sel)!;
  if (root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1) bad.push('scrolls');
  for (const e of root.querySelectorAll<HTMLElement>('button, h1, h2, p, li, a, span, b')) {
    const r = e.getBoundingClientRect(), name = `${e.tagName} ${e.textContent!.trim().slice(0, 24)}`;
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push(`off screen: ${name}`);
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth) bad.push(`cut off: ${name}`);
    if (e.textContent!.trim() && parseFloat(getComputedStyle(e).fontSize) < 12) bad.push(`tiny: ${name}`);
    if (!e.matches('button, a')) continue;
    if (r.height < 44 || r.width < 44) bad.push(`small: ${name}`);
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!e.contains(top)) bad.push(`covered: ${name}`);
  }
  return bad;
}, inside);

test('picked from the question, the free kit in, a find out, and it lies in the stash of the war', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 640, height: 400 });
  await settle(page);
  await page.goto('/play/warfare?mode=pick');
  const card = page.getByTestId('wf-mode-raid');
  await expect(card).toBeVisible();
  expect(await trouble(page, 'app-warfare-mode-picker')).toEqual([]);
  await card.click();
  await loaded(page);
  expect(page.url()).toContain('mode=raid');
  await expect(page.getByTestId('wf-raid-ready')).toBeVisible();
  await expect.poll(() => profile(page), { timeout: 30_000 }).not.toBeNull();
  const before = await carried(page);
  await goIn(page, 'free');
  await call(page, h => h.give('medkit', 1));
  await expect.poll(() => call(page, h => h.raid().finds)).toBeGreaterThan(0);
  await call(page, h => { h.hurt(-5000); h.raidJump('exit'); }); // whoever is about does not decide this test
  const result = page.getByTestId('wf-raid-result');
  await expect(result).toBeVisible({ timeout: 60_000 });
  await expect(result).toHaveAttribute('data-out', 'true');
  await expect(result.locator('[data-item=medkit]')).toHaveAttribute('data-to', 'stash');
  expect(await carried(page)).toEqual(before);
  await enter(page, 'war');
  await call(page, h => h.goStash());
  expect(await call(page, h => h.stash().pages.flat().map(c => c.id))).toContain('medkit');
  expect(await carried(page)).toEqual(before);
});

test('dead with the free kit costs nothing, dead with your own gear costs what you took', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 640, height: 400 });
  // The soldier of the war, with something of their own.
  await enter(page, 'war');
  await call(page, h => { h.give('medkit', 1); h.goStash(); });
  await enter(page);
  const before = await carried(page);
  expect(before).toContain('medkit:1');
  const result = page.getByTestId('wf-raid-result');

  await goIn(page, 'free');
  await call(page, h => { h.give('red_dot', 1); h.raidJump('dead'); });
  await expect(result).toBeVisible({ timeout: 60_000 });
  await expect(result).toHaveAttribute('data-out', 'false');
  await expect(result.locator('[data-item=red_dot]')).toHaveAttribute('data-to', 'lost');
  expect(await carried(page)).toEqual(before);

  await page.getByTestId('wf-raid-again').click();
  await expect(page.getByTestId('wf-raid-ready')).toBeVisible({ timeout: 30_000 });
  await goIn(page, 'own');
  // Closing the page in there leaves the soldier as they went in.
  expect(await carried(page)).toEqual(before);
  await call(page, h => h.raidJump('out'));
  await expect(result).toBeVisible({ timeout: 60_000 });
  await expect(result).toContainText('air ran out');
  expect(await carried(page)).not.toContain('medkit:1');
});

for (const [name, viewport] of [['upright', { width: 360, height: 600 }], ['on its side', { width: 750, height: 342 }]] as const) {
  test.describe(`phone ${name}`, () => {
    const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
    test.use({ ...phone, viewport });
    test('the question, the gate and a full result fit', async ({ page }) => {
      test.setTimeout(240_000);
      await settle(page);
      await page.goto('/play/warfare?mode=pick');
      await expect(page.getByTestId('wf-mode-raid')).toBeVisible();
      expect(await trouble(page, 'app-warfare-mode-picker')).toEqual([]);
      await enter(page);
      await expect(page.getByTestId('wf-raid-ready')).toBeVisible();
      expect(await trouble(page, 'app-warfare-raid')).toEqual([]);
      await goIn(page, 'free');
      await call(page, h => { for (const id of ['medkit', 'red_dot', 'thermal', 'suppressor', 'heartbeat_sensor', 'scope_4x', 'torch', 'nvg', 'scope_8x']) h.give(id, 1); h.give('scrap', 230); h.hurt(-5000); h.raidJump('exit'); });
      await expect(page.getByTestId('wf-raid-result')).toBeVisible({ timeout: 60_000 });
      // Its buttons wake a moment after it opens, so that a last shot presses nothing.
      await expect.poll(() => trouble(page, 'app-warfare-raid'), { timeout: 10_000 }).toEqual([]);
      await page.getByTestId('wf-raid-again').click();
      await expect(page.getByTestId('wf-raid-ready')).toBeVisible({ timeout: 30_000 });
    });
  });
}
