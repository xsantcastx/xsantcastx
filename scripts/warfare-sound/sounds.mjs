/**
 * sounds.mjs — every Warfare sound: a recipe, or null for a recording (recordings.mjs). Each entry: how many takes, and a function (seeded random, take) that
 * returns the samples. The game plays takes in turn so nothing repeats exactly.
 *
 * What is still made here is what nobody records: the notes of a kill, a cure and an infection, and dead feet dragging.
 * Methods (Andy Farnell's "Designing Sound" and speech synthesis): a voice is a rough glottal pulse through moving formants.
 */
import { drive, env, filter, gen, mix, modal, noise, normalise, shape, SR, sweep } from './dsp.mjs';

const pick = (r, a, b) => a + (b - a) * r();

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

function walkerGroan(r, i) {
  const base = pick(r, 68, 92), len = pick(r, 1.3, 2.0), bend = pick(r, -0.25, 0.3);
  const [a, b] = [[UH, OH], [OH, UH], [AH, OH], [UH, AH]][i % 4];
  return voice(r, len, { f0: k => base * (1 + bend * Math.sin(k * Math.PI) - 0.2 * k), amp: arch(0.22, 0.45), from: a, to: b, rough: 0.75, breath: 0.35 });
}
const bodyfall = r => mix(0.3, [shape(sweep(0.3, t => 50 + 70 * Math.exp(-t / 0.03)), t => env(t, 0.003, 0.06)), 1], [filter(shape(noise(0.3, r), t => env(t, 0.004, 0.05)), 'lp', 700), 0.9]);

// ── The world ──────────────────────────────────────────────────────────────

function shuffle(r) {
  const len = pick(r, 0.28, 0.4);
  return filter(filter(shape(noise(len, r), t => Math.sin(Math.PI * Math.min(1, t / len)) ** 1.5 * (0.7 + 0.3 * Math.sin(t * 70))), 'bp', pick(r, 800, 1300), 0.7), 'hp', 250);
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
  shot_silenced: [3, null],
  dry: [1, null],
  swap: [1, null],
  mag_out: [1, null],
  mag_in: [1, null],
  bolt: [1, null],
  shell_in: [2, null],
  hit_flesh: [4, null],
  hit_wall: [3, null],
  hit_mark: [3, null],
  hit_armour: [3, null],
  armour_break: [1, null],
  find_rare: [1, null],
  find_epic: [1, null],
  hurt: [3, null],
  kill: [1, () => mix(0.45, [modal(0.45, [[392, 1, 0.1], [587, 0.6, 0.12], [1180, 0.2, 0.05]]), 0.7], [shape(sweep(0.3, t => 60 + 70 * Math.exp(-t / 0.02)), t => env(t, 0.002, 0.07)), 0.8])],
  death: [1, r => mix(1.6, [bodyfall(r), 1], [shape(sweep(1.6, t => 58 - 14 * t), t => env(t, 0.05, 0.6)), 0.7], [filter(shape(noise(1.6, r), t => env(t, 0.2, 0.4)), 'lp', 500), 0.3])],
  groan: [4, null],
  hunt: [3, null],
  screech: [3, null],
  gurgle: [2, null],
  zombie_die: [3, null],
  bite: [3, null],
  swipe: [3, null],
  blast: [1, null],
  step: [4, null],
  shuffle: [3, shuffle],
  door_open: [1, null],
  door_close: [1, null],
  door_bang: [3, null],
  hammer: [3, null],
  splinter: [2, null],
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
  heart: [1, null],
  siren: [1, null],
  bed_day: [1, null],
  bed_night: [1, null],
  bed_haven: [1, null],
  bed_rain: [1, null],
  thunder: [3, null],
  splash: [3, null],
  pump: [2, null],
  bolt_cycle: [1, null],
  casing: [1, null],
  whiz: [2, null],
  ricochet: [2, null],
  dying: [1, null],
  frag: [2, null],
  flashbang: [1, null],
  bottle: [1, null],
  fire: [1, null],
  smoke: [1, null],
  roar: [2, null],
  stomp: [1, null],
  steam: [1, null],
  horde: [1, null],
  crow: [2, null],
  drone: [1, null],
  gong: [1, null],
  cheer: [2, null],
  horn: [1, null],
  flag: [1, null],
  drum: [1, null],
  servo_step: [2, null],
  servo_heavy: [2, null],
  android_shot: [2, null],
  sentinel_charge: [1, null],
  sentinel_shot: [1, null],
  drone_hum: [1, null],
  drone_zap: [1, null],
  weld: [1, null],
  machine_stomp: [1, null],
  machine_boot: [1, null],
  machine_down: [2, null],
  cash: [1, null],
  bed_storm: [1, null],
};
