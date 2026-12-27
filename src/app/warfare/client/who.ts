/** who.ts — the note about who you are (sim/who.ts), kept in this browser for your base. Written by the war, only read elsewhere. */
import { cleanWho, type Who, whoSaved } from '../sim/who';
import { readProfile } from './profile';

const KEY = 'xw.who';

export function keepWho(w: Who): void {
  try { const now = JSON.stringify(w); if (localStorage.getItem(KEY) !== now) localStorage.setItem(KEY, now); } catch { /* storage blocked: at your base you are a newcomer */ }
}

export function readWho(): Who {
  try {
    const note = localStorage.getItem(KEY);
    return note ? cleanWho(JSON.parse(note)) : whoSaved(readProfile(), localStorage.getItem('xw.guest') ?? '');
  } catch { return cleanWho(null); } // no storage, or rubbish in it
}
