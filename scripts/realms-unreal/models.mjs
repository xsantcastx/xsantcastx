// The 3D models Eclipse Realms uses, as plain glTF: no meshopt, no WebP, neither of which Unreal's list of extensions names.
// Needs its own packages, kept out of the site's: in a scratch folder,
//   npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
// then: GLTF=<scratch folder> node scripts/realms-unreal/models.mjs <out folder>
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const out = process.argv[2];
if (!out || !process.env.GLTF) throw new Error('GLTF=<folder with the packages> node models.mjs <out folder>');
const need = createRequire(join(resolve(process.env.GLTF), 'x.js'));
const { NodeIO } = need('@gltf-transform/core'), { ALL_EXTENSIONS } = need('@gltf-transform/extensions'), { dequantize, textureCompress } = need('@gltf-transform/functions');
const { MeshoptDecoder } = need('meshoptimizer'), sharp = need('sharp');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

// Who is drawn with what: realm3d/people.ts is the one place that says so.
const people = readFileSync('src/app/play/realm3d/people.ts', 'utf8'), forge = 'src/assets/warfare/models';
const block = n => people.match(new RegExp(`const ${n}\\b[^=]*= \\[([\\s\\S]*?)\\n?\\];`))[1];
const worn = [...new Set([...(block('HERO') + block('FOLK')).matchAll(/'([\w-]+)'/g)].map(m => m[1]))];
const catalogue = JSON.parse(readFileSync('src/assets/warfare/items.json', 'utf8'));
const jobs = readdirSync('src/assets/realms3d').filter(f => f.endsWith('.glb')).map(f => [`src/assets/realms3d/${f}`, `props/${f}`]);
for (const c of ['player', 'trader', 'form_wolf', 'form_spider', 'form_bat', 'walker', 'runner', 'bloated', 'brute']) jobs.push([`${forge}/characters/${c}.glb`, `characters/${c}.glb`]);
const items = Array.isArray(catalogue) ? catalogue : catalogue.items ?? catalogue;
for (const id of worn) {
  const row = Array.isArray(items) ? items.find(i => i.id === id) : items[id], file = row?.glb ?? row?.model ?? `items/${id}.glb`;
  jobs.push([file.startsWith('src/') ? file : `${forge}/${file.replace(/^.*models\//, '')}`, `worn/${id}.glb`]);
}

let bytes = 0, clips = 0;
for (const [from, to] of jobs) {
  const doc = await io.read(from);
  await doc.transform(dequantize(), textureCompress({ encoder: sharp, targetFormat: 'png' }));
  for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|webp|quantization/.test(e.extensionName)) e.dispose();
  const file = join(out, to);
  mkdirSync(dirname(file), { recursive: true });
  await io.write(file, doc);
  bytes += statSync(file).size; clips += doc.getRoot().listAnimations().length;
}
for (const s of ['color', 'form']) writeFileSync(join(out, `surfaces-${s}.png`), await sharp(`src/assets/realms3d/surfaces-512-${s}.webp`).png().toBuffer());
console.log(`${jobs.length} models, ${clips} clips, ${(bytes / 1e6).toFixed(0)} MB`);
