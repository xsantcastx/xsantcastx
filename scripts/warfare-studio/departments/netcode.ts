/**
 * Netcode: what a front costs to send. `studio netcode budget` fills a front with bots, builds every
 * client's real snapshot with the server's own code (game-server/src/visibility.ts), encodes it the way
 * Colyseus does (msgpack) at the server's rates, and turns the bytes into kB/s per player and dollars
 * per month against the owner's budget.
 */
import * as path from 'node:path';
import { pack } from 'msgpackr';
import { snapshotFor } from '../../../game-server/src/visibility';
import { MAX_FRONT_PLAYERS, SIM_HZ, SNAPSHOT_HZ, type MeView } from '../../../src/app/warfare/sim/protocol';
import { createWorld, step } from '../../../src/app/warfare/sim/world';
import { fail, fmt, num, pass, read, STUDIO, table, warn, worst, type Department } from '../lib/kit';

interface Budget {
  monthlyBudgetUsd: number;
  servers: { region: string; machine: string; usdPerMonth: number }[];
  egressUsdPerGb: number;
  pricingSource: string;
  pricesChecked: string;
  perMessageOverheadBytes: number;
  perClientKBpsCap: number;
  averagePlayersOnlinePerServer: number;
  /** Last accepted measurement: a change may not make either number more than 10% worse. */
  baseline: { measured: string; fullFrontKBpsP95: number; typicalKBpsAvg: number };
}

export const loadBudget = (): Budget => JSON.parse(read(path.join(STUDIO, 'netcode', 'budget.json')));

export interface Measure { players: number; seconds: number; avgBytes: number; p95Bytes: number; kbpsAvg: number; kbpsP95: number; ms: number }

/** Bytes each client receives per snapshot on a front of `players` bots, measured over `seconds`. */
export function measure(players: number, seconds: number, overhead: number, seed = 11): Measure {
  const t0 = Date.now();
  const w = createWorld(seed, players);
  const every = Math.round(SIM_HZ / SNAPSHOT_HZ);
  const sizes: number[] = [];
  const steps = Math.round(seconds * SIM_HZ);
  const last = new Map<string, MeView>();
  // Warm up 5 s so bots leave Haven and spread out (and everyone's first, complete snapshot is sent).
  const warm = 5 * SIM_HZ;
  for (let i = 1; i <= warm + steps; i++) {
    step(w, 1 / SIM_HZ);
    if (i % every) continue;
    const counting = i > warm;
    const events = w.events.splice(0);
    // Colyseus sends messages as msgpack (msgpackr), so this is the size on the wire before framing.
    // Each client gets only what changed about its own soldier since its last snapshot, as on the server.
    for (const s of w.soldiers.values()) {
      const { msg, full } = snapshotFor(w, s, i, events, last.get(s.id) ?? null);
      last.set(s.id, full);
      if (counting) sizes.push(pack(msg).length + overhead);
    }
  }
  sizes.sort((a, b) => a - b);
  const avg = sizes.reduce((a, b) => a + b, 0) / sizes.length;
  const p95 = sizes[Math.floor(sizes.length * 0.95)];
  return { players, seconds, avgBytes: avg, p95Bytes: p95, kbpsAvg: (avg * SNAPSHOT_HZ) / 1000, kbpsP95: (p95 * SNAPSHOT_HZ) / 1000, ms: Date.now() - t0 };
}

/** GB a month for `players` online around the clock at `kbps` each. */
export const gbPerMonth = (kbps: number, players: number) => (kbps * 1000 * players * 30 * 24 * 3600) / 1e9;

