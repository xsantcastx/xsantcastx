/**
 * play-warfare-feel.spec.ts — the game answers what you do: a hit shows its number, a kill is said out loud, and on a
 * phone the plate on the loot is the button that takes it.
 */
import { devices, expect, type Page, test } from '@playwright/test';

interface Hooks {
  feedback(): { numbers: { n: number; tone: string }[]; banner: string | null };
  prompts(): { x0: number; y0: number; x1: number; y1: number }[];
  piles(): unknown[];
  stageBounty(armour?: number): string | null;
  stageZombie(): void;
  giveKit(): void;
  shootAt(id: string): boolean;
  soldierPos(id: string): { x: number; y: number; alive: boolean } | null;
  screenOf(x: number, y: number): { x: number; y: number };
}
const call = <T, A>(page: Page, fn: (h: Hooks, a: A) => T, arg?: A) =>
  page.evaluate(`(${fn.toString()})(window.__warfare, ${JSON.stringify(arg)})`) as Promise<T>;
const enter = async (page: Page) => {
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'feedback' in ((window as unknown as { __warfare?: object }).__warfare ?? {}));
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
};

test.describe('desktop', () => {
  test.use({ viewport: { width: 640, height: 400 } }); // software WebGL is slow at full size
  test('a hit shows its number and a kill says the name', async ({ page }) => {
    test.setTimeout(120_000);
    await enter(page);
    const id = await call(page, h => h.stageBounty());
    expect(await call(page, (h, who) => h.shootAt(who!), id)).toBe(true);
    await expect.poll(() => call(page, h => h.feedback().banner), { timeout: 20_000, intervals: [50] }).toMatch(/^You killed \w+/);
    expect((await call(page, h => h.feedback())).numbers.some(n => n.tone === 'kill' && n.n > 0)).toBe(true);
  });

  test('a shot at the chest hits the body, not the ground behind it', async ({ page }) => {
    test.setTimeout(120_000);
    await enter(page);
    const id = await call(page, h => h.stageBounty(60));
    // The camera leans toward the crosshair, so follow the body until it settles.
    for (let i = 0; i < 4; i++) {
      const p = await call(page, (h, who) => { const s = h.soldierPos(who!)!; return h.screenOf(s.x, s.y); }, id);
      await page.mouse.move(p.x, p.y - 24);
      await page.waitForTimeout(500);
    }
    await page.mouse.down();
    await expect.poll(() => call(page, (h, who) => h.soldierPos(who!)!.alive, id), { timeout: 30_000 }).toBe(false);
    await page.mouse.up();
  });
});

test.describe('phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13 landscape'];
  test.use({ ...phone, deviceScaleFactor: 1 });
  test('tapping the plate on the loot takes it', async ({ page }) => {
    test.setTimeout(120_000);
    await enter(page);
    await call(page, h => { h.stageZombie(); h.giveKit(); });
    const before = await call(page, h => h.piles().length);
    expect(before).toBeGreaterThan(0);
    await expect.poll(() => call(page, h => h.prompts().length), { timeout: 20_000 }).toBeGreaterThan(0);
    const [p] = await call(page, h => h.prompts());
    expect(p.y1 - p.y0).toBeGreaterThanOrEqual(44);
    await page.touchscreen.tap((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2);
    await expect.poll(() => call(page, h => h.piles().length), { timeout: 20_000 }).toBeLessThan(before);
  });
});
