/**
 * play-warfare-fun.spec.ts — growing: a new level says you have a skill point, the skill tree opens from it (or with K),
 * fits the screen whole and takes a skill with a click or two taps; and a horde says it is coming.
 */
import { devices, expect, type Page, test } from '@playwright/test';

interface Hooks {
  grow(points: number): void;
  skills(): { level: number; left: number; got: string[] };
  stageHorde(): void;
  hordes(): { left: number; n: number }[];
  stageZombie(): void;
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const enter = async (page: Page) => {
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'hordes' in ((window as unknown as { __warfare?: object }).__warfare ?? {}));
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
};
/** Anything of the HUD lying over the word that you have a point, or that word too small for a thumb. */
const trouble = (page: Page) => page.evaluate(() => {
  const box = (e: Element) => e.getBoundingClientRect(), bad: string[] = [];
  const chip = document.querySelector('.wf-r-chip')!, a = box(chip);
  const others = [...document.querySelectorAll('.wf-btn, .wf-h-orb, .wf-h-notes > *')].filter(e => e !== chip && box(e).width && getComputedStyle(e).visibility !== 'hidden');
  if (matchMedia('(pointer: coarse)').matches && (a.height < 44 || a.width < 44)) bad.push('small');
  if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) bad.push('off screen');
  if (chip.scrollWidth > chip.clientWidth + 1) bad.push('text cut');
  // Your own soldier stands in the middle, head to feet.
  if (a.left < innerWidth / 2 + 14 && a.right > innerWidth / 2 - 14 && a.top < innerHeight / 2 + 4 && a.bottom > innerHeight / 2 - 58) bad.push('over the soldier');
  for (const o of others) { const b = box(o); if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`over ${o.getAttribute('class')}`); }
  return bad;
});
/** What is wrong with the open tree: a skill off the screen or under a button, or anything that scrolls. */
const treeTrouble = (page: Page) => page.evaluate(() => {
  const bad: string[] = [], tree = document.querySelector('[data-testid="wf-skills"]')!;
  const box = (e: Element) => e.getBoundingClientRect();
  const buttons = [...tree.querySelectorAll('button')].filter(b => box(b).width);
  const skills = [...tree.querySelectorAll('[data-testid^="wf-skill-"]')].filter(e => /^wf-skill-[a-z-]+\./.test(e.getAttribute('data-testid')!));
  if (skills.length !== 120) bad.push(`${skills.length} skills`);
  for (const s of skills) {
    const a = box(s), x = a.left + a.width / 2, y = a.top + a.height / 2;
    if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) bad.push(`${s.getAttribute('data-testid')} off screen`);
    for (const b of buttons) { const o = box(b); if (x > o.left && x < o.right && y > o.top && y < o.bottom) bad.push(`${s.getAttribute('data-testid')} under ${b.textContent}`); }
  }
  for (const e of [tree, ...tree.querySelectorAll('*')]) if (/(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1) bad.push(`scrolls: ${e.className}`);
  for (const b of buttons) if (matchMedia('(pointer: coarse)').matches && box(b).height < 44) bad.push(`small: ${b.textContent}`);
  return bad;
});
const got = (page: Page) => call(page, h => h.skills().got);

test.describe('desktop', () => {
  test.use({ viewport: { width: 1000, height: 520 } });
  test('a new level gives a point; K opens the tree, a click takes a skill, and a horde is announced', async ({ page }) => {
    test.setTimeout(150_000);
    await enter(page);
    const chip = page.getByTestId('wf-skill-chip'), tree = page.getByTestId('wf-skills');
    await expect(chip).toHaveCount(0);
    await call(page, h => { h.stageHorde(); h.grow(11); });
    await expect(chip).toContainText('2 skill points');
    await expect.poll(() => call(page, h => h.hordes().length), { timeout: 20_000 }).toBe(1);
    await expect(page.locator('.wf-h-kill')).toContainText('horde');
    await call(page, h => h.stageZombie()); // away from them
    expect(await trouble(page)).toEqual([]);
    await page.keyboard.press('KeyK', { delay: 60 });
    await expect(tree).toBeVisible();
    await expect(page.getByTestId('wf-skill-reaper.r1')).toBeVisible();
    expect(await treeTrouble(page)).toEqual([]);
    await page.getByTestId('wf-skill-reaper.r1').click();
    await expect.poll(() => got(page)).toEqual(['reaper.r1']);
    await page.getByTestId('wf-skills-pick').click();
    await expect.poll(async () => (await got(page)).length).toBe(2);
    await page.keyboard.press('KeyK', { delay: 60 });
    await expect(tree).toBeHidden();
    await expect(chip).toHaveCount(0);
  });
});

const { defaultBrowserType: _, ...phone } = devices['iPhone 13 landscape'];
for (const [name, viewport] of [['on its side', { width: 750, height: 342 }], ['small and on its side', { width: 667, height: 375 }], ['upright', { width: 390, height: 664 }], ['upright and short', { width: 360, height: 600 }]] as const) {
  test.describe(`phone ${name}`, () => {
    test.use({ ...phone, viewport, deviceScaleFactor: 1 });
    test('the point is clear of every button; a tap opens the tree, which fits, and two more take a skill', async ({ page }) => {
      test.setTimeout(150_000);
      await enter(page);
      await call(page, h => { h.stageZombie(); h.grow(4); });
      const chip = page.getByTestId('wf-skill-chip'), tree = page.getByTestId('wf-skills');
      await expect(chip).toBeVisible();
      await page.waitForTimeout(600);
      expect(await trouble(page)).toEqual([]);
      const tap = async (id: string) => { const b = (await page.getByTestId(id).boundingBox())!; await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
      await tap('wf-skill-chip');
      await expect(page.getByTestId('wf-skill-iron.r1')).toBeVisible();
      await page.waitForTimeout(400);
      expect(await treeTrouble(page)).toEqual([]);
      await tap('wf-skill-iron.r1');
      await expect(page.getByTestId('wf-skill-do')).toBeVisible();
      await page.waitForTimeout(500);
      await tap('wf-skill-do');
      await expect.poll(() => got(page)).toEqual(['iron.r1']);
      await tap('wf-skills-close');
      await expect(tree).toBeHidden();
      await expect(chip).toHaveCount(0);
    });
  });
}
