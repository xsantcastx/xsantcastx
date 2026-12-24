/** zombie-closet.ts — your own zombie, kept in this browser. Whatever is stored, a whole and valid look comes back. */
import { cleanLook, type ZombieLook } from '../sim/zombie-look';

const KEY = 'xw.zombie';

export function savedLook(): ZombieLook { return madeLook() ?? cleanLook(null); }

/** The one you made, or null when you never made one: then others see one of the crowd (sim/zombie-look.ts `lookOf`). */
export function madeLook(): ZombieLook | null {
  try { const raw = localStorage.getItem(KEY); return raw ? cleanLook(JSON.parse(raw)) : null; } catch { return null; } // no storage, or rubbish in it
}

export function saveLook(look: ZombieLook): void {
  try { localStorage.setItem(KEY, JSON.stringify(cleanLook(look))); } catch { /* storage blocked: this visit only */ }
}
