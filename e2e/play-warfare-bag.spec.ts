/**
 * play-warfare-bag.spec.ts — the Bag screen (sim/bag.ts, client/bag-ui.ts): B opens it, a suppressor
 * dragged onto the rifle is fitted for good and makes it a cell longer, a medkit heals from the bag,
 * loot on the ground can be taken, and the heartbeat sensor puts its scope on screen.
 */
import { expect, type Locator, test, type Page } from '@playwright/test';

type Hooks = {
  state(): { hp: number; gun: { attachments: string[] } | null; map: boolean };
  giveKit(): void;
  bag(): { items: { uid: number; id: string; w: number }[]; equip: Record<string, { uid: number; w: number } | undefined>; ground: { pile: number; items: unknown[] }[] };
  bagOp(op: object): boolean;
};
/** A locator's box once it is on screen: the Bag redraws when its icons or textures arrive, which can
 *  swap an element out between two reads, so keep asking until one read lands. */
const box = async (l: Locator) => {
  let b: Awaited<ReturnType<Locator['boundingBox']>> = null;
  await expect.poll(async () => (b = await l.boundingBox()) !== null, { timeout: 15_000 }).toBe(true);
  return b!;
};
const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;

test('the Bag: drag a suppressor onto the rifle, heal with a medkit, take loot, heartbeat scope', async ({ page }) => {
  test.setTimeout(120_000); // the 3D front renders behind the Bag, so each pointer step waits for a frame
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'giveKit' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
  await call(page, h => h.giveKit());
  await page.waitForTimeout(1500); // the ammo at your feet is picked up and the Scrap banked first

  // Esc closes the inventory (and does not open the menu on the way).
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('wf-bag')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wf-bag')).toBeHidden();
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('wf-bag')).toBeVisible();
  const gun = page.locator('.wf-b-slot-gun1 .wf-b-item');
  await expect(gun).toBeVisible();
  // No hover card hangs around when nothing is hovered, and a shown card never covers the panel.
  await expect(page.locator('.wf-b-card-on')).toHaveCount(0);
  const gb = await box(gun);
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
  const card = page.locator('.wf-b-card-on');
  await expect(card).toHaveCount(1);
  const cb = (await card.boundingBox())!, pb = (await page.getByTestId('wf-bag').boundingBox())!;
  expect(cb.x + cb.width <= pb.x || cb.x >= pb.x + pb.width).toBe(true);
  await page.mouse.move(5, 5);
  await expect(page.locator('.wf-b-card-on')).toHaveCount(0);
  const sup = page.locator('.wf-b-grid .wf-b-item[data-id="suppressor"]');
  const a = await box(sup), g = await box(gun);
  await page.mouse.move(a.x + 8, a.y + 8);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 40, { steps: 2 });
  await page.mouse.move(g.x + 30, g.y + 20, { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => call(page, h => h.state().gun?.attachments ?? [])).toEqual(['suppressor']);
  expect(await call(page, h => h.bag().equip['gun1']!.w)).toBe(5); // a can makes the rifle one cell longer

  // Ground loot: Take all takes everything; the helmet and the backpack go straight on (nothing worn there yet).
  await expect(page.getByTestId('wf-take-all')).toBeVisible();
  await page.getByTestId('wf-take-all').click();
  await expect.poll(() => call(page, h => !!h.bag().equip['head'] && !!h.bag().equip['back'])).toBe(true);
  expect(await call(page, h => h.bag().ground.flatMap(p => p.items as { id: string }[]).map(i => i.id))).toEqual([]);

  // Medkit from the bag: right-click uses it.
  // Hurt, out of Haven (it heals you by itself) and with nobody else about: on a slow machine the dead ate you before the click.
  await call(page, h => { const w = h as unknown as { stagePoint(i: number): void; hurt(n: number): void }; w.stagePoint(0); w.hurt(60); });
  const kit = page.locator('.wf-b-grid .wf-b-item[data-id="medkit"]');
  await kit.click({ button: 'right' });
  await expect.poll(() => call(page, h => h.bag().items.some(i => i.id === 'medkit'))).toBe(false);

  // Heartbeat sensor on the rifle: the map (M) opens.
  const hb = await call(page, h => h.bag().items.find(i => i.id === 'heartbeat_sensor')!.uid);
  const rifle = await call(page, h => h.bag().equip['gun1']!.uid);
  // (The medkit is still being applied for a moment, and hands that are busy can't fit a part: keep trying.)
  await expect.poll(() => page.evaluate(([uid, gunUid]) => (window as unknown as { __warfare: Hooks }).__warfare.bagOp({ op: 'attach', uid, gun: gunUid }), [hb, rifle]), { timeout: 10_000 }).toBe(true);
  await expect.poll(() => call(page, h => h.state().map)).toBe(true);
});
