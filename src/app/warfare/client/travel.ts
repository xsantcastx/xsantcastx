/**
 * travel.ts — where you are in the one world (sim/places.ts), kept in the address so that a reload puts you back there.
 * Haven is the plain address. The names in it are the ones old links used.
 */
import { type Place, type Trip, TRIPS } from '../sim/places';
import { steps } from './kept';

const IN_URL: Readonly<Record<Place, string>> = { war: 'war', siege: 'zombies', battle: 'battle', raid: 'raid', base: 'base' };

export function placeFromUrl(): Place {
  const at = new URLSearchParams(location.search), q = at.get('mode');
  if (at.has('party')) return 'war'; // a friend's invite link: straight to them
  if (!q && leftInside()) return 'raid';
  return (Object.keys(IN_URL) as Place[]).find(p => IN_URL[p] === q) ?? 'war';
}

const INSIDE = 'xw.inside', GRACE_MS = 20_000, MARK_MS = 2000;
let marked = 0;
/**
 * In the middle of a raid online, or not any more: noted every two seconds, because a page that is closed or killed may not
 * get to say goodbye. The server keeps the soldier in there for a moment (front-room.ts `GRACE_S`): pressing Play again in
 * that time leads back in, because Haven would mean the raid is lost.
 */
export function markInside(on: boolean): void {
  const now = Date.now();
  if (on ? now - marked < MARK_MS : !marked) return;
  marked = on ? now : 0;
  try { if (on) localStorage.setItem(INSIDE, String(now)); else localStorage.removeItem(INSIDE); } catch { /* storage blocked: Haven it is */ }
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

/**
 * What a trip brought home, said once when you stand in Haven again (game.ts): whole lines, already in the player's
 * language. The latest call holds, so a place that pays more than once says its total.
 */
let brought: readonly string[] = [];
export function bringHome(lines: readonly string[]): void { brought = lines; }
export function takeHome(): readonly string[] { const lines = brought; brought = []; return lines; }

/** Files each trip brings in before you can stand there, more or less: the bar never shows more than is in. */
const FILES = 150;
/** Tell `on` how far the trip is (0 to 1) as its files come in; null when it is over. */
export function followTrip(on: ((share: number) => void) | null): void {
  let was = 0;
  steps.asked = steps.done = 0;
  steps.tell = on && ((done, asked) => { const at = 0.95 * done / Math.max(asked, FILES); if (at >= was + 0.01) on(was = at); });
}

/** The gates you have ever been through on this device: the guide (guide.ts) speaks only of the others. */
const SEEN_KEY = 'xw.places';

export function placesSeen(): Trip[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'); return Array.isArray(v) ? TRIPS.filter(p => v.includes(p)) : []; } catch { return []; }
}

export function sawPlace(place: Place): void {
  const seen = placesSeen();
  if (place === 'war' || seen.includes(place)) return;
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, place])); } catch { /* storage blocked: the guide says it again */ }
}
