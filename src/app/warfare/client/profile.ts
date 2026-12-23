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

export function readProfile(): unknown {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

export function writeProfile(save: object): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage blocked: this session only */ }
}
