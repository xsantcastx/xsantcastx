/**
 * GLB helpers for mocap.py and clips.py, on @gltf-transform (fetched by npx, like forge.py's compress step).
 *
 *   node glb_clips.mjs unpack in.glb out.glb           meshopt off, so Blender and numpy can read it
 *   node glb_clips.mjs graft model.glb clips.glb       put clips.glb's animations into model.glb (same
 *                                                      name replaces), bones matched by name; the mesh,
 *                                                      textures and other clips are kept as they are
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
const { copyToDocument, resample, meshopt } = await load('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder } = await load('meshoptimizer');
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'unpack') {
  const doc = await io.read(a);
  for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose();
  await io.write(b, doc);
} else if (cmd === 'graft') {
  const doc = await io.read(a), from = await io.read(b);
  const bones = new Map(doc.getRoot().listNodes().map(n => [n.getName(), n]));
  await from.transform(resample({ tolerance: 2e-4 }));
  // Blender counts frames from 1; start every clip at 0 or a loop holds its first frame twice.
  const times = [...new Set(from.getRoot().listAnimations().flatMap(c => c.listSamplers().map(s => s.getInput())))];
  const t0 = Math.min(...times.map(t => t.getElement(0, [])[0]));
  for (const t of times) t.setArray(t.getArray().map(x => x - t0));
  const buffer = doc.getRoot().listBuffers()[0];
  for (const clip of from.getRoot().listAnimations()) {
    for (const old of doc.getRoot().listAnimations()) {
      if (old.getName() !== clip.getName()) continue;
      const data = old.listSamplers().flatMap(s => [s.getInput(), s.getOutput()]);
      for (const s of old.listSamplers()) s.dispose();
      for (const c of old.listChannels()) c.dispose();
      old.dispose();
      for (const x of data) if (x && x.listParents().every(p => p === doc.getRoot())) x.dispose();
    }
    const out = doc.createAnimation(clip.getName());
    const accessors = [...new Set(clip.listSamplers().flatMap(s => [s.getInput(), s.getOutput()]))];
    const copied = copyToDocument(doc, from, accessors);
    for (const x of copied.values()) if (x.propertyType === 'Accessor') x.setBuffer(buffer);
    for (const ch of clip.listChannels()) {
      const bone = bones.get(ch.getTargetNode().getName());
      if (!bone) throw new Error(`${a} has no bone ${ch.getTargetNode().getName()}`);
      const s = ch.getSampler();
      const sampler = doc.createAnimationSampler().setInput(copied.get(s.getInput())).setOutput(copied.get(s.getOutput())).setInterpolation(s.getInterpolation());
      out.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(bone).setTargetPath(ch.getTargetPath()).setSampler(sampler));
    }
  }
  // Blender writes every bone's position and scale into every clip; the ones that never leave rest only
  // cost bytes (about two thirds of all channels), and three.js already falls back to rest without them.
  for (const clip of doc.getRoot().listAnimations()) {
    for (const ch of clip.listChannels()) {
      const node = ch.getTargetNode(), s = ch.getSampler();
      const rest = { translation: node.getTranslation(), rotation: node.getRotation(), scale: node.getScale() }[ch.getTargetPath()];
      const keys = s.getOutput(), v = [];
      let still = true;
      for (let i = 0; still && i < keys.getCount(); i++) {
        keys.getElement(i, v);
        const sign = ch.getTargetPath() === 'rotation' && v.reduce((n, x, k) => n + x * rest[k], 0) < 0 ? -1 : 1;
        still = v.every((x, k) => Math.abs(sign * x - rest[k]) < 2e-4);
      }
      if (still) { ch.dispose(); s.dispose(); }
    }
  }
  for (const x of doc.getRoot().listBuffers()) if (x !== buffer) x.dispose();
  await doc.transform(meshopt({ encoder: MeshoptEncoder }));
  await io.write(a, doc);
} else throw new Error('usage: glb_clips.mjs unpack|graft a.glb b.glb');
