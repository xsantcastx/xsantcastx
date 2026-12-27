/**
 * play-warfare-way.spec.ts — hurt on a phone: the heal button lights up, says what it holds, and pressing it heals.
 */
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 750, height: 342 }, hasTouch: true, isMobile: true });

test('hurt out in the streets, the heal button beats until it is pressed', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'guide' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
  const heal = page.getByTestId('wf-heal');
  await expect(heal).toHaveAttribute('aria-label', /Heal: .+ left/, { timeout: 30_000 });
  await expect(heal).not.toHaveClass(/now/);
  await page.evaluate(() => {
    const h = (window as unknown as { __warfare: { stageDuel(): void; stageBounty(): void; give(id: string, n: number): void; hurt(n: number): void } }).__warfare;
    h.stageBounty(); // the calm one: out in the street, nobody shoots
    h.give('medkit', 1);
    h.hurt(50);
  });
  await expect(heal).toHaveClass(/now/, { timeout: 30_000 });
  await expect(heal).toHaveAttribute('aria-label', 'Heal: Medkit, 1 left');
  await heal.dispatchEvent('click');
  await expect(heal).not.toHaveClass(/now/, { timeout: 30_000 });
});
