/**
 * models.mjs: brings Poly Haven's CC0 models (https://polyhaven.com/license) down to game size.
 *   cd scripts/warfare-world && npm i && node models.mjs [name ...]
 * For each entry of models.json: fetch, keep the parts asked for, stand them on the ground at the middle, join them into
 * one mesh with one material, simplify, shrink the pictures, write src/assets/warfare/world/<name>.glb.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { clearNodeTransform, dedup, flatten, getBounds, join as joinMeshes, prune, quantize, simplify, textureCompress, transformMesh, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, '../../src/assets/warfare/world');
const cache = join(process.env.POLYHAVEN_CACHE ?? tmpdir(), 'models');
const get = async url => { const r = await fetch(url, { headers: { 'User-Agent': 'asset-fetch/1.0' } }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r; };

async function source(id) {
  const dir = join(cache, id), main = join(dir, id + '.gltf');
  if (existsSync(main)) return main;
  const file = (await (await get(`https://api.polyhaven.com/files/${id}`)).json()).gltf['1k'].gltf;
  for (const [name, { url }] of Object.entries({ ...file.include, [id + '.gltf']: file })) {
    const p = join(dir, name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, Buffer.from(await (await get(url)).arrayBuffer()));
  }
  return main;
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), only = process.argv.slice(2);
await MeshoptSimplifier.ready;
for (const m of JSON.parse(readFileSync(join(here, 'models.json'), 'utf8')).models) {
  if (only.length && !only.includes(m.name)) continue;
  const doc = await io.read(await source(m.id)), root = doc.getRoot(), scene = root.listScenes()[0];
  await doc.transform(flatten());
  for (const n of root.listNodes()) if (m.nodes && n.getMesh() && !m.nodes.includes(n.getName())) n.dispose();
  for (const n of root.listNodes()) if (n.getMesh()) clearNodeTransform(n);
  const { min, max } = getBounds(scene), k = m.size ? m.size / Math.max(...max.map((v, i) => v - min[i])) : 1;
  const move = [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, -k * (min[0] + max[0]) / 2, -k * (m.keepY ? 0 : min[1]), -k * (min[2] + max[2]) / 2, 1];
  const seen = new Set();
  for (const n of root.listNodes()) { const mesh = n.getMesh(); if (mesh && !seen.has(mesh)) { seen.add(mesh); transformMesh(mesh, move); } }
  await doc.transform(prune(), dedup(), joinMeshes(), weld());
  const tris = () => root.listMeshes().flatMap(x => x.listPrimitives()).reduce((s, p) => s + p.getIndices().getCount() / 3, 0), before = tris();
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, m.tris / before), error: 0.2, lockBorder: false }));
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [m.px, m.px], quality: 82 }), quantize());
  const glb = await io.writeBinary(doc);
  writeFileSync(join(out, m.name + '.glb'), glb);
  const b = getBounds(root.listScenes()[0]);
  console.log(m.name, `${before} -> ${Math.round(tris())} tris, ${root.listMeshes().flatMap(x => x.listPrimitives()).length} parts,`, Math.round(glb.length / 1024), 'KB,', b.max.map((v, i) => (v - b.min[i]).toFixed(2)).join(' x '), 'm', root.listMaterials().map(x => x.getAlphaMode()).join());
}
