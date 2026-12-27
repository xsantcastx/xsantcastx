/**
 * play-warfare-home.spec.ts: the Locker is the same book everywhere. In the Raid it shows your soldier at home from the
 * save, says what is only in Haven, and the way back asks once while a raid is under way.
 */
import { expect, test } from '@playwright/test';

test('the Locker on a raid: your soldier at home, Haven\'s pages, and one way back that asks first', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 667, height: 375 });
  await page.addInitScript(() => {
    localStorage.setItem('preferred-language', 'en');
    localStorage.setItem('xsantcastx_consent', 'denied');
    localStorage.setItem('xw.places', '{"raid":12}');
    localStorage.setItem('xw.profile', JSON.stringify({ v: 1, dead: true, scrap: 1240, pity: 0, skills: { xp: 60, got: [] }, pets: { own: { crow: 1 }, on: 'crow', tries: {}, met: ['crow'] }, stats: { kills: 41 } }));
  });
  await page.goto('/play/warfare?mode=raid');
  await page.getByTestId('wf-raid-free').click({ timeout: 90_000 });
  await expect(page.getByTestId('wf-raid-ready')).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __warfare: { hurt(n: number): void } }).__warfare.hurt(-1e7)); // nobody ends this raid for us

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wf-at-home')).toContainText('1,240');
  await page.getByTestId('wf-tab-stats').click();
  await expect(page.getByTestId('wf-stats')).toContainText('41');
  await expect(page.getByTestId('wf-done-raid')).toContainText('12');
  await page.getByTestId('wf-tab-pets').click();
  await expect(page.getByTestId('wf-pet-crow')).toBeDisabled();
  await page.getByTestId('wf-tab-today').click();
  await expect(page.getByTestId('wf-need-haven')).toBeVisible();

  await page.getByTestId('wf-leave').click();
  await expect(page.getByTestId('wf-ask')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wf-ask')).toHaveCount(0);
  await expect(page).toHaveURL(/mode=raid/);
  await page.keyboard.press('Escape');
  await page.getByTestId('wf-go-home').click();
  await page.getByTestId('wf-ask-go').click();
  await expect(page).toHaveURL(/\/play\/warfare$/);
});
