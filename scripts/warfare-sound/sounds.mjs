/**
 * sounds.mjs — every Warfare sound: a recipe, or null for a recording (recordings.mjs). Each entry: how many takes, and a function (seeded random, take) that
 * returns the samples. The game plays takes in turn so nothing repeats exactly.
 *
 * What is still made here is what nobody records: the notes of a kill, a cure and an infection, dead feet dragging,
 * and the march of the tin drummers.
 * Methods (Andy Farnell's "Designing Sound" and speech synthesis): a voice is a rough glottal pulse through moving formants.
 */
import { drive, env, filter, gen, mix, modal, noise, normalise, room, shape, SR, sweep } from './dsp.mjs';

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

// ── The march of the tin drummers (sim/secret.ts) ───────────────────────────

/**
 * Written for this game: C minor, 144 beats a minute, four phrases of four bars (A A' B A) that run down with the
 * clockwork at the end. Notes are [semitones above middle C, beats], null a rest. The tune hangs on two sore notes: the
 * drop from D to A flat in its first bar, and the D flat chord where a march would go home.
 */
const BEAT = 60 / 144;
const TUNE = [
  // A: asks, and stops on the dominant.
  [15, 1.5], [14, 0.5], [8, 1], [11, 1], [12, 0.5], [12, 0.5], [7, 1], [15, 1], [null, 1],
  [17, 1.5], [15, 0.5], [13, 1], [8, 1], [11, 0.5], [14, 0.5], [17, 0.5], [15, 0.5], [14, 2],
  // A': the same, climbs, and answers itself.
  [15, 1.5], [14, 0.5], [8, 1], [11, 1], [12, 0.5], [12, 0.5], [7, 0.5], [12, 0.5], [15, 1], [null, 1],
  [17, 1.5], [19, 0.5], [20, 1], [17, 1], [15, 0.5], [14, 0.5], [11, 0.5], [14, 0.5], [12, 2],
  // B: a brighter street for two bars, then down the cellar steps.
  [10, 0.5], [15, 0.5], [19, 1], [17, 0.5], [15, 0.5], [10, 1], [8, 0.5], [12, 0.5], [15, 1], [14, 0.5], [12, 0.5], [8, 1],
  [9, 0.5], [12, 0.5], [15, 1], [18, 1], [15, 1], [19, 1], [14, 1], [11, 0.5], [8, 0.5], [7, 1],
  // A: once more, and home.
  [15, 1.5], [14, 0.5], [8, 1], [11, 1], [12, 0.5], [12, 0.5], [7, 1], [15, 1], [null, 1],
  [17, 1.5], [15, 0.5], [13, 1], [11, 1], [14, 1], [11, 1], [12, 2],
];
/** Two chords a bar: the tuba's note, then what the box plays on the off beats. */
const Cm = [-24, 0, 3, 7], Db = [-23, 1, 5, 8], Eb = [-21, -2, 3, 7], Fm = [-19, 0, 5, 8], Fo = [-18, 0, 3, 6], FoE = [-21, 0, 3, 6], G = [-17, -1, 2, 5], Ab = [-16, 0, 3, 8];
const CHORDS = [Cm, G, Cm, Cm, Db, Db, G, G, Cm, G, Cm, Cm, Fm, Fm, G, Cm, Eb, Eb, Ab, Ab, Fo, FoE, G, G, Cm, G, Cm, Cm, Db, Db, G, Cm];
/** The snare, sixteenth by sixteenth (X accent, x tap): a bar to march to, and a bar that rolls into the next phrase. */
const STEP = 'X..xX.x.X..xX.xx', ROLL = 'X..xX.x.XxxxXxxx';

