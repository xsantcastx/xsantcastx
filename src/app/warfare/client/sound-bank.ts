/**
 * sound-bank.ts — every Warfare sound: how many takes, how loud, how far it carries. No DOM.
 *
 * The files are `src/assets/warfare/sounds/<name>-<take>.mp3`, cut or made by scripts/warfare-sound (its README says how).
 */
import type { WeaponId } from '../sim/rules';

export interface SoundDef {
  /** Files: `<name>-0` … `<name>-<takes-1>`, played in turn. */
  takes: number;
  /** Loudness beside you, 0–1. */
  gain: number;
  /** Silent past this many world px (a tile is 32). Left out: not in the world (yours, or the HUD's). */
  range?: number;
  /**
   * Fetched when first needed instead of on the first click: what many visits never hear should not slow them down.
   * The whole group comes together, and a sound asked for before it is here plays as it lands (client/sound.ts).
   */
  later?: Later;
}
export type Later = 'rain' | 'storm' | 'wind' | 'supply' | 'arms' | 'night' | 'horde' | 'pets' | 'arena' | 'war' | 'secret' | 'machines' | 'forms';

export const SOUNDS = {
  // Guns carry in the order the dead hear them (sim/zombies.ts GUN_NOISE), and well past the edge of the screen:
  // a fight two streets away is news.
  shot_ridgeback: { takes: 3, gain: 0.78, range: 1500 },
  shot_warden: { takes: 3, gain: 0.62, range: 1200 },
  shot_hornet: { takes: 3, gain: 0.43, range: 1300 },
  shot_mule12: { takes: 2, gain: 1, range: 1600 },
  shot_longreach: { takes: 2, gain: 1, range: 2200 },
  shot_vigil: { takes: 2, gain: 0.97, range: 1900 },
  shot_stag: { takes: 2, gain: 1, range: 2200 },
  shot_gravedigger: { takes: 3, gain: 0.8, range: 1900 },
  shot_silenced: { takes: 3, gain: 0.31, range: 330 },
  dry: { takes: 1, gain: 0.3 },
  swap: { takes: 1, gain: 0.31 },
  mag_out: { takes: 1, gain: 0.47, range: 300 },
  mag_in: { takes: 1, gain: 0.16, range: 300 },
  bolt: { takes: 1, gain: 0.3, range: 300 },
  shell_in: { takes: 2, gain: 0.77, range: 300 },
  // The hands after the shot: a shotgun is pumped, a bolt is worked. Whoever hears it knows you cannot fire yet.
  pump: { takes: 2, gain: 0.42, range: 380 },
  bolt_cycle: { takes: 1, gain: 0.62, range: 380 },
  casing: { takes: 1, gain: 0.07 },
  // A round that missed you by a step.
  whiz: { takes: 2, gain: 0.6 },
  hit_flesh: { takes: 4, gain: 0.49, range: 520 },
  hit_wall: { takes: 3, gain: 0.25, range: 480 },
  ricochet: { takes: 2, gain: 0.14, range: 560 },
  // Yours alone: what your shot did (client/feedback.ts), and a find worth stopping for.
  hit_mark: { takes: 3, gain: 0.34 },
  hit_armour: { takes: 3, gain: 0.3 },
  armour_break: { takes: 1, gain: 0.5 },
  find_rare: { takes: 1, gain: 0.3 },
  find_epic: { takes: 1, gain: 0.42 },
  hurt: { takes: 3, gain: 0.7, range: 420 },
  dying: { takes: 1, gain: 0.6, range: 760 },
  kill: { takes: 1, gain: 0.55 },
  death: { takes: 1, gain: 0.7 },
  groan: { takes: 4, gain: 0.42, range: 460 },
  hunt: { takes: 3, gain: 0.75, range: 620 },
  screech: { takes: 3, gain: 0.65, range: 800 },
  gurgle: { takes: 2, gain: 0.4, range: 560 },
  zombie_die: { takes: 3, gain: 0.74, range: 620 },
  bite: { takes: 3, gain: 0.9, range: 420 },
  swipe: { takes: 3, gain: 0.5, range: 360 },
  blast: { takes: 1, gain: 0.62, range: 1700 },
  step: { takes: 4, gain: 0.23, range: 260 },
  shuffle: { takes: 3, gain: 0.17, range: 230 },
  door_open: { takes: 1, gain: 0.24, range: 420 },
  door_close: { takes: 1, gain: 0.54, range: 480 },
  door_bang: { takes: 3, gain: 0.83, range: 700 },
  hammer: { takes: 3, gain: 0.56, range: 620 },
  splinter: { takes: 2, gain: 0.67, range: 850 },
  glass: { takes: 2, gain: 0.4, range: 800 },
  pickup: { takes: 2, gain: 0.66 },
  bandage: { takes: 1, gain: 1 },
  scrap: { takes: 1, gain: 0.86 },
  // A supply drop: the plane is heard across the front, the crate by whoever is near enough to run for it.
  plane: { takes: 1, gain: 0.9, range: 2400, later: 'supply' },
  crate_land: { takes: 1, gain: 0.9, range: 1200, later: 'supply' },
  crate_open: { takes: 2, gain: 0.7, range: 700, later: 'supply' },
  flare: { takes: 1, gain: 0.4, range: 600, later: 'supply' },
  // Thrown things (sim/arms.ts).
  frag: { takes: 2, gain: 0.95, range: 1900, later: 'arms' },
  flashbang: { takes: 1, gain: 0.6, range: 1500, later: 'arms' },
  bottle: { takes: 1, gain: 0.5, range: 700, later: 'arms' },
  fire: { takes: 1, gain: 0.45, range: 520, later: 'arms' },
  smoke: { takes: 1, gain: 0.3, range: 460, later: 'arms' },
  // What the night brings, and what walks in the melted plant.
  roar: { takes: 2, gain: 0.8, range: 2000, later: 'night' },
  stomp: { takes: 1, gain: 0.4, range: 700, later: 'night' },
  steam: { takes: 1, gain: 0.7, range: 1100, later: 'night' },
  horde: { takes: 1, gain: 0.75, range: 2600, later: 'horde' },
  crow: { takes: 2, gain: 0.16, range: 380, later: 'pets' },
  drone: { takes: 1, gain: 0.14, range: 320, later: 'pets' },
  gong: { takes: 1, gain: 0.5, range: 700, later: 'arena' },
  cheer: { takes: 2, gain: 0.7, range: 700, later: 'arena' },
  // The creatures soldiers turn into (sim/forms.ts). Whoever turns is heard two streets away: run, or come and see.
  howl: { takes: 1, gain: 0.7, range: 1500, later: 'forms' },
  snarl: { takes: 2, gain: 0.6, range: 700, later: 'forms' },
  spit: { takes: 2, gain: 0.5, range: 600, later: 'forms' },
  chitter: { takes: 1, gain: 0.7, range: 1100, later: 'forms' },
  shriek: { takes: 2, gain: 0.5, range: 1300, later: 'forms' },
  servo: { takes: 1, gain: 0.6, range: 1100, later: 'forms' },
  rocket: { takes: 1, gain: 0.75, range: 1700, later: 'forms' },
  // The war's news: your point under attack, a banner going up, and money for something done.
  horn: { takes: 1, gain: 0.3, later: 'war' },
  flag: { takes: 1, gain: 0.16, range: 800, later: 'war' },
  drum: { takes: 1, gain: 0.55, later: 'war' },
  // The machines (client/machine-sound.ts): feet with motors in them, guns that charge first, and the drone's hum, which is how you find it.
  servo_step: { takes: 2, gain: 0.3, range: 420, later: 'machines' },
  servo_heavy: { takes: 2, gain: 0.7, range: 900, later: 'machines' },
  android_shot: { takes: 2, gain: 0.5, range: 1300, later: 'machines' },
  sentinel_charge: { takes: 1, gain: 0.55, range: 900, later: 'machines' },
  sentinel_shot: { takes: 1, gain: 0.9, range: 2000, later: 'machines' },
  drone_hum: { takes: 1, gain: 0.2, range: 480, later: 'machines' },
  drone_zap: { takes: 1, gain: 0.45, range: 700, later: 'machines' },
  weld: { takes: 1, gain: 0.3, range: 520, later: 'machines' },
  machine_stomp: { takes: 1, gain: 1, range: 1500, later: 'machines' },
  machine_boot: { takes: 1, gain: 0.5, range: 900, later: 'machines' },
  machine_down: { takes: 2, gain: 0.7, range: 900, later: 'machines' },
  // The Anvil and what a night of Zombies vs Humans hides (sim/secret.ts). A soul goes by twenty times: it stays under the rest.
  forged: { takes: 1, gain: 0.42, range: 900, later: 'secret' },
  lantern: { takes: 1, gain: 0.5, later: 'secret' },
  soul: { takes: 3, gain: 0.2, range: 620, later: 'secret' },
  laid: { takes: 1, gain: 0.75, later: 'secret' },
  drummer: { takes: 1, gain: 0.6, range: 700, later: 'secret' },
  knock: { takes: 1, gain: 0.45, range: 620, later: 'secret' },
  gave: { takes: 1, gain: 0.6, range: 620, later: 'secret' },
  hint: { takes: 1, gain: 0.12, later: 'secret' },
  march: { takes: 1, gain: 0.28, later: 'secret' },
  cash: { takes: 1, gain: 0.22 },
  cured: { takes: 1, gain: 0.4 },
  infected: { takes: 1, gain: 0.55 },
  heart: { takes: 1, gain: 0.28 },
  siren: { takes: 1, gain: 0.24, later: 'night' },
  bed_day: { takes: 1, gain: 0.16 },
  bed_night: { takes: 1, gain: 0.13 },
  bed_haven: { takes: 1, gain: 0.09 },
  // The weather (sim/weather.ts). A step in the rain carries half as far as a dry one, but it is the louder of the two
  // up close: a splash says exactly where you are. Thunder rolls over the whole front.
  bed_rain: { takes: 1, gain: 0.34, later: 'rain' },
  thunder: { takes: 3, gain: 0.8, later: 'storm' },
  splash: { takes: 3, gain: 0.42, range: 260, later: 'rain' },
  bed_storm: { takes: 1, gain: 0.3, later: 'wind' },
} as const satisfies Record<string, SoundDef>;

