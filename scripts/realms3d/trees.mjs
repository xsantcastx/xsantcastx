/**
 * trees.mjs: grows Eclipse Realms' trees with ez-tree (MIT, github.com/dgreenheck/ez-tree), barked with Poly Haven scans (CC0).
 *   cd scripts/realms3d && npm i && node trees.mjs [name ...]     (needs Playwright's Chromium; bark scans in $POLYHAVEN_CACHE/bark)
 * Each entry of trees.json becomes src/assets/realms3d/<name>.glb: one mesh of wood, one of leaves, its foot at the origin.
 */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, textureCompress, weld } from '@gltf-transform/functions';
import { build } from 'esbuild';
import sharp from 'sharp';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = dirname(fileURLToPath(import.meta.url)), cache = process.env.POLYHAVEN_CACHE ?? '/tmp/polyhaven', only = process.argv.slice(2);
const js = (await build({ entryPoints: [join(here, 'trees-page.js')], bundle: true, write: false, format: 'iife', loader: { '.png': 'dataurl', '.jpg': 'dataurl' } })).outputFiles[0].text;
const srv = createServer((q, r) => { if (q.url.startsWith('/bark/')) { r.end(readFileSync(join(cache, q.url))); return; } r.setHeader('content-type', q.url === '/p.js' ? 'text/javascript' : 'text/html'); r.end(q.url === '/p.js' ? js : '<script src="/p.js"></script>'); }).listen(0);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined }), page = await browser.newPage();
page.on('pageerror', e => console.error(e.message));
await page.goto(`http://localhost:${srv.address().port}/`);
await page.waitForFunction(() => window.ready);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const t of JSON.parse(readFileSync(join(here, 'trees.json'), 'utf8')).trees) {
  if (only.length && !only.includes(t.name)) continue;
  const { glb, tris } = await page.evaluate(s => window.grow(s), t), doc = await io.readBinary(Buffer.from(glb, 'base64'));
  await doc.transform(dedup(), prune(), weld(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 80 }), quantize());
  const out = await io.writeBinary(doc);
  writeFileSync(join(here, '../../src/assets/realms3d', t.name + '.glb'), out);
  console.log(t.name, tris.join(' + '), 'tris,', Math.round(out.length / 1024), 'KB');
}
await browser.close(); srv.close();
