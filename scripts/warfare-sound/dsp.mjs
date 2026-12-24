/**
 * dsp.mjs — the small signal kit the Warfare sounds are made with: seeded noise, filters, envelopes and mixing
 * on plain Float32Arrays. No dependencies.
 */
export const SR = 44100;
const TAU = Math.PI * 2;

/** Seeded random (mulberry32), so a rebuild gives the same sounds. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const buf = seconds => new Float32Array(Math.ceil(seconds * SR));
/** Fill `seconds` from a function of time. */
export function gen(seconds, f) {
  const b = buf(seconds);
  for (let i = 0; i < b.length; i++) b[i] = f(i / SR, i);
  return b;
}
export const noise = (seconds, r) => gen(seconds, () => r() * 2 - 1);
/** Exponential decay with a short attack. */
export const env = (t, attack, tau) => (t < 0 ? 0 : t < attack ? t / attack : Math.exp(-(t - attack) / tau));
export const shape = (b, f) => b.map((v, i) => v * f(i / SR));
export const drive = (b, k) => b.map(v => Math.tanh(v * k));

/** RBJ biquad. `freq` may be a function of time (recomputed every 32 samples). */
export function filter(b, type, freq, q = 0.707) {
  const out = new Float32Array(b.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0, b1, b2, a1, a2;
  const at = typeof freq === 'function' ? freq : () => freq;
  for (let i = 0; i < b.length; i++) {
    if (i % 32 === 0) {
      const w = TAU * Math.min(SR * 0.45, Math.max(15, at(i / SR))) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
      if (type === 'lp') { b1 = (1 - c) / a0; b0 = b2 = b1 / 2; }
      else if (type === 'hp') { b1 = -(1 + c) / a0; b0 = b2 = -b1 / 2; }
      else { b0 = al / a0; b1 = 0; b2 = -b0; }
      a1 = (-2 * c) / a0; a2 = (1 - al) / a0;
    }
    const x = b[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y;
  }
  return out;
}

/** Mix parts `[buffer, gain, atSeconds]` into one buffer. */
export function mix(seconds, ...parts) {
  const out = buf(seconds);
  for (const [b, g = 1, at = 0] of parts) {
    const o = Math.round(at * SR);
    for (let i = 0; i < b.length && i + o < out.length; i++) if (i + o >= 0) out[i + o] += b[i] * g;
  }
  return out;
}

/** Struck metal or wood: a few inharmonic decaying partials. */
export function modal(seconds, partials) {
  return gen(seconds, t => {
    let v = 0;
    for (const [f, g, tau] of partials) v += Math.sin(TAU * f * t) * g * Math.exp(-t / tau);
    return v * Math.min(1, t / 0.0006);
  });
}

/** A sine whose pitch follows `freq(t)`. */
export function sweep(seconds, freq) {
  let p = 0;
  return gen(seconds, t => Math.sin((p += (TAU * freq(t)) / SR)));
}

export function rms(b) { let s = 0; for (const v of b) s += v * v; return Math.sqrt(s / b.length); }
export function normalise(b, peak = 0.89) {
  let m = 0;
  for (const v of b) m = Math.max(m, Math.abs(v));
  return m ? b.map(v => (v * peak) / m) : b;
}
/** Short fade out so nothing ends on a click. */
export function fadeOut(b, seconds = 0.02) {
  const n = Math.min(b.length, Math.round(seconds * SR));
  for (let i = 0; i < n; i++) b[b.length - 1 - i] *= i / n;
  return b;
}
/**
 * Make a loop seamless: the last `cross` seconds are blended into the start, and the start is repeated at the end,
 * so the player can loop any `period`-long window (MP3 encoders pad both ends with silence).
 */
export function seamless(b, period, pad = 0.4) {
  const n = Math.round(period * SR), cross = b.length - n, one = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = i < cross ? i / cross : 1;
    one[i] = b[i] * Math.sqrt(k) + (i < cross ? b[i + n] * Math.sqrt(1 - k) : 0);
  }
  return gen(period + pad, (_, i) => one[i % n]);
}

/** A small stone room round a sound (Schroeder): eight echoes that lose their top as they die, smeared by two more; only the room comes back. */
export function room(b, decay = 1.2) {
  let out = new Float32Array(b.length);
  for (const d of [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]) {
    const line = new Float32Array(d), g = 0.001 ** (d / SR / decay);
    for (let i = 0, low = 0; i < b.length; i++) {
      const v = line[i % d];
      low += (v - low) * 0.6;
      line[i % d] = b[i] + low * g;
      out[i] += v / 8;
    }
  }
  for (const d of [556, 225]) {
    const line = new Float32Array(d);
    out = out.map((x, i) => { const v = line[i % d], y = v - 0.5 * x; line[i % d] = x + 0.5 * y; return y; });
  }
  return out;
}
