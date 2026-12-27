/**
 * speakers.ts — the one pair of speakers every place plays through (sim/places.ts): the war's sounds (sound.ts) and your
 * base's (frontier/client/sfx.ts) share one audio context, one volume and one mute (`xw.sound`), and the recordings
 * fetched so far. A browser gives a page only a few contexts, so a trip through a gate never makes another.
 *
 * Browsers allow no sound before the first click, tap or key, so that is when the context is made. Each place joins with a
 * way in of its own, which fades in as you arrive and out as you leave; the sound of the gate itself goes past both.
 *
 * place → its way in → a compressor → the master volume.
 */
import { audioHidden, guardAudioContext } from '../../shared/sound/audio-visibility';
import { SOUNDS, type SoundDef, type SoundName } from './sound-bank';

const KEY = 'xw.sound';
const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const; // touch only counts as one when the finger lifts
const LOUD = 0.7;
/** How quickly a place comes and goes: after three of these it is there, or silent. Seconds. */
const FADE_IN = 0.3, FADE_OUT = 0.15;
const GONE_MS = 900;

export interface SoundSettings { volume: number; muted: boolean }
export function readSoundSettings(): SoundSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SoundSettings>;
    return { volume: typeof s.volume === 'number' && s.volume >= 0 && s.volume <= 1 ? s.volume : LOUD, muted: s.muted === true };
  } catch { return { volume: LOUD, muted: false }; }
}

export interface Take { buffer: AudioBuffer; /** Where the sound starts (MP3 files open with a little silence). */ at: number }
/** A place's hold on the speakers. */
export interface Stay {
  /** Sounds that go on until they are stopped: they end with the stay. */
  readonly loops: AudioScheduledSourceNode[];
  /** Fade out and let go. */
  leave(): void;
}

export class Speakers {
  settings = readSoundSettings();
  ctx: AudioContext | null = null;
  readonly takes = new Map<SoundName, Take[]>();
  /** Names played, newest last (browser tests read it). */
  readonly log: string[] = [];
  private failed = 0;
  /** Contexts made since the page opened. */
  private made = 0;
  private bus: AudioNode | null = null;
  private master: GainNode | null = null;
  private listening = false;
  private readonly waiting = new Set<() => void>();
  private readonly coming = new Map<SoundName, Promise<void>>();
  /** Asked for and never came: tried again in the next place, not at every step of this one. */
  private readonly lost = new Set<SoundName>();
  private readonly wake = () => this.unlock();

  /** Someone is here: `begin` runs once, as soon as there is sound (now, or at the first press), with their own way in. */
  join(begin: (ctx: AudioContext, out: AudioNode) => void): Stay {
    this.settings = readSoundSettings();
    for (const name of this.lost) this.coming.delete(name);
    this.lost.clear();
    // Kept as long as anyone is here: a call or a locked phone can stop the context at any time, and the next press wakes it.
    if (!this.listening) for (const e of GESTURES) window.addEventListener(e, this.wake, true);
    this.listening = true;
    if (navigator.webdriver) (window as unknown as Record<string, unknown>)['__warsound'] = () => ({
      state: this.ctx?.state ?? 'none', files: [...this.takes.values()].reduce((n, t) => n + t.length, 0), failed: this.failed,
      played: [...this.log], volume: this.master?.gain.value ?? null, made: this.made,
    });
    const loops: AudioScheduledSourceNode[] = [];
    let ctx: AudioContext | null = null, out: GainNode | null = null;
    const open = () => {
      ctx = this.ctx!;
      out = ctx.createGain();
      out.gain.value = 0;
      out.gain.setTargetAtTime(1, ctx.currentTime, FADE_IN);
      out.connect(this.bus!);
      begin(ctx, out);
    };
    if (this.ctx) { open(); this.unlock(); } else {
      this.waiting.add(open);
      if (navigator.userActivation?.hasBeenActive) this.unlock(); // arriving by a click on the library's button is a press already
    }
    return {
      loops,
      leave: () => {
        this.waiting.delete(open);
        if (!ctx || !out) return;
        const way = out;
        way.gain.setTargetAtTime(0, ctx.currentTime, FADE_OUT);
        setTimeout(() => { for (const l of loops) l.stop(); way.disconnect(); }, GONE_MS);
        ctx = out = null;
      },
    };
  }

  /** The page is left for good: nothing stays open behind it. */
  close(): void {
    if (this.listening) for (const e of GESTURES) window.removeEventListener(e, this.wake, true);
    this.listening = false;
    const ctx = this.ctx;
    if (ctx) { this.master!.gain.setTargetAtTime(0, ctx.currentTime, 0.05); setTimeout(() => void ctx.close().catch(() => undefined), 300); }
    this.ctx = this.bus = this.master = null;
    this.takes.clear();
    this.coming.clear();
    this.lost.clear();
    this.log.length = 0;
    if (typeof window !== 'undefined') delete (window as unknown as Record<string, unknown>)['__warsound'];
  }

