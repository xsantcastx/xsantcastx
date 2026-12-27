/**
 * play-warfare-screen.spec.ts — Haven's war screen: sit down at it, follow somebody with a price on their head as they
 * were a minute ago, look at the next, read the last hour, and get up where you sat down.
 */
import { expect, type Page, test } from '@playwright/test';

interface Hooks {
  goScreen(): void;
  stageScreen(dx?: number): string[];
  runOn(s: number): void;
  watching(): { id: string } | null;
  setClock(m: number): void;
}
const call = <T, A = undefined>(page: Page, fn: (h: Hooks, a: A) => T, a?: A) =>
  page.evaluate(`(${fn.toString()})(window.__warfare, ${JSON.stringify(a ?? null)})`) as Promise<T>;
test.use({ viewport: { width: 640, height: 400 } });
const slow = { timeout: 30_000 }; // the 3D front runs in software in CI

test('watch the war from Haven, a minute late, and read the last hour', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'stageScreen' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));

  const names = await call(page, h => { h.setClock(600); h.goScreen(); const n = h.stageScreen(); h.runOn(65); h.goScreen(); return n; });
  await expect.poll(async () => { if (!(await page.getByTestId('wf-watch').count())) await page.keyboard.press('KeyE'); return page.getByTestId('wf-watch').count(); }, slow).toBe(1);
  await expect(page.getByTestId('wf-watch-name')).toBeVisible(slow);
  const first = await page.getByTestId('wf-watch-name').innerText();
  expect(names.map(n => n.toLowerCase())).toContain(first.toLowerCase());

  await page.getByTestId('wf-watch-next').click(slow);
  await expect(page.getByTestId('wf-watch-name')).not.toHaveText(first, { ignoreCase: true, ...slow });

  await page.getByTestId('wf-watch-hour').click(slow);
  await expect(page.getByTestId('wf-recap')).toContainText('Soldiers fallen');
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);

  await page.getByTestId('wf-watch-leave').click(slow);
  await expect(page.getByTestId('wf-watch')).toHaveCount(0, slow);
  expect(await call(page, h => h.watching())).toBeNull();
});
