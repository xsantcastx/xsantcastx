/**
 * sounds.mjs — every Warfare sound: a recipe, or null for a recording (recordings.mjs). Each entry: how many takes, and a function (seeded random, take) that
 * returns the samples. The game plays takes in turn so nothing repeats exactly.
 *
 * Methods (well known, from Andy Farnell's "Designing Sound" and speech synthesis): a voice is a rough glottal pulse through moving
 * formants; brass and wood are struck modes plus friction noise.
 */
import { drive, env, filter, gen, mix, modal, noise, normalise, seamless, shape, SR, sweep } from './dsp.mjs';

const TAU = Math.PI * 2;
const pick = (r, a, b) => a + (b - a) * r();

// ── Guns ───────────────────────────────────────────────────────────────────

/** A steel part hitting steel. */
function clack(r, p = 1, len = 0.09) {
  const j = p * pick(r, 0.96, 1.04);
  return mix(len,
    [modal(len, [[1730 * j, 0.5, 0.012], [2890 * j, 0.45, 0.009], [4310 * j, 0.35, 0.006], [620 * j, 0.5, 0.01]]), 0.8],
    [filter(shape(noise(len, r), t => env(t, 0.0003, 0.006)), 'bp', 3200 * j, 0.8), 1.4]);
}
function silenced(r) {
  const j = pick(r, 0.93, 1.07);
  const puff = filter(shape(noise(0.3, r), t => env(t, 0.002, 0.034 * j)), 'lp', t => 500 + 2600 * Math.exp(-t / 0.03));
  return mix(0.3, [filter(puff, 'hp', 180), 1.5], [shape(sweep(0.3, t => 95 + 90 * Math.exp(-t / 0.012)), t => env(t, 0.002, 0.03)), 0.45], [clack(r, 1.1), 0.5, 0.028]);
}

// ── Voices of the dead ─────────────────────────────────────────────────────

/**
 * `f0(k)` pitch and `amp(k)` loudness over the call (k 0..1); `from`/`to` formants [Hz, gain]; `rough` how torn the
 * vocal folds are; `breath` air in the voice.
 */
function voice(r, len, { f0, amp, from, to, rough, breath }) {
  let phase = 0, jit = 0, sub = 1, flutter = 0;
  const src = gen(len, t => {
    const k = t / len;
    phase += (f0(k) * (1 + jit)) / SR;
    if (phase >= 1) { phase -= 1; jit = (r() - 0.5) * 0.28 * rough; sub = 1 - rough * 0.75 * r(); }
    flutter += ((r() * 2 - 1) - flutter) * 0.006;
    // Rosenberg glottal pulse: opens slowly, snaps shut.
    const p = phase;
    const pulse = p < 0.42 ? 0.5 * (1 - Math.cos(Math.PI * p / 0.42)) : p < 0.58 ? Math.cos((Math.PI / 2) * (p - 0.42) / 0.16) : 0;
    const air = (r() * 2 - 1) * breath * (0.35 + 0.65 * pulse);
    return ((pulse - 0.32) * sub * (1 + flutter * 7 * rough) + air) * amp(k);
  });
  const bright = filter(src, 'hp', 90);
  const parts = from.map(([f, g], i) => [filter(bright, 'bp', t => f + (to[i][0] - f) * Math.min(1, t / len), 5 + i), g * 3]);
  return drive(normalise(mix(len, ...parts, [filter(bright, 'lp', 320), 0.35]), 1), 0.9 + rough * 0.45);
}
const arch = (rise, fall) => k => Math.min(1, k / rise) * Math.min(1, (1 - k) / fall);
const UH = [[520, 1], [1010, 0.55], [2100, 0.22], [2900, 0.12]];
const OH = [[340, 1], [720, 0.5], [1950, 0.14], [2700, 0.08]];
const AH = [[660, 1], [1120, 0.7], [2250, 0.3], [3100, 0.2]];
const EH = [[540, 1], [1620, 0.6], [2350, 0.4], [3300, 0.25]];

