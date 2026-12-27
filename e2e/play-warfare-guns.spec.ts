/**
 * play-warfare-guns.spec.ts — the gun screen: opened from the Bag, its bars and rounds, one click fits an attachment and
 * the bars move, a barrel is swapped, the gun takes a name that the Bag and a reload keep; nothing lies outside the screen or on top of anything.
 */
import { expect, type Page, test } from '@playwright/test';

interface Hooks { give(id: string, n?: number): number; brought(): string[] }
const ready = (page: Page) => page.waitForFunction(() => 'guide' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
const give = (page: Page, id: string) => page.evaluate(i => { (window as unknown as { __warfare: Hooks }).__warfare.give(i, 1); }, id);

/** Buttons and blocks of the screen that leave it or cover each other. */
const clashes = (page: Page) => page.evaluate(() => {
  const host = document.querySelector('app-warfare-gunsmith')!, R = host.getBoundingClientRect(), bad: string[] = [];
  const all = [...host.querySelectorAll<HTMLElement>('button, .g-table, .g-mods, h2')].filter(e => e.offsetParent).map(e => ({ e, n: e.dataset['testid'] ?? e.className, r: e.getBoundingClientRect() }));
  for (const a of all) {
    if (a.r.left < R.left - 1 || a.r.top < R.top - 1 || a.r.right > R.right + 1 || a.r.bottom > R.bottom + 1) bad.push(`${a.n} is off the screen`);
    if (a.e.tagName === 'BUTTON' && (a.r.width < 43.5 || a.r.height < 43.5)) bad.push(`${a.n} is too small to tap`);
    for (const b of all) if (a !== b && a.n < b.n && !a.e.contains(b.e) && !b.e.contains(a.e)
      && ![a, b].every(q => q.n === 'wf-smith-name' || q.e.tagName === 'H2')
      && a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) bad.push(`${a.n} covers ${b.n}`);
  }
  for (const l of host.querySelectorAll('.g-label')) if (l.scrollWidth > l.clientWidth + 1) bad.push(`the words of ${(l as HTMLElement).dataset['testid']} run out of it`);
  return bad;
});

test('the gun screen: stats, attachments and a name', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 640, height: 400 }); // small while the war draws: software WebGL
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await ready(page);
  await give(page, 'suppressor');
  await give(page, 'barrel_long');
  await page.keyboard.press('KeyB');
  await page.getByTestId('wf-b-smith').click();
  await expect(page.getByTestId('wf-gunsmith')).toBeVisible();
  await expect(page.getByTestId('wf-smith-gun')).toHaveClass(/ready/, { timeout: 60_000 });
  await expect(page.locator('.g-bar')).toHaveCount(7);
  await expect(page.getByTestId('wf-smith-rounds')).toHaveText('30');

  await expect(page.getByTestId('wf-smith-mods')).toContainText('0 / 8');
  await page.getByTestId('wf-smith-muzzle').click();
  await page.getByTestId('wf-smith-fit-suppressor').click();
  await expect(page.getByTestId('wf-smith-mods')).toContainText('1 / 8');
  await expect(page.getByTestId('wf-bar-quiet').locator('.up')).toHaveCount(1);
  await expect(page.getByTestId('wf-bar-range').locator('.down')).toHaveCount(1);

  await page.getByTestId('wf-smith-barrel').click();
  await expect(page.getByTestId('wf-smith-fit-barrel_long')).toContainText('+ Range');
  await page.getByTestId('wf-smith-miss-barrel_short').click(); // one you don't have: it says what it does, and nothing is fitted
  await expect(page.getByTestId('wf-smith-pick').getByRole('status')).toContainText('Short barrel');
  await page.getByTestId('wf-smith-fit-barrel_long').click();
  await expect(page.getByTestId('wf-smith-mods')).toContainText('2 / 8');

  await page.getByTestId('wf-smith-name').click();
  await page.keyboard.type('Big Bill'); // B and I shut the screen when you are not typing
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('wf-gunsmith').locator('h2')).toHaveText('Big Bill');

  for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720], [1180, 820], [1024, 768], [844, 390], [750, 342], [390, 664], [360, 600]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    expect.soft(await clashes(page), `${width}x${height}`).toEqual([]);
  }
  await page.setViewportSize({ width: 640, height: 400 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wf-gunsmith')).toHaveCount(0);
  await expect(page.getByTestId('wf-b-smith')).toBeVisible();

  await page.reload();
  await ready(page);
  await page.keyboard.press('KeyB');
  await page.getByTestId('wf-b-smith').click();
  await expect(page.getByTestId('wf-gunsmith').locator('h2')).toHaveText('Big Bill');

  // Zombies vs Humans starts with a copy of it, and a torch for the night.
  await page.goto('/play/warfare?mode=zombies');
  await ready(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __warfare: Hooks }).__warfare.brought())).toEqual(['barrel_long', 'suppressor', 'torch']);
});
