/**
 * profile.ts — your soldier on this device (offline front only): written every few seconds and when the page
 * goes away, read back when you return (sim/save.ts says what is in it and checks it).
 *
 * Once sign-in and the game server land, the server keeps this; the shape stays the same.
 */
import { claim, mine, putAside, read, write } from './keep';

const KEY = 'xw.profile';
const MET = 'xw.online';
/** True once, for somebody who has a soldier from playing the bots and goes online: that one stays there. */
export function firstOnline(): boolean {
  try {
    if (!localStorage.getItem(KEY) || localStorage.getItem(MET)) return false;
    localStorage.setItem(MET, '1');
    return true;
  } catch { return false; }
}

/** Something is written there, whether or not it can be read. */
export function hasProfile(): boolean {
  try { return !!localStorage.getItem(KEY); } catch { return true; }
}

export function readProfile(): unknown {
  try { return JSON.parse(read(KEY) || 'null'); } catch { putAside(KEY); return null; }
}

/** Today's board and the Hall of Fame of the war on this device (sim/fame.ts). */
const FAME = 'xw.fame';
export function readHall(): unknown {
  try { return JSON.parse(read(FAME) || 'null'); } catch { return null; }
}
export function writeHall(fame: object): void {
  write(FAME, JSON.stringify(fame));
}

/** False when this browser keeps nothing: the soldier lasts until the page closes (keep.ts). */
export function writeProfile(save: object): boolean {
  claim(KEY);
  return write(KEY, JSON.stringify(save));
}
/** The soldier on this device is the one on this page: not when another page has taken them over since (keep.ts). */
export const takeProfile = (): void => claim(KEY);
export const profileMine = (): boolean => mine(KEY);
/** The save is there and the war could not read it: a copy stays, for whoever looks into it. */
export const keepUnreadable = (): void => putAside(KEY);
