/**
 * sounds.mjs — every Warfare sound as a recipe. Each entry: how many takes, and a function (seeded random, take) that
 * returns the samples. The game plays takes in turn so nothing repeats exactly.
 *
 * Methods (well known, from Andy Farnell's "Designing Sound" and speech synthesis): a gunshot is a supersonic crack,
 * a muzzle blast, a chest thump and an echo tail off the street; a voice is a rough glottal pulse through moving
 * formants; doors, brass and magazines are struck modes plus friction noise.
 */
import { drive, env, filter, gen, mix, modal, noise, normalise, seamless, shape, SR, sweep } from './dsp.mjs';

const TAU = Math.PI * 2;
const pick = (r, a, b) => a + (b - a) * r();

// ── Guns ───────────────────────────────────────────────────────────────────

/**
 * `len` seconds; `crack`, `blast`, `thump` levels; `tau` blast decay; `top` blast brightness (Hz); `low` thump pitch;
 * `tail` echo level, `tailTau` its decay; `action` seconds until the bolt or slide is heard (0 = none).
 */
function gunshot(r, { len, crack, blast, thump, tau, top, low, tail, tailTau, action = 0, actionPitch = 1 }) {
  const j = pick(r, 0.94, 1.06);
  const c = filter(shape(noise(0.02, r), t => env(t, 0.0002, 0.0025)), 'hp', 2500);
  const b = drive(filter(shape(noise(len, r), t => env(t, 0.0006, tau * j)), 'lp', t => 350 + top * j * Math.exp(-t / (tau * 1.3))), 3.2);
  const s = drive(shape(sweep(len, t => low * j * (1 + 2.4 * Math.exp(-t / 0.018))), t => env(t, 0.001, tau * 1.7)), 1.8);
  // The street answers: discrete slaps off the walls, then a darkening wash.
  const wash = filter(shape(noise(len, r), t => env(t, 0.03, tailTau)), 'lp', t => 380 + 1900 * Math.exp(-t / (tailTau * 0.7)));
  const slap = filter(b, 'lp', 1700);
  const parts = [[c, crack], [b, blast], [s, thump], [wash, tail * 1.6, 0.012]];
  for (let i = 0; i < 4; i++) parts.push([slap, tail * 0.55 * 0.62 ** i, 0.045 + 0.058 * i * j + r() * 0.02]);
  if (action) parts.push([clack(r, actionPitch), 0.16, action]);
  return drive(mix(len, ...parts), 1.15);
}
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
function runnerScreech(r) {
  const base = pick(r, 210, 280), len = pick(r, 0.55, 0.8);
  return voice(r, len, { f0: k => base * (1 + 0.75 * Math.sin(k * Math.PI * 0.8)), amp: arch(0.05, 0.4), from: AH.map(([f, g]) => [f * 1.2, g]), to: EH.map(([f, g]) => [f * 1.15, g]), rough: 1, breath: 1.1 });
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
function bloaterGurgle(r) {
  const len = pick(r, 1.4, 1.9), base = pick(r, 44, 56);
  const v = voice(r, len, { f0: k => base * (1 + 0.15 * Math.sin(k * 9)), amp: arch(0.2, 0.4), from: OH, to: UH.map(([f, g]) => [f * 0.8, g]), rough: 0.9, breath: 0.3 });
  return mix(len, [v, 0.7], [bubbles(r, len, 34, 130, 420), 0.45]);
}
function zombieDeath(r) {
  const len = pick(r, 0.75, 1.0), base = pick(r, 120, 150);
  const v = voice(r, len, { f0: k => base * (1 - 0.6 * k), amp: arch(0.03, 0.75), from: AH, to: OH, rough: 1, breath: 0.8 });
  return mix(len + 0.25, [v, 0.8], [squelch(r, 0.3), 0.6], [bodyfall(r), 0.7, len * 0.7]);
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

function step(r) {
  const j = pick(r, 0.85, 1.15);
  const grit = filter(shape(noise(0.16, r), t => env(t, 0.004, 0.012) + 0.45 * env(t - 0.045, 0.012, 0.022)), 'bp', 1900 * j, 0.6);
  const heel = shape(sweep(0.16, t => 70 * j + 60 * Math.exp(-t / 0.01)), t => env(t, 0.001, 0.02));
  return mix(0.16, [grit, 1.1], [heel, 0.7]);
}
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
function creak(r, len, from, to) {
  // Stick and slip: a train of clicks whose rate wanders, ringing through the wood.
  let p = 0, rate = from;
  const clicks = gen(len, t => { rate = from + (to - from) * (t / len) + Math.sin(t * 23) * from * 0.2; p += rate / SR; if (p >= 1) { p -= 1; return 0.6 + 0.4 * r(); } return 0; });
  const ring = mix(len, [filter(clicks, 'bp', 760, 9), 5], [filter(clicks, 'bp', 1340, 12), 4], [filter(clicks, 'bp', 2250, 10), 2]);
  return shape(ring, t => Math.min(1, t / 0.05) * Math.min(1, (len - t) / 0.08));
}
function glass(r) {
  const parts = [[filter(shape(noise(0.8, r), t => env(t, 0.0005, 0.03)), 'hp', 2800), 1.2]];
  for (let i = 0; i < 26; i++) {
    const f = pick(r, 2400, 8200);
    parts.push([modal(0.25, [[f, 1, pick(r, 0.012, 0.05)], [f * 1.53, 0.5, 0.012]]), pick(r, 0.06, 0.26), r() ** 1.8 * 0.5]);
  }
  return mix(0.8, ...parts);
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

/** name: [takes, recipe]. Names and take counts must match SOUNDS in src/app/warfare/client/sound-bank.ts. */
export const RECIPES = {
  shot_ridgeback: [3, r => gunshot(r, { len: 0.75, crack: 1, blast: 0.95, thump: 0.6, tau: 0.045, top: 6500, low: 62, tail: 0.22, tailTau: 0.16, action: 0.05 })],
  shot_warden: [3, r => gunshot(r, { len: 0.6, crack: 0.7, blast: 0.9, thump: 0.55, tau: 0.036, top: 5200, low: 84, tail: 0.17, tailTau: 0.12, action: 0.055, actionPitch: 1.2 })],
  shot_hornet: [3, r => gunshot(r, { len: 0.45, crack: 0.75, blast: 0.8, thump: 0.38, tau: 0.026, top: 6000, low: 98, tail: 0.13, tailTau: 0.09, action: 0.034, actionPitch: 1.35 })],
  shot_mule12: [2, r => gunshot(r, { len: 1.15, crack: 0.5, blast: 1.1, thump: 1, tau: 0.085, top: 4200, low: 46, tail: 0.32, tailTau: 0.27 })],
  shot_longreach: [2, r => gunshot(r, { len: 1.7, crack: 1.5, blast: 1.05, thump: 0.95, tau: 0.075, top: 7600, low: 42, tail: 0.42, tailTau: 0.5 })],
  shot_vigil: [2, r => gunshot(r, { len: 1.1, crack: 1.25, blast: 1, thump: 0.75, tau: 0.056, top: 7000, low: 54, tail: 0.3, tailTau: 0.28, action: 0.07 })],
  shot_stag: [2, r => gunshot(r, { len: 1.5, crack: 1.1, blast: 1.05, thump: 1, tau: 0.09, top: 5200, low: 40, tail: 0.4, tailTau: 0.42 })],
  shot_gravedigger: [3, r => gunshot(r, { len: 0.7, crack: 0.8, blast: 1, thump: 0.9, tau: 0.052, top: 4600, low: 52, tail: 0.24, tailTau: 0.16, action: 0.045, actionPitch: 0.8 })],
  shot_silenced: [3, silenced],
  dry: [1, r => clack(r, 1.5)],
  swap: [1, r => mix(0.35, [filter(shape(noise(0.3, r), t => Math.sin(Math.PI * Math.min(1, t / 0.2))), 'bp', 1500, 0.6), 0.35], [clack(r, 0.8), 0.6, 0.14])],
  mag_out: [1, r => mix(0.3, [clack(r, 1.1), 0.7], [filter(shape(noise(0.3, r), t => env(t - 0.03, 0.03, 0.05)), 'bp', 2300, 1), 0.6], [clack(r, 0.55), 0.35, 0.13])],
  mag_in: [1, r => mix(0.25, [filter(shape(noise(0.25, r), t => env(t, 0.03, 0.02)), 'bp', 1900, 1), 0.6], [clack(r, 0.7), 1, 0.07], [woodHit(r, 2.2, 0.1), 0.4, 0.07])],
  bolt: [1, r => mix(0.35, [clack(r, 0.95), 0.8], [filter(shape(noise(0.12, r), t => env(t, 0.03, 0.03)), 'bp', 2700, 1.2), 0.5, 0.02], [clack(r, 0.75), 1, 0.15])],
  shell_in: [2, r => mix(0.2, [clack(r, 0.85), 0.7], [woodHit(r, 2.6, 0.12), 0.4, 0.03])],
  hit_flesh: [3, r => mix(0.3, [squelch(r, 0.25), 1], [shape(sweep(0.2, t => 80 + 90 * Math.exp(-t / 0.015)), t => env(t, 0.001, 0.03)), 0.9])],
  hit_wall: [3, ricochet],
  hurt: [2, r => mix(0.4, [bodyfall(r), 1.2], [voice(r, 0.28, { f0: k => 165 * (1 - 0.3 * k), amp: arch(0.05, 0.7), from: UH, to: OH, rough: 0.35, breath: 0.4 }), 0.6, 0.03])],
  kill: [1, () => mix(0.45, [modal(0.45, [[392, 1, 0.1], [587, 0.6, 0.12], [1180, 0.2, 0.05]]), 0.7], [shape(sweep(0.3, t => 60 + 70 * Math.exp(-t / 0.02)), t => env(t, 0.002, 0.07)), 0.8])],
  death: [1, r => mix(1.6, [bodyfall(r), 1], [shape(sweep(1.6, t => 58 - 14 * t), t => env(t, 0.05, 0.6)), 0.7], [filter(shape(noise(1.6, r), t => env(t, 0.2, 0.4)), 'lp', 500), 0.3])],
  groan: [4, walkerGroan],
  hunt: [3, walkerHunt],
  screech: [3, runnerScreech],
  gurgle: [2, bloaterGurgle],
  zombie_die: [3, zombieDeath],
  bite: [3, bite],
  swipe: [2, r => mix(0.35, [filter(shape(noise(0.35, r), t => Math.sin(Math.PI * Math.min(1, t / 0.22)) ** 2), 'bp', t => 600 + 5000 * Math.min(1, t / 0.2) * Math.max(0, 1 - t / 0.3), 1.1), 1.4], [walkerHunt(r, 1), 0.25])],
  blast: [2, blast],
  step: [4, step],
  shuffle: [3, shuffle],
  door_open: [1, r => mix(0.75, [clack(r, 0.5), 0.5], [creak(r, 0.65, 38, 95), 0.8, 0.05])],
  door_close: [1, r => mix(0.6, [creak(r, 0.22, 90, 50), 0.5], [woodHit(r, 0.8, 0.35), 1.2, 0.2], [clack(r, 0.5), 0.5, 0.23])],
  door_bang: [3, r => mix(0.4, [woodHit(r, 0.65, 0.4), 1.2], [creak(r, 0.15, 120, 60), 0.25, 0.04])],
  hammer: [2, r => mix(0.3, [woodHit(r, 1.3, 0.25), 1], [modal(0.2, [[2150, 0.5, 0.02], [3700, 0.3, 0.012]]), 0.5])],
  splinter: [2, splinter],
  glass: [2, glass],
  pickup: [2, r => mix(0.25, [filter(shape(noise(0.2, r), t => Math.sin(Math.PI * Math.min(1, t / 0.12))), 'bp', 1300, 0.7), 0.6], [clack(r, 1.25), 0.4, 0.07])],
  bandage: [1, r => { const n = noise(1.1, r); return filter(shape(n, t => Math.max(0, Math.sin(t * 13)) ** 2 * Math.min(1, (1.1 - t) / 0.2)), 'bp', 2600, 0.7); }],
  scrap: [1, r => mix(0.5, ...[0, 0.05, 0.09, 0.16, 0.2].map(at => [modal(0.3, [[pick(r, 2600, 4200), 0.6, 0.05], [pick(r, 4800, 6400), 0.4, 0.03]]), 0.5, at]))],
  cured: [1, () => mix(1.2, [modal(1.1, [[440, 0.6, 0.3], [660, 0.4, 0.3]]), 0.6], [modal(1, [[554, 0.6, 0.3], [831, 0.3, 0.25]]), 0.6, 0.14])],
  infected: [1, r => mix(1.8, [shape(sweep(1.8, t => 110 * (1 + 0.02 * Math.sin(t * 31))), t => env(t, 0.1, 0.6)), 0.6], [shape(sweep(1.8, t => 116.5), t => env(t, 0.1, 0.6)), 0.6], [walkerGroan(r, 0), 0.5, 0.1])],
  heart: [1, heart],
  siren: [1, siren],
  bed_day: [1, bedDay],
  bed_night: [1, bedNight],
  bed_haven: [1, bedHaven],
};
