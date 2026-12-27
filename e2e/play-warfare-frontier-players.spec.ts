/**
 * play-warfare-frontier-players.spec.ts — two real players: Ann puts her base online, Bob raids the copy, and Ann
 * hears of it when she comes back, with her own base just as she left it. Sign-in and database are the local stand-in
 * (shared/cloud-save/fake-cloud.ts); the real rules are tried by scripts/firestore-rules/frontier-bases.mjs.
 */
import { expect, type Page, test } from '@playwright/test';

interface World { wins: number; draft: string[] | null; bases: { id: string; salvage: number; beaten?: boolean; mutations: Record<string, number> }[]; buildings: { owner: string; kind: string; level: number; hp: number }[]; units: { owner: string }[] }
interface Hooks { world(): World; run(secs: number, auto?: boolean): void; draw(dt?: number): unknown; hold(on: boolean): void; land(id: number): void; meet(): Promise<void> }
const call = <T, A = undefined>(page: Page, fn: (h: Hooks, a: A) => T, a?: A) => page.evaluate(`(${fn.toString()})(window.__frontier, ${JSON.stringify(a ?? null)})`) as Promise<Awaited<T>>;
const press = (page: Page, id: string) => page.evaluate(t => (document.querySelector(`[data-testid="${t}"]`) as HTMLElement).click(), id);
const slow = { timeout: 45_000 };
const shot = async (page: Page, name: string) => { if (process.env['SHOTS']) { await call(page, h => { for (let i = 0; i < 4; i++) h.draw(0.4); }); await page.screenshot({ path: `${process.env['SHOTS']}/${name}.png`, timeout: 60_000 }); } };

/** This browser is now somebody else's: their own save, their own account, the same cloud. */
async function become(page: Page, who: string): Promise<void> {
  await page.evaluate(id => {
    const was = localStorage.getItem('eclipse-cloud-fake') ?? 'nobody', keys = ['xw.frontier', 'xw.frontier.online', 'xw.frontier.players', 'eclipse-cloud-fake-session'];
    sessionStorage.setItem('swap', JSON.stringify({ was, id, keys }));
  }, who);
  await page.reload();
  await page.locator('[data-testid=fr-side-human], [data-testid=fr-purse]').first().waitFor({ timeout: 90_000 });
  await call(page, h => h.hold(true));
}
async function settle(page: Page, side: string, jobs: string[]): Promise<void> {
  await press(page, `fr-side-${side}`);
  await call(page, h => { h.land(0); h.run(3); const w = h.world(); w.wins = 1; w.bases.find(b => b.id === 'me')!.salvage = 5000; h.run(0.1); });
  for (const j of jobs) {
    await press(page, 'fr-build');
    await expect(page.getByTestId(`fr-b-${j}`)).toBeVisible(slow);
    await press(page, `fr-b-${j}`);
    await expect(page.getByTestId('fr-put')).toBeVisible(slow);
    await press(page, 'fr-put');
    await expect(page.getByTestId('fr-build')).toBeVisible(slow);
  }
  await call(page, h => h.run(8));
  await press(page, 'fr-army');
  await expect(page.getByTestId('fr-u-0')).toBeVisible(slow);
  for (let i = 0; i < 6; i++) await press(page, 'fr-u-0');
  await call(page, h => h.run(20));
  await press(page, 'fr-back');
  await expect(page.getByTestId('fr-attack')).toBeVisible(slow);
}
async function goOnline(page: Page, name: string): Promise<void> {
  await call(page, h => h.meet());
  await press(page, 'fr-attack');
  await expect(page.getByTestId('fr-net')).toBeVisible(slow);
  await press(page, 'fr-net');
  await expect(page.getByTestId('fr-net-plate')).toBeVisible(slow);
  await shot(page, `${name}-ask`);
  await press(page, 'fr-net-go');
  await expect(page.getByTestId('fr-net-off')).toBeVisible(slow);
  await shot(page, `${name}-on`);
  await press(page, 'fr-net-close');
}
const cloud = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('eclipse-cloud-fake-db') ?? '{}') as Record<string, Record<string, unknown>>);
const mine = (page: Page) => call(page, h => h.world().buildings.filter(b => b.owner === 'me').map(b => `${b.kind} ${b.level} ${b.hp > 0}`).sort());

