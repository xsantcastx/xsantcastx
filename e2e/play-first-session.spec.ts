/**
 * play-first-session.spec.ts — a brand-new player's first minutes, played.
 *
 * A browser that has never been here opens /play/realms in the side view and follows
 * nothing but the HUD's goal line ("Goal n of 3" + "Show me") through the first
 * goals: forge AND equip the Basalt Edge, defeat a Rivet Maw with it, dig in the
 * Ember Delve. When all are done the line is gone, and Kael's Anvil has something
 * in "Ready now" made from what those goals left in the satchel. (A fourth goal,
 * buying a Homestead building, comes back by itself if the forge's income does:
 * first-goals.ts `noBuildings`.)
 *
 * Seeding: storage is cleared from /robots.txt (see play-helpers), and the
 * suite-wide "tutorial already seen" record is removed for the first test only.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { canvas, focusWorld, openPlay, seed, walkTo } from './play-helpers';

const guide = (page: Page) => page.locator('.guide');
const goal = (page: Page) => guide(page).getAttribute('data-goal');
const panel = (page: Page) => page.locator('section.place');

async function showMe(page: Page): Promise<void> {
  await guide(page).getByRole('button', { name: /^Walk there/ }).click();
}

async function tally(page: Page): Promise<string> {
  return (await page.locator('.satchel .tally').innerText()).replace(/\s+/g, ' ').toUpperCase();
}
async function kills(page: Page): Promise<number> {
  return Number(/DEFEATED (\d+)/.exec(await tally(page))?.[1] ?? 0);
}

/** The satchel's Damage figure: what the worn loadout hits for. */
async function damage(page: Page): Promise<number> {
  return Number(/DAMAGE (\d+)/.exec(await tally(page))?.[1] ?? 0);
}

/** True when nothing paints over the centre of `target` (the way a tap would land). */
async function reachable(target: Locator): Promise<boolean> {
  return target.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (el === hit || el.contains(hit));
  });
}

