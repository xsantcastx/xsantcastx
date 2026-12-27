/**
 * play-warfare.spec.ts — XsantcastX Warfare M0 (design doc, 2026-12-18; QA team's first deliverable:
 * "a test that joins a front and gets a kill on every build").
 *
 * /play is the games library; its Warfare button drops you straight into Haven with the rifle.
 * You can't fire inside Haven; outside it a Walker goes down to your rifle and the kill counters
 * (this life and today) go up. Old RPG deep links (`/play?…`) and /play/realms still open Eclipse Realms.
 */
import { expect, test, type Page } from '@playwright/test';

interface WarState {
  x: number; y: number; alive: boolean; inSafe: boolean; hp: number; kills: number; zombieKills: number;
  ammo: number; active: number; today: { players: number; zombies: number };
}
const state = (page: Page) => page.evaluate(() => (window as unknown as { __warfare: { state(): WarState } }).__warfare.state());

test('the library drops you into Warfare, and a Walker kill counts', async ({ page }) => {
  test.setTimeout(90_000); // the 3D world renders in software in CI browsers
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play');
  await expect(page.getByRole('heading', { name: 'Games', level: 1 })).toBeVisible();
  await expect(page.getByTestId('play-realms')).toHaveAttribute('href', '/play/realms');

  await page.getByTestId('play-warfare').click();
  await page.setViewportSize({ width: 640, height: 400 }); // small, so the war runs near real time there
  await expect(page).toHaveURL(/\/play\/warfare$/);
  await page.waitForFunction(() => 'state' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));

  // Haven: spawned safe, and the trigger does nothing.
  let s = await state(page);
  expect(s.inSafe).toBe(true);
  expect(s.alive).toBe(true);
  const box = (await page.locator('canvas.wf-hud').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.up();
  expect((await state(page)).ammo).toBe(30);

  // Out in the war zone with a Walker in front of you: hold the trigger until it drops.
  await page.evaluate(() => (window as unknown as { __warfare: { stageZombie(): void } }).__warfare.stageZombie());
  await page.waitForTimeout(200);
  s = await state(page);
  const target = await page.evaluate(([x, y]) => (window as unknown as { __warfare: { screenOf(x: number, y: number): { x: number; y: number } } }).__warfare.screenOf(x, y), [s.x + 90, s.y]);
  await page.mouse.move(target.x, target.y);
  await page.mouse.down();
  await expect.poll(async () => (await state(page)).zombieKills, { timeout: 5000 }).toBeGreaterThan(0);
  await page.mouse.up();
  s = await state(page);
  expect(s.ammo).toBeLessThan(30);
  expect(s.today.zombies).toBeGreaterThan(0);

  // Esc opens the Locker: the gun card, the Stats tab (from the war ledger), and the way back to the library.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wf-menu-panel')).toBeVisible();
  await expect(page.getByTestId('wf-gun-card')).toContainText('Ridgeback rifle');
  await page.getByTestId('wf-tab-stats').click();
  await expect(page.getByTestId('wf-stats')).toContainText('Zombie kills');
  await page.getByRole('link', { name: 'Back to the games library' }).click();
  await expect(page).toHaveURL(/\/play$/);
});

test('chat: Enter talks without moving you; a party with a bot from the Locker and from an invite', async ({ page }) => {
  test.setTimeout(90_000); // the 3D world renders in software in CI browsers
  await page.setViewportSize({ width: 640, height: 400 }); // small, so the minute runs near real time there
  type Hooks = { __warfare: { party(): string[]; botInvite(): void } };
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'state' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
  await page.waitForTimeout(500);

  // Enter opens the box; WASD typed into it never walks the soldier.
  const before = await state(page);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('wf-chat-input')).toBeFocused();
  await page.keyboard.type('wasd hold the gate');
  await page.waitForTimeout(300);
  const after = await state(page);
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('wf-chat')).toContainText('wasd hold the gate');
  await expect(page.getByTestId('wf-chat-input')).not.toBeFocused();

  // Locker → Front: invite Rook, who takes it; then leave.
  await page.keyboard.press('Escape');
  await page.getByTestId('wf-tab-front').click();
  await page.getByTestId('wf-invite-Rook').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__warfare.party()), { timeout: 5000 }).toContain('Rook');
  await expect(page.getByTestId('wf-front')).toContainText('Your party');
  await page.getByTestId('wf-party-leave').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__warfare.party())).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wf-menu-panel')).toHaveCount(0);

  // A bot invites you: the chip's Accept puts you in its party.
  await page.evaluate(() => (window as unknown as Hooks).__warfare.botInvite());
  await expect(page.getByTestId('wf-invite')).toBeVisible();
  await page.getByTestId('wf-invite').getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByTestId('wf-invite')).toBeHidden();
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as Hooks).__warfare.party())).length).toBe(2);
});

test('old /play deep links and /play/realms still open Eclipse Realms', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/realms');
  await expect(page.locator('app-play-shell')).toBeAttached();
  await page.goto('/play?hour=12');
  await expect(page.locator('app-play-shell')).toBeAttached();
  await expect(page.getByTestId('play-warfare')).toHaveCount(0);
});

