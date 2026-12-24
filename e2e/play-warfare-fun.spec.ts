/**
 * play-warfare-fun.spec.ts — growing: a new level offers three cards you can take with a key, a click or a thumb without
 * anything in the way; the skill tree and both pages of ready-made builds fit the screen whole; and a horde says it is coming.
 */
import { devices, expect, type Locator, type Page, test } from '@playwright/test';

interface Hooks {
  grow(points: number): void;
  skills(): { level: number; build: string | null; left: number; got: string[] };
  openSkills(): void;
  reborn(got: string[]): void;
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
/** Anything of the HUD lying over a card, or a card too small for a thumb. */
const trouble = (page: Page) => page.evaluate(() => {
  const box = (e: Element) => e.getBoundingClientRect(), bad: string[] = [];
  const others = [...document.querySelectorAll('.wf-btn, .wf-h-orb, .wf-h-notes > *')].filter(e => box(e).width && getComputedStyle(e).visibility !== 'hidden');
  for (const card of document.querySelectorAll('.wf-r-card')) {
    const a = box(card);
    if (a.height < 44 || a.width < 44) bad.push('small');
    if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) bad.push('off screen');
    if (card.scrollWidth > card.clientWidth + 1 || card.scrollHeight > card.clientHeight + 1) bad.push('text cut');
    // Your own soldier stands in the middle, head to feet.
    if (a.left < innerWidth / 2 + 14 && a.right > innerWidth / 2 - 14 && a.top < innerHeight / 2 + 4 && a.bottom > innerHeight / 2 - 58) bad.push('over the soldier');
    for (const o of others) { const b = box(o); if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`over ${o.getAttribute('class')}`); }
  }
  return bad;
});
/** Something of the street over a button of the open tree, or a button without the game's own look. */
const covered = (page: Page) => page.evaluate(() => {
  const bad: string[] = [], tree = document.querySelector('[data-testid="wf-skills"]')!;
  for (const b of tree.querySelectorAll('button')) {
    const a = b.getBoundingClientRect(), name = b.getAttribute('data-testid') ?? b.textContent;
    if (!a.width) continue;
    for (const [x, y] of [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]]) {
      const top = document.elementFromPoint(a.left + a.width * x, a.top + a.height * y);
      if (!top || !tree.contains(top)) bad.push(`${name} under ${top?.getAttribute('class')}`);
    }
    if (b.classList.contains('wf-btn') && getComputedStyle(b).backgroundImage === 'none') bad.push(`${name} has no style`);
  }
  return bad;
});
/** What is wrong with the open tree: a skill off the screen or under a button, or anything that scrolls. */
const treeTrouble = (page: Page) => page.evaluate(() => {
  const bad: string[] = [], tree = document.querySelector('[data-testid="wf-skills"]')!;
  const box = (e: Element) => e.getBoundingClientRect();
  const buttons = [...tree.querySelectorAll('button')].filter(b => box(b).width);
  const skills = [...tree.querySelectorAll('[data-testid^="wf-skill-"]')].filter(e => /^wf-skill-[a-z-]+\./.test(e.getAttribute('data-testid')!));
  for (const n of tree.querySelectorAll('.wf-t-road')) if (box(n).left < 12 || box(n).right > innerWidth - 12) bad.push(`${n.textContent} past the frame`);
  if (skills.length !== 144) bad.push(`${skills.length} skills`);
  for (const s of skills) {
    const a = box(s), x = a.left + a.width / 2, y = a.top + a.height / 2;
    if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) bad.push(`${s.getAttribute('data-testid')} off screen`);
    for (const b of buttons) { const o = box(b); if (x > o.left && x < o.right && y > o.top && y < o.bottom) bad.push(`${s.getAttribute('data-testid')} under ${b.textContent}`); }
  }
  for (const e of [tree, ...tree.querySelectorAll('*')]) if (/(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1) bad.push(`scrolls: ${e.className}`);
  for (const b of buttons) if (matchMedia('(pointer: coarse)').matches && box(b).height < 44) bad.push(`small: ${b.textContent}`);
  return bad;
});
/** What is wrong with the page of six builds: off the screen, over one another, cut off or too small. */
const buildsTrouble = (page: Page) => page.evaluate(() => {
  const bad: string[] = [], box = (e: Element) => e.getBoundingClientRect(), all = [...document.querySelectorAll('.wf-t-build, .wf-t-tabs button, [data-testid="wf-builds-own"], [data-testid="wf-builds-again"], [data-testid="wf-skills-close"]')].filter(e => box(e).width);
  if (all.length !== 10 && all.length !== 11) bad.push(`${all.length} buttons`);
  for (const e of all) {
    const a = box(e), name = e.getAttribute('data-testid');
    if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) bad.push(`${name} off screen`);
    if (a.height < 44 || a.width < 44) bad.push(`${name} small`);
    if (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1) bad.push(`${name} cut`);
    for (const o of all) { const b = box(o); if (o !== e && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`${name} over ${o.getAttribute('data-testid')}`); }
  }
  return bad;
});
const got = (page: Page) => call(page, h => h.skills().got);