export type SoundName = keyof typeof SOUNDS;

/** How a trip ends, the same in every place: sound, loudness, pitch, seconds after. The pay is counted out once the news is over. */
export const RESULTS = {
  win: [['find_epic', 1.2, 1, 0]],
  loss: [['drum', 1.2, 0.6, 0], ['drum', 0.8, 0.5, 0.7]],
  pay: [['scrap', 1, 1, 1.3], ['cash', 1.4, 1, 1.6]],
} as const satisfies Record<string, readonly (readonly [SoundName, number, number, number])[]>;

/** Seconds of the ambience loops that repeat seamlessly (LOOP in scripts/warfare-sound/sounds.mjs). */
export const BED_LOOP_S = 10;

export const shotSound = (weapon: WeaponId, silenced: boolean): SoundName => (silenced ? 'shot_silenced' : `shot_${weapon}`);

/** A sound through a wall keeps this share of its loudness and loses everything above this pitch. */
const WALL_GAIN = 0.55;
const WALL_HZ = 850;
/** Pitches above this are lost with distance; beside you everything is heard. */
const FAR_HZ = 1100;
const OPEN_HZ = 18000;

export interface Placement { gain: number; pan: number; cutoff: number }

/**
 * How a sound at (dx, dy) world px from your ears is heard: quieter and duller with distance, dull behind a wall,
 * and to the side it is on ON SCREEN (`right` is the world direction of screen right). Null when out of earshot.
 */
export function place(dx: number, dy: number, range: number, right: { x: number; y: number }, walled: boolean): Placement | null {
  const d = Math.hypot(dx, dy);
  if (d >= range) return null;
  const near = 1 - d / range;
  return {
    gain: near * near * (walled ? WALL_GAIN : 1),
    // Within a few steps it is all round you; by 400 px it sits fully to its side (never hard in one ear).
    pan: Math.max(-0.85, Math.min(0.85, (dx * right.x + dy * right.y) / 400)),
    cutoff: Math.min(walled ? WALL_HZ : OPEN_HZ, FAR_HZ * (OPEN_HZ / FAR_HZ) ** near),
  };
}
