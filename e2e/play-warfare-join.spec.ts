/**
 * play-warfare-join.spec.ts — you join as one soldier: the loading cover stays up until your own model is in,
 * wearing what you saved, so the built stand-in (helmet, vest and pack you don't own) is never seen first.
 */
import { expect, test, type Page } from '@playwright/test';

type Hooks = { look(): string[] | null; dress(ids: string[]): void };
const look = (page: Page) => page.evaluate(() => (window as unknown as { __warfare: Hooks }).__warfare.look());
const joined = (page: Page) => page.waitForFunction(() => '__warfare' in window);

test.use({ viewport: { width: 640, height: 400 } }); // software WebGL is slow at full size

test('the cover hides the stand-in, then you appear in your saved gear', async ({ page }) => {
  test.setTimeout(120_000);
  const cover = page.getByTestId('wf-loading');
  await page.goto('/play/warfare');
  await joined(page);
  await expect(cover).toBeHidden({ timeout: 60_000 });
  expect(await look(page)).toEqual([]); // a fresh soldier: the bare body, not the stand-in

  await page.evaluate(() => (window as unknown as { __warfare: Hooks }).__warfare.dress(['jacket_field', 'trousers_cargo']));
  await expect.poll(() => look(page), { timeout: 20_000 }).toHaveLength(2);

  // Come back with the jacket's file held up: still covered, until it is on.
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  await page.route('**/jacket_field*.glb', async route => { await held; await route.continue(); });
  await page.reload();
  await joined(page);
  await page.waitForTimeout(4000);
  await expect(cover).toBeVisible();
  release();
  await expect(cover).toBeHidden({ timeout: 60_000 });
  expect((await look(page))!.sort()).toEqual(['jacket_field', 'trousers_cargo']);
});
