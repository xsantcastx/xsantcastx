/**
 * profile.ts — your soldier on this device (offline front only): written every few seconds and when the page
 * goes away, read back when you return (sim/save.ts says what is in it and checks it).
 *
 * Once sign-in and the game server land, the server keeps this; the shape stays the same.
 */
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
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

/** Today's board and the Hall of Fame of the war on this device (sim/fame.ts). */
const FAME = 'xw.fame';
export function readHall(): unknown {
  try { return JSON.parse(localStorage.getItem(FAME) || 'null'); } catch { return null; }
}
export function writeHall(fame: object): void {
  try { localStorage.setItem(FAME, JSON.stringify(fame)); } catch { /* storage blocked: this session only */ }
}

export function writeProfile(save: object): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage blocked: this session only */ }
}
