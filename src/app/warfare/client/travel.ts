/**
 * travel.ts — where you are in the one world (sim/places.ts), kept in the address so that a reload puts you back there.
 * Haven is the plain address. The names in it are the ones old links used.
 */
import type { Place } from '../sim/places';
import { steps } from './kept';

const IN_URL: Readonly<Record<Place, string>> = { war: 'war', siege: 'zombies', battle: 'battle', raid: 'raid', base: 'base' };

export function placeFromUrl(): Place {
  const at = new URLSearchParams(location.search), q = at.get('mode');
  if (at.has('party')) return 'war'; // a friend's invite link: straight to them
  return (Object.keys(IN_URL) as Place[]).find(p => IN_URL[p] === q) ?? 'war';
}

export function keepPlace(place: Place): void {
  history.replaceState(history.state, '', place === 'war' ? location.pathname : `${location.pathname}?mode=${IN_URL[place]}`);
}

/** Files each trip brings in before you can stand there, more or less: the bar never shows more than is in. */
const FILES = 150;
/** Tell `on` how far the trip is (0 to 1) as its files come in; null when it is over. */
export function followTrip(on: ((share: number) => void) | null): void {
  let was = 0;
  steps.asked = steps.done = 0;
  steps.tell = on && ((done, asked) => { const at = 0.95 * done / Math.max(asked, FILES); if (at >= was + 0.01) on(was = at); });
}
