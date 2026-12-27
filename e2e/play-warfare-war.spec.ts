/**
 * play-warfare-war.spec.ts — the war for the city, alone against bots: raise your banner over a territory, send yourself
 * to another from the Locker, read the wall in Haven, win a day and still have its skin after a reload.
 */
import { expect, type Page, test } from '@playwright/test';

interface War { points: { id: string; side: string; on: boolean }[]; income: number; caps: number; daysWon: number[]; fame: { place: number; killers: { id: string }[] } }
interface Hooks {
  war(): War;
  stagePoint(i: number, rival?: boolean, up?: number, holder?: 'me' | 'bot' | null): void;
  stageFame(kills: number, midnight?: boolean): void;
  teleport(x: number, y: number): void;
}
const call = <T, A = undefined>(page: Page, fn: (h: Hooks, a: A) => T, a?: A) =>
  page.evaluate(`(${fn.toString()})(window.__warfare, ${JSON.stringify(a ?? null)})`) as Promise<T>;
const ready = (page: Page) => page.waitForFunction(() => 'war' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
const WALL = { x: 1600 - 4.2 * 32, y: 1600 - 3 * 32 }; // a step from it, in Haven
test.use({ viewport: { width: 640, height: 400 } });
const slow = { timeout: 30_000 }; // the 3D front runs in software in CI

test('take a territory, follow the arrow to the next, and win a day', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await ready(page);

  await call(page, h => h.stagePoint(0, false, 0.6));
  await expect.poll(() => call(page, h => h.war().points[0].side), slow).toBe('mine');
  expect(await call(page, h => h.war())).toMatchObject({ caps: 1, income: 3 });

  await page.keyboard.press('Escape');
  await page.getByTestId('wf-tab-war').click(slow);
  await expect(page.getByTestId('wf-war-income')).toContainText('3 Scrap a minute');
  await expect(page.getByTestId('wf-point-docks')).toContainText('Yours');
  await page.getByTestId('wf-point-mall').click(slow); // the arrow is set and the Locker is out of the way
  await expect(page.getByTestId('wf-war')).toHaveCount(0);
  expect(await call(page, h => h.war().points.filter(p => p.on).map(p => p.id))).toEqual(['mall']);

  await call(page, (h, a) => { h.stageFame(20); h.teleport(a.x, a.y); }, WALL);
  await expect.poll(async () => { if (!(await page.getByTestId('wf-top').count())) await page.keyboard.press('KeyE'); return page.getByTestId('wf-top').count(); }, slow).toBe(1);
  await expect(page.getByTestId('wf-top').locator('li').first()).toHaveClass(/you/);
  await call(page, h => h.stageFame(20, true));
  await expect.poll(() => call(page, h => h.war().daysWon.length), slow).toBe(1);
  await page.getByTestId('wf-tab-war').click(slow);
  await page.locator('[data-testid^="wf-day-"]').click(slow);
  await expect(page.locator('[data-testid^="wf-day-"]')).toHaveClass(/on/);
  await page.getByTestId('wf-war-hall').click(slow);
  await expect(page.getByTestId('wf-hall')).toContainText('Widow');

  await page.reload();
  await ready(page);
  await expect.poll(() => call(page, h => h.war().daysWon.length), slow).toBe(1);
  expect(await call(page, h => h.war().fame.killers.some(k => k.id === 'me'))).toBe(true);
});
