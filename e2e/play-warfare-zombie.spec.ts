/**
 * play-warfare-zombie.spec.ts — the zombie maker: opened from the Locker's Skins tab, a tap on a head and a skin puts it
 * on, Surprise me rolls a whole new zombie, Done shuts it and a reload keeps it; nothing leaves the screen or overlaps.
 */
import { expect, type Page, test } from '@playwright/test';

const ready = (page: Page) => page.waitForFunction(() => 'guide' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
const kept = (page: Page) => page.evaluate(() => localStorage.getItem('xw.zombie'));
const open = async (page: Page) => {
  await page.getByTestId('wf-menu').click();
  await page.getByTestId('wf-tab-skins').click();
  await page.getByTestId('wf-your-zombie').click();
  await expect(page.getByTestId('wf-zombie-maker')).toBeVisible();
};

/** Buttons that leave the screen, are too small for a thumb, or cover each other. */
const clashes = (page: Page) => page.evaluate(() => {
  const host = document.querySelector('app-warfare-zombie-maker')!, R = host.getBoundingClientRect(), bad: string[] = [];
  const all = [...host.querySelectorAll<HTMLElement>('button')].map(e => ({ n: e.dataset['testid']!, r: e.getBoundingClientRect() }));
  for (const a of all) {
    if (a.r.left < R.left || a.r.top < R.top || a.r.right > R.right || a.r.bottom > R.bottom) bad.push(`${a.n} is off the screen`);
    if (a.r.width < 43.5 || a.r.height < 43.5) bad.push(`${a.n} is too small to tap`);
    for (const b of all) if (a.n < b.n && a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) bad.push(`${a.n} covers ${b.n}`);
  }
  return bad;
});

test('make your own zombie, and it is still yours after a reload', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 640, height: 400 }); // small while the war draws: software WebGL
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await ready(page);
  await open(page);
  await expect(page.getByTestId('wf-zombie-live')).toHaveClass(/ready/, { timeout: 60_000 });
  // The picture is a zombie, not an empty or black square.
  expect(await page.getByTestId('wf-zombie-live').evaluate((cv: HTMLCanvasElement) => {
    const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] + d[i + 1] + d[i + 2] > 150) lit++;
    return lit / (d.length / 4);
  })).toBeGreaterThan(0.03);

  await page.getByTestId('wf-zombie-tab-head').click();
  await expect(page.locator('.z-tile img')).toHaveCount(6, { timeout: 60_000 });
  await page.getByTestId('wf-zombie-head-brute').click();
  await expect(page.getByTestId('wf-zombie-head-brute')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('wf-zombie-tab-skin').click();
  await page.getByTestId('wf-zombie-skin-plum').click();
  expect(JSON.parse((await kept(page))!)).toMatchObject({ head: 'brute', skin: 'plum' });

  for (const [width, height] of [[1366, 768], [1280, 720], [844, 390], [750, 342], [390, 664], [360, 600]]) {
    await page.setViewportSize({ width, height });
    for (const tab of ['body', 'head', 'extras', 'skin', 'clothes']) {
      await page.getByTestId(`wf-zombie-tab-${tab}`).click();
      await page.waitForTimeout(150);
      expect(await clashes(page), `${tab} at ${width}x${height}`).toEqual([]);
    }
  }
  await page.setViewportSize({ width: 640, height: 400 });

  const before = await kept(page);
  await page.getByTestId('wf-zombie-random').click();
  const mine = await kept(page);
  expect(mine).not.toBe(before);
  await page.getByTestId('wf-zombie-done').click();
  await expect(page.getByTestId('wf-zombie-maker')).toHaveCount(0);
  await expect(page.getByTestId('wf-your-zombie')).toBeVisible();

  await page.reload();
  await ready(page);
  await open(page);
  const look = JSON.parse(mine!) as Record<string, string>;
  await expect(page.getByTestId(`wf-zombie-body-${look['body']}`)).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('wf-zombie-tab-clothes').click();
  await expect(page.getByTestId(`wf-zombie-top-${look['top']}`)).toHaveAttribute('aria-pressed', 'true');
  expect(await kept(page)).toBe(mine);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wf-zombie-maker')).toHaveCount(0);
});
