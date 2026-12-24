/**
 * Economy: Scrap comes in through faucets (kills, map loot, challenges) and leaves through sinks (the
 * store, Exchange tax, Arena rake, poster fees, loot lost on death). The model below says, per player
 * type, how fast Scrap is earned, how long Mags' gear takes, and whether the money supply runs away.
 * Skins cost kills with the gun, never Scrap (sim/skins.ts), so their pace is checked in kills.
 * Gold-only rule from the owner applies: Scrap is earned in play, never bought, and every chance game
 * shows its odds and pays back under 100%.
 */
import * as path from 'node:path';
import { STOCK } from '../../../src/app/warfare/sim/shop';
import { SKINS } from '../../../src/app/warfare/sim/skins';
import { ARENA, ARENA_GUNS, ARENA_ODDS, GLADIATORS, PAIRS, winChance } from '../../../src/app/warfare/sim/arena';
import { bestOf3, bestReturn, duel, emptyArena } from '../lib/arena';
import { fail, fmt, num, pass, read, STUDIO, table, worst, type Department, type GateResult } from '../lib/kit';

interface Faucet { id: string; scrap: number; doc: string }
interface Sink { id: string; kind: 'spend' | 'fee'; rate?: number; doc: string }
interface Player { id: string; share: number; hoursPerDay: number; perHour: Record<string, number>; dailyChallenge: number; spendShare: Record<string, number> }
export interface Model {
  faucets: Faucet[];
  sinks: Sink[];
  players: Player[];
  targets: { hoursToStarterArmour: [number, number]; hoursToDearest: [number, number]; hoursToFirstSkin: [number, number]; hoursToAllSkins: [number, number]; hoursToNextFinish: [number, number]; sinkShare: [number, number]; exchangeTax: [number, number]; arenaRtpMax: number };
}

export const loadModel = (): Model => JSON.parse(read(path.join(STUDIO, 'economy', 'model.json')));

export interface PlayerFlow { id: string; incomePerHour: number; incomePerDay: number; sinkPerDay: number; sinkShare: number; hoursToStarterArmour: number; hoursToDearest: number; hoursToFirstSkin: number; hoursToAllSkins: number; hoursToNextFinish: number }

const price = (id: string): number => STOCK.find(o => o.id === id)!.price;
/** What a new soldier saves for first, and the dearest thing on Mags' shelf. */
const STARTER_ARMOUR = price('helmet_bump') + price('vest_soft'), DEAREST = Math.max(...STOCK.map(o => o.price));
/** The plain colours are the ladder everybody climbs (`all skins`); the patterned ones after it are for a gun you stay with, so each is timed alone. */
const FIRST_SKIN = SKINS[1].kills, ALL_SKINS = SKINS.reduce((n, k) => n + (k.pattern ? 0 : k.kills), 0), DEAREST_FINISH = Math.max(...SKINS.map(k => (k.pattern ? k.kills : 0)));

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
    const killsPerHour = (p.perHour['zombieKill'] ?? 0) + (p.perHour['playerKill'] ?? 0);
    return {
      id: p.id, incomePerHour, incomePerDay: perDay, sinkPerDay, sinkShare: out,
      hoursToStarterArmour: STARTER_ARMOUR / incomePerHour, hoursToDearest: DEAREST / incomePerHour,
      hoursToFirstSkin: FIRST_SKIN / killsPerHour, hoursToAllSkins: ALL_SKINS / killsPerHour, hoursToNextFinish: DEAREST_FINISH / killsPerHour,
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
    const store = p.spendShare['magsSupplies'] ?? 0;
    if (store > 1) out.push(fail(`${p.id}: spends more than all their income at the store`));
  }
  const tax = m.sinks.find(s => s.id === 'exchangeTax')?.rate ?? 0;
  out.push(inBand(tax, m.targets.exchangeTax) ? pass(`Exchange tax ${tax * 100}%`) : fail(`Exchange tax ${tax * 100}% outside ${m.targets.exchangeTax.map(x => fmt(x * 100)).join('-')}%`));
  const rake = m.sinks.find(s => s.id === 'arenaRake')?.rate ?? 0;
  const rtp = 1 - rake;
  out.push(rtp <= m.targets.arenaRtpMax ? pass(`Arena pays back ${fmt(rtp * 100)}% (under 100%: a Scrap sink, odds shown)`) : fail(`Arena pays back ${fmt(rtp * 100)}%: must stay at or under ${m.targets.arenaRtpMax * 100}%`));
  for (const f of flows(m)) {
    const a = `${f.id}: ${fmt(f.incomePerHour, 0)} Scrap/hour, first armour in ${fmt(f.hoursToStarterArmour)} h, dearest gear in ${fmt(f.hoursToDearest)} h; first skin in ${fmt(f.hoursToFirstSkin)} h, all of one gun's plain ones in ${fmt(f.hoursToAllSkins)} h, each patterned one in up to ${fmt(f.hoursToNextFinish)} h`;
    const off = (['hoursToStarterArmour', 'hoursToDearest', 'hoursToFirstSkin', 'hoursToAllSkins', 'hoursToNextFinish'] as const).filter(k => !inBand(f[k], m.targets[k]));
    out.push(off.length ? fail(`${a} (outside target: ${off.map(k => `${k} ${m.targets[k].join('-')}`).join(', ')})`) : pass(a));
  }
  const share = populationSinkShare(m);
  const line = `sinks remove ${fmt(share * 100)}% of the Scrap made each day (target ${m.targets.sinkShare.map(x => fmt(x * 100)).join('-')}%)`;
  out.push(inBand(share, m.targets.sinkShare) ? pass(line) : fail(line + (share < m.targets.sinkShare[0] ? ': Scrap piles up and prices inflate' : ': players get poorer over time')));
  return worst(out);
}