test.describe('desktop', () => {
  test.use({ viewport: { width: 1000, height: 520 } });
  test('a new level offers three ways to play; K has all twelve and the tree; keys and clicks take skills, and a horde is announced', async ({ page }) => {
    test.setTimeout(150_000);
    await enter(page);
    const cards = page.getByTestId('wf-cards').getByRole('button'), tree = page.getByTestId('wf-skills');
    await expect(cards).toHaveCount(0);
    await call(page, h => { h.stageHorde(); h.grow(6); }); // Level 4, three points
    await expect(cards).toHaveCount(3);
    await expect(cards.first()).toContainText('Werewolf');
    await expect.poll(() => call(page, h => h.hordes().length), { timeout: 20_000 }).toBe(1);
    await expect(page.locator('.wf-h-kill')).toContainText('horde');
    await call(page, h => h.stageZombie()); // away from them
    expect(await trouble(page)).toEqual([]);
    await page.getByTestId('wf-level').click(); // your level on the health orb, or K
    // First of all, how do you want to play? Behind it, the web.
    await expect(page.getByTestId('wf-builds')).toBeVisible();
    expect(await buildsTrouble(page)).toEqual([]);
    expect(await covered(page)).toEqual([]);
    await page.getByTestId('wf-builds-own').click();
    await expect(page.getByTestId('wf-builds')).toBeHidden();
    expect(await treeTrouble(page)).toEqual([]);
    expect(await covered(page)).toEqual([]);
    await page.getByTestId('wf-skill-reaper.r1').click();
    await expect.poll(() => got(page)).toEqual(['reaper.r1']);
    await page.getByTestId('wf-skills-pick').click();
    await expect.poll(async () => (await got(page)).length).toBe(2);
    await page.keyboard.press('KeyK', { delay: 60 });
    await expect(tree).toBeHidden();
    // One point left: in the middle of a fight, three cards and a key.
    await expect(cards).toHaveCount(3);
    expect(await trouble(page)).toEqual([]);
    await page.keyboard.press('Digit5', { delay: 60 });
    await expect.poll(async () => (await got(page)).length).toBe(3);
    await expect(cards).toHaveCount(0);
  });
});

