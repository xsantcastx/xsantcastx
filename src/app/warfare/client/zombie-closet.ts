/** zombie-closet.ts — your own zombie, kept in this browser. Whatever is stored, a whole and valid look comes back. */
import { cleanLook, type ZombieLook } from '../sim/zombie-look';

const KEY = 'xw.zombie';

export function savedLook(): ZombieLook {
  try { return cleanLook(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return cleanLook(null); } // no storage, or rubbish in it
}

export function saveLook(look: ZombieLook): void {
  try { localStorage.setItem(KEY, JSON.stringify(cleanLook(look))); } catch { /* storage blocked: this visit only */ }
}
