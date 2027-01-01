/**
 * export-game.mjs: writes Eclipse Realms' world and rules as JSON for the Unreal version. It reads the game's own code, so
 * what it writes is what the browser game plays. Run it again after the game changes.
 *   node scripts/realms-unreal/export-game.mjs <out folder>
 * Needs Playwright's Chromium (the names of the objects come from sprites, which need a canvas).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const out = process.argv[2];
if (!out) { console.error('usage: node export-game.mjs <out folder>'); process.exit(1); }
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');
const js = (await build({ entryPoints: [join(here, 'game-page.ts')], bundle: true, write: false, format: 'iife', logLevel: 'error', tsconfigRaw: { compilerOptions: { experimentalDecorators: true } } })).outputFiles[0].text;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const page = await browser.newPage();
  page.on('pageerror', e => console.error('page:', e.message));
  await page.addScriptTag({ content: js });
  const save = (name, data) => { const p = join(out, name + '.json'); mkdirSync(dirname(p), { recursive: true }); const s = JSON.stringify(data); writeFileSync(p, s); return s.length; };
  const count = (kind, id, d) => console.log(kind.padEnd(6), id.padEnd(30), `${d.size.join('x')} tiles, ${d.things.length} things, ${d.spawns.length} creatures, ${d.stalls.length} stations`);
  for (const id of await page.evaluate(() => window.realms.lands())) { const d = await page.evaluate(i => window.realms.land(i), id); save(`lands/${id}`, d); count('land', id, d); }
  for (const id of await page.evaluate(() => window.realms.floors())) { const d = await page.evaluate(i => window.realms.floor(i), id); save(`floors/${id}`, d); count('floor', id, d); }
  for (const [name, d] of Object.entries(await page.evaluate(() => window.realms.tables()))) console.log('table ', name.padEnd(30), save(name, d), 'bytes');
} finally { await browser.close(); }
