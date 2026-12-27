/**
 * travel.ts — where you are in the one world (sim/places.ts), kept in the address so that a reload puts you back there.
 * Haven is the plain address. The names in it are the ones old links used.
 */
import { type Place, type Trip, TRIPS } from '../sim/places';

const IN_URL: Readonly<Record<Place, string>> = { war: 'war', siege: 'zombies', battle: 'battle', raid: 'raid', base: 'base' };

export function placeFromUrl(): Place {
  const at = new URLSearchParams(location.search), q = at.get('mode');
  if (at.has('party')) return 'war'; // a friend's invite link: straight to them
  return (Object.keys(IN_URL) as Place[]).find(p => IN_URL[p] === q) ?? 'war';
}

export function keepPlace(place: Place): void {
  history.replaceState(history.state, '', place === 'war' ? location.pathname : `${location.pathname}?mode=${IN_URL[place]}`);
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
