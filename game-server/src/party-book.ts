/**
 * Parties across the whole server: a party stays one when somebody goes through a gate (sim/places.ts).
 *
 * Every room's world holds the same `parties` (sim/party.ts), so whoever is in one is in it everywhere: in Haven, in the Raid,
 * the Long Night and the Front. This file adds where each of them is, brings them into the same room, and keeps a place in the
 * party for whoever is on their way or at their base, which has no server. It lives as long as the process: a restart is the end
 * of all parties, as it always was.
 */
import { matchMaker } from '@colyseus/core';
import { createParties } from '../../src/app/warfare/sim/party';
import { type MateView, PARTY_CODE } from '../../src/app/warfare/sim/protocol';
import type { FrontRoom, Player } from './front-room';
import { partyCode, soldierId } from './soldier-store';
import { besideMe } from './visibility';

const DAY_MS = 86_400_000;
/** A party keeps the place of somebody who is nowhere on this server for so long: on a slow phone the way is long, and a base takes its time. */
export const GONE_MS = 2 * 60_000, BASE_MS = 60 * 60_000;

export const parties = createParties();

/** `room` is null while they are on their way, at their base (`base`) or gone; then they are forgotten at `until` (ms). */
export interface Whereabouts { name: string; room: FrontRoom | null; base: boolean; until: number }
/** Everybody on this server, by soldier. */
export const folk = new Map<string, Whereabouts>();

export const playerBy = (id: string): Player | undefined => folk.get(id)?.room?.players.get(id);
export function* everybody(): Generator<[FrontRoom, Player]> {
  for (const [id, { room }] of folk) { const p = room?.players.get(id); if (room && p) yield [room, p]; }
}

/** Is this their invite link? Today's code or yesterday's. */
export function owns(p: Player, code: string): boolean {
  const day = Math.floor(Date.now() / DAY_MS);
  return partyCode(p.secret, day) === code || partyCode(p.secret, day - 1) === code;
}
export function ownerOf(code: string): Player | undefined {
  for (const [, p] of everybody()) if (owns(p, code)) return p;
  return undefined;
}

export const matesOf = (id: string): string[] => parties.byId.get(parties.of.get(id) ?? '')?.members.filter(m => m !== id) ?? [];

/** The party of `id`, as far as it is not beside them in `room` (those come with the snapshots). */
export function matesAway(room: FrontRoom, id: string): MateView[] {
  return matesOf(id).filter(m => folk.get(m)?.room !== room || !besideMe(room.world, id, m))
    .map(m => { const f = folk.get(m); return [m, f?.name ?? '?', f?.room?.place ?? (f?.base ? 'base' : null)]; });
}

/** Whoever goes where one of their party is, or comes by the link of somebody who is there, comes into the same room while it has a place. */
export function joinTheirMates(): void {
  const { controller } = matchMaker, any = controller.invokeMethod;
  controller.invokeMethod = async function (method, name, options, auth) {
    const { token, party } = (options ?? {}) as { token?: unknown; party?: unknown }, id = soldierId(token);
    if (method === 'joinOrCreate') {
      const friend = typeof party === 'string' && PARTY_CODE.test(party) ? ownerOf(party)?.id : undefined;
      const rooms = new Set([...(friend ? [friend] : []), ...(id ? matesOf(id) : [])].map(m => folk.get(m)?.room));
      for (const room of rooms) if (room && room.roomName === name && !room.closing) {
        try { return await matchMaker.joinById(room.roomId, options, auth); } catch { /* full: the next, or like anybody else */ }
      }
    }
    return any.call(this, method, name, options, auth);
  };
}
