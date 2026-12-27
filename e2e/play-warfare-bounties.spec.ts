/**
 * play-warfare-bounties.spec.ts — a whole bounty, alone against bots: pick a face at the Judge's board, kill them, take
 * the head, be paid for it once, and spend the pay on a price on somebody else that is still up after a reload.
 */
import { expect, type Page, test } from '@playwright/test';

interface Bounties {
  wanted: { id: string; pay: number; body: { x: number; y: number } | null; why: { from: string; by?: string }[] }[];
  heads: { name: string; pay: number }[]; hunting: string | null; paid: { heads: number; scrap: number };
}
interface Hooks {
  state(): { x: number; y: number; scrap: number };
  bounties(): Bounties;
  stageBounty(): string | null;
  shootAt(id: string): boolean;
  hunt(id: string): void;
  give(id: string, n?: number): number;
  teleport(x: number, y: number): void;
}
const call = <T, A = undefined>(page: Page, fn: (h: Hooks, a: A) => T, a?: A) =>
  page.evaluate(`(${fn.toString()})(window.__warfare, ${JSON.stringify(a ?? null)})`) as Promise<T>;
const ready = (page: Page) => page.waitForFunction(() => 'bounties' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
const JUDGE = { x: 1600 + 3.2 * 32, y: 1600 - 2.6 * 32 }; // a step from him, in Haven
test.use({ viewport: { width: 640, height: 400 } });
const slow = { timeout: 30_000 }; // the 3D front runs in software in CI

test('hunt a wanted soldier, bring the head to the Judge, and put a price on another', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
  await page.goto('/play/warfare');
  await ready(page);
  await expect.poll(() => call(page, h => h.bounties().wanted.length), slow).toBeGreaterThan(0);

  const id = await call(page, h => { const p = h.stageBounty(); if (p) h.hunt(p); return p; }) as string;
  const pay = await call(page, (h, a) => h.bounties().wanted.find(w => w.id === a)!.pay, id);
  expect(await call(page, h => h.bounties().hunting)).toBe(id);
  expect(await call(page, (h, a) => h.shootAt(a), id)).toBe(true);
  await call(page, (h, a) => { const b = h.bounties().wanted.find(w => w.id === a)!.body!; h.teleport(b.x - 20, b.y); }, id);
  await page.keyboard.down('KeyE');
  await expect.poll(() => call(page, h => h.bounties().heads.length), slow).toBe(1);
  await page.keyboard.up('KeyE');

  await call(page, (h, a) => { h.give('scrap', 200); h.teleport(a.x, a.y); }, JUDGE);
  await expect.poll(() => call(page, h => h.state().scrap), slow).toBeGreaterThanOrEqual(200); // banked by walking in
  const before = await call(page, h => h.state().scrap);
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('wf-bounties')).toBeVisible(slow);
  await page.getByTestId('wf-turnin').click(slow);
  await expect(page.getByTestId('wf-turnin')).toHaveCount(0);
  await expect(page.getByTestId('wf-bounty-scrap')).toHaveText((before + pay).toLocaleString('en-US'));
  expect(await call(page, h => h.bounties().paid)).toEqual({ heads: 1, scrap: pay });

  await page.getByTestId('wf-post-open').click(slow);
  await page.getByTestId('wf-post').click(slow);
  await expect(page.getByTestId('wf-judge-says')).toContainText('on the head');
  await page.reload();
  await ready(page);
  await expect.poll(() => call(page, h => h.bounties().paid.heads), slow).toBe(1);
  expect(await call(page, h => h.state().scrap)).toBeLessThan(before + pay);
  // Your own poster pays you nothing, but it is up for the bots.
  expect(await call(page, h => h.bounties().wanted.some(w => w.why.some(l => l.from === 'soldier')))).toBe(true);
});
