/** sfx.ts — the sounds of your base: Warfare's own recordings (client/sound-bank.ts) through the same speakers as the war, so as loud and as mute. */
import { BED_LOOP_S, RESULTS, type SoundName, SOUNDS } from '../../client/sound-bank';
import { speakers, type Stay } from '../../client/speakers';

const NAMES = [
  'shot_ridgeback', 'shot_gravedigger', 'shot_longreach', 'blast', 'bite', 'swipe', 'gurgle', 'zombie_die', 'dying', 'screech', 'groan', 'hammer', 'splinter', 'pickup', 'scrap', 'cash', 'find_epic', 'drum', 'death', 'hit_armour',
  'door_bang', 'door_open', 'door_close', 'bed_day',
] as const satisfies readonly SoundName[];
export type Sfx = (typeof NAMES)[number];
/** Silent past this many metres from the middle of the screen. */
const FAR = 45;

export class Sounds {
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private readonly last = new Map<string, number>();
  private voices = 0;
  private readonly stay: Stay = speakers.join((ctx, out) => {
    this.ctx = ctx;
    this.out = out;
    for (const n of NAMES) void speakers.fetch(n).then(() => { if (n === 'bed_day') this.wind(); });
  });

  /** The same wind as over the war by day. */
  private wind(): void {
    const { ctx, out } = this, take = speakers.takes.get('bed_day')?.[0];
    if (!ctx || !out || !take) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = take.buffer; src.loop = true;
    src.loopStart = take.at + 0.05; src.loopEnd = src.loopStart + BED_LOOP_S;
    g.gain.value = 0;
    g.gain.setTargetAtTime(SOUNDS.bed_day.gain, ctx.currentTime, 0.5);
    src.connect(g).connect(out);
    src.start(0, src.loopStart);
    this.stay.loops.push(src);
  }

  /** `far` in metres from the middle of the screen; `later` in seconds from now. Fades with distance as the war's do. */
  play(name: Sfx, far = 0, loud = 1, rate = 1, later = 0): void {
    const { ctx, out } = this, list = speakers.takes.get(name), vol = SOUNDS[name].gain * loud * Math.max(0, 1 - far / FAR) ** 2, key = later ? `${name}${later}` : name;
    if (!ctx || !out || ctx.state !== 'running' || speakers.settings.muted || !list?.length || vol < 0.02 || this.voices > 14 || ctx.currentTime - (this.last.get(key) ?? -1) < 0.07) return;
    this.last.set(key, ctx.currentTime);
    const src = ctx.createBufferSource(), g = ctx.createGain(), take = list[Math.floor(Math.random() * list.length)];
    src.buffer = take.buffer;
    src.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    g.gain.value = vol;
    src.connect(g).connect(out);
    this.voices++;
    src.onended = () => { this.voices--; g.disconnect(); };
    src.start(ctx.currentTime + later, take.at);
    speakers.heard(name);
  }

  /** Won, lost, paid: as everywhere else. */
  result(how: keyof typeof RESULTS): void { for (const [name, loud, rate, later] of RESULTS[how]) this.play(name, 0, loud, rate, later); }

  close(): void {
    this.stay.leave();
    this.ctx = this.out = null;
  }
}
