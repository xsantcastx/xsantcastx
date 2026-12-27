/**
 * play-warfare-season.spec.ts — Season 1, alone: the glow at the Power Plant costs health, the Foreman is up and vents, and
 * the Season page shows your rank, the board and a champion who stays.
 */
import { expect, type Page, test } from '@playwright/test';

interface Hooks {
  stageMelt(r: number, dx: number | null, hp?: number): void;
  stageSeason(pts: number, past?: boolean): void;
  foreman(): { up: boolean; hp: number; vent: object | null };
  state?: unknown;
}
const call = <T, A = undefined>(page: Page, fn: (h: Hooks, a: A) => T, a?: A) =>
  page.evaluate(`(${fn.toString()})(window.__warfare, ${JSON.stringify(a ?? null)})`) as Promise<T>;
test.use({ viewport: { width: 640, height: 400 } });
const slow = { timeout: 30_000 }; // the 3D front runs in software in CI

test('the meltdown, the Foreman and the Season page', async ({ page }) => {
  test.setTimeout(180_000);
  // The season is the calendar's: hold the page in Season 1 whatever day the tests run.
  await page.clock.setSystemTime(new Date('2026-12-23T18:00:00Z'));
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'stageMelt' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));

  await call(page, h => h.stageMelt(1, 2.5));
  expect((await call(page, h => h.foreman())).up).toBe(true);
  await expect.poll(async () => !!(await call(page, h => h.foreman())).vent, { timeout: 60_000, intervals: [100] }).toBe(true);

  await call(page, h => h.stageMelt(8, null));
  await call(page, h => h.stageSeason(1640));
  await page.keyboard.press('Escape');
  await page.getByTestId('wf-tab-war').click(slow);
  await page.getByTestId('wf-war-season').click(slow);
  await expect(page.getByTestId('wf-season')).toContainText('Raider');
  await expect(page.getByTestId('wf-season-pts')).toContainText('1,640 of 3,000');
  await expect(page.getByTestId('wf-season')).toContainText('Marisol');
  await expect(page.getByTestId('wf-season')).toContainText('The Foreman');

  await call(page, h => h.stageSeason(300, true));
  await expect(page.getByTestId('wf-season')).toContainText('Champions', slow);
  await expect(page.getByTestId('wf-season-pts')).toContainText('300 of 1,000');
});