test.describe('First session, played', () => {
  test('a first visit to /play/realms: the goal line walks forge + equip, hunt, Delve; then a Ready-now craft', async ({ page }) => {
    test.setTimeout(300000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await seed(page);
    await page.evaluate(() => localStorage.removeItem('eclipse-onboarding'));
    const t0 = Date.now();
    const mark = (what: string) => test.info().annotations.push({ type: 'timing', description: `${what}: ${((Date.now() - t0) / 1000).toFixed(1)} s` });

    // ── /play/realms opens straight into the world: no landing, no site tutorial (/ is the owner's front door). ──
    await page.goto('/play/realms');
    await expect(canvas(page)).toHaveAttribute('data-player-x', /\d/, { timeout: 20000 });
    await expect(page.locator('.ob')).toHaveCount(0);
    // A brand-new Keeper is offered "Make your Keeper" once (docs/handoff/make-your-keeper.md): keep the look.
    const glass = page.locator('section.place .km');
    await expect(glass).toBeVisible({ timeout: 20000 });
    await glass.getByRole('button', { name: 'Become this Keeper' }).click();
    await expect(glass).toBeHidden();
    mark('into the world');

    // ── Goal 1: forge the Basalt Edge, then equip it. No fighting needed, and nothing to buy first. ──
    await expect.poll(() => goal(page)).toBe('craft');
    await expect(guide(page)).toContainText('Goal 1 of 3');
    await expect(guide(page)).toContainText('Mine the Cinder Ore seam');
    await showMe(page); // walks to the Cinder Ore seam and mines once
    await expect(page.locator('.prompt')).toContainText(/Cinder Ore|Seam recovering/i, { timeout: 20000 });
    // The seam recovers between strikes; an ember turns up by the 8th ore.
    await expect.poll(async () => {
      if (await guide(page).textContent().then(t => /Seamworks Forge/.test(t ?? ''))) return true;
      await focusWorld(page);
      await page.keyboard.press('e');
      return false;
    }, { timeout: 60000, intervals: [600] }).toBe(true);
    // Two ore over the blade's six: the Torch at the end is made of them.
    await expect.poll(async () => {
      const held = Number(/ORE (\d+)/.exec(await tally(page))?.[1] ?? 0);
      if (held < 8) { await focusWorld(page); await page.keyboard.press('e'); }
      return held;
    }, { timeout: 30000, intervals: [600] }).toBeGreaterThanOrEqual(8);
    await showMe(page); // walks to the forge and forges the blade
    await expect(page.locator('.objective')).toContainText(/Basalt Edge is ready|equipped/, { timeout: 30000 });
    // Forged is not armed: the line sends the Keeper back to the forge to wear it.
    await expect(guide(page)).toContainText('equip it before you hunt');
    const bare = await damage(page);
    expect(bare, 'no Damage figure in the satchel').toBeGreaterThan(0);
    await showMe(page); // the forge equips the blade
    await expect(page.locator('.objective')).toContainText('Basalt Edge equipped', { timeout: 10000 });
    await expect.poll(() => damage(page), { timeout: 10000 }).toBeGreaterThan(bare);
    const armed = await damage(page);
    mark('goal 1, Basalt Edge forged and worn');

    // ── Goal 2: defeat a Rivet Maw, blade in hand. ──
    await expect.poll(() => goal(page), { timeout: 10000 }).toBe('hunt');
    await expect(guide(page)).toContainText('Goal 2 of 3');
    await expect(guide(page)).toContainText('east past the Waystone');
    expect(await damage(page), 'the Keeper walks to the Maws unarmed').toBe(armed);
    await showMe(page); // walks east, short of the first Maw
    await expect.poll(async () => Number(await canvas(page).getAttribute('data-player-x')), { timeout: 40000 }).toBeGreaterThan(2000);
    await focusWorld(page);
    const start = await kills(page);
    let dir: 'd' | 'a' = 'd';
    for (let i = 0; i < 300 && (await kills(page)) === start; i++) {
      await page.keyboard.press('j');
      await page.waitForTimeout(180);
      if (i % 4 === 3 && !/Maw/i.test(await page.locator('.vitals').innerText())) {
        await page.keyboard.down(dir); await page.waitForTimeout(250); await page.keyboard.up(dir);
      }
      if (i % 60 === 59) dir = dir === 'd' ? 'a' : 'd';
      if (await page.locator('.fall-card').isVisible()) await page.locator('.fall-card button').click();
    }
    expect(await kills(page), 'no Rivet Maw fell').toBeGreaterThan(start);
    mark('goal 2, first Rivet Maw');

    // ── Goal 3: dig in the Ember Delve. ──
    await expect.poll(() => goal(page), { timeout: 10000 }).toBe('delve');
    await expect(guide(page)).toContainText('Goal 3 of 3');
    await showMe(page); // walks into the shaft
    await expect(canvas(page)).toHaveAttribute('data-area', 'Ember Delve', { timeout: 30000 });
    await expect(guide(page)).toContainText('dig your first block');
    await page.waitForTimeout(400);
    await focusWorld(page);
    await page.keyboard.down('s');
    await page.keyboard.down('j');
    try {
      await expect(guide(page)).toBeHidden({ timeout: 20000 });
    } finally {
      await page.keyboard.up('j');
      await page.keyboard.up('s');
    }
    mark('goal 3, first Delve dig (all done)');

    // ── Kael's Anvil: something is ready now, from what the goals left behind. ──
    await page.waitForTimeout(2500); // the debounced Delve write lands before the navigation
    // The Torch costs 2 Gold as well, and a new Keeper has none until they work the Homestead's Forge.
    await openPlay(page);
    await walkTo(page, 1075, 40);
    await page.keyboard.press('e');
    await expect(canvas(page)).toHaveAttribute('data-area', 'Your Homestead');
    await walkTo(page, 720, 60);
    for (let i = 0; i < 6; i++) { await focusWorld(page); await page.keyboard.press('e'); await page.waitForTimeout(200); }
    await page.waitForTimeout(1500);
    await openPlay(page, '?at=crafting');
    await expect(panel(page).locator('.cb-hero')).toBeVisible({ timeout: 15000 });
    const readyTab = panel(page).locator('.tab', { hasText: 'Ready now' });
    await expect(readyTab).toHaveClass(/is-on/);
    await expect(readyTab.locator('.tab__badge')).toHaveText(/[1-9]/);
    await expect(panel(page).locator('.cb-hero .dh__name')).toHaveText('Torch');
    await expect(panel(page).locator('.cb-hero .ab__btn')).not.toHaveAttribute('aria-disabled', 'true');
    mark("Kael's Anvil, Torch ready now");

    // ── No Rune Forge any more (runes drop only from monsters, canon §6.2): a full purse brings no "next step". ──
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden({ timeout: 10000 });
    await expect(guide(page)).toBeHidden();
    await page.waitForTimeout(1500);
    await page.goto('/robots.txt');
    await page.evaluate(() => {
      const economy = JSON.parse(localStorage.getItem('godforge-economy') ?? '{}');
      localStorage.setItem('godforge-economy', JSON.stringify({ ...economy, gold: 5000 }));
    });
    await openPlay(page);
    await page.waitForTimeout(1000);
    await expect(guide(page)).toBeHidden();
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('the goal line fits, and a thumb on Show me walks to the seam', async ({ page }) => {
      test.setTimeout(120000);
      await seed(page);
      await openPlay(page);
      await expect(guide(page)).toContainText('Goal 1 of 3');
      expect(await reachable(guide(page).locator('.guide-go')), 'Show me is covered').toBe(true);
      // The goal line sits under the top band, which holds the health bar and the satchel button.
      const [g, v, s] = await Promise.all([guide(page), page.locator('.vitals'), page.locator('.satchel')].map(l => l.boundingBox()));
      expect(g!.y).toBeGreaterThanOrEqual(v!.y + v!.height);
      expect(g!.y).toBeGreaterThanOrEqual(s!.y + s!.height);

      await guide(page).locator('.guide-go').tap();
      await expect(page.locator('.prompt')).toContainText(/Cinder Ore|Seam recovering/i, { timeout: 30000 });
      // The blade is still the goal: nothing was asked to be bought on the way.
      expect(await goal(page)).toBe('craft');
    });
  });

  test('the goal line speaks Spanish', async ({ page }) => {
    await seed(page, { 'preferred-language': 'es' });
    await openPlay(page);
    await expect(guide(page)).toContainText('Objetivo 1 de 3');
    // The goal row also holds Glim's hint button (e2e/play-glim.spec.ts): name Show me by its class.
    await expect(guide(page).locator('.guide-go')).toHaveText('Llevame');
  });
});