export const netcode: Department = {
  id: 'netcode',
  title: 'Netcode and servers',
  playbook: 'scripts/warfare-studio/departments/netcode.md',
  commands: {
    budget: {
      help: 'Measure real snapshot sizes on a full front and price the egress against the monthly budget.',
      usage: '[--players 100] [--seconds 20] [--online 8]',
      run(a) {
        const b = loadBudget();
        const players = num(a, 'players', MAX_FRONT_PLAYERS);
        const m = measure(players, num(a, 'seconds', 20), b.perMessageOverheadBytes);
        const online = num(a, 'online', b.averagePlayersOnlinePerServer);
        const typical = measure(Math.max(1, online), num(a, 'seconds', 20), b.perMessageOverheadBytes);
        const servers = b.servers.reduce((s, x) => s + x.usdPerMonth, 0);
        const egressGb = gbPerMonth(typical.kbpsAvg, online) * b.servers.length;
        const egressUsd = egressGb * b.egressUsdPerGb;
        const left = b.monthlyBudgetUsd - servers;
        const affordable = left > 0 ? left / b.egressUsdPerGb / gbPerMonth(typical.kbpsAvg, 1) : 0;
        console.log(table([
          ['measured', `${players} bots, ${m.seconds} s at ${SNAPSHOT_HZ} snapshots/s (${fmt(m.ms / 1000)} s to run)`],
          ['per snapshot', `${fmt(m.avgBytes, 0)} B average, ${fmt(m.p95Bytes, 0)} B p95 (msgpack + ${b.perMessageOverheadBytes} B framing)`],
          ['per player', `${fmt(m.kbpsAvg)} kB/s average, ${fmt(m.kbpsP95)} kB/s p95 on a ${players}-player front (cap ${b.perClientKBpsCap})`],
          ['typical front', `${online} online: ${fmt(typical.kbpsAvg)} kB/s average per player`],
          ['servers', `${b.servers.map(s => `${s.region} ${s.machine} $${s.usdPerMonth}`).join(', ')} = $${servers}/month`],
          ['egress', `${online} online per server, all month: ${fmt(egressGb)} GB = $${fmt(egressUsd, 2)}/month at $${b.egressUsdPerGb}/GB`],
          ['total', `$${fmt(servers + egressUsd, 2)} of $${b.monthlyBudgetUsd}`],
          ['headroom', `the budget pays egress for about ${fmt(affordable, 0)} players online around the clock, across both servers`],
          ['prices', `${b.pricesChecked}: ${b.pricingSource}`],
        ]));
      },
    },
  },
  gates: [
    {
      id: 'bandwidth',
      what: 'Bytes per player never get worse than the baseline; flags a full front over target and a bill over budget',
      run() {
        const b = loadBudget();
        const m = measure(MAX_FRONT_PLAYERS, 6, b.perMessageOverheadBytes);
        const servers = b.servers.reduce((s, x) => s + x.usdPerMonth, 0);
        const typical = measure(b.averagePlayersOnlinePerServer, 6, b.perMessageOverheadBytes);
        const usd = servers + gbPerMonth(typical.kbpsAvg, b.averagePlayersOnlinePerServer) * b.servers.length * b.egressUsdPerGb;
        const base = b.baseline;
        const line = `full front: ${fmt(m.kbpsAvg)} kB/s average, ${fmt(m.kbpsP95)} kB/s p95 per player (target ${b.perClientKBpsCap}, baseline ${base.fullFrontKBpsP95})`;
        const typ = `typical front (${b.averagePlayersOnlinePerServer} online): ${fmt(typical.kbpsAvg)} kB/s per player (baseline ${base.typicalKBpsAvg})`;
        const cost = `${b.averagePlayersOnlinePerServer} online per server all month: $${fmt(usd, 2)}/month of $${b.monthlyBudgetUsd}`;
        const worse = (now: number, was: number) => now > was * 1.1;
        return worst([
          worse(m.kbpsP95, base.fullFrontKBpsP95) ? fail(line + ': more than 10% worse than the baseline') : m.kbpsP95 > b.perClientKBpsCap ? warn(line + ': over target') : pass(line),
          worse(typical.kbpsAvg, base.typicalKBpsAvg) ? fail(typ + ': more than 10% worse than the baseline') : pass(typ),
          usd > b.monthlyBudgetUsd ? warn(cost + ': over budget, the owner must see this before fronts go live') : pass(cost),
        ]);
      },
    },
  ],
};
