/**
 * cut.mjs — make the recorded sounds from their downloaded sources (recordings.mjs), levelled like the made ones.
 *   node scripts/warfare-sound/cut.mjs <download folder> [names…]
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { drive as squash, fadeOut, filter, mix, normalise, seamless, SR } from './dsp.mjs';
import { encode } from './build.mjs';
import { CUTS } from './recordings.mjs';

const [dir, ...only] = process.argv.slice(2);
if (!dir) { console.error('usage: node scripts/warfare-sound/cut.mjs <download folder> [names…]'); process.exit(1); }
/** Samples of `file` from second `from` to `to`, mono; `rate` above 1 is higher and shorter. */
function read(file, from, to, rate = 1) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', join(dir, file), '-ss', String(from), '-to', String(to), '-af', `aresample=${SR},asetrate=${Math.round(SR * rate)},aresample=${SR}`, '-ac', '1', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  if (r.status !== 0 || !r.stdout.length) { console.error(`${file}\n${r.stderr}`); process.exit(1); }
  return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length));
}

for (const [name, takes] of Object.entries(CUTS)) {
  if (only.length && !only.includes(name)) continue;
  for (const [i, [file, from, to, { rate = 1, hp, lp, drive = 0, rise = 0, fade = 0.03, loop = false, layers = [], kbps } = {}]] of takes.entries()) {
    let pcm = read(file, from, to, rate);
    if (hp) pcm = filter(pcm, 'hp', hp);
    if (lp) pcm = filter(pcm, 'lp', lp);
    if (drive) pcm = squash(normalise(pcm, 1), drive);
    if (layers.length) {
      const more = layers.map(([f, a, b, { at = 0, gain = 1, rate: r = 1 } = {}]) => [fadeOut(normalise(read(f, a, b, r)), 0.1), gain, at]);
      pcm = mix(Math.max(pcm.length / SR, ...more.map(([l, , at]) => at + l.length / SR)), [normalise(pcm)], ...more);
    }
    if (rise) pcm = pcm.map((v, k) => v * Math.min(1, k / SR / rise));
    if (loop) encode(`${name}-${i}`, normalise(seamless(pcm, 10)), 40);
    else encode(`${name}-${i}`, fadeOut(normalise(pcm), fade), kbps);
  }
}
