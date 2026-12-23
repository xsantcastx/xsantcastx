/**
 * QA: the rules players rely on, checked on every step of a long headless front. A soak runs the real
 * sim with bots for as long as you like and stops at the first broken rule with the step, the soldier
 * and the numbers, so a bug arrives as a reproducible seed instead of a vague report.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { gunRecord } from '../../../src/app/warfare/sim/guns';
import type { LedgerEntry } from '../../../src/app/warfare/sim/ledger';
import { FOREMAN, MELTDOWN } from '../../../src/app/warfare/sim/meltdown';
import { MAP_PX, SOLDIER_HP, TILE } from '../../../src/app/warfare/sim/rules';
import { RISEN } from '../../../src/app/warfare/sim/zombies';
import type { World } from '../../../src/app/warfare/sim/world';
import { runMatch } from '../lib/match';
import { fail, fmt, num, pass, ROOT, worst, type Department, type GateResult } from '../lib/kit';

export interface Invariant { id: string; what: string }

/** The rules a soak enforces. Add one whenever a bug is fixed, so it can never come back unseen. */
export const INVARIANTS: Invariant[] = [
  { id: 'positions', what: 'every soldier and zombie stands at a real number inside the map' },
  { id: 'health', what: 'soldier hp stays between 0 and full (a risen soldier: the risen max); zombie hp never above its max' },
  { id: 'safe-zones', what: 'nobody standing in Haven or the open Outpost loses health' },
  { id: 'ledger-order', what: 'ledger rows arrive in strictly rising order, never reused' },
  { id: 'kill-death', what: 'every kill row has the victim\'s death row in the same step' },
  { id: 'guns-held', what: 'every living soldier holds guns the armory says are theirs' },
  { id: 'heads', what: 'every bounty head is in exactly one place (a body, a bag or a pile on the ground), and no price is below zero' },
  { id: 'bots-move', what: 'no bot that wants to walk stays on the same spot for 8 seconds' },
  { id: 'points', what: 'every territory is held by someone on the front or by nobody, its banner between down and up, and nobody there twice on today\'s board' },
  { id: 'foreman', what: 'there is never more than one Foreman, and he never leaves the glow; before Season 1 there is none' },
];

class Broken extends Error {}