function walkerGroan(r, i) {
  const base = pick(r, 68, 92), len = pick(r, 1.3, 2.0), bend = pick(r, -0.25, 0.3);
  const [a, b] = [[UH, OH], [OH, UH], [AH, OH], [UH, AH]][i % 4];
  return voice(r, len, { f0: k => base * (1 + bend * Math.sin(k * Math.PI) - 0.2 * k), amp: arch(0.22, 0.45), from: a, to: b, rough: 0.75, breath: 0.35 });
}
function walkerHunt(r, i) {
  const base = pick(r, 95, 125), len = pick(r, 0.8, 1.15);
  return voice(r, len, { f0: k => base * (1 + 0.5 * Math.sin(k * 2.6)), amp: arch(0.07, 0.4), from: i % 2 ? UH : AH, to: i % 2 ? AH : EH, rough: 1, breath: 0.6 });
}
/** Bubbles: many short rising blips. */
function bubbles(r, len, n, lo, hi) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const f = pick(r, lo, hi), d = pick(r, 0.03, 0.09);
    parts.push([shape(sweep(d, t => f * (1 + 1.1 * t / d)), t => Math.sin(Math.PI * Math.min(1, t / d))), pick(r, 0.2, 0.8), r() * (len - d)]);
  }
  return mix(len, ...parts);
}
function squelch(r, len) {
  const n = filter(shape(noise(len, r), t => env(t, 0.002, 0.05) * (0.55 + 0.45 * Math.sin(t * 190))), 'bp', t => 500 + 1500 * Math.exp(-t / 0.04), 1.2);
  return mix(len, [n, 2.2], [bubbles(r, len, 7, 250, 700), 0.35]);
}
const bodyfall = r => mix(0.3, [shape(sweep(0.3, t => 50 + 70 * Math.exp(-t / 0.03)), t => env(t, 0.003, 0.06)), 1], [filter(shape(noise(0.3, r), t => env(t, 0.004, 0.05)), 'lp', 700), 0.9]);
function bite(r) {
  const parts = [[squelch(r, 0.35), 0.8, 0.03]];
  // Teeth: a burst of tiny cracks.
  for (let i = 0; i < 9; i++) parts.push([filter(shape(noise(0.012, r), t => env(t, 0.0003, 0.002)), 'bp', pick(r, 1300, 3600), 2), 1.6, 0.02 + r() * 0.12]);
  const v = voice(r, 0.4, { f0: k => 130 * (1 + 0.3 * k), amp: arch(0.05, 0.5), from: EH, to: UH, rough: 1, breath: 0.7 });
  return mix(0.42, [v, 0.45], ...parts);
}

// ── The world ──────────────────────────────────────────────────────────────

function shuffle(r) {
  const len = pick(r, 0.28, 0.4);
  return filter(filter(shape(noise(len, r), t => Math.sin(Math.PI * Math.min(1, t / len)) ** 1.5 * (0.7 + 0.3 * Math.sin(t * 70))), 'bp', pick(r, 800, 1300), 0.7), 'hp', 250);
}
function ricochet(r, i) {
  const chip = filter(shape(noise(0.3, r), t => env(t, 0.0004, 0.018)), 'bp', pick(r, 1800, 3000), 0.7);
  const dust = filter(shape(noise(0.3, r), t => env(t, 0.01, 0.05)), 'lp', 1300);
  const f = pick(r, 2300, 3300);
  const whine = shape(sweep(0.3, t => f * (1 - 1.1 * t)), t => env(t, 0.01, 0.06));
  return mix(0.3, [chip, 1.6], [dust, 0.5], [whine, i % 3 === 0 ? 0.14 : 0]);
}
function woodHit(r, p = 1, len = 0.3) {
  const j = p * pick(r, 0.93, 1.07);
  return mix(len, [modal(len, [[142 * j, 1, 0.05], [318 * j, 0.6, 0.032], [540 * j, 0.35, 0.02], [910 * j, 0.25, 0.012]]), 0.8], [filter(shape(noise(len, r), t => env(t, 0.0008, 0.012)), 'lp', 2400), 0.9]);
}
function splinter(r) {
  const parts = [[woodHit(r, 0.7, 0.5), 1], [woodHit(r, 1.1, 0.4), 0.7, 0.05]];
  for (let i = 0; i < 16; i++) parts.push([filter(shape(noise(0.03, r), t => env(t, 0.0004, 0.005)), 'bp', pick(r, 700, 2800), 1.5), pick(r, 0.5, 1.5), r() ** 1.5 * 0.35]);
  return mix(0.6, ...parts);
}
function blast(r) {
  const len = 1.8;
  const boom = drive(filter(shape(noise(len, r), t => env(t, 0.002, 0.22)), 'lp', t => 120 + 3200 * Math.exp(-t / 0.09)), 3.5);
  const sub = shape(sweep(len, t => 34 + 80 * Math.exp(-t / 0.06)), t => env(t, 0.003, 0.3));
  const wet = mix(len, [squelch(r, 0.5), 1, 0.04], [squelch(r, 0.4), 0.6, 0.2], [bubbles(r, 1.1, 30, 180, 700), 0.35, 0.1]);
  const rain = [];
  for (let i = 0; i < 14; i++) rain.push([squelch(r, 0.12), pick(r, 0.1, 0.3), 0.35 + r() * 0.9]);
  return mix(len, [boom, 1], [sub, 1], [wet, 0.6], ...rain, [filter(shape(noise(len, r), t => env(t, 0.05, 0.5)), 'lp', 500), 0.7]);
}
function heart() {
  const beat = (f, tau) => shape(sweep(0.25, t => f + 40 * Math.exp(-t / 0.02)), t => env(t, 0.006, tau));
  return mix(0.6, [beat(48, 0.055), 1], [beat(56, 0.04), 0.7, 0.21]);
}
/** A hand-cranked siren far off: night is coming. */
function siren(r) {
  const len = 4.5;
  const pitch = t => 190 + 250 * Math.sin(Math.PI * Math.min(1, t / len)) ** 0.7;
  let p = 0, q = 0;
  const saw = gen(len, t => { p = (p + pitch(t) / SR) % 1; q = (q + (pitch(t) * 1.26) / SR) % 1; return (p - 0.5) + 0.7 * (q - 0.5); });
  const dry = shape(filter(filter(saw, 'lp', 1100), 'hp', 180), t => Math.min(1, t / 0.8) * Math.min(1, (len - t) / 1.6));
  return mix(len, [dry, 1], [filter(dry, 'lp', 700), 0.5, 0.31], [filter(dry, 'lp', 500), 0.35, 0.67], [filter(noise(len, r), 'lp', 400), 0.01]);
}

