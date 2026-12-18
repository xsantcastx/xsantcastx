/**
 * Economy: Scrap comes in through faucets (kills, map loot, challenges) and leaves through sinks (the
 * store, Exchange tax, Arena rake, poster fees, loot lost on death). The model below says, per player
 * type, how fast Scrap is earned, how long a skin takes, and whether the money supply runs away.
 * Gold-only rule from the owner applies: Scrap is earned in play, never bought, and every chance game
 * shows its odds and pays back under 100%.
 */
import * as path from 'node:path';
import { fail, fmt, num, pass, read, STUDIO, table, worst, type Department, type GateResult } from '../lib/kit';

interface Faucet { id: string; scrap: number; doc: string }
interface Sink { id: string; kind: 'spend' | 'fee'; rate?: number; doc: string }
interface Player { id: string; share: number; hoursPerDay: number; perHour: Record<string, number>; dailyChallenge: number; spendShare: Record<string, number> }
export interface Model {
  faucets: Faucet[];
  sinks: Sink[];
  players: Player[];
  prices: { cheapestSkin: number; midSkin: number; topSkin: number };
  targets: { hoursToCheapestSkin: [number, number]; hoursToMidSkin: [number, number]; sinkShare: [number, number]; exchangeTax: [number, number]; arenaRtpMax: number };
}

export const loadModel = (): Model => JSON.parse(read(path.join(STUDIO, 'economy', 'model.json')));

export interface PlayerFlow { id: string; incomePerHour: number; incomePerDay: number; sinkPerDay: number; sinkShare: number; hoursToCheapest: number; hoursToMid: number; daysToTop: number }

export function flows(m: Model): PlayerFlow[] {
  const scrap = new Map(m.faucets.map(f => [f.id, f.scrap]));
  return m.players.map(p => {
    let perHour = 0;
    for (const [k, n] of Object.entries(p.perHour)) perHour += n * (scrap.get(k) ?? 0);
    const perDay = perHour * p.hoursPerDay + p.dailyChallenge * (scrap.get('dailyChallenge') ?? 0);
    let out = 0;
    for (const s of m.sinks) {
      const share = p.spendShare[s.id] ?? 0;
      out += s.kind === 'spend' ? share : share * (s.rate ?? 0);
    }
    const sinkPerDay = perDay * out;
    const incomePerHour = perDay / p.hoursPerDay;
    // The store share of income is what buys skins.
    const storePerHour = incomePerHour * (p.spendShare['lockerStore'] ?? 0);
    return {
      id: p.id, incomePerHour, incomePerDay: perDay, sinkPerDay, sinkShare: out,
      hoursToCheapest: m.prices.cheapestSkin / incomePerHour,
      hoursToMid: m.prices.midSkin / incomePerHour,
      daysToTop: storePerHour > 0 ? m.prices.topSkin / (storePerHour * p.hoursPerDay) : Infinity,
    };
  });
}

/** Share of all Scrap made in a day that leaves the game, weighted by how many players of each type. */
export function populationSinkShare(m: Model): number {
  const f = flows(m);
  let made = 0, gone = 0;
  m.players.forEach((p, i) => { made += p.share * f[i].incomePerDay; gone += p.share * f[i].sinkPerDay; });
  return gone / made;
}

const inBand = (v: number, [lo, hi]: [number, number]) => v >= lo && v <= hi;

