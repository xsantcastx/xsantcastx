/**
 * play-warfare-sound.spec.ts — the war zone is heard: silent until the first click, then every file loads, your
 * shots, a Walker and your steps play, and the Locker's volume and mute hold across a reload.
 */
import { expect, test, type Page } from '@playwright/test';

interface Heard { state: string; files: number; failed: number; played: string[]; volume: number | null }
type Hooks = { __warsound(): Heard; __warfare: { stageZombie(): void; stageBounty(): void; setClock(n: number): void; give(id: string, n: number): void; state(): { x: number; y: number; zombieKills: number }; screenOf(x: number, y: number): { x: number; y: number } } };
// A small window: software rendering draws the full-size world at a couple of frames a second.
test.use({ viewport: { width: 640, height: 400 } });

const heard = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__warsound());
const ready = (page: Page) => page.waitForFunction(() => '__warsound' in window && '__warfare' in window && !document.querySelector('[data-testid="wf-loading"]'));

test('sound starts on the first click, follows the fight, and the Locker sets how loud', async ({ page }) => {
  test.setTimeout(120_000); // the 3D world renders in software in CI browsers
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/warfare');
  await ready(page);
  expect((await heard(page)).files).toBe(0);

  const box = (await page.locator('canvas.wf-hud').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
  await expect.poll(async () => { const h = await heard(page); return h.files + h.failed; }, { timeout: 30_000 }).toBeGreaterThan(80);
  let h = await heard(page);
  expect(h.failed).toBe(0);
  expect(h.state).toBe('running');

  await page.evaluate(() => (window as unknown as Hooks).__warfare.stageZombie());
  await page.waitForTimeout(200);
  const target = await page.evaluate(() => { const g = (window as unknown as Hooks).__warfare, s = g.state(); return g.screenOf(s.x + 90, s.y); });
  await page.mouse.move(target.x, target.y);
  await page.mouse.down();
  await expect.poll(async () => (await heard(page)).played, { timeout: 20_000 }).toEqual(expect.arrayContaining(['shot_ridgeback', 'hit_flesh', 'zombie_die', 'kill']));
  await page.mouse.up();
  await page.keyboard.down('KeyS');
  await expect.poll(async () => (await heard(page)).played, { timeout: 20_000 }).toContain('step');
  await page.keyboard.up('KeyS');
  await page.keyboard.press('KeyR');
  await expect.poll(async () => (await heard(page)).played, { timeout: 20_000 }).toEqual(expect.arrayContaining(['mag_out', 'mag_in', 'bolt']));

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wf-sound')).toHaveText('Sound on');
  await page.getByTestId('wf-volume').fill('40');
  await page.getByTestId('wf-sound').click();
  await expect(page.getByTestId('wf-sound')).toHaveText('Sound off');
  await expect.poll(async () => (await heard(page)).volume).toBeLessThan(0.001);

  await page.reload();
  await ready(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wf-sound')).toHaveText('Sound off');
  await page.getByTestId('wf-sound').click();
  await expect(page.getByTestId('wf-volume')).toHaveValue('40');
  h = await heard(page);
  expect(h.volume).toBeGreaterThan(0);
});

test('sounds most visits never need are fetched when a grenade is thrown, in time to be heard', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('xw.guide', '7'));
  await page.goto('/play/warfare');
  await ready(page);
  await page.evaluate(() => { const g = (window as unknown as Hooks).__warfare; g.stageBounty(); g.setClock(600); });
  const late: string[] = [];
  page.on('request', r => { if (/sounds\/(frag|fire|smoke)-0/.test(r.url())) late.push(r.url()); });
  await page.keyboard.press('KeyC');
  await expect.poll(async () => (await heard(page)).files, { timeout: 30_000 }).toBeGreaterThan(80);
  expect(late).toEqual([]);
  const at = await page.evaluate(() => { const g = (window as unknown as Hooks).__warfare, s = g.state(); return g.screenOf(s.x + 96, s.y); });
  await page.mouse.move(at.x, at.y);
  await page.keyboard.press('KeyG');
  await expect.poll(async () => (await heard(page)).played, { timeout: 30_000 }).toEqual(expect.arrayContaining(['swipe', 'hit_armour', 'frag']));
  expect(late.length).toBe(3);
  expect((await heard(page)).failed).toBe(0);
});

test('through a gate and home: one context, the gate is heard both ways, and mute holds in your base', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => { localStorage.setItem('xw.guide', '7'); localStorage.setItem('preferred-language', 'en'); });
  await page.goto('/play/warfare');
  await ready(page);
  await page.keyboard.press('KeyC');
  await expect.poll(async () => (await heard(page)).files, { timeout: 30_000 }).toBeGreaterThan(80);
  await page.evaluate(() => (window as unknown as { __warfare: { travel(to: string): void } }).__warfare.travel('base'));
  await expect(page.getByTestId('fr-exit')).toBeVisible({ timeout: 60_000 });
  expect((await heard(page)).played).toContain('door_open');
  await page.getByRole('button', { name: 'Sound', exact: true }).click();
  await expect.poll(async () => (await heard(page)).volume).toBeLessThan(0.001);
  await page.getByRole('button', { name: 'Sound', exact: true }).click();
  await page.getByTestId('fr-exit').click();
  await ready(page);
  const h = await heard(page) as Heard & { made: number };
  expect(h.played).toContain('door_close');
  expect(h.made).toBe(1);
  expect(h.state).toBe('running');
  expect(h.failed).toBe(0);
});
