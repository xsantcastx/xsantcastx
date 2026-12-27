/**
 * keep.ts: what is kept in this browser and must not be lost. Two things go wrong there, and since every trip through a
 * gate reads your soldier again (sim/places.ts) both would cost a player something:
 *  - storage that is full or shut: then it is kept in this page's memory, and lasts until the page closes;
 *  - two pages with the same game: the one you play has it (`claim`), and the other writes nothing until you are back at
 *    it, when it reads again what is there now (game.ts).
 */
const PAGE = Math.random().toString(36).slice(2);
const memory = new Map<string, string>();

export function read(key: string): string | null {
  const m = memory.get(key);
  if (m !== undefined) return m;
  try { return localStorage.getItem(key); } catch { return null; }
}

/** False when the browser would not take it: it is only in memory. */
export function write(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); memory.delete(key); return true; } catch { memory.set(key, value); return false; }
}

export function drop(key: string): void {
  memory.delete(key);
  try { localStorage.removeItem(key); } catch { /* it never got there */ }
}

const owner = (key: string): string => `${key}.page`;
/** This page plays with it now. One opened behind the page you look at waits until you turn to it. */
export function claim(key: string): void {
  if (document.visibilityState === 'hidden') return;
  try { localStorage.setItem(owner(key), PAGE); } catch { try { localStorage.removeItem(owner(key)); } catch { /* shut: nobody else has it either */ } }
}
/** No other page has taken it over. */
export function mine(key: string): boolean {
  try { const at = localStorage.getItem(owner(key)); return !at || at === PAGE; } catch { return true; }
}

/** Something there that this version cannot read: put beside it before anything is written over it. */
export function putAside(key: string): void {
  const raw = read(key);
  if (raw) write(`${key}.unreadable`, raw);
}
