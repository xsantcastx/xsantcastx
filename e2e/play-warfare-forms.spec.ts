/**
 * play-warfare-forms.spec.ts: creatures. One tap takes the Werewolf build, a level gives the skill, X (or the round button on a
 * phone) turns you into it, it claws the dead and leaps, and X turns you back; and both pages of builds fit every screen.
 */
import { devices, expect, type Page, test } from '@playwright/test';

interface Hooks {
  grow(points: number): void;
  skills(): { build: string | null; got: string[] };
  openSkills(): void;
  stageZombie(): void;
  state(): { zombieKills: number; ammo: number };
  beast(): { form: string | null; on: { id: string; hits: number; moves: number } | null; charge: number | null; hint: string | null };
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const enter = async (page: Page) => {
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'beast' in ((window as unknown as { __warfare?: object }).__warfare ?? {}));
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
};
/** What is wrong with the page of builds that is up: off the screen, over one another, cut off, too small, or it scrolls. */
const pageTrouble = (page: Page) => page.evaluate(() => {
  const bad: string[] = [], box = (e: Element) => e.getBoundingClientRect();
  const all = [...document.querySelectorAll('.wf-t-build, .wf-t-tabs button, [data-testid="wf-builds-own"], [data-testid="wf-skills-close"]')].filter(e => box(e).width);
  if (all.length !== 10) bad.push(`${all.length} buttons`);
  for (const e of all) {
    const a = box(e), name = e.getAttribute('data-testid');
    if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) bad.push(`${name} off screen`);
    if (a.height < 44 || a.width < 44) bad.push(`${name} small`);
    if (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1) bad.push(`${name} cut`);
    if ([e, ...e.querySelectorAll('b, span')].some(q => parseFloat(getComputedStyle(q).fontSize) < 12)) bad.push(`${name} small text`);
    for (const o of all) { const b = box(o); if (o !== e && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`${name} over ${o.getAttribute('data-testid')}`); }
  }
  for (const e of [document.documentElement, ...document.querySelectorAll('.wf-tree, .wf-tree *')]) if (e.scrollHeight > e.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) bad.push(`scrolls: ${e.className}`);
  return bad;
});
/** The creature's button: big enough for a thumb, over nothing else, and off the middle of the view. */
const buttonTrouble = (page: Page) => page.evaluate(() => {
  const bad: string[] = [], box = (e: Element) => e.getBoundingClientRect(), a = box(document.querySelector('[data-testid="wf-morph"]')!);
  if (a.width < 44 || a.height < 44) bad.push('small');
  if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) bad.push('off screen');
  if (a.left < innerWidth * 0.75 && a.right > innerWidth * 0.25 && a.top < innerHeight * 0.75 && a.bottom > innerHeight * 0.25) bad.push('in the middle');
  // The thumb sticks are painted: 58 px round a point 90 px in from each bottom corner.
  for (const x of [90, innerWidth - 90]) if (matchMedia('(pointer: coarse)').matches && Math.hypot((a.left + a.right) / 2 - x, (a.top + a.bottom) / 2 - (innerHeight - 90)) < 58 + a.width / 2) bad.push('over a thumb stick');
  for (const o of document.querySelectorAll('.wf-btn, .wf-b-toggle, .wf-h-orb, .wf-h-notes > *, .wf-r-card')) {
    const b = box(o);
    if (b.width && getComputedStyle(o).visibility !== 'hidden' && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`over ${o.getAttribute('class')}`);
  }
  return bad;
});
const kills = (page: Page) => call(page, h => h.state().zombieKills);

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 720 } });
  test('one tap takes the Werewolf, X turns you into it, it kills one of the dead and X turns you back', async ({ page }) => {
    test.setTimeout(180_000);
    await enter(page);
    await expect(page.getByTestId('wf-morph')).toBeHidden(); // no creature, no button
    await call(page, h => h.openSkills());
    await expect(page.getByTestId('wf-build-wolf')).toBeVisible({ timeout: 30_000 });
    expect(await pageTrouble(page)).toEqual([]);
    await page.getByTestId('wf-builds-page1').click();
    await expect(page.getByTestId('wf-build-vampire')).toBeVisible();
    await expect(page.getByTestId('wf-build-wolf')).toBeHidden();
    expect(await pageTrouble(page)).toEqual([]);
    await page.getByTestId('wf-builds-page0').click();
    await page.getByTestId('wf-build-wolf').click();
    await expect.poll(() => call(page, h => h.skills().build)).toBe('wolf');
    await page.getByTestId('wf-skills-close').click();
    await call(page, h => { h.stageZombie(); h.grow(2); }); // Level 2: the point spends itself
    await expect.poll(() => call(page, h => h.skills().got)).toEqual(['wolf.form']);
    await expect(page.getByTestId('wf-morph')).toHaveAttribute('data-state', 'ready');
    await expect(page.locator('.wf-h-chip')).toContainText('Press X to turn into a Werewolf');
    expect(await buttonTrouble(page)).toEqual([]);
    await page.keyboard.press('KeyX', { delay: 60 });
    await expect.poll(() => call(page, h => h.beast().on?.id)).toBe('wolf');
    await expect(page.locator('.wf-h-chip')).toContainText('You are a Werewolf');
    await expect(page.locator('.wf-h-beast')).toBeVisible();
    // Hold the claws on one that comes for you; the gun fires nothing.
    const [had, ammo] = [await kills(page), await call(page, h => h.state().ammo)];
    await call(page, h => h.stageZombie());
    await page.mouse.move(760, 400);
    await page.mouse.down();
    await expect.poll(() => kills(page), { timeout: 20_000 }).toBeGreaterThan(had);
    await page.mouse.up();
    expect(await call(page, h => h.state().ammo)).toBe(ammo);
    await page.keyboard.press('KeyG', { delay: 60 });
    await expect.poll(() => call(page, h => h.beast().on?.moves)).toBe(1);
    await page.keyboard.press('KeyX', { delay: 60 });
    await expect.poll(() => call(page, h => h.beast().on)).toBeNull();
    await expect(page.getByTestId('wf-morph')).toHaveAttribute('data-state', 'charging');
    await expect(page.locator('.wf-h-beast')).toBeHidden();
  });
});

