/**
 * match.ts — run a real Warfare front with no screen, as fast as the CPU allows.
 *
 * It drives the exact sim the game and the server run (src/app/warfare/sim/world.ts) with its own bots,
 * reads everything back from the war ledger, and turns the rows into the numbers each department asks
 * about: Gameplay (time to kill, fight range), QA (invariants, via `onStep`), Netcode (snapshot sizes).
 */
import { drainLedger, type LedgerEntry } from '../../../src/app/warfare/sim/ledger';
import { createWorld, step, type World } from '../../../src/app/warfare/sim/world';
import { FRONT_SEED, SIM_HZ } from '../../../src/app/warfare/sim/protocol';

export interface MatchOptions {
  seed?: number;
  bots?: number;
  seconds: number;
  /** Sim steps per second; defaults to the server's SIM_HZ. */
  hz?: number;
  /** World clock at the start (seconds): pick a time at night to test night play. */
  startTime?: number;
  /** Called after every step with that step's ledger rows. Throw to stop the match (QA uses this). */
  onStep?: (w: World, rows: readonly LedgerEntry[]) => void;
}

export interface MatchReport {
  seed: number;
  bots: number;
  seconds: number;
  steps: number;
  /** Wall time the run took, in ms. */
  ms: number;
  rows: number;
  rowsByKind: Record<string, number>;
  shots: number;
  hits: number;
  accuracy: number;
  playerKills: number;
  zombieKills: number;
  deaths: number;
  deathsToZombies: number;
  infections: number;
  /** Median seconds from a victim's first hit (in one fight) to their death by a player. */
  ttkMedian: number | null;
  /** Median length of killing shots, in tiles (32 px). */
  killRangeMedianTiles: number | null;
  /** Kills per bot per hour of play. */
  killsPerBotHour: number;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function runMatch(o: MatchOptions): { world: World; report: MatchReport } {
  const seed = o.seed ?? FRONT_SEED;
  const bots = o.bots ?? 7;
  const hz = o.hz ?? SIM_HZ;
  const dt = 1 / hz;
  const w = createWorld(seed, bots, o.startTime ?? 0);
  const t0 = Date.now();
  const byKind: Record<string, number> = {};
  const firstHit = new Map<string, number>();
  const ttk: number[] = [];
  const range: number[] = [];
  let rows = 0;
  const steps = Math.round(o.seconds * hz);
  for (let i = 0; i < steps; i++) {
    step(w, dt);
    w.events.length = 0;
    const batch = drainLedger(w.ledger);
    rows += batch.length;
    for (const r of batch) {
      byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
      if (r.kind === 'hit' && r.target && !r.target.startsWith('z:') && !firstHit.has(r.target)) firstHit.set(r.target, r.t);
      if (r.kind === 'kill' && r.target) {
        const f = firstHit.get(r.target);
        if (f !== undefined) ttk.push(r.t - f);
        if (r.dist) range.push(r.dist / 32);
      }
      if ((r.kind === 'death' || r.kind === 'spawn') && r.actor) firstHit.delete(r.actor);
    }
    o.onStep?.(w, batch);
  }
  const k = (n: string) => byKind[n] ?? 0;
  let deathsToZombies = 0;
  for (const s of w.ledger.stats.values()) deathsToZombies += s.deathsToZombies;
  const report: MatchReport = {
    seed, bots, seconds: o.seconds, steps, ms: Date.now() - t0, rows, rowsByKind: byKind,
    shots: k('shot'), hits: k('hit'), accuracy: k('shot') ? k('hit') / k('shot') : 0,
    playerKills: k('kill'), zombieKills: k('zombieKill'), deaths: k('death'), deathsToZombies,
    infections: k('infected'),
    ttkMedian: median(ttk), killRangeMedianTiles: median(range),
    killsPerBotHour: bots ? k('kill') / bots / (o.seconds / 3600) : 0,
  };
  return { world: w, report };
}
