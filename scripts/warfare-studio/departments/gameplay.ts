/**
 * Gameplay: every rule is pure TypeScript in src/app/warfare/sim/, shared by the client and the server,
 * with its numbers in one block, a ledger row for everything that happens, and a spec beside it.
 * `studio gameplay new` scaffolds exactly that; `studio gameplay match` plays a front headless and
 * reports how fights actually go.
 */
import { isBuild } from '../../../src/app/warfare/sim/builds';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { type DuelRow, runBeasts, runDuels } from '../lib/duel';
import { againstBots, againstDead, score, stepCost } from '../lib/machines';
import { playBattle } from '../lib/battles';
import { type Paid, playFront, playNight } from '../lib/nights';
import { SIDES } from '../../../src/app/warfare/sim/battle';
import { runMatch, type MatchReport } from '../lib/match';
import { playNewcomer } from '../lib/newcomer';
import { playRaids } from '../lib/raider';
import { camel, fail, fmt, listFiles, num, pascal, pass, read, rel, ROOT, scaffold, SIM, slug, table, warn, type Department } from '../lib/kit';

/** Add a row kind to the LedgerKind union in sim/ledger.ts, so the new system's rows type-check. */
export function addLedgerKind(kind: string, file: string): boolean {
  const p = path.join(SIM, 'ledger.ts');
  const src = read(p);
  if (src.includes(`'${kind}'`)) return false;
  const start = src.indexOf('export type LedgerKind =');
  // The union ends at the first `'...';` (comments inside it may hold semicolons of their own).
  const m = /'\s*;/.exec(src.slice(start));
  const end = m ? start + m.index + m[0].indexOf(';') : -1;
  if (start < 0 || end < 0) throw new Error('could not find the LedgerKind union in sim/ledger.ts');
  const out = src.slice(0, end) + `\n  // sim/${file}.ts\n  | '${kind}'` + src.slice(end);
  fs.writeFileSync(p, out);
  return true;
}

