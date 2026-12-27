/** play-warfare-weather.spec.ts — every sky drawn in the browser: it says what it changes, and stays inside the drawing budget. */
import { expect, type Page, test } from '@playwright/test';

type Sky = 'clear' | 'rain' | 'fog' | 'storm' | 'ash';
interface Hooks { setWeather(s: Sky): void; stageKit(k: 'bare'): void; nextBolt(): boolean; tracks(): object[] }
const call = <T, A>(page: Page, fn: (h: Hooks, a: A) => T, arg: A) => page.evaluate(`(${fn.toString()})(window.__warfare, ${JSON.stringify(arg)})`) as Promise<T>;
// Small, so software WebGL (CI, sandboxes) keeps the war near real time.
test.use({ viewport: { width: 640, height: 400 } });

test('rain, fog, storm and ash each say what they change, and draw without errors', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (/shader|THREE\./i.test(m.text()) && m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('preferred-language', 'en');
    localStorage.setItem('xw.guide', '7');
  });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'setWeather' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
  await call(page, h => h.stageKit('bare'), null);
  for (const [sky, says] of [['rain', 'it hides your steps'], ['fog', 'nobody sees past 16 m'], ['storm', 'lightning shows everyone'], ['ash', 'footprints show']] as const) {
    await call(page, (h, s) => h.setWeather(s), sky);
    await expect(page.locator('.wf-hud, .wf-h-kill, body').first()).toContainText(says, { timeout: 30_000 });
    if (sky === 'storm') expect(await call(page, h => h.nextBolt(), null)).toBe(true);
  }
  await page.keyboard.down('KeyD');
  await expect.poll(() => call(page, h => h.tracks().length, null), { timeout: 30_000 }).toBeGreaterThan(3);
  await page.keyboard.up('KeyD');
  const gl = await page.evaluate(() => (window as unknown as { __warfareGl(): { calls: number } }).__warfareGl());
  expect(gl.calls).toBeLessThan(400);
  expect(errors).toEqual([]);
});