for (const [w, h, lang] of [[1280, 720, 'en'], [390, 844, 'es'], [667, 375, 'es']] as const) test(`a player raids the copy of another player's base, at ${w} by ${h}`, async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [], tag = `players-${w}`;
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: w, height: h });
  await page.addInitScript(l => {
    localStorage.setItem('preferred-language', l);
    localStorage.setItem('xsantcastx_consent', 'denied');
    if (!localStorage.getItem('eclipse-cloud-fake')) localStorage.setItem('eclipse-cloud-fake', 'ann');
    const swap = JSON.parse(sessionStorage.getItem('swap') ?? 'null') as { was: string; id: string; keys: string[] } | null;
    if (!swap) return;
    sessionStorage.removeItem('swap');
    for (const k of swap.keys) {
      const now = localStorage.getItem(k), theirs = localStorage.getItem(`${swap.id}/${k}`);
      if (now !== null) localStorage.setItem(`${swap.was}/${k}`, now);
      if (theirs === null) localStorage.removeItem(k); else localStorage.setItem(k, theirs);
    }
    localStorage.setItem('eclipse-cloud-fake', swap.id);
  }, lang);
  await page.goto('/play/warfare?mode=base');
  await page.getByTestId('fr-side-human').waitFor({ timeout: 90_000 });
  await call(page, x => x.hold(true));

  await settle(page, 'hive', ['mine', 'small', 'gun', 'gun']);
  // Before the database has answered nobody is asked to sign in.
  await press(page, 'fr-attack');
  await expect(page.getByTestId('fr-foe-b1')).toBeVisible(slow);
  await expect(page.getByTestId('fr-net')).toHaveCount(0);
  await press(page, 'fr-back');
  await goOnline(page, `${tag}-ann`);
  const row = (await cloud(page))['frontier-bases/ann'];
  expect(Object.keys(row).sort()).toEqual(['b', 'm', 'side', 'u', 'updated', 'wins']);
  const before = await mine(page);

  await become(page, 'bob');
  await settle(page, 'human', ['mine', 'small', 'gun']);
  await goOnline(page, `${tag}-bob`);
  await call(page, x => { x.run(0.1); });
  const ann = page.getByTestId('fr-foe-p:ann');
  await expect(ann).toBeVisible(slow);
  await shot(page, `${tag}-foes`);
  // Bots are all still there, and every card is on the screen and holds its words.
  for (const b of ['b1', 'b2', 'b3', 'b4']) await expect(page.getByTestId(`fr-foe-${b}`)).toBeVisible(slow);
  expect(await page.evaluate(([W, H]) => [...document.querySelectorAll('.fr-foot button')].flatMap(e => { const r = e.getBoundingClientRect(); return [
    ...(r.left < 0 || r.top < 0 || r.right > W + 0.5 || r.bottom > H + 0.5 || r.width < 43.5 || r.height < 43.5 ? [`button ${(e as HTMLElement).innerText}`] : []),
    ...[...e.children].filter(c => { const k = c.getBoundingClientRect(); return k.width > 0 && (k.left < r.left - 0.5 || k.right > r.right + 0.5 || k.bottom > r.bottom + 0.5); }).map(c => `inside ${c.textContent}`)]; }), [w, h])).toEqual([]);

  await call(page, x => { const u = x.world().buildings.find(b => b.owner === 'p:ann')!; u.hp = 5; });
  await press(page, 'fr-foe-p:ann');
  await call(page, x => { for (let i = 0; i < 90 && !x.world().draft; i++) x.run(1, false); });
  expect(await call(page, x => ({ wins: x.world().wins, beaten: x.world().bases.find(b => b.id === 'p:ann')?.beaten }))).toEqual({ wins: 2, beaten: true });
  await expect.poll(async () => (await cloud(page))['frontier-bases/ann/raids/bob']?.['won'], slow).toBe(true);

  await become(page, 'ann');
  await expect(page.getByTestId('fr-visits')).toBeVisible(slow);
  await shot(page, `${tag}-visits`);
  expect(await mine(page)).toEqual(before);
  expect((await cloud(page))['frontier-bases/ann/raids/bob']).toBeUndefined();
  await press(page, 'fr-away-go');
  await expect(page.getByTestId('fr-attack')).toBeVisible(slow);
  await press(page, 'fr-attack');
  await expect(page.getByTestId('fr-foe-p:bob').locator('.fr-real')).toHaveText(lang === 'es' ? '¡Te atacó!' : 'Raided you!', slow);
  await shot(page, `${tag}-revenge`);

  // Off the map again: the copy is gone, the base is not.
  await press(page, 'fr-net');
  await press(page, 'fr-net-off');
  await expect(page.getByTestId('fr-net-go')).toBeVisible(slow);
  expect((await cloud(page))['frontier-bases/ann']).toBeUndefined();
  expect(await mine(page)).toEqual(before);
  expect(errors).toEqual([]);
});