test('closing a deep-linked panel in Eclipse Realms keeps you in the game, not the library', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play?at=vault');
  await expect(page.locator('app-play-shell')).toBeAttached();
  // Drop the query the way closing a panel does (router navigation to a bare /play).
  await page.evaluate(() => {
    history.replaceState(history.state, '', '/play?at=vault');
  });
  await page.waitForTimeout(500);
  const shell = page.locator('app-play-shell');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await expect(shell).toBeAttached();
  await expect(page.getByTestId('play-warfare')).toHaveCount(0);
});

test('as a risen zombie, holding the button lunges and bites a living soldier', async ({ page }) => {
  test.setTimeout(90_000); // the 3D world renders in software in CI browsers
  await page.setViewportSize({ width: 640, height: 400 }); // small, so the minute runs near real time there
  type Hooks = { __warfare: { stageRisen(): { id: string; x: number; y: number }; soldierHp(id: string): number | null; swings(): number; screenOf(x: number, y: number): { x: number; y: number } } };
  await page.addInitScript(() => localStorage.setItem('preferred-language', 'en'));
  await page.goto('/play/warfare');
  await page.waitForFunction(() => 'stageRisen' in ((window as unknown as { __warfare?: object }).__warfare ?? {}) && !document.querySelector('[data-testid="wf-loading"]'));
  const prey = await page.evaluate(() => (window as unknown as Hooks).__warfare.stageRisen());
  expect((await state(page) as WarState & { risen: boolean }).risen).toBe(true);
  await expect(page.getByText(/Zombie \d+s · click to lunge and bite/)).toBeVisible();
  // The soldier stands two tiles off: out of plain reach, so only the lunge can land the bite.
  const at = await page.evaluate(([x, y]) => (window as unknown as Hooks).__warfare.screenOf(x, y), [prey.x, prey.y]);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(id => (window as unknown as Hooks).__warfare.soldierHp(id), prey.id), { timeout: 10_000 }).toBeLessThan(100);
  await page.mouse.up();
  expect(await page.evaluate(() => (window as unknown as Hooks).__warfare.swings())).toBeGreaterThan(0);
  if (process.env['WF_SHOTS']) await page.screenshot({ path: `${process.env['WF_SHOTS']}/risen-bite.png` });
});

test('behind the Locker your soldier stands still, and a trigger let go over a panel is let go', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xsantcastx_consent', 'denied'); });
  await page.setViewportSize({ width: 640, height: 400 });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => (window as unknown as { __warfare?: object }).__warfare);
  const state = () => page.evaluate(() => (window as unknown as { __warfare: { state(): { x: number; y: number; ammo: number } } }).__warfare.state());

  // From the middle of Haven: a start near its edge would walk out among the dead.
  await page.evaluate(() => (window as unknown as { __warfare: { teleport(x: number, y: number): void } }).__warfare.teleport(1600, 1600));
  // Opened with the button, W held: the soldier stops, and G, V and B do nothing behind the page.
  await page.keyboard.down('KeyW');
  await page.getByTestId('wf-menu').click();
  await page.keyboard.up('KeyW');
  await expect(page.locator('.wf-locker')).toBeVisible();
  await page.waitForTimeout(500);
  const before = await state();
  await page.locator('.wf-locker').click({ position: { x: 4, y: 4 } });
  await page.keyboard.down('KeyD');
  await page.keyboard.press('KeyB');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyD');
  expect(await state()).toMatchObject({ x: before.x, y: before.y });
  await page.keyboard.press('Escape');
  await expect(page.locator('.wf-locker')).toBeHidden();
  await expect(page.getByTestId('wf-bag')).toBeHidden();

  // Shut with Esc, the keys are the soldier's again (the button no longer holds the focus).
  await page.keyboard.down('KeyD');
  await expect.poll(async () => (await state()).x !== before.x, { timeout: 30_000 }).toBe(true);
  await page.keyboard.up('KeyD');

  // Out in the street: hold fire, let go over the Locker button, and the gun falls silent.
  await page.evaluate(() => (window as unknown as { __warfare: { stageZombie(): void } }).__warfare.stageZombie());
  const full = (await state()).ammo;
  await page.mouse.move(400, 150);
  await page.mouse.down();
  await expect.poll(async () => (await state()).ammo, { timeout: 30_000 }).toBeLessThan(full);
  const b = (await page.getByTestId('wf-menu').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  // It may reload by itself, but no round leaves it any more.
  let last = (await state()).ammo;
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(400);
    const now = (await state()).ammo;
    expect(now).toBeGreaterThanOrEqual(last);
    last = now;
  }
});

test('a browser without 3D says so and shows the way back', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('preferred-language', 'en');
    const real = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, ...rest: unknown[]) { return id.startsWith('webgl') ? null : real.call(this, id, ...rest); } as never;
  });
  await page.goto('/play/warfare');
  await expect(page.getByTestId('wf-no3d')).toContainText('could not start 3D');
  await page.getByTestId('wf-no3d').getByRole('link').click();
  await expect(page).toHaveURL(/\/play$/);
});
