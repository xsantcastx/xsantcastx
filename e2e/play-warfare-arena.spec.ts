/**
 * play-warfare-arena.spec.ts — the Haven Arena, alone: talk to Lucky, bet and be paid, then fight with the house's gun and
 * get your own things back.
 */
import { expect, type Page, test } from '@playwright/test';

interface Hooks {
  arena(): { phase: string; inside: boolean; pit: unknown; at: { x: number; y: number }; sides: { wins: number; stake: number }[]; scrap: number };
  arenaSkip(): void;
  arenaDrop(side: 0 | 1): void;
  purse(n: number): void;
  teleport(x: number, y: number): void;
}
const call = <T, A = undefined>(page: Page, fn: (h: Hooks, a: A) => T, a?: A) =>
  page.evaluate(`(${fn.toString()})(window.__warfare, ${JSON.stringify(a ?? null)})`) as Promise<T>;
const LUCKY = { x: 1600 + 0.5 * 32, y: 1600 + 2.7 * 32 }; // a step from them, in Haven
test.use({ viewport: { width: 640, height: 400 } });
const slow = { timeout: 30_000 }; // the 3D front runs in software in CI
/** Put one side down, round after round, until the fight is over. */
const beat = (page: Page, side: 0 | 1) => expect.poll(async () => { await call(page, (h, s) => h.arenaDrop(s), side); return (await call(page, h => h.arena())).phase; }, { timeout: 90_000 }).toBe('result');

test('bet on a fighter and be paid, then fight with a lent gun and come back whole', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'arenaSkip' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
  await call(page, (h, a) => { h.purse(200); h.teleport(a.x, a.y); }, LUCKY);
  await expect.poll(async () => { if (!(await page.getByTestId('wf-arena').count())) await page.keyboard.press('KeyE'); return page.getByTestId('wf-arena').count(); }, slow).toBe(1);

  await expect(page.getByTestId('wf-arena')).toHaveAttribute('data-phase', 'bets', slow);
  await page.getByTestId('wf-arena-chip-50').click(slow);
  await page.getByTestId('wf-arena-bet-0').click(slow);
  await expect(page.getByTestId('wf-arena-scrap')).toHaveText('150', slow);
  await call(page, h => h.arenaSkip());
  await beat(page, 1);
  await expect.poll(async () => (await call(page, h => h.arena())).scrap, slow).toBeGreaterThanOrEqual(200); // a winner never gets back less

  await page.getByTestId('wf-arena-fight-1').click(slow);
  await call(page, h => h.arenaSkip());
  await expect.poll(async () => { const a = await call(page, h => h.arena()); if (a.phase === 'bets') await call(page, h => h.arenaSkip()); return a.phase === 'fight' && a.inside; }, slow).toBe(true);
  await expect(page.getByTestId('wf-arena-quit')).toBeVisible(slow);
  const before = (await call(page, h => h.arena())).scrap;
  await beat(page, 1);
  await call(page, h => h.arenaSkip());
  await expect.poll(async () => (await call(page, h => h.arena())).inside, slow).toBe(false);
  const after = await call(page, h => h.arena());
  expect(after.scrap).toBe(before + 25);
  expect(Math.hypot(after.at.x - LUCKY.x, after.at.y - LUCKY.y)).toBeLessThan(64);
});
