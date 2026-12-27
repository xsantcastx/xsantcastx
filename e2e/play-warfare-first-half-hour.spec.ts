import { expect, test, type Page } from '@playwright/test';

/** What comes after the first steps, and what there is to search (docs/warfare/design/first-steps.md, items-and-loot.md). */
type Hooks = { next: () => { step: string | null }; teleport: (x: number, y: number) => void; };
const hook = <T>(page: Page, f: (w: Hooks) => T) => page.evaluate(`(${f.toString()})(window.__warfare)`) as Promise<T>;

test.use({ viewport: { width: 640, height: 400 } });

test('after the first steps the guide names a gate, once been there the next, then the Arena, and out in the streets a territory', async ({ page }) => {
  test.setTimeout(180_000); // three loads of the 3D world
  await page.addInitScript(() => {
    localStorage.setItem('preferred-language', 'en');
    localStorage.setItem('xsantcastx_consent', 'denied');
    localStorage.setItem('xw.guide', '7');
    localStorage.setItem('xw.next', '[]');
    if (!localStorage.getItem('xw.places')) localStorage.setItem('xw.places', '["base","siege"]');
  });
  await page.goto('/play/warfare');
  await expect.poll(() => page.evaluate(() => '__warfare' in window), { timeout: 60_000 }).toBeTruthy();
  const chip = page.locator('.wf-h-chip');
  await expect(chip).toContainText('The Raid: grab loot', { timeout: 60_000 });
  await page.evaluate(() => localStorage.setItem('xw.places', '["raid","base","siege"]'));
  await page.reload();
  await expect(chip).toContainText('The Front: take zones', { timeout: 60_000 });
  await page.evaluate(() => localStorage.setItem('xw.places', '["raid","base","siege","battle"]'));
  await page.reload();
  await expect(chip).toContainText('Lucky runs the Arena', { timeout: 60_000 });
  // By the red wreck outside Haven's north gate.
  await hook(page, w => w.teleport(45.34 * 32, 39.36 * 32));
  await expect.poll(() => hook(page, w => w.next().step), { timeout: 20_000 }).toBe('claim');
  // The use key empties it: something lies at its foot, or in the bag.
  const searched = () => page.evaluate(() => (window as unknown as { __warfare: { searched: () => number } }).__warfare.searched());
  expect(await searched()).toBe(0);
  await expect(async () => {
    await page.keyboard.press('KeyE', { delay: 250 });
    expect(await searched()).toBeGreaterThan(0);
  }).toPass({ timeout: 30_000 });
});
