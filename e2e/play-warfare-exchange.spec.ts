/**
 * play-warfare-exchange.spec.ts — pets and the Broker: a found pet shows on the Pets page and can be sent home and
 * called; at the Broker one press buys, one press sells, an offer can be taken back; a reload keeps it all; nothing scrolls.
 */
import { expect, type Page, test } from '@playwright/test';

interface Hooks {
  state(): { scrap: number };
  give(id: string, n?: number): number;
  pet(id: string): void;
  goKeeper(id: string): void;
  scrap(n: number): void;
  bag(): { items: { id: string; qty: number }[] };
}
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;
const ready = (page: Page) => page.waitForFunction(() => 'guide' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
const fits = (page: Page) => page.evaluate(() => { const b = document.querySelector<HTMLElement>('.wf-l-body')!; return b.scrollHeight <= b.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1; });

for (const size of [{ width: 844, height: 390 }, { width: 1280, height: 720 }]) {
  test(`pets and the Exchange at ${size.width}x${size.height}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 640, height: 400 }); // small while the war draws: software WebGL
    await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xw.guide', '7'); });
    await page.goto('/play/warfare');
    await ready(page);
    await call(page, h => { h.pet('crow'); h.pet('crow'); h.scrap(5000); h.give('suppressor', 1); h.goKeeper('broker'); });

    await page.keyboard.press('Escape');
    await page.setViewportSize(size);
    await page.getByTestId('wf-tab-pets').click();
    const crow = page.getByTestId('wf-pet-crow');
    await expect(crow).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('wf-pet-drone')).toBeDisabled();
    await crow.click();
    await expect(crow).toHaveAttribute('aria-pressed', 'false');
    await crow.click();
    expect(await fits(page)).toBe(true);
    await page.keyboard.press('Escape');

    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('wf-market')).toBeVisible();
    const scrap = page.getByTestId('wf-market-scrap');
    await expect(scrap).toHaveText('5,000');
    await page.getByTestId('wf-market-buy').click();
    await expect(scrap).not.toHaveText('5,000');
    expect(await fits(page)).toBe(true);

    await page.getByTestId('wf-market-tab-sell').click();
    await page.getByTestId('wf-cell-pcrow').click();
    await expect(page.getByTestId('wf-market-price')).toHaveText('1,500');
    await page.getByTestId('wf-market-sell').click();
    await expect(page.getByTestId('wf-broker-says')).toContainText('1,500');
    await page.getByTestId('wf-market-tab-mine').click();
    await expect(page.getByTestId('wf-market')).toContainText('Crow');

    await page.reload();
    await ready(page);
    await call(page, h => h.goKeeper('broker'));
    await page.keyboard.press('KeyE');
    await page.getByTestId('wf-market-tab-mine').click();
    await expect(page.getByTestId('wf-market')).toContainText('Crow');
    await page.getByTestId('wf-market-back').click();
    await expect(page.getByTestId('wf-market')).not.toContainText('Crow');
  });
}