  set(s: Partial<SoundSettings>): void {
    // Your base has only the on and off: turned down to nothing in the Locker, on means heard again.
    const quiet = s.muted === false && !(s.volume ?? this.settings.volume);
    this.settings = { ...this.settings, ...s, ...(quiet ? { volume: LOUD } : {}) };
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* storage blocked: lasts until reload */ }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.03);
  }

  /** The slider is squared: halfway sounds like half as loud. */
  private level(): number { return this.settings.muted ? 0 : this.settings.volume ** 2 * 1.6; }

  private unlock(): void {
    if (audioHidden() || typeof AudioContext === 'undefined') return;
    if (!this.ctx) {
      const ctx = this.ctx = guardAudioContext(new AudioContext({ latencyHint: 'interactive' }));
      this.made++;
      this.master = ctx.createGain();
      this.master.gain.value = this.level();
      // A squad firing at once is held down here, not clipped.
      const squash = ctx.createDynamicsCompressor();
      squash.threshold.value = -14; squash.ratio.value = 6; squash.attack.value = 0.002; squash.release.value = 0.16;
      squash.connect(this.master).connect(ctx.destination);
      this.bus = squash;
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    const now = [...this.waiting];
    this.waiting.clear();
    for (const open of now) open();
  }

  /** Every take of a sound, fetched once however many places want it. Only after the first press. */
  fetch(name: SoundName): Promise<void> {
    const had = this.coming.get(name), ctx = this.ctx;
    if (had || !ctx) return had ?? Promise.resolve();
    const def: SoundDef = SOUNDS[name];
    const come = Promise.all(Array.from({ length: def.takes }, async (_, i): Promise<Take | null> => {
      try {
        const r = await fetch(`/assets/warfare/sounds/${name}-${i}.mp3`);
        if (!r.ok) throw new Error(String(r.status));
        const buffer = await ctx.decodeAudioData(await r.arrayBuffer());
        return { buffer, at: opening(buffer) };
      } catch { return null; } // one missing sound is one silence, never a broken game
    })).then(all => {
      if (ctx !== this.ctx) return;
      const got = all.filter(t => t !== null);
      this.failed += all.length - got.length;
      if (got.length) this.takes.set(name, got); else this.lost.add(name);
    });
    this.coming.set(name, come);
    return come;
  }

  heard(name: SoundName): void {
    this.log.push(name);
    if (this.log.length > 200) this.log.shift();
  }

  // ── Through a gate ───────────────────────────────────────────────────────

  /**
   * A gate swings open and the wind takes you; home, the door shuts behind you, the wind drops and two warm notes say so.
   * All of it is handed over at once, so the new world's loading cannot make it stutter.
   */
  cross(home: boolean): void {
    const ctx = this.ctx, bus = this.bus;
    if (!ctx || !bus || ctx.state !== 'running' || this.settings.muted) return;
    this.heard(home ? 'door_close' : 'door_open');
    const t = ctx.currentTime + 0.02;
    const swell = (g: GainNode, at: number, top: number, up: number, len: number) => {
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(top, at + up);
      g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    };
    const door = (name: SoundName, at: number, vol: number, rate: number) => {
      const take = this.takes.get(name)?.[0];
      if (!take) return;
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = take.buffer; src.playbackRate.value = rate; g.gain.value = SOUNDS[name].gain * vol;
      src.connect(g).connect(bus);
      src.start(at, take.at);
    };
    const note = (hz: number, to: number, at: number, top: number, up: number, len: number) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(hz, at);
      o.frequency.exponentialRampToValueAtTime(to, at + len);
      swell(g, at, top, up, len);
      o.connect(g).connect(bus);
      o.start(at); o.stop(at + len);
    };
    const len = 1.6, air = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate), d = air.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const wind = ctx.createBufferSource(), band = ctx.createBiquadFilter(), g = ctx.createGain();
    wind.buffer = air;
    band.type = 'bandpass'; band.Q.value = 0.8;
    band.frequency.setValueAtTime(home ? 1100 : 220, t);
    band.frequency.exponentialRampToValueAtTime(home ? 240 : 1200, t + len);
    swell(g, t, 0.26, home ? 0.12 : 0.7, len);
    wind.connect(band).connect(g).connect(bus);
    wind.start(t);
    if (home) {
      door('door_close', t + 0.1, 1.2, 0.8);
      note(392, 392, t + 0.45, 0.13, 0.03, 1.1);
      note(523.3, 523.3, t + 0.7, 0.13, 0.03, 1.5);
    } else {
      door('door_open', t, 2.2, 0.75);
      door('door_bang', t + 0.75, 0.6, 0.6);
      note(98, 49, t + 0.7, 0.3, 0.02, 0.9);
    }
  }
}

/** Seconds of silence a decoded file opens with. */
function opening(b: AudioBuffer): number {
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > 0.004) return Math.max(0, i / b.sampleRate - 0.001);
  return 0;
}

export const speakers = new Speakers();
