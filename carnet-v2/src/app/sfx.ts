// Sound effects, synthesised with the Web Audio API: original sounds, no audio files to load or license.
// Settings (on/off and volume) live in their own localStorage key so they survive a progress reset or backup load.
import { useSyncExternalStore } from "react";

export type Sfx = "tap" | "pick" | "correct" | "wrong" | "combo" | "level" | "complete" | "fail" | "streak" | "gem" | "promo";
export interface SfxSettings { on: boolean; vol: number }

const KEY = "dgtB_sfx";
const DEFAULTS: SfxSettings = { on: true, vol: 0.6 };
let settings: SfxSettings = load();
const subs = new Set<() => void>();

function load(): SfxSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (raw && typeof raw.on === "boolean" && typeof raw.vol === "number") return { on: raw.on, vol: Math.min(1, Math.max(0, raw.vol)) };
  } catch { /* private mode or bad JSON: use defaults */ }
  return { ...DEFAULTS };
}

export function getSfx(): SfxSettings { return settings; }
export function setSfx(next: Partial<SfxSettings>) {
  settings = { ...settings, ...next, vol: Math.min(1, Math.max(0, next.vol ?? settings.vol)) };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  subs.forEach((f) => f());
}
export function useSfxSettings(): SfxSettings {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, getSfx, getSfx);
}

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

type Wave = OscillatorType;
/** One note: frequency (Hz) or [from, to] slide, start offset and length (s), wave, relative gain. */
interface Note { f: number | [number, number]; at: number; len: number; wave?: Wave; gain?: number }

const C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880, C6 = 1046.5, E6 = 1318.5, G6 = 1568;

const SOUNDS: Record<Sfx, Note[]> = {
  // Aleta: a bubbly "bloop", like a bubble rising in water.
  tap: [{ f: [260, 720], at: 0, len: 0.14, wave: "sine", gain: 0.8 }, { f: [420, 980], at: 0.07, len: 0.1, wave: "sine", gain: 0.45 }],
  pick: [{ f: 1200, at: 0, len: 0.035, wave: "triangle", gain: 0.25 }],
  correct: [{ f: E5, at: 0, len: 0.12, wave: "triangle" }, { f: A5, at: 0.09, len: 0.22, wave: "triangle" }],
  wrong: [{ f: [233, 196], at: 0, len: 0.16, wave: "square", gain: 0.22 }, { f: [196, 165], at: 0.13, len: 0.22, wave: "square", gain: 0.2 }],
  combo: [{ f: E5, at: 0, len: 0.09, wave: "triangle" }, { f: G5, at: 0.07, len: 0.09, wave: "triangle" }, { f: C6, at: 0.14, len: 0.2, wave: "triangle" }],
  level: [C5, E5, G5, C6].map((f, i): Note => ({ f, at: i * 0.09, len: i === 3 ? 0.4 : 0.12, wave: "triangle" }))
    .concat([{ f: E6, at: 0.36, len: 0.35, wave: "sine", gain: 0.35 }]),
  complete: [{ f: G5, at: 0, len: 0.12, wave: "triangle" }, { f: C6, at: 0.1, len: 0.12, wave: "triangle" }, { f: E6, at: 0.2, len: 0.12, wave: "triangle" },
    { f: C6, at: 0.32, len: 0.45, wave: "triangle", gain: 0.7 }, { f: G6, at: 0.32, len: 0.45, wave: "sine", gain: 0.3 }],
  fail: [{ f: [392, 330], at: 0, len: 0.25, wave: "triangle", gain: 0.6 }, { f: [330, 262], at: 0.22, len: 0.4, wave: "triangle", gain: 0.5 }],
  streak: [{ f: [300, 900], at: 0, len: 0.3, wave: "sawtooth", gain: 0.12 },
    { f: C6, at: 0.22, len: 0.14, wave: "triangle" }, { f: E6, at: 0.32, len: 0.14, wave: "triangle" }, { f: G6, at: 0.42, len: 0.5, wave: "triangle", gain: 0.8 }],
  gem: [{ f: E6, at: 0, len: 0.08, wave: "sine", gain: 0.6 }, { f: G6, at: 0.06, len: 0.08, wave: "sine", gain: 0.6 }, { f: 2093, at: 0.12, len: 0.25, wave: "sine", gain: 0.45 }],
  promo: [{ f: C5, at: 0, len: 0.14, wave: "triangle" }, { f: C5, at: 0.15, len: 0.08, wave: "triangle" }, { f: D5, at: 0.24, len: 0.14, wave: "triangle" },
    { f: G5, at: 0.4, len: 0.14, wave: "triangle" }, { f: C6, at: 0.55, len: 0.6, wave: "triangle" }, { f: E6, at: 0.55, len: 0.6, wave: "sine", gain: 0.35 }],
};

/** Plays a sound unless muted. Never throws: sound is a nicety. */
export function play(name: Sfx) {
  if (!settings.on || settings.vol <= 0) return;
  try {
    const ac = audio();
    if (!ac) return;
    const out = ac.createGain();
    out.gain.value = 0.32 * settings.vol * settings.vol; // squared: the slider feels even to the ear
    out.connect(ac.destination);
    const t0 = ac.currentTime + 0.01;
    for (const n of SOUNDS[name]) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = n.wave ?? "triangle";
      const s = t0 + n.at, e = s + n.len;
      if (Array.isArray(n.f)) { o.frequency.setValueAtTime(n.f[0], s); o.frequency.exponentialRampToValueAtTime(n.f[1], e); }
      else o.frequency.setValueAtTime(n.f, s);
      const peak = n.gain ?? 1;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(peak, s + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, e);
      o.connect(g).connect(out);
      o.start(s); o.stop(e + 0.02);
    }
  } catch { /* audio unavailable */ }
}