const { defaultBrowserType: _, ...phone } = devices['iPhone 13 landscape'];
for (const [name, viewport] of [['on its side', { width: 750, height: 342 }], ['small and on its side', { width: 667, height: 375 }], ['upright', { width: 390, height: 664 }], ['upright and short', { width: 360, height: 600 }]] as const) {
  test.describe(`phone ${name}`, () => {
    test.use({ ...phone, viewport, deviceScaleFactor: 1 });
    test('both pages of builds fit, and the round button turns you and turns you back', async ({ page }) => {
      test.setTimeout(180_000);
      await enter(page);
      await call(page, h => h.openSkills());
      await expect(page.getByTestId('wf-build-wolf')).toBeVisible();
      expect(await pageTrouble(page)).toEqual([]);
      await page.getByTestId('wf-builds-page1').tap();
      await expect(page.getByTestId('wf-build-vampire')).toBeVisible();
      expect(await pageTrouble(page)).toEqual([]);
      await page.getByTestId('wf-builds-page0').tap();
      await page.getByTestId('wf-build-wolf').tap();
      await page.getByTestId('wf-skills-close').tap();
      const morph = page.getByTestId('wf-morph');
      await expect(morph).toBeHidden();
      await call(page, h => { h.stageZombie(); h.grow(2); });
      await expect(morph).toBeVisible();
      expect(await buttonTrouble(page)).toEqual([]);
      await morph.tap();
      await expect.poll(() => call(page, h => h.beast().on?.id)).toBe('wolf');
      expect(await buttonTrouble(page)).toEqual([]);
      await expect(page.getByTestId('wf-hit')).toHaveCount(0); // one big move, one button
      await page.waitForTimeout(700);
      await page.getByTestId('wf-throw').tap();
      await expect.poll(() => call(page, h => h.beast().on?.moves)).toBe(1);
      await morph.tap();
      await expect.poll(() => call(page, h => h.beast().on)).toBeNull();
      await expect(page.getByTestId('wf-hit')).toBeVisible();
    });
  });
}
