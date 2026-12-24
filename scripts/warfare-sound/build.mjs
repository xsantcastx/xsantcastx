/**
 * build.mjs — render every Warfare sound to src/assets/warfare/sounds/<name>-<take>.mp3 (needs ffmpeg).
 *   node scripts/warfare-sound/build.mjs              all of them
 *   node scripts/warfare-sound/build.mjs groan bite   just these
 *   node scripts/warfare-sound/build.mjs --check      files, takes and the bank in the client agree (no ffmpeg)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fadeOut, normalise, rng, SR } from './dsp.mjs';
import { RECIPES } from './sounds.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const out = join(root, 'src/assets/warfare/sounds');
/** Everything a player downloads for sound, on the first click. */
const BUDGET_KB = 900;
/** The sounds marked `later` in sound-bank.ts, a group at a time as the war first calls for them; no one visit meets them all.
 *  960 since the six creatures: their 50 KB come only when one of them is near.
 *  1070 since the robots: the same, 110 KB that only a battle with machines in sight fetches. */
const LATER_KB = 1070;
const files = Object.entries(RECIPES).flatMap(([name, [takes]]) => Array.from({ length: takes }, (_, i) => `${name}-${i}.mp3`));

if (process.argv.includes('--check')) {
  const bank = readFileSync(join(root, 'src/app/warfare/client/sound-bank.ts'), 'utf8');
  const declared = Object.fromEntries([...bank.matchAll(/^ {2}(\w+): \{ takes: (\d+)/gm)].map(m => [m[1], Number(m[2])]));
  const wrong = [];
  for (const n of new Set([...Object.keys(RECIPES), ...Object.keys(declared)])) if (RECIPES[n]?.[0] !== declared[n]) wrong.push(`${n}: recipe has ${RECIPES[n]?.[0] ?? 'none'}, sound-bank.ts has ${declared[n] ?? 'none'}`);
  for (const f of files) if (!existsSync(join(out, f))) wrong.push(`${f} is missing: run node scripts/warfare-sound/build.mjs`);
  const have = existsSync(out) ? readdirSync(out).filter(f => f.endsWith('.mp3')) : [];
  for (const f of have) if (!files.includes(f)) wrong.push(`${f} has no recipe`);
  const player = ['sound', 'machine-sound'].map(f => readFileSync(join(root, `src/app/warfare/client/${f}.ts`), 'utf8')).join('\n');
  for (const n of Object.keys(RECIPES)) if (!n.startsWith('shot_') && !player.includes(`'${n}'`)) wrong.push(`${n} is never played: use it in client/sound.ts (or machine-sound.ts) or remove it`);
  const late = new Set([...bank.matchAll(/^ {2}(\w+): \{.*\blater: '/gm)].map(m => m[1]));
  const size = later => Math.round(have.filter(f => late.has(f.replace(/-\d+\.mp3$/, '')) === later).reduce((n, f) => n + statSync(join(out, f)).size, 0) / 1024);
  const kb = size(false), lateKb = size(true);
  if (lateKb > LATER_KB) wrong.push(`${lateKb} KB of later sounds is over their ${LATER_KB} KB budget`);
  if (kb > BUDGET_KB) wrong.push(`${kb} KB of sound is over the ${BUDGET_KB} KB budget`);
  if (wrong.length) { console.error(`✗ warfare-sound\n  ${wrong.join('\n  ')}`); process.exit(1); }
  console.log(`✓ warfare-sound: ${files.length} files, ${kb} KB of ${BUDGET_KB}, ${lateKb} KB of ${LATER_KB} fetched later`);
  process.exit(0);
}

/** Write samples as `<file>.mp3` beside the other sounds. At 32 kbit and under an mp3 holds nothing past 10 kHz, so it is written at half the rate. */
export function encode(file, pcm, kbps = 56) {
  mkdirSync(out, { recursive: true });
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-ar', String(kbps > 32 ? SR : SR / 2), '-b:a', `${kbps}k`, join(out, `${file}.mp3`)], { input: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength) });
  if (r.status !== 0) { console.error(String(r.stderr)); process.exit(1); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv.slice(2);
  let seed = 1, n = 0;
  for (const [name, [takes, make, kbps]] of Object.entries(RECIPES)) {
    for (let i = 0; i < takes; i++) {
      seed += 7919;
      // A null recipe is a recording (recordings.mjs, cut.mjs): never rendered.
      if (!make || (only.length && !only.includes(name))) continue;
      encode(`${name}-${i}`, fadeOut(normalise(make(rng(seed), i))), kbps);
      n++;
    }
  }
  console.log(`rendered ${n} files to src/assets/warfare/sounds`);
}
