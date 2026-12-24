/**
 * play-warfare-machines.spec.ts — the machines in the browser: nothing of theirs is fetched until the first is about, each
 * is drawn through every move it has without a broken shader, they fall and lie there, one can kill you and is named for it,
 * and twenty-four of them on a phone keep to the drawing budget.
 */
import { expect, type Page, test } from '@playwright/test';

type Kind = 'android' | 'drone' | 'sentinel' | 'mender' | 'colossus';
interface Hooks {
  stageMachines(kinds?: Kind[], far?: number): number[]; machinesGo(): void; machineDoes(kind: Kind, what: string): void; hurt(n: number): void; killedWith(): string | null; setClock(s: number): void;
  machines(): { ready: boolean; real: string[]; wrecks: number; at: { kind: Kind; feet: { x: number; z: number; up: number }[] }[] };
}
const call = <T, A = null>(page: Page, fn: (h: Hooks, a: A) => T, arg: A = null as A) => page.evaluate(`(${fn.toString()})(window.__warfare, ${JSON.stringify(arg)})`) as Promise<T>;
const start = async (page: Page) => {
  await page.addInitScript(() => { localStorage.setItem('preferred-language', 'en'); localStorage.setItem('xw.guide', '7'); });
  await page.goto('/play/warfare');
  await page.waitForFunction(() => { const w = window as unknown as Record<string, unknown>; return w['__warfare'] && w['__warfareCity'] && w['__warfareModels']; }, null, { timeout: 60_000 });
  const consent = page.getByRole('button', { name: /essential only/i });
  if (await consent.isVisible()) await consent.click();
};

test.describe('on a small screen', () => {
  // Small, so software WebGL (CI, sandboxes) keeps the war near real time.
  test.use({ viewport: { width: 640, height: 400 } });

  test('the machines arrive when the first is about, make their moves, break down, and can kill you', async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [], models: string[] = [], sounds: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (/shader|THREE\./i.test(m.text()) && m.type() === 'error') errors.push(m.text()); });
    page.on('request', r => {
      const name = r.url().split('/').pop()!;
      if (/^machine_.*\.glb/.test(name)) models.push(name);
      if (/^(servo|android_shot|sentinel_|drone_|weld|machine_).*\.mp3/.test(name)) sounds.push(name);
    });
    await start(page);
    await page.mouse.click(420, 200); // sound may start now
    await page.waitForTimeout(2500);
    expect(models).toEqual([]);
    expect(sounds).toEqual([]);

    await call(page, h => { h.setClock(600); h.stageMachines(['drone', 'colossus', 'sentinel', 'android'], 4); });
    await expect.poll(() => call(page, h => h.machines().ready), { timeout: 60_000 }).toBe(true);
    expect((await call(page, h => h.machines().real)).sort()).toEqual(['android', 'colossus', 'drone', 'mender', 'sentinel']);
    await expect.poll(() => new Set(sounds).size, { timeout: 30_000 }).toBeGreaterThan(10);

    // Every kind, every move it has, then its fall. One pair at a time, straight ahead where nothing hides them.
    for (const [kind, moves] of [['sentinel', ['boot', 'aim', 'shot']], ['colossus', ['boot', 'stomp', 'sweep']], ['mender', ['beam', 'mend']], ['drone', ['mark', 'shot']], ['android', ['shot']]] as const) {
      await call(page, (h, k) => { h.stageMachines([k], 3); h.hurt(-5000); }, kind);
      await expect.poll(() => call(page, h => h.machines().at.length), { timeout: 20_000 }).toBe(1);
      for (const what of moves) { await call(page, (h, [k, w]) => h.machineDoes(k, w), [kind, what] as const); await page.waitForTimeout(500); }
      const feet = await call(page, h => h.machines().at[0].feet);
      expect(feet.length).toBe(kind === 'sentinel' ? 4 : kind === 'colossus' ? 2 : 0);
      const lie = await call(page, h => h.machines().wrecks);
      await call(page, (h, k) => h.machineDoes(k, 'down'), kind);
      await expect.poll(() => call(page, h => h.machines().wrecks), { timeout: 20_000 }).toBe(lie + 1);
    }
    expect(errors).toEqual([]);

    // One shot of an android is enough now, and the death is laid to it (its line on the death screen is drawn from that).
    await call(page, h => { h.stageMachines(['android'], 3); h.hurt(95); h.machinesGo(); });
    await expect.poll(() => call(page, h => h.killedWith()), { timeout: 60_000 }).toBe('android');
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  test('twenty-four machines keep to the drawing budget', async ({ page }) => {
    test.setTimeout(120_000);
    // Draws are counted but not carried out: this checks what the game asks for, not a software GPU.
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype as unknown as Record<string, () => void>;
      for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) gl[f] = () => undefined;
    });
    await start(page);
    await call(page, h => { h.setClock(600); h.stageMachines(Array.from({ length: 24 }, (_, i) => (['android', 'drone', 'sentinel', 'mender', 'colossus'] as const)[i % 5]), 4); });
    await expect.poll(() => call(page, h => h.machines().ready), { timeout: 60_000 }).toBe(true);
    await page.waitForTimeout(1000);
    await call(page, h => { h.machineDoes('sentinel', 'aim'); h.machineDoes('colossus', 'stomp'); h.machineDoes('drone', 'mark'); h.machineDoes('mender', 'beam'); });
    await page.waitForTimeout(500);
    expect((await call(page, h => h.machines().at.length))).toBeGreaterThan(18);
    const frame = await page.evaluate(() => (window as unknown as { __warfareGl(): { calls: number; triangles: number } }).__warfareGl());
    console.log(`24 machines on a phone: ${frame.calls} draws, ${frame.triangles} triangles`);
    expect(frame.triangles).toBeGreaterThan(50_000);
    expect(frame.triangles).toBeLessThan(1_500_000);
    expect(frame.calls).toBeLessThan(400);
  });
});
