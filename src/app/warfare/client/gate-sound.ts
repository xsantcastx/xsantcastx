/**
 * gate-sound.ts — what comes through Haven's gates (sim/places.ts) as you walk up to one: the Raid's alarm and its steel,
 * the Long Night's wind and far howls, the Front's drums and guns, and the hammers of your base. Heard from a few steps off,
 * quieter than the camp's own sounds. All of it is recordings the war already has, but for the alarm, which is two notes.
 *
 * sound.ts plays them and knows what is heard where; this only says which sound, when.
 */
import { GATES, type Trip } from '../sim/places';
import { TILE } from '../sim/rules';
import type { World } from '../sim/world';
import { BED_LOOP_S, type SoundName } from './sound-bank';
import type { Take } from './speakers';

/** How far a sound carries (world px) when not as sound-bank.ts has it, and the highest pitch that comes through (Hz). */
export interface Reach { range: number; hz: number }
/** A gate is silent past this. In the middle of the camp, six tiles from each, all four are a murmur. */
export const GATE_HEARD = 8 * TILE;

/** Seconds into the phrase, sound, loudness, pitch. */
type Phrase = readonly (readonly [number, SoundName, number, number])[];
interface Voice { hz: number; /** Seconds between two phrases. */ rest: readonly [number, number]; phrases: readonly Phrase[] }
const burst: Phrase = [0, 0.14, 0.28, 0.42].map(t => [t, 'shot_gravedigger', 0.45, 0.6] as const);
export const GATE_VOICE: Readonly<Record<Trip, Voice>> = {
  raid: { hz: 5000, rest: [3, 6.5], phrases: [[[0, 'door_bang', 0.35, 0.55]], [[0, 'hit_armour', 1, 0.55], [0.4, 'hit_armour', 0.6, 0.5]], [[0, 'bolt', 1, 0.5]]] },
  siege: { hz: 2200, rest: [5, 10], phrases: [[[0, 'howl', 0.7, 0.82]], [[0, 'howl', 0.55, 0.95], [1.5, 'howl', 0.4, 0.8]], [[0, 'groan', 0.7, 0.75]]] },
  battle: { hz: 800, rest: [1.2, 3], phrases: [[[0, 'drum', 0.7, 0.8], [0.8, 'drum', 0.45, 0.8]], burst, [[0, 'drum', 0.7, 0.8], [0.4, 'drum', 0.4, 0.8], [0.8, 'drum', 0.6, 0.8]], [[0, 'blast', 0.5, 0.55]], [[0, 'shot_longreach', 0.5, 0.6]]] },
  base: { hz: 7000, rest: [1.8, 4], phrases: [[[0, 'hammer', 0.5, 1], [0.5, 'hammer', 0.5, 1], [1, 'hammer', 0.6, 1]], [[0, 'hammer', 0.45, 0.8], [0.6, 'hammer', 0.5, 0.8]]] },
};
/** Loudness beside the gate of what never stops there. */
const HUM = 0.06, WIND = 0.17;

type Play = (name: SoundName, at: { x: number; y: number }, from: string, vol: number, rate: number, reach: Reach) => void;
/** What sound.ts lends it. `take` fetches a sound that is not here yet, and is undefined until it is. */
export interface Ears { play: Play; take(name: SoundName): Take | undefined; near(at: { x: number; y: number }, range: number): { gain: number; pan: number } | null }
interface Loop { level: GainNode; pan: StereoPannerNode | null; most: number }

export class GateSound {
  private readonly turn = new Map<Trip, { phrase: Phrase; from: number; said: number; next: number }>();
  private readonly loops = new Map<Trip, Loop>();
  private readonly here: boolean;
  constructor(private readonly world: World, private readonly ears: Ears) { this.here = !world.raid && !world.siege && !world.battle; }

  update(ctx: AudioContext, out: AudioNode, own: AudioScheduledSourceNode[]): void {
    if (!this.here) return;
    for (const g of GATES) {
      const p = this.ears.near(g, GATE_HEARD), loop = this.loops.get(g.id) ?? (p && this.open(g.id, ctx, out, own));
      if (loop) {
        loop.level.gain.setTargetAtTime(p ? p.gain * loop.most : 0, ctx.currentTime, 0.2);
        if (p) loop.pan?.pan.setTargetAtTime(p.pan, ctx.currentTime, 0.1);
      }
      if (p) this.speak(g); else this.turn.delete(g.id);
    }
  }

  private speak(g: { id: Trip; x: number; y: number }): void {
    const now = this.world.time, v = GATE_VOICE[g.id], pick = () => v.phrases[Math.floor(Math.random() * v.phrases.length)];
    let t = this.turn.get(g.id);
    if (!t || now >= t.next) {
      const from = t ? now : now + Math.random() * v.rest[0], phrase = pick(); // not all four at once as you walk in
      for (const [, name] of phrase) this.ears.take(name);
      this.turn.set(g.id, t = { phrase, from, said: 0, next: from + phrase[phrase.length - 1][0] + v.rest[0] + Math.random() * (v.rest[1] - v.rest[0]) });
    }
    while (t.said < t.phrase.length && now >= t.from + t.phrase[t.said][0]) {
      const [, name, vol, rate] = t.phrase[t.said++];
      if (this.ears.take(name)) this.ears.play(name, g, `gate-${g.id}`, vol, rate, { range: GATE_HEARD, hz: v.hz });
    }
  }

  /** The two that never stop: an alarm a long way down, and the wind of the night. */
  private open(id: Trip, ctx: AudioContext, out: AudioNode, own: AudioScheduledSourceNode[]): Loop | null {
    if (id !== 'raid' && id !== 'siege') return null;
    const level = ctx.createGain(), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null, lp = ctx.createBiquadFilter();
    level.gain.value = 0;
    lp.type = 'lowpass';
    if (id === 'siege') {
      const take = this.ears.take('bed_night');
      if (!take) return null;
      const wind = ctx.createBufferSource();
      wind.buffer = take.buffer; wind.loop = true;
      wind.loopStart = take.at + 0.05; wind.loopEnd = wind.loopStart + BED_LOOP_S;
      wind.playbackRate.value = 0.8; lp.frequency.value = 1400;
      wind.connect(lp);
      wind.start(0, wind.loopStart + 4); // not in step with the same wind over the whole city
      own.push(wind);
    } else {
      lp.frequency.value = 480;
      const swell = ctx.createGain(), slow = ctx.createOscillator(), depth = ctx.createGain();
      swell.gain.value = 0.55; depth.gain.value = 0.45; slow.frequency.value = 0.45;
      slow.connect(depth).connect(swell.gain);
      for (const hz of [110, 130.8]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(swell); o.start(); own.push(o); }
      slow.start(); own.push(slow);
      swell.connect(lp);
    }
    const tail = pan ? lp.connect(level).connect(pan) : lp.connect(level);
    tail.connect(out);
    const loop: Loop = { level, pan, most: id === 'raid' ? HUM : WIND };
    this.loops.set(id, loop);
    return loop;
  }
}
