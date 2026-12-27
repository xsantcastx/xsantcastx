/**
 * places.ts: every room of this process, so that Haven can be told how many players are in the other places and what is
 * on there (sim/places-news.ts). Read only: no room touches another's world, and nobody is named.
 */
import { placeNow, type PlacesMsg } from '../../src/app/warfare/sim/places-news';
import type { FrontRoom } from './front-room';

/** In the order they opened, which is the order the matchmaker fills them in. */
export const rooms = new Set<FrontRoom>();

const here = (r: FrontRoom): string[] => [...r.players.values()].filter(p => p.client).map(p => p.id);

/** For somebody whose world's clock says `at`. */
export function placesNow(at: number): PlacesMsg {
  const out: PlacesMsg = {};
  for (const kind of ['raid', 'siege', 'battle'] as const) {
    const busy = [...rooms].filter(r => r.world[kind]).map(r => ({ r, ids: here(r) })).filter(q => q.ids.length);
    if (!busy.length) continue;
    // What is on: in the one with a place free, where the gate would take you.
    const to = busy.find(q => q.r.clients.length < q.r.maxClients) ?? busy[0];
    Object.assign(out, placeNow(to.r.world, busy.reduce((n, q) => n + q.ids.length, 0), to.ids, at));
  }
  return out;
}