const hz = n => 261.63 * 2 ** (n / 12);
/** A tooth of the comb: a pure note and the clink of a clamped bar. Each tooth is out of tune by its own amount, always the same. */
const tooth = n => {
  const f = hz(n) * 2 ** (((n * 7 + 100) % 11 - 5) * 2.6 / 1200), ring = 0.42 * (523 / f) ** 0.6;
  return modal(ring * 4, [[f, 1, ring], [f * 1.0035, 0.35, ring * 0.8], [f * 2.01, 0.16, ring * 0.4], [f * 6.27, 0.1, 0.03]]);
};
const tuba = (n, len) => filter(drive(shape(sweep(len + 0.12, t => hz(n) * (1 - 0.04 * Math.exp(-t / 0.02))), t => Math.min(1, t / 0.02, Math.max(0, len + 0.12 - t) / 0.1) * (0.6 + 0.4 * Math.exp(-t / 0.1))), 2.4), 'lp', 620);
const snare = (r, hard) => mix(0.16, [filter(shape(noise(0.16, r), t => env(t, 0.001, hard ? 0.045 : 0.022)), 'hp', 1700), hard ? 0.6 : 0.42], [modal(0.12, [[238, 1, 0.03], [391, 0.5, 0.02]]), hard ? 0.7 : 0.25]);

function march(r) {
  // Even beats until the last bar and a half, then each a little longer than the one before.
  const lead = 2, clock = [0];
  for (let q = 0; q < (lead + 64) * 4; q++) clock.push(clock[q] + (BEAT / 4) * (1 + Math.max(0, q / 4 - lead - 58) ** 1.6 * 0.05));
  const at = beat => clock[Math.round((beat + lead) * 4)], end = at(64) + 1.4, box = [], low = [], drums = [];
  let b = 0;
  for (const [n, beats] of TUNE) {
    // The octave below doubles the long notes, and a hand-pinned drum is never quite on time.
    if (n !== null) box.push([tooth(n + 12), 0.5, at(b) + r() * 0.008], ...(beats >= 1 ? [[tooth(n), 0.2, at(b) + 0.012]] : []));
    b += beats;
  }
  for (const [i, [bass, ...chord]] of CHORDS.entries()) {
    const last = i === CHORDS.length - 1;
    low.push([tuba(i % 2 && !last && CHORDS[i - 1][0] === bass ? bass + 7 - (bass > -20 ? 12 : 0) : bass, last ? 0.9 : BEAT * 0.75), 0.42, at(i * 2)]);
    for (const n of chord) box.push([tooth(n), 0.13, at(i * 2 + 1)]);
  }
  // The home chord, spread, as the spring lets go.
  for (const [i, n] of [0, 7, 15, 24].entries()) box.push([tooth(n + 12), 0.22, at(62) + 0.5 + i * 0.13]);
  for (let bar = 0; bar < 16; bar++) for (const [k, c] of [...(bar % 4 === 3 ? ROLL : STEP)].entries()) if (c !== '.' && (bar < 15 || k < 9)) drums.push([snare(r, c === 'X'), c === 'X' ? 0.95 : 0.6, at(bar * 4 + k / 4) + r() * 0.006]);
  // A roll swells before anything else is heard.
  for (let k = 0; k < 16; k++) drums.push([snare(r, k === 0), 0.2 + 0.05 * k, (k * BEAT) / 8]);
  // A worn reed holds one note under it all, two pipes that do not agree.
  const reed = shape(filter(gen(end, t => ((t * hz(-12)) % 1) + ((t * hz(-12) * 1.006) % 1) - 1), 'lp', 420), t => Math.min(1, t / 1.5, Math.max(0, end - 0.8 - t) / 1.6));
  const dry = mix(end, ...box, ...drums, ...low, [reed, 0.09]);
  return shape(drive(mix(end, [dry, 0.6], [room(filter(dry, 'hp', 250)), 0.3]), 1), t => Math.min(1, (end - t) / 0.7));
}

// ── The table ──────────────────────────────────────────────────────────────

/** name: [takes, recipe, kbit a second when 56 is more than it needs]; a null recipe is a recording (recordings.mjs). Names and take counts must match SOUNDS in src/app/warfare/client/sound-bank.ts. */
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
  howl: [1, null],
  snarl: [2, null],
  spit: [2, null],
  chitter: [1, null],
  shriek: [2, null],
  servo: [1, null],
  rocket: [1, null],
  bed_storm: [1, null],
  forged: [1, null],
  lantern: [1, null],
  soul: [3, null],
  laid: [1, null],
  drummer: [1, null],
  knock: [1, null],
  gave: [1, null],
  hint: [1, null],
  march: [1, march, 24],
};
