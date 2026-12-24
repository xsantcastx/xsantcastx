/**
 * play-warfare-battle.spec.ts — the zone battle from the question to the next battle: choosing a side, taking a zone,
 * building on it and ordering monsters with one press each, the result, with nothing cut off, covered or too small.
 */
import { devices, expect, type Page, test } from '@playwright/test';

interface Hooks {
  battle(): { side: string; round: number; phase: string; power: number; order: { do: string }; brood: number; buildings: { owner: string; kind: string }[] };
  battleJump(to: 'fight' | 'win' | 'lose'): void;
  battlePower(n: number): void;
  battleGo(zone: string, k?: number, mine?: boolean): void;
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const settle = (page: Page) => page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
/** Buttons too small, off the screen, cut off, or with something else on top of their middle. */
const trouble = (page: Page, inside: string) => page.evaluate(sel => {
  const bad: string[] = [], root = document.querySelector(sel)!;
  if (root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1) bad.push('scrolls');
  for (const e of [...(root.matches('button') ? [root] : []), ...root.querySelectorAll('button, h1, h2, td, a')]) {
    const r = e.getBoundingClientRect(), name = `${e.tagName} ${e.textContent!.trim().slice(0, 24)}`;
    if (!r.width && !r.height) continue;
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push(`off screen: ${name}`);
    if (!e.matches('button, a')) continue;
    if (r.height < 44 || r.width < 44) bad.push(`small: ${name}`);
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!e.contains(top)) bad.push(`covered: ${name} by ${top?.tagName}.${top?.className}`);
  }
  return bad;
}, inside);
const HUD = 'app-warfare-battle';

/** Pick a side, take the middle, build there, and lose or win; every screen looked at. */
async function wholeBattle(page: Page, side: 'humans' | 'hive' | 'robots'): Promise<void> {
  await settle(page);
  await page.goto('/play/warfare?mode=battle');
  await page.waitForFunction(() => 'battle' in ((window as unknown as { __warfare?: object }).__warfare ?? {}));
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
  const mine = page.getByTestId(`wf-side-${side}`);
  await expect(mine).toBeVisible();
  expect(await trouble(page, HUD)).toEqual([]);
  await mine.dispatchEvent('click');
  await expect.poll(() => call(page, h => h.battle().side), { timeout: 20_000 }).toBe(side);
  await call(page, h => h.battleJump('fight'));
  await expect(mine).toHaveCount(0, { timeout: 20_000 });
  await call(page, h => { h.battlePower(400); h.battleGo('middle', 1); });
  const card = page.getByTestId(`wf-card-${{ humans: 'turret', hive: 'nest', robots: 'assembler' }[side]}`);
  await expect(card).toBeVisible({ timeout: 20_000 });
  expect(await trouble(page, HUD)).toEqual([]);
  await card.dispatchEvent('click');
  await expect.poll(() => call(page, h => h.battle().buildings.filter(b => b.owner === 'me').length), { timeout: 20_000 }).toBe(1);
  if (side !== 'humans') {
    await call(page, h => h.battlePower(0)); // on a phone a robot's orders wait while there is something to build
    await expect(page.getByTestId('wf-order-guard')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('wf-order-guard').dispatchEvent('click');
    await expect.poll(() => call(page, h => h.battle().order.do), { timeout: 20_000 }).toBe('guard');
    expect(await trouble(page, HUD)).toEqual([]);
  }
  await call(page, h => h.battleJump('win'));
  const result = page.getByTestId('wf-result');
  await expect(result).toBeVisible({ timeout: 20_000 });
  expect(await trouble(page, HUD)).toEqual([]);
  // Nothing of it is written over the soldier of the war.
  expect(await page.evaluate(() => localStorage.getItem('xw.profile'))).toBeNull();
}

test('a battle as a human on a small screen, and the next one', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 640, height: 400 });
  await wholeBattle(page, 'humans');
  await page.getByTestId('wf-again').click();
  await expect.poll(() => call(page, h => h.battle().round), { timeout: 20_000 }).toBe(2);
  expect(await call(page, h => [h.battle().phase, h.battle().side])).toEqual(['ready', 'humans']);
});

for (const [name, viewport, side] of [['upright', { width: 360, height: 600 }, 'hive'], ['on its side', { width: 750, height: 342 }, 'humans'], ['upright, a robot', { width: 360, height: 600 }, 'robots'], ['on its side, a robot', { width: 750, height: 342 }, 'robots']] as const) {
  test.describe(`phone ${name}`, () => {
    const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
    test.use({ ...phone, viewport });
    test(`the question and a battle for the ${side} fit`, async ({ page }) => {
      test.setTimeout(180_000);
      await settle(page);
      await page.goto('/play/warfare?mode=pick');
      await expect(page.getByTestId('wf-mode-battle')).toBeVisible();
      expect(await trouble(page, 'app-warfare-mode-picker')).toEqual([]);
      await wholeBattle(page, side);
    });
  });
}
