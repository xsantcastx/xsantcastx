/**
 * play-warfare-places.ts — walking the one world in a browser test (sim/places.ts): Haven, its four gates, the way home,
 * and a soldier with something to lose. Not a spec: the Warfare specs share it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';

export type Trip = 'raid' | 'siege' | 'battle' | 'base';
export const TRIPS: readonly Trip[] = ['raid', 'siege', 'battle', 'base'];
/** What the address calls them. */
export const IN_URL: Record<Trip, string> = { raid: 'raid', siege: 'zombies', battle: 'battle', base: 'base' };

export interface Prompt { x0: number; y0: number; x1: number; y1: number; hold: boolean }
interface Hooks {
  state(): { x: number; y: number; inSafe: boolean; alive: boolean; scrap: number };
  goGate(to: Trip): void;
  prompts(): Prompt[];
}
type Win = { __warfare?: Hooks; __frontier?: object };
export const call = <T>(page: Page, fn: (h: Hooks) => T) => page.evaluate(`(${fn.toString()})(window.__warfare)`) as Promise<T>;

interface Save {
  scrap: number; items?: { id: string; qty: number }[]; skills?: { xp: number; got: string[] };
  stash?: { pages?: unknown }; season?: { pts: number }; [k: string]: unknown;
}
/**
 * Somebody who played before the gates were there (2026-12): `xw.profile`, `xw.frontier` and `xw.build` as that version
 * wrote them. Never rewrite the file to make a test pass: it is what players have on their devices.
 */
export const OLD: { profile: Save; frontier: { at: number; w: { wins: number } }; build: { weapon: string; atts: Record<string, string> } } =
  JSON.parse(readFileSync(join(__dirname, 'fixtures/warfare-old-player.json'), 'utf8'));

/** English, no consent bar, and nothing really drawn: what is asked of WebGL is counted, not carried out, so frames are quick. */
export async function quick(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('preferred-language', 'en');
    localStorage.setItem('xsantcastx_consent', 'denied');
    const gl = WebGL2RenderingContext.prototype as unknown as Record<string, () => void>;
    for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) gl[f] = () => undefined;
  });
}

/** This browser belongs to that old player. Written once: what the game saves afterwards stays. */
export async function oldPlayer(page: Page): Promise<void> {
  await page.addInitScript(old => {
    if (localStorage.getItem('xw.profile')) return;
    localStorage.setItem('xw.profile', JSON.stringify(old.profile));
    localStorage.setItem('xw.frontier', JSON.stringify({ ...old.frontier, at: Date.now() }));
    localStorage.setItem('xw.build', JSON.stringify(old.build));
  }, OLD);
}

export const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('xw.profile') ?? 'null') as Save | null);
/** What a soldier would miss: everything carried and stored, and the skills taken. Pay goes up on a trip, so it is looked at apart. */
export const belongings = (s: Save | null) => ({
  items: (s?.items ?? []).map(i => `${i.id}:${i.qty}`).sort(), got: s?.skills?.got ?? [], stash: s?.stash,
});
/** A trip where you fight with a copy may add pay to the save, and touches nothing else on it (sim/trip.ts). */
export function onlyPaid(before: Save | null, after: Save | null): void {
  const rest = (s: Save | null) => ({ ...s, scrap: 0, season: null, skills: { ...s?.skills, xp: 0 } });
  expect(rest(after)).toEqual(rest(before));
  expect(after!.scrap).toBeGreaterThanOrEqual(before!.scrap);
  expect(after!.season?.pts ?? 0).toBeGreaterThanOrEqual(before!.season?.pts ?? 0); // helping your side counts for the season
  expect(after!.skills?.xp ?? 0).toBeGreaterThanOrEqual(before!.skills?.xp ?? 0);
}

/** Standing in Haven, the game answering. */
export async function inHaven(page: Page): Promise<void> {
  await page.waitForFunction(() => location.pathname === '/play/warfare' && !location.search && 'state' in ((window as unknown as Win).__warfare ?? {}), null, { timeout: 60_000 });
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
  expect(await call(page, h => { const s = h.state(); return { alive: s.alive, inSafe: s.inSafe }; })).toEqual({ alive: true, inSafe: true });
}

/** There: the address says so and that place's own first screen is up. */
export async function there(page: Page, to: Trip): Promise<void> {
  await expect.poll(() => new URL(page.url()).search, { timeout: 30_000 }).toBe(`?mode=${IN_URL[to]}`);
  expect(new URL(page.url()).pathname).toBe('/play/warfare');
  if (to === 'base') { await page.locator('[data-testid=fr-side-hive], [data-testid=fr-purse]').first().waitFor({ timeout: 90_000 }); return; }
  await expect(page.getByTestId('wf-loading')).toBeHidden({ timeout: 60_000 });
  await expect(page.getByTestId({ raid: 'wf-raid-ready', siege: 'wf-eager', battle: 'wf-side-humans' }[to])).toBeVisible({ timeout: 30_000 });
}

/** Up to a gate and through it with the use key. */
export async function through(page: Page, to: Trip): Promise<void> {
  await page.evaluate(t => (window as unknown as Required<Win>).__warfare.goGate(t), to);
  await expect.poll(() => call(page, h => h.prompts().length), { timeout: 20_000 }).toBeGreaterThan(0);
  await page.keyboard.press('KeyE');
  await there(page, to);
}

/** The way home that place shows before anything has happened there. */
export async function home(page: Page, from: Trip): Promise<void> {
  if (from === 'base') await page.getByTestId('fr-exit').click();
  else if (from === 'raid') await page.getByTestId('wf-home').click();
  else { await page.getByTestId('wf-menu').click(); await page.getByTestId('wf-leave').click(); }
  await inHaven(page);
}