// ── Beds (loops) ───────────────────────────────────────────────────────────

/** Slow wander between 0 and 1. */
function wander(r, hz) {
  const f = [hz, hz * 1.7, hz * 0.61].map(x => x * pick(r, 0.9, 1.1)), p = f.map(() => r() * TAU);
  return t => 0.5 + (Math.sin(TAU * f[0] * t + p[0]) + 0.6 * Math.sin(TAU * f[1] * t + p[1]) + 0.7 * Math.sin(TAU * f[2] * t + p[2])) / 4.6;
}
const LOOP = 10, OVER = 2;
function wind(r, lo, hi, whistle) {
  const len = LOOP + OVER, g = wander(r, 0.13), h = wander(r, 0.21);
  const body = shape(filter(filter(noise(len, r), 'lp', t => lo + (hi - lo) * g(t)), 'hp', 70), t => 0.35 + 0.65 * g(t));
  const reed = shape(filter(noise(len, r), 'bp', t => 520 + 420 * h(t), 14), t => h(t) ** 3);
  return [body, reed, whistle];
}
function bedDay(r) {
  const [b, w] = wind(r, 260, 900);
  return seamless(mix(LOOP + OVER, [b, 1], [w, 1.1]), LOOP);
}
function bedNight(r) {
  const [b, w] = wind(r, 140, 420), len = LOOP + OVER, a = wander(r, 0.09);
  const drone = gen(len, t => (Math.sin(TAU * 41 * t) + 0.7 * Math.sin(TAU * 61.7 * t + 1) + 0.35 * Math.sin(TAU * 87.3 * t)) * (0.4 + 0.6 * a(t)));
  return seamless(mix(len, [b, 1], [w, 1.8], [drone, 0.13]), LOOP);
}
/** Haven: a generator idling behind the tents and a fire barrel. */
function bedHaven(r) {
  const len = LOOP + OVER, w = wander(r, 0.3);
  let p = 0;
  const gen1 = filter(gen(len, t => { p = (p + (27 + 0.5 * w(t)) / SR) % 1; return (p < 0.3 ? Math.sin(p / 0.3 * Math.PI) : 0) - 0.19 + (r() - 0.5) * 0.1; }), 'lp', 420);
  const crackles = [];
  for (let i = 0; i < 150; i++) crackles.push([filter(shape(noise(0.02, r), t => env(t, 0.0003, pick(r, 0.001, 0.004))), 'bp', pick(r, 1200, 5000), 1), pick(r, 0.1, 1) ** 2, r() * (len - 0.03)]);
  const fire = shape(filter(noise(len, r), 'lp', 380), t => 0.6 + 0.4 * w(t * 3));
  return seamless(mix(len, [gen1, 0.55], [fire, 0.5], ...crackles), LOOP);
}

// ── The table ──────────────────────────────────────────────────────────────