const { defaultBrowserType: _, ...phone } = devices['iPhone 13 landscape'];
for (const [name, viewport] of [['on its side', { width: 750, height: 342 }], ['small and on its side', { width: 667, height: 375 }], ['upright', { width: 390, height: 664 }], ['upright and short', { width: 360, height: 600 }]] as const) {
  test.describe(`phone ${name}`, () => {
    test.use({ ...phone, viewport, deviceScaleFactor: 1 });
    test('the cards are clear of every button, a tap picks a way to play, and the six styles and the tree fit', async ({ page }) => {
      test.setTimeout(150_000);
      await enter(page);
      await call(page, h => { h.stageZombie(); h.grow(2); });
      const cards = page.getByTestId('wf-cards').getByRole('button'), tree = page.getByTestId('wf-skills');
      await expect(cards).toHaveCount(3);
      await page.waitForTimeout(600);
      expect(await trouble(page)).toEqual([]);
      const tap = async (l: Locator) => { const b = (await l.boundingBox())!; await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
      await tap(cards.nth(2));
      await expect.poll(() => call(page, h => h.skills().build)).toBe('wall');
      expect(await got(page)).toEqual(['iron.r1']); // the point spent itself
      await expect(cards).toHaveCount(0);
      // The screen, opened by the level on the health orb (or the Locker, or K).
      await tap(page.getByTestId('wf-level'));
      await expect(page.getByTestId('wf-skills-builds')).toBeVisible();
      expect(await treeTrouble(page)).toEqual([]);
      expect(await covered(page)).toEqual([]);
      await tap(page.getByTestId('wf-skills-builds'));
      await expect(page.getByTestId('wf-builds')).toBeVisible();
      expect(await buildsTrouble(page)).toEqual([]);
      expect(await covered(page)).toEqual([]);
      await tap(page.getByTestId('wf-builds-page1'));
      await tap(page.getByTestId('wf-build-storm'));
      await expect.poll(() => call(page, h => h.skills().build)).toBe('storm');
      await tap(page.getByTestId('wf-skills-go'));
      await expect(tree).toBeHidden();
      // A new life: build the old one again?
      await call(page, h => { h.stageZombie(); h.reborn(['iron.r1', 'reaper.r1', 'reaper.a0', 'reaper.ax1', 'reaper.a!']); });
      await expect(cards).toHaveCount(2);
      await page.waitForTimeout(400);
      expect(await trouble(page)).toEqual([]);
      await tap(cards.nth(1)); // something new: the six styles, and still the old one
      await expect(page.getByTestId('wf-builds-again')).toBeVisible();
      expect(await buildsTrouble(page)).toEqual([]);
      await tap(page.getByTestId('wf-builds-again'));
      await expect(page.getByTestId('wf-builds')).toBeHidden();
      expect(await treeTrouble(page)).toEqual([]);
      await tap(page.getByTestId('wf-skills-go'));
      await call(page, h => h.grow(4));
      await expect.poll(() => got(page)).toEqual(['iron.r1', 'reaper.r1']);
      // Your own way: from afar what you can take wears a ring; after learning one, the main buttons are back.
      await call(page, h => { h.stageZombie(); h.reborn([]); h.grow(6); });
      await page.waitForTimeout(400);
      await tap(page.getByTestId('wf-level'));
      await tap(page.getByTestId('wf-builds-own'));
      const step = page.getByTestId('wf-skill-reaper.r1'), pick = page.getByTestId('wf-skills-pick'), learn = page.getByTestId('wf-skill-do');
      await expect.poll(async () => (await step.locator('.wf-t-halo').boundingBox())!.width).toBeGreaterThan(26);
      await tap(step.locator('.wf-t-face'));
      await expect(learn).toBeVisible();
      await expect(pick).toBeHidden();
      await tap(learn);
      await expect.poll(() => got(page)).toEqual(['reaper.r1']);
      await expect(pick).toBeVisible();
      await page.waitForTimeout(400); // it has come closer
      expect(await covered(page)).toEqual([]);
      await tap(step.locator('.wf-t-face'));
      await expect(pick).toBeHidden();
      await tap(page.getByTestId('wf-skills-whole'));
      await expect(pick).toBeVisible();
      await expect(page.getByTestId('wf-skills-whole')).toBeHidden();
      expect(await treeTrouble(page)).toEqual([]);
    });
  });
}
