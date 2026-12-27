/**
 * play-warfare-siege.spec.ts — the Long Night from Haven's south gate to the next night: asking to be the first zombie,
 * the result and playing again, with nothing cut off, covered or too small on a phone, and your soldier left alone.
 */
import { devices, expect, type Page, test } from '@playwright/test';
import { inHaven, OLD, oldPlayer, onlyPaid, saved, through } from './play-warfare-places';

interface Hooks {
  siege(): { phase: string; side: string; round: number; wave: number; humans: number; win?: string };
  siegeJump(to: 'dusk' | 'wave' | 'last' | 'dawn'): void;
  ash(n: number): void;
  hurt(n: number): void;
  forged(): { level: number; ash: number };
  secret(): { stage: number; lanterns: { lit: boolean }[] } | null;
  stageSecret(at: 'anvil' | 'lantern', i?: number, off?: number): void;
  feedAnvil(): void;
  layBoss(): void;
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const settle = (page: Page) => page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
const enter = async (page: Page) => {
  await settle(page);
  await page.goto('/play/warfare?mode=zombies');
  await page.waitForFunction(() => 'siege' in ((window as unknown as { __warfare?: object }).__warfare ?? {}));
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
};
/** Buttons too small, off the screen, cut off, or with something else on top of their middle. */
const trouble = (page: Page, inside: string) => page.evaluate(sel => {
  const bad: string[] = [], root = document.querySelector(sel)!;
  if (root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1) bad.push('scrolls');
  for (const e of [...(root.matches('button') ? [root] : []), ...root.querySelectorAll('button, h1, h2, td, a')]) {
    const r = e.getBoundingClientRect(), name = `${e.tagName} ${e.textContent!.trim().slice(0, 24)}`;
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push(`off screen: ${name}`);
    if (!e.matches('button, a')) continue;
    if (r.height < 44 || r.width < 44) bad.push(`small: ${name}`);
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!e.contains(top)) bad.push(`covered: ${name}`);
  }
  return bad;
}, inside);

/** The choice before dusk and the result, looked at. */
async function wholeNight(page: Page): Promise<void> {
  await enter(page);
  const eager = page.getByTestId('wf-eager');
  await expect(eager).toBeVisible();
  expect(await trouble(page, '[data-testid=wf-eager]')).toEqual([]);
  await eager.dispatchEvent('click');
  await expect(eager).toHaveAttribute('aria-pressed', 'true');
  await call(page, h => h.siegeJump('dusk'));
  await expect.poll(() => call(page, h => h.siege().side), { timeout: 20_000 }).toBe('dead');
  await expect(eager).toHaveCount(0);
  await call(page, h => h.siegeJump('last')); // nobody is left alive
  const result = page.getByTestId('wf-result');
  await expect(result).toBeVisible({ timeout: 20_000 });
  await expect(result).toHaveAttribute('data-win', 'dead');
  await expect(result.locator('.you')).toHaveCount(1);
  expect(await trouble(page, '[data-testid=wf-result]')).toEqual([]);
}

test('through the south gate the night opens, and it stays in the address', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 640, height: 400 });
  await settle(page);
  await oldPlayer(page);
  await page.goto('/play/warfare');
  await inHaven(page);
  await through(page, 'siege');
  const before = await saved(page);
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { __warfare?: Hooks }).__warfare?.siege()?.phase), { timeout: 60_000 }).toBe(true);
  // Nothing of it is written over your soldier.
  await call(page, h => h.siegeJump('dusk'));
  await expect.poll(() => call(page, h => h.siege().phase), { timeout: 20_000 }).toBe('night');
  onlyPaid(before, await saved(page));
});

test('a night on a small screen: first zombie, the result, and the next night', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 640, height: 400 });
  await oldPlayer(page);
  await wholeNight(page);
  const paid = await page.getByTestId('wf-pay').locator('b').evaluateAll(bs => bs.map(b => Number(b.textContent!.replace(/\D/g, ''))));
  expect(paid[0]).toBeGreaterThan(0);
  await page.getByTestId('wf-again').click();
  await expect.poll(() => call(page, h => h.siege().round), { timeout: 20_000 }).toBe(2);
  const now = await call(page, h => h.siege());
  expect([now.phase, now.side]).toEqual(['ready', 'humans']);
  // A night pays your soldier and touches nothing else of theirs.
  onlyPaid(OLD.profile, await saved(page));
  // What the page promised is on them; a daily challenge may have paid on top.
  expect((await saved(page)).scrap - OLD.profile.scrap).toBeGreaterThanOrEqual(paid[0]);
});

for (const [name, viewport] of [['upright', { width: 360, height: 600 }], ['on its side', { width: 750, height: 342 }]] as const) {
  test.describe(`phone ${name}`, () => {
    const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
    test.use({ ...phone, viewport });
    test('the night fits', async ({ page }) => {
      test.setTimeout(150_000);
      await wholeNight(page);
    });
  });
}

for (const [name, viewport] of [['a small screen', { width: 640, height: 400 }], ['a phone upright', { width: 360, height: 600 }]] as const) {
  test(`the Anvil and the Lamplighter on ${name}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize(viewport);
    await enter(page);
    await call(page, h => h.siegeJump('dusk'));
    // Health to stand still in the street among them: whoever dies is no longer paid at the end.
    await call(page, h => { h.hurt(-1e6); h.stageSecret('anvil'); h.ash(300); });
    const use = async (done: () => Promise<boolean>) => {
      await expect.poll(async () => { if (await done()) return true; await page.keyboard.press('KeyE', { delay: 250 }); return done(); }, { timeout: 30_000 }).toBe(true);
    };
    await use(async () => (await call(page, h => h.forged())).level === 1);
    expect((await call(page, h => h.forged())).ash).toBeLessThan(250);
    for (const i of [0, 1, 2]) {
      await page.evaluate(n => (window as unknown as { __warfare: Hooks }).__warfare.stageSecret('lantern', n, 1), i);
      await use(() => page.evaluate(n => (window as unknown as { __warfare: Hooks }).__warfare.secret()!.lanterns[n].lit, i));
    }
    expect((await call(page, h => h.secret()))!.stage).toBe(1);
    await call(page, h => { h.stageSecret('anvil', 0, 3); h.feedAnvil(); });
    await expect.poll(() => call(page, h => h.secret()!.stage), { timeout: 30_000 }).toBe(2);
    expect((await call(page, h => h.siege())).side).toBe('humans');
    await call(page, h => h.layBoss());
    expect((await call(page, h => h.secret()))!.stage).toBe(3);
    expect((await call(page, h => h.forged())).level).toBe(3);
  });
}