/** name: [takes, recipe]; a null recipe is a recording (recordings.mjs). Names and take counts must match SOUNDS in src/app/warfare/client/sound-bank.ts. */
export const RECIPES = {
  shot_ridgeback: [3, null],
  shot_warden: [3, null],
  shot_hornet: [3, null],
  shot_mule12: [2, null],
  shot_longreach: [2, null],
  shot_vigil: [2, null],
  shot_stag: [2, null],
  shot_gravedigger: [3, null],
  shot_silenced: [3, silenced],
  dry: [1, r => clack(r, 1.5)],
  swap: [1, r => mix(0.35, [filter(shape(noise(0.3, r), t => Math.sin(Math.PI * Math.min(1, t / 0.2))), 'bp', 1500, 0.6), 0.35], [clack(r, 0.8), 0.6, 0.14])],
  mag_out: [1, null],
  mag_in: [1, null],
  bolt: [1, null],
  shell_in: [2, r => mix(0.2, [clack(r, 0.85), 0.7], [woodHit(r, 2.6, 0.12), 0.4, 0.03])],
  hit_flesh: [3, r => mix(0.3, [squelch(r, 0.25), 1], [shape(sweep(0.2, t => 80 + 90 * Math.exp(-t / 0.015)), t => env(t, 0.001, 0.03)), 0.9])],
  hit_wall: [3, ricochet],
  hit_mark: [3, null],
  hit_armour: [3, null],
  armour_break: [1, null],
  find_rare: [1, null],
  find_epic: [1, null],
  hurt: [2, r => mix(0.4, [bodyfall(r), 1.2], [voice(r, 0.28, { f0: k => 165 * (1 - 0.3 * k), amp: arch(0.05, 0.7), from: UH, to: OH, rough: 0.35, breath: 0.4 }), 0.6, 0.03])],
  kill: [1, () => mix(0.45, [modal(0.45, [[392, 1, 0.1], [587, 0.6, 0.12], [1180, 0.2, 0.05]]), 0.7], [shape(sweep(0.3, t => 60 + 70 * Math.exp(-t / 0.02)), t => env(t, 0.002, 0.07)), 0.8])],
  death: [1, r => mix(1.6, [bodyfall(r), 1], [shape(sweep(1.6, t => 58 - 14 * t), t => env(t, 0.05, 0.6)), 0.7], [filter(shape(noise(1.6, r), t => env(t, 0.2, 0.4)), 'lp', 500), 0.3])],
  groan: [4, null],
  hunt: [3, null],
  screech: [3, null],
  gurgle: [2, null],
  zombie_die: [3, null],
  bite: [3, bite],
  swipe: [2, r => mix(0.35, [filter(shape(noise(0.35, r), t => Math.sin(Math.PI * Math.min(1, t / 0.22)) ** 2), 'bp', t => 600 + 5000 * Math.min(1, t / 0.2) * Math.max(0, 1 - t / 0.3), 1.1), 1.4], [walkerHunt(r, 1), 0.25])],
  blast: [2, blast],
  step: [4, null],
  shuffle: [3, shuffle],
  door_open: [1, null],
  door_close: [1, null],
  door_bang: [3, null],
  hammer: [2, r => mix(0.3, [woodHit(r, 1.3, 0.25), 1], [modal(0.2, [[2150, 0.5, 0.02], [3700, 0.3, 0.012]]), 0.5])],
  splinter: [2, splinter],
  glass: [2, null],
  pickup: [2, null],
  bandage: [1, null],
  scrap: [1, null],
  plane: [1, null],
  crate_land: [1, null],
  crate_open: [2, null],
  flare: [1, null],
  cured: [1, () => mix(1.2, [modal(1.1, [[440, 0.6, 0.3], [660, 0.4, 0.3]]), 0.6], [modal(1, [[554, 0.6, 0.3], [831, 0.3, 0.25]]), 0.6, 0.14])],
  infected: [1, r => mix(1.8, [shape(sweep(1.8, t => 110 * (1 + 0.02 * Math.sin(t * 31))), t => env(t, 0.1, 0.6)), 0.6], [shape(sweep(1.8, t => 116.5), t => env(t, 0.1, 0.6)), 0.6], [walkerGroan(r, 0), 0.5, 0.1])],
  heart: [1, heart],
  siren: [1, siren],
  bed_day: [1, bedDay],
  bed_night: [1, bedNight],
  bed_haven: [1, bedHaven],
  bed_rain: [1, null],
  thunder: [3, null],
  splash: [3, null],
};
