/**
 * The Hall of Fame's statue: Poly Haven's CC0 "Gothic Statue" cut down to game size (28k to about 7k triangles,
 * 512 px textures, meshopt), for client/fame3d.ts.
 *
 *   node scripts/warfare-forge/imports/statue.mjs <folder with the 1k glTF download> <out.glb>
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const bin = execFileSync('npx', ['-y', '-p', '@gltf-transform/cli@4', '-c', 'command -v gltf-transform'], { encoding: 'utf8' }).trim();
const require = createRequire(join(dirname(bin), '..', '@gltf-transform', 'cli', 'package.json'));
const load = name => import(pathToFileURL(require.resolve(name)).href);
const { NodeIO } = await load('@gltf-transform/core');
const { ALL_EXTENSIONS } = await load('@gltf-transform/extensions');
const { weld, simplify, textureCompress, prune, dedup, meshopt } = await load('@gltf-transform/functions');
const { MeshoptEncoder, MeshoptSimplifier } = await load('meshoptimizer');
const sharp = (await load('sharp')).default;
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;

const [from, to] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(join(from, 'gothic_statue.gltf'));
await doc.transform(
  dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.25, error: 0.01 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 82 }),
  prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
await io.write(to, doc);
const tris = doc.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + p.getIndices().getCount() / 3, 0);
console.log(`${to}: ${tris} triangles`);
