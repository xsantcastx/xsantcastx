/**
 * play-warfare-phone.spec.ts: Warfare on a phone. The drawing budget holds in a street full of the dead,
 * the city arrives, and the buttons answer one thumb while the other is on the move stick.
 *
 * WebGL draws are counted but not carried out: this checks what the game asks for, not a software GPU.
 */
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

interface Hooks {
  state(): { active: number; risen: boolean };
  setClock(s: number): void;
  teleport(x: number, y: number): void;
  hurt(n: number): void;
  infect(): void;
  addZombie(kind: string, x: number, y: number): void;
  goPlace(id: string, off?: number): void;
}
type Win = Window & { __warfare: Hooks; __warfareGl(): { calls: number; triangles: number }; __warfareCity?: boolean; __warfareModels?: boolean };

test('on a phone: a light frame in a crowd, and buttons that work while you move', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem('preferred-language', 'en');
    const gl = WebGL2RenderingContext.prototype as unknown as Record<string, () => void>;
    for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) gl[f] = () => undefined;
  });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => { const w = window as unknown as Win; return w.__warfare && w.__warfareCity && w.__warfareModels; }, null, { timeout: 60_000 });
  const consent = page.getByRole('button', { name: /essential only/i });
  if (await consent.isVisible()) await consent.click();

  // A street fight by day: 24 of the dead round you.
  await page.evaluate(() => {
    const w = (window as unknown as Win).__warfare, x = 2240, y = 1600;
    w.setClock(600); w.teleport(x, y); w.hurt(-9000);
    for (let i = 0; i < 24; i++) w.addZombie(['walker', 'runner', 'bloater'][i % 3], x + Math.cos(i) * (120 + (i % 4) * 40), y + Math.sin(i) * (120 + (i % 4) * 40));
  });
  await page.waitForTimeout(1000);
  const frame = await page.evaluate(() => (window as unknown as Win).__warfareGl());
  expect(frame.triangles).toBeGreaterThan(50_000); // the fight is really being drawn
  expect(frame.triangles).toBeLessThan(1_500_000);
  expect(frame.calls).toBeLessThan(400);

  // Left thumb holds the move stick; the right one taps Swap.
  const cdp = await page.context().newCDPSession(page);
  const swap = (await page.getByRole('button', { name: /swap/i }).boundingBox())!;
  const thumb = { x: 90, y: 700, id: 0 }, tap = { x: swap.x + swap.width / 2, y: swap.y + swap.height / 2, id: 1 };
  const before = await page.evaluate(() => (window as unknown as Win).__warfare.state().active);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [thumb] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [thumb, tap] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [tap] });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__warfare.state().active)).not.toBe(before);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  // A zombie has no gun: only Use is left.
  await page.evaluate(() => (window as unknown as Win).__warfare.infect());
  await expect(page.getByRole('button', { name: /swap/i })).toBeHidden();
  await expect(page.getByTestId('wf-use')).toBeVisible();
});

test('on a phone: the zone battle map, almost four times the size, keeps to the same budget', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem('preferred-language', 'en');
    localStorage.setItem('xw.map', 'battle');
    const gl = WebGL2RenderingContext.prototype as unknown as Record<string, () => void>;
    for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) gl[f] = () => undefined;
  });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => { const w = window as unknown as Win; return w.__warfare && w.__warfareCity && w.__warfareModels; }, null, { timeout: 60_000 });
  // The overgrown zone by the hive draws the most, and the hive itself is the biggest thing on the map.
  for (const id of ['gate_hive', 'hive', 'humans']) {
    await page.evaluate(place => {
      const w = (window as unknown as Win).__warfare;
      w.setClock(600); w.goPlace(place, 3);
      const me = w.state() as unknown as { x: number; y: number };
      for (let i = 0; i < 24; i++) w.addZombie(['walker', 'runner', 'bloater'][i % 3], me.x + Math.cos(i) * (120 + (i % 4) * 40), me.y + Math.sin(i) * (120 + (i % 4) * 40));
    }, id);
    await page.waitForTimeout(1000);
    const frame = await page.evaluate(() => (window as unknown as Win).__warfareGl());
    console.log(id, frame.calls, frame.triangles);
    expect(frame.triangles, id).toBeGreaterThan(50_000);
    expect(frame.triangles, id).toBeLessThan(1_500_000);
    expect(frame.calls, id).toBeLessThan(400);
  }
});
