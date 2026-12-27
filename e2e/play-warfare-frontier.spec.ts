/**
 * play-warfare-frontier.spec.ts — Your Base played the way a newcomer plays it: only by pressing the button that
 * glows, from choosing a side to the first won raid and its power card, and still there after a reload.
 */
import { expect, type Page, test } from '@playwright/test';

interface Hooks {
  world(): { wins: number; time: number; draft: string[] | null; bases: { id: string; salvage: number; mutations: Record<string, number> }[]; buildings: { owner: string }[]; units: { owner: string }[] };
  run(secs: number, auto?: boolean): void;
  draw(dt?: number): { calls: number; triangles: number };
  screen(x: number, y: number): { x: number; y: number };
}
const call = <T, A = undefined>(page: Page, fn: (h: Hooks, a: A) => T, a?: A) => page.evaluate(`(${fn.toString()})(window.__frontier, ${JSON.stringify(a ?? null)})`) as Promise<T>;
const slow = { timeout: 45_000 }; // the 3D land runs in software in CI
test.use({ viewport: { width: 640, height: 400 } });

test('a newcomer only presses what glows, wins a raid and keeps the base', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
  await page.goto('/play/warfare?mode=base');
  await page.getByTestId('fr-side-hive').click({ timeout: 90_000 });

  // The middle plot is free, and in the middle of the screen.
  await expect(async () => {
    const p = await call(page, h => h.screen(0, 0));
    await page.mouse.click(p.x, p.y);
    await expect(page.getByTestId('fr-build')).toBeVisible({ timeout: 3000 });
  }).toPass(slow);

  for (let i = 0; i < 60 && !(await call(page, h => h.world().draft)); i++) {
    await page.evaluate(() => (document.querySelector('.pulse') as HTMLElement | null)?.click());
    await call(page, h => h.run(2, false));
  }
  await expect(page.getByTestId('fr-draft')).toBeVisible(slow);
  expect(await call(page, h => h.world().time)).toBeLessThan(150); // a first win inside two and a half minutes
  const drawn = await call(page, h => h.draw());
  expect(drawn.calls).toBeLessThan(400);
  expect(drawn.triangles).toBeLessThan(1_500_000);

  await page.getByTestId('fr-pick-1').click(slow);
  await expect(page.getByTestId('fr-draft')).toHaveCount(0, slow);
  const mine = () => call(page, h => { const w = h.world(), me = w.bases.find(b => b.id === 'me'); return { wins: w.wins, powers: Object.keys(me?.mutations ?? {}), stands: w.buildings.filter(b => b.owner === 'me').length }; });
  const before = await mine();
  expect(before).toMatchObject({ wins: 1, powers: [expect.any(String)] });
  expect(before.stands).toBeGreaterThanOrEqual(3);

  await page.reload();
  await expect(page.getByTestId('fr-purse')).toBeVisible({ timeout: 90_000 });
  expect(await mine()).toEqual(before);
  await page.getByTestId('fr-my').click(slow);
  await expect(page.getByTestId('fr-army-name')).toContainText('Monsters', slow);
  expect(errors).toEqual([]);
});

test('home to Haven in the middle of everything, and back: the base is as it was, and the war\'s keys work here', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
  await page.goto('/play/warfare?mode=base');
  await page.getByTestId('fr-side-hive').click({ timeout: 90_000 });
  await page.evaluate(() => { const g = (window as unknown as { __frontier: { hold(on: boolean): void; land(id: number): void } }).__frontier; g.hold(true); g.land(0); });
  await page.keyboard.press('KeyE');
  await expect(page.locator('.p-build')).toBeVisible(slow);
  await page.keyboard.press('KeyE');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('fr-build')).toBeVisible(slow);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fr-my-plate')).toBeVisible(slow);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fr-my-plate')).toHaveCount(0, slow);
  // A power is on the table when you walk off.
  await call(page, x => { const w = x.world(); w.wins = 1; w.draft = ['boom', 'undead', 'vampire']; });
  const state = () => call(page, x => { const w = x.world(); return { draft: w.draft, wins: w.wins, stands: w.buildings.filter(b => b.owner === 'me').length }; });
  const before = await state();
  expect(before.stands).toBe(2);
  await expect(page.getByTestId('fr-exit')).toHaveText('Back to Haven');
  await page.getByTestId('fr-exit').click(slow);
  await page.waitForFunction(() => !!(window as unknown as Record<string, unknown>)['__warfare'] && !location.search, null, { timeout: 90_000 });
  expect(await page.evaluate(() => '__frontier' in window)).toBe(false);
  await expect(page.getByTestId('wf-loading')).toHaveCount(0, { timeout: 90_000 }); // one trip at a time
  await page.evaluate(() => (window as unknown as { __warfare: { travel(to: string): void } }).__warfare.travel('base'));
  await expect(page.getByTestId('fr-draft')).toBeVisible({ timeout: 90_000 });
  expect(await state()).toEqual(before);
  expect(errors).toEqual([]);
});

