/**
 * travel.ts — where you are in the one world (sim/places.ts), kept in the address so that a reload puts you back there.
 * Haven is the plain address. The names in it are the ones old links used.
 */
import type { Place } from '../sim/places';

const IN_URL: Readonly<Record<Place, string>> = { war: 'war', siege: 'zombies', battle: 'battle', raid: 'raid', base: 'base' };

export function placeFromUrl(): Place {
  const at = new URLSearchParams(location.search), q = at.get('mode');
  if (at.has('party')) return 'war'; // a friend's invite link: straight to them
  if (!q && leftInside()) return 'raid';
  return (Object.keys(IN_URL) as Place[]).find(p => IN_URL[p] === q) ?? 'war';
}

const INSIDE = 'xw.inside', GRACE_MS = 20_000;
/**
 * The page goes away in the middle of a raid online. The server keeps the soldier there for a moment (front-room.ts `GRACE_S`):
 * pressing Play again in that time leads back in, because Haven would mean the raid is lost.
 */
export function leaveInside(): void {
  try { localStorage.setItem(INSIDE, String(Date.now())); } catch { /* storage blocked: Haven it is */ }
}
/** Asked once: the next visit begins in Haven as always. */
function leftInside(): boolean {
  try {
    const ago = Date.now() - Number(localStorage.getItem(INSIDE) ?? 0);
    localStorage.removeItem(INSIDE);
    return ago >= 0 && ago < GRACE_MS;
  } catch { return false; }
}

export function keepPlace(place: Place): void {
  history.replaceState(history.state, '', place === 'war' ? location.pathname : `${location.pathname}?mode=${IN_URL[place]}`);
}