/** The odds the crowd bets by must be the odds the fights have: one pair a gun is fought again, and no bet may pay on average. */
export function checkArena(rounds = 700): GateResult {
  const out: GateResult[] = [], w = emptyArena(5);
  ARENA_GUNS.forEach((gun, i) => {
    const [a, b] = PAIRS[(i * 4 + 1) % PAIRS.length], said = winChance(gun, a, b), r = duel(w, gun, a, b, rounds).won, real = bestOf3(r);
    // Four times the spread this many rounds have, carried through the best of three.
    const slack = 4 * 6 * r * (1 - r) * Math.sqrt((r * (1 - r)) / rounds), line = `${GLADIATORS[a].name} beats ${GLADIATORS[b].name} with the ${gun} in ${fmt(real * 100)}% of fights (the table says ${fmt(said * 100)}%)`;
    out.push(Math.abs(real - said) <= slack ? pass(line) : fail(`${line}: measure again with "economy arena" and update ARENA_ODDS`));
  });
  const back = Math.max(...ARENA.chips.map(n => bestReturn(winChance, n)));
  out.push(back < 1 ? pass(`the best bet at the Arena pays back ${fmt(back * 100)}% on average`) : fail(`a bet at the Arena pays back ${fmt(back * 100)}% on average`));
  return worst(out);
}

export const economy: Department = {
  id: 'economy',
  title: 'Economy and market',
  playbook: 'scripts/warfare-studio/departments/economy.md',
  commands: {
    report: {
      help: 'Scrap earned and spent per player type, time to gear and to the skins, and the population sink share.',
      run() {
        const m = loadModel();
        const rows: (string | number)[][] = [['player', 'Scrap/h', 'Scrap/day', 'leaves/day', 'sink %', 'first armour h', 'dearest gear h', 'first skin h', 'plain skins h', 'one finish h']];
        for (const f of flows(m)) rows.push([f.id, fmt(f.incomePerHour, 0), fmt(f.incomePerDay, 0), fmt(f.sinkPerDay, 0), fmt(f.sinkShare * 100), fmt(f.hoursToStarterArmour), fmt(f.hoursToDearest), fmt(f.hoursToFirstSkin), fmt(f.hoursToAllSkins), fmt(f.hoursToNextFinish)]);
        console.log(table(rows));
        console.log(`\nWhole population: sinks remove ${fmt(populationSinkShare(m) * 100)}% of the Scrap made each day.`);
      },
    },
    arena: {
      help: 'Fight the Arena\'s house fighters against each other and print the odds table for sim/arena.ts ARENA_ODDS.',
      usage: '[--rounds 2000] [--gun hornet]   (40000 rounds a pair is what the game ships with: about 10 minutes a gun)',
      run(a) {
        const rounds = num(a, 'rounds', 2000), only = a['gun'];
        for (const gun of ARENA_GUNS) {
          if (only && only !== gun) continue;
          const w = emptyArena(11);
          console.log(`${gun}: [${PAIRS.map(([x, y]) => bestOf3(duel(w, gun, x, y, rounds).won).toFixed(3)).join(', ')}]   now [${ARENA_ODDS[gun].join(', ')}]`);
        }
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
        console.log('\nSupply always grows a little (players save up). It must grow slower than prices are set for: compare per player with Mags\' prices.');
      },
    },
  },
  gates: [{ id: 'scrap-model', what: 'Scrap model: every faucet and sink has a source, time to gear and skins is fair, sinks keep up, Arena under 100%', run: () => checkModel(loadModel()) },
    { id: 'arena-odds', what: 'Arena: the odds shown are the odds the fights have, and no bet pays on average', run: () => checkArena() }],
};