export function soak(seconds: number, seed: number, bots: number, startTime = 0): GateResult & { ms: number; steps: number } {
  const prevHp = new Map<string, number>();
  const spot = new Map<string, { x: number; y: number; t: number }>();
  let lastSeq = 0;
  let stepNo = 0;
  const t0 = Date.now();
  const at = (w: World) => `seed ${seed}, step ${stepNo}, t=${fmt(w.time, 2)} s`;
  const check = (w: World, rows: readonly LedgerEntry[]) => {
    stepNo++;
    for (const s of w.soldiers.values()) {
      if (!Number.isFinite(s.x) || !Number.isFinite(s.y) || s.x < 0 || s.y < 0 || s.x > MAP_PX || s.y > MAP_PX) throw new Broken(`positions: ${s.id} at (${s.x}, ${s.y}) [${at(w)}]`);
      if (!Number.isFinite(s.hp) || s.hp < 0 || s.hp > (s.risen ? RISEN.hp : SOLDIER_HP)) throw new Broken(`health: ${s.id} hp ${s.hp} [${at(w)}]`);
      const before = prevHp.get(s.id);
      if (s.alive && s.inSafe && !s.risen && before !== undefined && s.hp < before - 1e-9) throw new Broken(`safe-zones: ${s.id} lost ${fmt(before - s.hp)} hp inside a safe zone [${at(w)}]`);
      prevHp.set(s.id, s.alive && s.inSafe && !s.risen ? s.hp : Number.NEGATIVE_INFINITY);
      const at0 = spot.get(s.id);
      const walking = s.alive && !s.risen && s.bot && Math.hypot(s.input.mx, s.input.my) > 0.3;
      if (!walking || !at0 || Math.hypot(s.x - at0.x, s.y - at0.y) > TILE / 2) spot.set(s.id, { x: s.x, y: s.y, t: w.time });
      else if (w.time - at0.t > 8) throw new Broken(`bots-move: ${s.id} walks on the spot at (${fmt(s.x)}, ${fmt(s.y)}) [${at(w)}]`);
      if (s.alive && !s.risen) for (const g of s.guns) {
        const rec = gunRecord(w.armory, g.serial);
        if (!rec || rec.holder !== s.id) throw new Broken(`guns-held: ${s.id} holds ${g.serial} but the armory says ${rec ? `holder ${rec.holder}` : 'no such gun'} [${at(w)}]`);
      }
    }
    let foremen = 0;
    for (const z of w.zombies) {
      if (!Number.isFinite(z.x) || !Number.isFinite(z.y) || z.x < 0 || z.y < 0 || z.x > MAP_PX || z.y > MAP_PX) throw new Broken(`positions: zombie ${z.id} at (${z.x}, ${z.y}) [${at(w)}]`);
      if (z.kind === 'foreman' && (++foremen > 1 || w.time < MELTDOWN.from || Math.hypot(z.x - MELTDOWN.x, z.y - MELTDOWN.y) > FOREMAN.leash + TILE)) throw new Broken(`foreman: ${foremen} up, one at (${fmt(z.x)}, ${fmt(z.y)}) [${at(w)}]`);
      if (!(z.hp <= z.maxHp)) throw new Broken(`health: zombie ${z.id} hp ${z.hp} of ${z.maxHp} [${at(w)}]`);
    }
    if (stepNo % 60 === 0) {
      w.territory.holds.forEach((h, i) => {
        if (!(h.up >= 0 && h.up <= 1) || (h.by && !w.soldiers.has(h.by))) throw new Broken(`points: territory ${i} held by ${h.by}, banner at ${h.up} [${at(w)}]`);
      });
      if (new Set(w.fame.rows.map(r => r.id)).size !== w.fame.rows.length) throw new Broken(`points: a soldier is on today's board twice [${at(w)}]`);
      const seen = new Map<number, number>();
      const put = (id?: number) => { if (id !== undefined) seen.set(id, (seen.get(id) ?? 0) + 1); };
      for (const q of w.bounties.bodies) put(q.head);
      for (const s of w.soldiers.values()) for (const i of s.inv.items.values()) put(i.head);
      for (const p of w.loot.piles.values()) for (const i of p.items) put(i.head);
      for (const [id, h] of w.bounties.heads) {
        if (seen.get(id) !== 1) throw new Broken(`heads: head ${id} of ${h.target} is in ${seen.get(id) ?? 0} places [${at(w)}]`);
        if (h.lines.some(l => !(l.pay > 0))) throw new Broken(`heads: head ${id} has a price of zero or less [${at(w)}]`);
      }
      for (const id of seen.keys()) if (!w.bounties.heads.has(id)) throw new Broken(`heads: head ${id} lies about but pays nobody [${at(w)}]`);
    }
    const deaths = new Set<string>();
    for (const r of rows) {
      if (r.seq <= lastSeq) throw new Broken(`ledger-order: row ${r.seq} after ${lastSeq} [${at(w)}]`);
      lastSeq = r.seq;
      if (r.kind === 'death') deaths.add(r.actor);
    }
    for (const r of rows) if (r.kind === 'kill' && r.target && !deaths.has(r.target)) throw new Broken(`kill-death: ${r.actor} killed ${r.target} with no death row [${at(w)}]`);
  };
  try {
    const { report } = runMatch({ seconds, seed, bots, startTime, onStep: check });
    return { ...pass(`seed ${seed}: ${fmt(seconds / 60)} min, ${bots} bots, ${report.steps} steps, ${report.rows} rows, ${report.playerKills + report.zombieKills} kills, all ${INVARIANTS.length} rules held (${fmt(report.ms / 1000)} s)`), ms: report.ms, steps: report.steps };
  } catch (e) {
    if (e instanceof Broken) return { ...fail(`BROKEN ${e.message}`, `reproduce: npm run studio -- qa soak --seed ${seed} --bots ${bots} --minutes ${seconds / 60}${startTime >= MELTDOWN.from ? ' --season' : startTime ? ' --night' : ''}`), ms: Date.now() - t0, steps: stepNo };
    throw e;
  }
}

function run(cmd: string, args: string[], cwd: string): boolean {
  console.log(`\n$ (${path.relative(ROOT, cwd) || '.'}) ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  return r.status === 0;
}

export const qa: Department = {
  id: 'qa',
  title: 'QA',
  playbook: 'scripts/warfare-studio/departments/qa.md',
  commands: {
    soak: {
      help: 'Play a long headless front and stop at the first broken rule (see `qa rules`).',
      usage: '[--minutes 30] [--bots 16] [--seed 1] [--night | --season]',
      run(a) {
        const r = soak(num(a, 'minutes', 30) * 60, num(a, 'seed', 1), num(a, 'bots', 16), a['season'] ? MELTDOWN.from : a['night'] ? 31 * 60 : 0);
        r.lines.forEach(l => console.log(l));
        if (r.level === 'fail') process.exitCode = 1;
      },
    },
    rules: {
      help: 'List the rules every soak enforces.',
      run() { for (const i of INVARIANTS) console.log(`${i.id.padEnd(12)} ${i.what}`); },
    },
    suite: {
      help: 'Run every Warfare test: studio gates, game-server end-to-end tests, then the sim specs (Angular, needs Chrome).',
      run() {
        const ok: boolean[] = [];
        const gs = path.join(ROOT, 'game-server');
        if (fs.existsSync(path.join(gs, 'node_modules'))) ok.push(run('npm', ['test'], gs));
        else console.log('\n(game-server tests skipped: run `npm ci` in game-server/ first)');
        if (fs.existsSync(path.join(ROOT, 'node_modules'))) ok.push(run('npx', ['ng', 'test', '--watch=false', '--browsers=ChromeHeadless', '--include=src/app/warfare/**/*.spec.ts'], ROOT));
        else console.log('(sim specs skipped: run `npm ci` at the repo root first)');
        if (ok.includes(false)) process.exitCode = 1;
      },
    },
  },
  gates: [
    {
      id: 'soak',
      what: 'Ten minutes of day, five of night and five of Season 1 on three seeds: every soak rule holds',
      run: () => worst([soak(600, 1, 16), soak(300, 2, 16, 31 * 60), soak(300, 3, 16, MELTDOWN.from)]),
    },
  ],
};
