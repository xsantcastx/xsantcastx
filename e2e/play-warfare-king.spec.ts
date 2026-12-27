/** play-warfare-king.spec.ts — the Zombie King in the browser: called out, up, attacking on the ground first, and paid for. */
import { expect, type Page, test } from '@playwright/test';

interface King { act: string | null; up: boolean; hp: number; x: number; y: number; horde: number }
interface Hooks {
  stageKing(dx?: number, up?: boolean, hp?: number): void; king(): King | null; hurt(n: number): void; setClock(phase: number): void;
}
const call = <T, A>(page: Page, fn: (h: Hooks, a: A) => T, arg: A) => page.evaluate(`(${fn.toString()})(window.__warfare, ${JSON.stringify(arg)})`) as Promise<T>;
// Small, so software WebGL (CI, sandboxes) keeps the war near real time.
test.use({ viewport: { width: 640, height: 400 } });

test('the King is called out, rises, shows his attacks and pays his killer a Legendary', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  let model = false; // his own model is fetched only when he is called out
  page.on('response', r => { if (r.url().includes('zombie_king') && r.ok()) model = true; });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (/shader|THREE\./i.test(m.text()) && m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('preferred-language', 'en');
    localStorage.setItem('xw.guide', '7');
  });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'stageKing' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
  await call(page, h => { h.setClock(2100); h.stageKing(8, false); }, null);
  await expect(page.locator('.wf-h-chip')).toContainText('the Zombie King rises in', { timeout: 30_000 });

  await call(page, h => { h.stageKing(3); h.hurt(-5000); }, null);
  await expect(page.locator('body')).toContainText('The Zombie King walks', { timeout: 30_000 });
  expect((await call(page, h => h.king(), null))!.horde).toBeGreaterThan(3);
  await expect.poll(() => call(page, h => h.king()?.act ?? null, null), { timeout: 60_000, intervals: [50] }).not.toBeNull();
  await expect.poll(() => model, { timeout: 30_000 }).toBe(true);
  const gl = await page.evaluate(() => (window as unknown as { __warfareGl(): { calls: number; triangles: number } }).__warfareGl());
  expect(gl.calls).toBeLessThan(400);
  expect(gl.triangles).toBeLessThan(1_500_000);

  // One shot left in him, and he is alone: straight down the street. Levelling up takes made-up health back to 100, so it is topped up before each shot.
  await call(page, h => { h.stageKing(4, true, 1); h.hurt(-5000); }, null);
  await page.mouse.move(400, 260);
  await expect.poll(async () => {
    const at = await page.evaluate(() => {
      const w = window as unknown as { __warfare: { hurt(n: number): void; king(): { x: number; y: number } | null; screenOf(x: number, y: number): { x: number; y: number } } };
      const k = w.__warfare.king();
      w.__warfare.hurt(-5000);
      return k && w.__warfare.screenOf(k.x, k.y);
    });
    if (at) { await page.mouse.move(at.x, at.y - 12); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); }
    return at;
  }, { timeout: 60_000, intervals: [200] }).toBeNull();
  await expect(page.locator('body')).toContainText('You killed the Zombie King', { timeout: 30_000 });
  expect(errors).toEqual([]);
});
