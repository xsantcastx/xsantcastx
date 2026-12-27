/** sfx.ts — Your Base's sounds: Warfare's own recordings (client/sound-bank.ts), fetched after the first tap and never piled up. */
import { audioHidden, guardAudioContext } from '../../../shared/sound/audio-visibility';
import { readSoundSettings } from '../../client/sound';
import { type SoundName, SOUNDS } from '../../client/sound-bank';

const NAMES = [
  'shot_ridgeback', 'shot_gravedigger', 'shot_longreach', 'blast', 'bite', 'swipe', 'gurgle', 'zombie_die', 'dying', 'screech', 'groan', 'hammer', 'splinter', 'pickup', 'scrap', 'find_epic', 'kill', 'death', 'hit_armour', 'door_bang',
] as const satisfies readonly SoundName[];
export type Sfx = (typeof NAMES)[number];

export class Sounds {
  private ctx: AudioContext | null = null;
  private readonly takes = new Map<Sfx, AudioBuffer[]>();
  private readonly last = new Map<Sfx, number>();
  private voices = 0;
  private readonly wake = () => this.open();

  constructor() {
    for (const e of ['pointerup', 'keydown']) addEventListener(e, this.wake, true);
    // Walking in through the gate was already a gesture.
    if (navigator.userActivation?.hasBeenActive) this.open();
  }

  private open(): void {
    if (audioHidden()) return;
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    if (typeof AudioContext === 'undefined') return;
    const ctx = (this.ctx = new AudioContext());
    guardAudioContext(ctx);
    for (const n of NAMES) for (let i = 0; i < Math.min(3, SOUNDS[n].takes); i++) {
      void fetch(`assets/warfare/sounds/${n}-${i}.mp3`).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(n)))).then(b => ctx.decodeAudioData(b))
        .then(b => { const l = this.takes.get(n) ?? []; l.push(b); this.takes.set(n, l); }).catch(() => undefined); // one missing sound is only a quieter fight
    }
  }

  /** `far` in metres from the middle of the screen. */
  // The slider is squared, as in the war (client/sound.ts).
  play(name: Sfx, far = 0, loud = 1): void {
    const ctx = this.ctx, list = this.takes.get(name), s = readSoundSettings(), vol = s.muted ? 0 : s.volume ** 2 * SOUNDS[name].gain * loud * Math.max(0, 1 - far / 45);
    if (!ctx || !list?.length || vol < 0.02 || this.voices > 14 || ctx.currentTime - (this.last.get(name) ?? -1) < 0.07) return;
    this.last.set(name, ctx.currentTime);
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = 0.92 + Math.random() * 0.16;
    g.gain.value = vol * 0.8;
    src.connect(g).connect(ctx.destination);
    this.voices++;
    src.onended = () => { this.voices--; };
    src.start();
  }

  close(): void {
    for (const e of ['pointerup', 'keydown']) removeEventListener(e, this.wake, true);
    void this.ctx?.close();
    this.ctx = null;
  }
}