for (const [w, h] of [[320, 568], [390, 844], [667, 375], [844, 390], [1280, 720]] as const) test(`every button is on the screen at ${w} by ${h}`, async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: w, height: h });
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'es'); localStorage.setItem('xsantcastx_consent', 'denied'); });
  await page.goto('/play/warfare?mode=base');
  await page.getByTestId('fr-side-human').waitFor({ timeout: 90_000 });
  await page.evaluate(() => (window as unknown as { __frontier: { hold(on: boolean): void } }).__frontier.hold(true));
  const press = (id: string) => page.evaluate(t => (document.querySelector(`[data-testid=${t}]`) as HTMLElement).click(), id);
  const fits = async (what: string) => {
    const bad = await page.evaluate(([W, H]) => [...document.querySelectorAll('app-frontier button:not(.fr-sr), app-frontier a, app-frontier h2')].map(e => ({ t: (e as HTMLElement).innerText, r: e.getBoundingClientRect(), b: e.matches('button, a') }))
      .filter(({ r, b }) => r.left < 0 || r.top < 0 || r.right > W + 0.5 || r.bottom > H + 0.5 || (b && (r.width < 43.5 || r.height < 43.5))).map(x => x.t), [w, h]);
    expect(bad, what).toEqual([]);
  };
  await fits('sides');
  await press('fr-side-human');
  await page.evaluate(() => (window as unknown as { __frontier: { land(id: number): void } }).__frontier.land(0));
  for (const p of ['build', 'army', 'attack']) {
    await press(`fr-${p}`);
    await expect(page.getByTestId('fr-back')).toBeVisible(slow);
    await fits(p);
    if (p === 'attack') {
      // The skulls once ran past the edge of the last neighbour's card.
      expect(await page.evaluate(() => [...document.querySelectorAll('.fr-card')].flatMap(c => [...c.children].filter(e => { const r = e.getBoundingClientRect(), k = c.getBoundingClientRect(); return r.width > 0 && (r.left < k.left - 0.5 || r.right > k.right + 0.5 || r.bottom > k.bottom + 0.5); }).map(e => e.textContent))), 'cards hold their words').toEqual([]);
      // With nobody to send, a neighbour says no and the way to an army is pointed at.
      await expect(page.getByTestId('fr-back')).toHaveClass(/pulse/, slow);
      await press('fr-foe-b1');
      await expect(page.getByTestId('fr-notice')).toHaveText('Primero crea un ejército', slow);
      await expect(page.getByTestId('fr-retreat')).toHaveCount(0);
      continue;
    }
    await press('fr-back');
    await expect(page.getByTestId('fr-build')).toBeVisible(slow);
  }
  await call(page, x => { x.world().draft = ['boom', 'undead', 'vampire']; x.draw(); });
  await expect(page.getByTestId('fr-draft')).toBeVisible(slow);
  await fits('power cards');
  await press('fr-pick-0');
  await call(page, x => { Object.assign(x.world().bases.find(b => b.id === 'me')!.mutations, Object.fromEntries(['boom', 'twins', 'giant', 'fire', 'ice', 'zap', 'vampire', 'undead', 'fast', 'spikes', 'split', 'gold'].map(m => [m, 3]))); x.run(0.1); });
  await press('fr-my');
  await expect(page.getByTestId('fr-my-plate')).toBeVisible(slow);
  await fits('my army');
});
