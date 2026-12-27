/**
 * trip-deeds.ts: the day's challenges, the season and the gun skins count what you do in every place, because it is one soldier.
 *
 * The Raid is played by the saved soldier, so it counts there and then (`raidDeeds`). The Long Night and the Front never
 * load them: when a round is over, `deedsOf` says what you did in it and `payTrip` writes that onto the save together
 * with the pay (sim/trip.ts). Whoever pays (the browser offline, the server online) calls it once a round.
 * Pure TypeScript, no DOM.
 */
import { CHALLENGE_PAY, challengesOn, challengesTick, dayOf, readDaily } from './challenges';
import { killCounts } from './fame';
import { type Kills, killsOf, rowsAfter, statsOf } from './ledger';
import type { WeaponId } from './rules';
import { type FallenSave, SAVE_VERSION, type SoldierSave } from './save';
import { readSeason, scored, SEASON_POINTS, seasonOf, seasonPoints, seasonTurns } from './season';
import { creditSave, type TripPay } from './trip';
import type { World } from './world';
import { NIGHT_S } from './zombies';

export interface TripDeeds {
  kills: Kills;
  /** Alive and human when the night ended. */
  dawn?: boolean;
  /** Zones taken in a battle, and whether their side won it with their help: standing about on the side that wins is no win of theirs. */
  zones?: number;
  won?: boolean;
}

export const DEEDS = {
  /**
   * So many kills with the copy of your gun make one on its skins. Bots at your place make about 32 kills in a night of
   * 11 minutes and 37 in a battle of 13, some 170 an hour; the war gives 34 (the economy model's regular player). A
   * fifth makes an hour the same wherever you spend it, so nobody has to leave the war for a skin, or stay in it.
   */
  killsForOne: 5,
  /** Zones that count for the season in one battle: what a good soldier takes. */
  zones: 4,
} as const;

/** What `id` did in the round that has just ended; undefined while it runs, and for whoever is not on its board. */
export function deedsOf(w: World, id: string): TripDeeds | undefined {
  const { siege, battle } = w, night = siege?.board?.find(r => r[0] === id), fight = battle?.board?.find(r => r[0] === id);
  const kills = () => killsOf(statsOf(w.ledger, id), (siege ?? battle)!.before.get(id)?.[2]);
  if (night) return { kills: kills(), dawn: siege!.win === 'humans' && night[2] >= NIGHT_S };
  return fight ? { kills: kills(), zones: fight[4], won: battle!.win === fight[2] && fight[3] + fight[4] + fight[5] > 0 } : undefined;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** The save with a round's deeds on it at `time` (seconds, the real clock): challenges and their pay, season points, kills for skins. */
export function creditDeeds<T extends SoldierSave | FallenSave>(save: T, deeds: TripDeeds, time: number): T {
  if (save?.v !== SAVE_VERSION || !Number.isFinite(time)) return save;
  const out = { ...save };

  // A front played alone has a clock of its own, up to a turn of the sun ahead: a day begun there is never begun again.
  const today = dayOf(time), t = save.daily?.day === today + 1 ? (today + 1) * 86400 : time;
  const day = dayOf(t), n = readDaily({ time: t }, save.daily)?.n ?? [0, 0, 0];
  let done = 0, moved = false;
  challengesOn(day).forEach((c, k) => {
    const more = n[k] < c.need ? count(c.trip?.(deeds)) : 0;
    if (!more) return;
    moved = true;
    n[k] = Math.min(c.need, n[k] + more);
    if (n[k] < c.need) return;
    done++;
    out.scrap = count(out.scrap) + CHALLENGE_PAY[k];
  });
  if (moved) out.daily = { day, n };

  const p = SEASON_POINTS, pts = done * p.challenge + (deeds.dawn ? p.dawn : 0) + Math.min(DEEDS.zones, count(deeds.zones)) * p.zone + (deeds.won ? p.win : 0);
  const season = seasonOf(t), was = readSeason(save.season);
  if (pts && season && (was?.n ?? 0) <= season) out.season = scored(was?.n === season ? was : { n: season, pts: 0, kills: 0, won: was?.won ?? [] }, pts);

  for (const [id, kills] of Object.entries(deeds.kills.guns) as [WeaponId, number][]) {
    const more = Math.floor(count(kills) / DEEDS.killsForOne), b = out.skins?.[id];
    if (more) out.skins = { ...out.skins, [id]: { ...(b ?? { bought: 0, on: 'factory' }), kills: count(b?.kills) + more } };
  }
  return out;
}

/** `creditSave`, and what they did on top. A save that is there but cannot be read gets no progress. */
export function payTrip(raw: unknown, pay: TripPay, deeds?: TripDeeds, time?: number): SoldierSave | FallenSave {
  const save = creditSave(raw, pay), readable = raw === null || raw === undefined || (raw as { v?: unknown }).v === SAVE_VERSION;
  return deeds && time !== undefined && readable ? creditDeeds(save, deeds, time) : save;
}

/** Each step of the Raid: its rows count for the day's challenges and the season as the war's do. The Hall and the day's board stay the war's. */
export function raidDeeds(w: World): void {
  challengesTick(w);
  const rows = rowsAfter(w.ledger, w.fameReader.seq);
  if (!rows.length) return;
  w.fameReader.seq = rows[rows.length - 1].seq;
  seasonTurns(w.fame, w.time);
  for (const r of rows) {
    const s = w.soldiers.get(r.actor);
    if (!s || s.bot || (r.kind === 'kill' && (r.asZombie || r.target === s.id || !killCounts(w, s, r)))) continue;
    seasonPoints(w, s, r);
  }
}
