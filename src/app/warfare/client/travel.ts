/**
 * travel.ts — where you are in the one world (sim/places.ts), kept in the address so that a reload puts you back there.
 * Haven is the plain address. The names in it are the ones old links used.
 */
import type { Place } from '../sim/places';

const IN_URL: Readonly<Record<Place, string>> = { war: 'war', siege: 'zombies', battle: 'battle', raid: 'raid', base: 'base' };

export function placeFromUrl(): Place {
  const at = new URLSearchParams(location.search), q = at.get('mode');
  if (at.has('party')) return 'war'; // a friend's invite link: straight to them
  return (Object.keys(IN_URL) as Place[]).find(p => IN_URL[p] === q) ?? 'war';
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
