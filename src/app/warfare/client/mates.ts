/**
 * mates.ts — your party in the other places of the one world (sim/places.ts), online only: the server says who is where
 * (`mates`, game-server/src/party-book.ts). When one of them goes through a gate, one chip offers to go too. It waits until
 * you stand safe, then for CHIP_S; after that the Locker still has the button.
 */
import type { MateView } from '../sim/protocol';
import type { Mode, Place } from '../sim/places';

export interface Mate { id: string; name: string; /** Null: on their way, or gone. */ place: Place | null }
export interface MateCall { name: string; place: Mode }

const CHIP_S = 30;
const PLACES: readonly unknown[] = ['war', 'raid', 'siege', 'battle', 'base'] satisfies Place[];

export class Mates {
  list: Mate[] = [];
  /** Where they were; null until the server has told us the first time. */
  private was: Map<string, Place | null> | null = null;
  private call: (MateCall & { id: string; until: number }) | null = null;

  /** `byLink`: a friend's link brought you here, so where that friend is already is news. */
  constructor(private readonly here: Mode, private readonly byLink = false) {}

  /** What the server said. Returns who went somewhere since the last time. */
  take(raw: MateView[]): Mate[] {
    const was = this.was;
    this.list = raw.map(([id, name, place]) => ({ id, name, place: PLACES.includes(place) ? place : null }));
    this.was = new Map(this.list.map(m => [m.id, m.place]));
    const moved = this.list.filter(m => m.place && m.place !== this.here && (was ? was.get(m.id) !== m.place : this.byLink));
    for (const m of moved) if (m.place && m.place !== 'base') this.call = { id: m.id, name: m.name, place: m.place, until: 0 };
    return moved;
  }

  /** The chip now, the same object as long as nothing changed. `now` in seconds. */
  chip(now: number, safe: boolean): MateCall | null {
    const c = this.call;
    if (!c) return null;
    if (this.was?.get(c.id) !== c.place || (c.until && now > c.until)) { this.call = null; return null; }
    if (!safe) return null;
    c.until ||= now + CHIP_S;
    return c;
  }
}