export function checkModel(m: Model): GateResult {
  const out: GateResult[] = [];
  const ids = [...m.faucets.map(f => f.id), ...m.sinks.map(s => s.id)];
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) out.push(fail(`duplicate faucet/sink ids: ${dup.join(', ')}`));
  for (const x of [...m.faucets, ...m.sinks]) if (!x.doc) out.push(fail(`${x.id}: no "doc" saying where the owner or design doc set it (everything needs a meaning)`));
  const shares = m.players.reduce((s, p) => s + p.share, 0);
  if (Math.abs(shares - 1) > 1e-6) out.push(fail(`player shares add up to ${shares}, not 1`));
  const known = new Set(ids);
  for (const p of m.players) for (const k of [...Object.keys(p.perHour), ...Object.keys(p.spendShare)]) if (!known.has(k)) out.push(fail(`${p.id}: "${k}" is not a faucet or sink`));
  for (const p of m.players) {
    const store = p.spendShare['lockerStore'] ?? 0;
    if (store > 1) out.push(fail(`${p.id}: spends more than all their income at the store`));
  }
  const tax = m.sinks.find(s => s.id === 'exchangeTax')?.rate ?? 0;
  out.push(inBand(tax, m.targets.exchangeTax) ? pass(`Exchange tax ${tax * 100}%`) : fail(`Exchange tax ${tax * 100}% outside ${m.targets.exchangeTax.map(x => fmt(x * 100)).join('-')}%`));
  const rake = m.sinks.find(s => s.id === 'arenaRake')?.rate ?? 0;
  const rtp = 1 - rake;
  out.push(rtp <= m.targets.arenaRtpMax ? pass(`Arena pays back ${fmt(rtp * 100)}% (under 100%: a Scrap sink, odds shown)`) : fail(`Arena pays back ${fmt(rtp * 100)}%: must stay at or under ${m.targets.arenaRtpMax * 100}%`));
  for (const f of flows(m)) {
    const a = `${f.id}: ${fmt(f.incomePerHour, 0)} Scrap/hour, cheapest skin in ${fmt(f.hoursToCheapest)} h, mid skin in ${fmt(f.hoursToMid)} h`;
    out.push(inBand(f.hoursToCheapest, m.targets.hoursToCheapestSkin) && (f.id !== 'casual' || inBand(f.hoursToMid, m.targets.hoursToMidSkin))
      ? pass(a) : fail(`${a} (targets: cheapest ${m.targets.hoursToCheapestSkin.join('-')} h; casual mid ${m.targets.hoursToMidSkin.join('-')} h)`));
  }
  const share = populationSinkShare(m);
  const line = `sinks remove ${fmt(share * 100)}% of the Scrap made each day (target ${m.targets.sinkShare.map(x => fmt(x * 100)).join('-')}%)`;
  out.push(inBand(share, m.targets.sinkShare) ? pass(line) : fail(line + (share < m.targets.sinkShare[0] ? ': Scrap piles up and prices inflate' : ': players get poorer over time')));
  return worst(out);
}

export const economy: Department = {
  id: 'economy',
  title: 'Economy and market',
  playbook: 'scripts/warfare-studio/departments/economy.md',
  commands: {
    report: {
      help: 'Scrap earned and spent per player type, time to each skin price, and the population sink share.',
      run() {
        const m = loadModel();
        const rows: (string | number)[][] = [['player', 'Scrap/h', 'Scrap/day', 'leaves/day', 'sink %', 'cheapest skin h', 'mid skin h', 'top skin days']];
        for (const f of flows(m)) rows.push([f.id, fmt(f.incomePerHour, 0), fmt(f.incomePerDay, 0), fmt(f.sinkPerDay, 0), fmt(f.sinkShare * 100), fmt(f.hoursToCheapest), fmt(f.hoursToMid), fmt(f.daysToTop)]);
        console.log(table(rows));
        console.log(`\nWhole population: sinks remove ${fmt(populationSinkShare(m) * 100)}% of the Scrap made each day.`);
      },
    },
    sim: {
      help: 'Money supply over time for a population: how much unspent Scrap sits in the game.',
      usage: '[--days 60] [--players 200]',
      run(a) {
        const m = loadModel();
        const days = num(a, 'days', 60), n = num(a, 'players', 200);
        const f = flows(m);
        let supply = 0;
        const rows: (string | number)[][] = [['day', 'Scrap in the game', 'per player']];
        for (let d = 1; d <= days; d++) {
          m.players.forEach((p, i) => { supply += n * p.share * (f[i].incomePerDay - f[i].sinkPerDay); });
          if (d === 1 || d % 7 === 0 || d === days) rows.push([d, fmt(supply, 0), fmt(supply / n, 0)]);
        }
        console.log(table(rows));
        console.log('\nSupply always grows a little (players save up). It must grow slower than prices are set for: compare per player with the skin prices.');
      },
    },
  },
  gates: [{ id: 'scrap-model', what: 'Scrap model: every faucet and sink has a source, time to a skin is fair, sinks keep up, Arena under 100%', run: () => checkModel(loadModel()) }],
};