export function printReport(r: MatchReport): void {
  console.log(table([
    ['front', `seed ${r.seed}, ${r.bots} bots, ${fmt(r.seconds / 60)} min of play in ${fmt(r.ms / 1000)} s`],
    ['shots / hits', `${r.shots} / ${r.hits} (accuracy ${fmt(r.accuracy * 100)}%)`],
    ['player kills', `${r.playerKills} (${fmt(r.killsPerBotHour)} per bot per hour)`],
    ['zombie kills', String(r.zombieKills)],
    ['deaths', `${r.deaths} (${r.deathsToZombies} to the dead, ${r.infections} rose as zombies)`],
    ['time to kill', r.ttkMedian === null ? 'no player kills' : `${fmt(r.ttkMedian, 2)} s median, first hit to death`],
    ['kill range', r.killRangeMedianTiles === null ? '-' : `${fmt(r.killRangeMedianTiles)} tiles median (1 tile = 2 m)`],
    ['ledger rows', `${r.rows} (${Object.entries(r.rowsByKind).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k} ${n}`).join(', ')})`],
  ]));
}

const duelTable = (rows: DuelRow[]) => table([
  ['heat', 'first shot', 'time to die if you do nothing', 'a beginner wins'],
  ...rows.map(r => [String(r.heat), `${fmt(r.firstShot, 2)} s`, `${fmt(r.death)} s`, `${Math.round(r.beginnerWins * 100)}%`]),
]);

export const gameplay: Department = {
  id: 'gameplay',
  title: 'Gameplay',
  playbook: 'scripts/warfare-studio/departments/gameplay.md',
  commands: {
    new: {
      help: 'Scaffold a sim system + spec + ledger row kind (src/app/warfare/sim/<id>.ts).',
      usage: '<id> "<Title>"',
      run(a) {
        const id = slug(a._[0], 'system id');
        const title = a._[1] ?? id;
        const c = camel(id);
        const vars = { id, file: id, title, kind: c, camel: c, Pascal: pascal(id), CONST: id.replace(/-/g, '_').toUpperCase() };
        const sys = scaffold('sim-system.ts.tmpl', path.join(SIM, `${id}.ts`), vars);
        const spec = scaffold('sim-system.spec.ts.tmpl', path.join(SIM, `${id}.spec.ts`), vars);
        const added = addLedgerKind(c, id);
        console.log(`Wrote ${rel(sys)} and ${rel(spec)}${added ? `, added '${c}' to LedgerKind` : ''}.`);
        console.log(`Next: set the numbers from docs/warfare/design/${id}.md, call ${c}Tick from world.ts step(), run the specs.`);
      },
    },
    match: {
      help: 'Play a front headless with bots and report fights: accuracy, time to kill, kill range, deaths.',
      usage: '[--minutes 10] [--bots 7] [--seed 20261218] [--night]',
      run(a) {
        const minutes = num(a, 'minutes', 10);
        // The day is 40 min with the last 10 as night (sim/zombies.ts): --night starts 31 min in.
        const { report } = runMatch({ seconds: minutes * 60, bots: num(a, 'bots', 7), seed: a['seed'] ? num(a, 'seed', 1) : undefined, startTime: a['night'] ? 31 * 60 : 0 });
        printReport(report);
      },
    },
    newcomer: {
      help: 'Play the first hour as someone new (slow, wide aim): how long they live, what kills them, what a trip earns.',
      usage: '[--minutes 60] [--seeds 3] [--from 1] [--night] [--build vampire]',
      run(a) {
        const minutes = num(a, 'minutes', 60);
        for (let seed = num(a, 'from', 1); seed <= num(a, 'seeds', 3) + num(a, 'from', 1) - 1; seed++) {
          const r = playNewcomer({ minutes, seed, build: isBuild(a['build']) ? a['build'] : undefined, startTime: a['night'] ? 31 * 60 : 600 });
          const mid = (xs: number[]) => (xs.length ? [...xs].sort((x, y) => x - y)[xs.length >> 1] : 0);
          console.log(table([
            [`newcomer ${seed}`, `${minutes} min of play`],
            ['deaths', `${r.deaths}; first after ${r.firstDeathS ?? '-'} s; median life ${mid(r.lives)} s`],
            ['killed by', Object.entries(r.killedBy).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(', ') || '-'],
            ['kills', `${r.kills} soldiers, ${r.zombieKills} of the dead`],
            ...(r.turns ? [['as a creature', `${r.turns} times, ${Math.round(r.beastS)} s fighting, ${r.beastKills} kills; beaten out of it ${r.broken} times`]] : []),
            ['skill level at each death, and at the end', r.levels.join(', ')],
            ['first skill point after', `${r.firstLevelS ?? '-'} s`],
            ['hordes met / beaten', `${r.hordes} / ${r.beaten}`],
            ['bitten / cured', `${r.infections} / ${r.cured}`],
            ['crates, trips home', `${r.crates}, ${r.trips} (median ${mid(r.scrapPerTrip)} Scrap a trip; ${r.spent} spent, ${r.scrap} left)`],
            ['stuck / out of rounds', `${r.stuckS} s / ${r.dryS} s`],
          ]));
        }
      },
    },
    raid: {
      help: 'Go on raids as someone new with the free kit: how often they get out, what stops them, what a raid pays.',
      usage: '[--raids 20] [--seeds 4] [--night]',
      run(a) {
        const mid = (xs: number[]) => (xs.length ? [...xs].sort((x, y) => x - y)[xs.length >> 1] : 0);
        for (let seed = 1; seed <= num(a, 'seeds', 4); seed++) {
          const runs = playRaids({ seed, raids: num(a, 'raids', 20), startTime: a['night'] ? 31 * 60 : 600 }), out = runs.filter(r => r.out), lost = runs.filter(r => !r.out);
          const by = lost.reduce<Record<string, number>>((n, r) => ({ ...n, [r.by]: (n[r.by] ?? 0) + 1 }), {});
          console.log(table([
            [`raider ${seed}`, `${runs.length} raids`],
            ['got out', `${out.length} (${Math.round(out.length / runs.length * 100)}%), after ${mid(out.map(r => r.secs))} s`],
            ['stopped by', `${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', ') || '-'}; after ${mid(lost.map(r => r.secs))} s`],
            ['came home with', `${mid(out.map(r => r.finds))} kinds of things to sell, all worth ${mid(out.map(r => r.worth))} Scrap (${mid(out.map(r => r.scrap))} of it Scrap); ${mid(runs.map(r => r.crates))} crates a raid`],
            ['Scrap per raid, lost ones counted as none', `${Math.round(out.reduce((n, r) => n + r.worth, 0) / runs.length)}`],
            ['kills per raid', `${fmt(runs.reduce((n, r) => n + r.soldiers, 0) / runs.length)} soldiers, ${fmt(runs.reduce((n, r) => n + r.dead, 0) / runs.length)} of the dead`],
          ]));
        }
      },
    },
    duels: {
      help: 'How hard the bots are at each Heat: time to their first shot, time to die, how often a beginner wins.',
      usage: '[--n 40] [--seed 1]',
      run(a) { console.log(duelTable(runDuels(num(a, 'n', 40), num(a, 'seed', 1)))); },
    },
    machines: {
      help: 'What the machines are worth: squads against five Heat 3 bots and twenty of the dead, and what one costs a step.',
      usage: '[--n 100]',
      run(a) {
        const n = num(a, 'n', 100), five = ['android', 'android', 'drone', 'sentinel', 'mender'] as const, pct = (v: number) => `${Math.round(v * 100)}%`;
        console.log(table([
          ['fight', 'machines win', 'undecided', 'seconds', 'machines left', 'others left'],
          ...([
            ['squad of 5 v 5 bots', (s: number) => againstBots(s, five, 5)], ['squad of 5 v 20 dead', (s: number) => againstDead(s, five, 20)],
            ['colossus v 5 bots', (s: number) => againstBots(s, ['colossus'], 5)], ['colossus v 20 dead', (s: number) => againstDead(s, ['colossus'], 20)],
            ['android v 1 bot', (s: number) => againstBots(s, ['android'], 1)],
          ] as const).map(([name, fight]) => { const r = score(n, fight); return [name, pct(r.wins), pct(r.draws), fmt(r.seconds), fmt(r.left), fmt(r.others)]; }),
        ]));
        const c = stepCost(3, 8, 40);
        console.log(`${c.machines} machines crossing the city: ${fmt(c.ms, 4)} ms each a step, worst step of the whole front ${fmt(c.worst)} ms`);
      },
    },
    battles: {
      help: 'Zone battles between bots only, about 9 s each: who wins them, and with how many zones.',
      usage: '[--n 6] [--seed 1]',
      run(a) {
        const from = num(a, 'seed', 1), all = Array.from({ length: num(a, 'n', 6) }, (_, i) => playBattle(from + i));
        console.log(table([['winner', ...SIDES.map(s => `${s} zones / kills`), 'minutes'], ...all.map(r => [r.win, ...SIDES.map((_, i) => `${r.zones[i]} / ${r.kills[i]}`), fmt(r.minutes)])]));
        console.log([...SIDES, 'draw'].map(s => `${s} ${all.filter(r => r.win === s).length}`).join(', '));
      },
    },
    nights: {
      help: 'What a Long Night and a battle at the Front pay (sim/trip.ts), a minute and a round, to bots who play and to somebody who does nothing.',
      usage: '[--n 12] [--seed 1]',
      run(a) {
        const from = num(a, 'seed', 1), n = num(a, 'n', 12), groups = new Map<string, { scrap: number[]; xp: number; minutes: number }>();
        const add = (who: string, r: Paid<unknown>, minutes: number) => {
          const g = groups.get(who) ?? { scrap: [], xp: 0, minutes: 0 };
          g.scrap.push(r.pay.scrap); g.xp += r.pay.xp; g.minutes += minutes;
          groups.set(who, g);
        };
        for (let s = from; s < from + n; s++) {
          const night = playNight(s), front = playFront(s);
          for (const r of night.rows) add(`Long Night: ${r.idle ? 'does nothing' : r.side === 'humans' ? 'human at the end' : 'one of the dead at the end'}`, r, night.minutes);
          for (const r of front.rows) add(`Front: ${r.idle ? 'does nothing' : `${r.side}, ${r.won ? 'won' : 'not won'}`}`, r, front.minutes);
        }
        console.log(table([['who', 'rounds', 'Scrap: least / mean / most', 'Scrap a minute', 'experience a minute'], ...[...groups].sort(([x], [y]) => (x < y ? 1 : -1)).map(([who, g]) => {
          const sum = g.scrap.reduce((x, y) => x + y, 0);
          return [who, String(g.scrap.length), `${Math.min(...g.scrap)} / ${fmt(sum / g.scrap.length, 0)} / ${Math.max(...g.scrap)}`, fmt(sum / g.minutes), fmt(g.xp / g.minutes)];
        })]));
      },
    },
    creatures: {
      help: 'Each creature against a start rifle from 8 tiles: how often the rifle breaks it, and outlives the soldier inside too.',
      usage: '[--n 60]',
      run(a) { console.log(table([['creature', 'the rifle breaks it', 'and wins outright', 'decided after'], ...runBeasts(num(a, 'n', 60)).map(r => [r.form, `${Math.round(r.breaks * 100)}%`, `${Math.round(r.wins * 100)}%`, `${fmt(r.seconds)} s`])])); },
    },
  },
  gates: [
    {
      id: 'front-plays',
      what: 'A 3-minute bot front runs on the shipped rules and real fights happen (shots, hits, kills)',
      run() {
        const { report: r } = runMatch({ seconds: 180, bots: 10, seed: 7 });
        const line = `3 min, 10 bots: ${r.shots} shots, ${r.hits} hits, ${r.playerKills} player kills, ${r.zombieKills} zombie kills (${r.ms} ms)`;
        if (!r.shots || !r.hits) return fail(line, 'nobody hit anything: the bots or the guns are broken');
        if (!r.playerKills && !r.zombieKills) return fail(line, 'no kills at all in 3 minutes');
        return pass(line);
      },
    },
    {
      id: 'bots-fair',
      what: 'Bots give you time to react, get deadlier from Heat 1 to 5, and a beginner can win near Haven',
      run() {
        const rows = runDuels(16), one = rows[0], five = rows[4];
        const line = rows.map(r => `heat ${r.heat}: ${fmt(r.firstShot, 2)} s / ${fmt(r.death)} s / ${Math.round(r.beginnerWins * 100)}%`).join(', ');
        const wrong = rows.some(r => !(r.firstShot >= 0.3)) ? 'a bot shoots faster than a person can react'
          : !(one.death >= 6) ? 'Heat 1 kills someone who does nothing in under 6 s'
          : !(five.death <= one.death * 0.6) ? 'Heat 5 is hardly deadlier than Heat 1'
          : one.beginnerWins < 0.5 ? 'a beginner loses most duels in Heat 1'
          : five.beginnerWins >= one.beginnerWins ? 'a beginner does as well in Heat 5 as in Heat 1' : '';
        return wrong ? fail(line, wrong, 'numbers: BOT_SKILL in sim/bots.ts; try: npm run studio -- gameplay duels') : pass(`first shot / death / beginner wins: ${line}`);
      },
    },
    {
      id: 'specs-cover-sim',
      what: 'Every sim module is exercised by at least one spec',
      run() {
        // Sim specs (Angular) and the game server's end-to-end tests both count.
        const specs = [...listFiles(SIM, n => n.endsWith('.spec.ts')), ...listFiles(path.join(ROOT, 'game-server', 'test'), n => n.endsWith('.ts'))].map(read).join('\n');
        const mods = listFiles(SIM, n => n.endsWith('.ts') && !n.endsWith('.spec.ts')).map(p => path.basename(p, '.ts'));
        const missing = mods.filter(m => !new RegExp(`from '(\\./|[./]*/src/app/warfare/sim/)${m}'`).test(specs));
        return missing.length ? warn(`no spec imports: ${missing.map(m => `sim/${m}.ts`).join(', ')}`) : pass(`${mods.length} sim modules, each imported by a spec`);
      },
    },
  ],
};
