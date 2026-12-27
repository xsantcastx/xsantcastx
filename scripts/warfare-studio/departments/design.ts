/**
 * Design: every idea becomes one design card before any code, and every number lives in rules.ts with
 * its reason. `studio design numbers` prints what the numbers mean in play (shots and time to kill).
 */
import * as path from 'node:path';
import { SOLDIER_HP, WEAPONS } from '../../../src/app/warfare/sim/rules';
import { GUN_TIERS, DAMAGE_CAP_PCT } from '../../../src/app/warfare/sim/guns';
import { fail, fmt, listFiles, pass, read, rel, ROOT, scaffold, SIM, slug, table, today, warn, worst, type Department, type GateResult } from '../lib/kit';
import { placeFindings } from '../lib/places';
import { TRIPS } from '../../../src/app/warfare/sim/places';

export const CARDS = path.join(ROOT, 'docs', 'warfare', 'design');
export const TEAMS = ['Design', 'Gameplay', 'Netcode', 'Economy', 'Security', 'QA', 'Live ops', 'Assets'];
const CALLS = ['Pending', 'Yes', 'No', 'Later'];
const STATUSES = ['Not started', 'In progress', 'Blocked', 'Done'];
const SECTIONS = ['Player fantasy', 'How it plays', 'Rules and numbers', 'Meaning', 'Ledger rows', 'Departments touched', 'Tests'];

export function frontMatter(src: string): Record<string, string> | null {
  const m = /^---\n([\s\S]*?)\n---/.exec(src);
  if (!m) return null;
  const out: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, '$1');
  }
  return out;
}

function checkCard(file: string): GateResult {
  const src = read(file);
  const name = rel(file);
  const fm = frontMatter(src);
  if (!fm) return fail(`${name}: no front matter (start from \`studio design new\`)`);
  const errs: string[] = [];
  if (fm['id'] !== path.basename(file, '.md')) errs.push(`id "${fm['id']}" must match the file name`);
  if (!TEAMS.includes(fm['team'])) errs.push(`team "${fm['team']}" is not one of ${TEAMS.join(', ')}`);
  if (!CALLS.includes(fm['owner-call'])) errs.push(`owner-call "${fm['owner-call']}" is not one of ${CALLS.join('/')}`);
  if (!STATUSES.includes(fm['status'])) errs.push(`status "${fm['status']}" is not one of ${STATUSES.join('/')}`);
  if (fm['status'] !== 'Not started' && fm['owner-call'] !== 'Yes') errs.push('work started on an idea the owner has not said Yes to');
  for (const s of SECTIONS) if (!new RegExp(`^## ${s}\\s*$`, 'm').test(src)) errs.push(`missing section "## ${s}"`);
  if (/EXAMPLE_COOLDOWN_S/.test(src) && fm['status'] !== 'Not started') errs.push('still has the template example row in Rules and numbers');
  return errs.length ? fail(...errs.map(e => `${name}: ${e}`)) : pass(`${name} ok (${fm['owner-call']}, ${fm['status']})`);
}

/** Exported numbers in rules.ts without a comment right above or beside them. */
export function undocumentedRules(): string[] {
  const lines = read(path.join(SIM, 'rules.ts')).split('\n');
  const bare: string[] = [];
  lines.forEach((line, i) => {
    const m = /^export const (\w+)/.exec(line);
    if (!m || /\/\/|\/\*/.test(line)) return;
    let j = i - 1;
    while (j >= 0 && lines[j].trim() === '') j--;
    const prev = j >= 0 ? lines[j].trim() : '';
    if (!(prev.endsWith('*/') || prev.startsWith('//'))) bare.push(m[1]);
  });
  return bare;
}

export const design: Department = {
  id: 'design',
  title: 'Design',
  playbook: 'scripts/warfare-studio/departments/design.md',
  commands: {
    new: {
      help: 'Start a design card for an idea (docs/warfare/design/<id>.md).',
      usage: '<id> "<Title>" [--team Gameplay]',
      run(a) {
        const id = slug(a._[0], 'card id');
        const title = a._[1] ?? id;
        const team = typeof a['team'] === 'string' ? a['team'] : 'Design';
        if (!TEAMS.includes(team)) throw new Error(`--team must be one of ${TEAMS.join(', ')}`);
        const p = scaffold('design-card.md', path.join(CARDS, `${id}.md`), { id, title, team, date: today() });
        console.log(`Wrote ${rel(p)}. Fill every section, add the idea to the ideas board as Pending, then \`studio design check\`.`);
      },
    },
    check: {
      help: 'Check every design card (sections, owner call, status).',
      run() {
        for (const f of listFiles(CARDS, n => n.endsWith('.md') && n !== 'README.md')) {
          const r = checkCard(f);
          for (const l of r.lines) console.log(`${r.level === 'pass' ? 'ok  ' : 'FAIL'} ${l}`);
        }
      },
    },
    numbers: {
      help: 'What the gun numbers mean in play: damage per second, shots and time to kill, per gun tier.',
      run() {
        const rows: (string | number)[][] = [['gun', 'tier', 'dmg', 'dps', 'shots to kill', 'TTK s (all hit)', 'kills per mag']];
        for (const w of Object.values(WEAPONS)) {
          for (const t of [GUN_TIERS[0], GUN_TIERS[2], GUN_TIERS[5]]) {
            const dmg = w.damage * (1 + Math.min(t.dmgPct, DAMAGE_CAP_PCT) / 100);
            const stk = Math.ceil(SOLDIER_HP / dmg);
            rows.push([w.id, t.id, fmt(dmg), fmt(dmg / w.interval), stk, fmt((stk - 1) * w.interval, 2), fmt(w.magazine / stk)]);
          }
        }
        console.log(table(rows));
        console.log(`\nSoldier hp ${SOLDIER_HP}. Real time to kill in bot play: \`studio gameplay match\`.`);
      },
    },
  },
  gates: [
    {
      id: 'cards',
      what: 'Every design card has all sections, a valid owner call and status, and no work on ideas without a Yes',
      run() {
        const files = listFiles(CARDS, n => n.endsWith('.md') && n !== 'README.md');
        if (!files.length) return warn('no design cards yet in docs/warfare/design/');
        return worst(files.map(checkCard));
      },
    },
    {
      id: 'one-world',
      what: 'Warfare is one game: every place has a gate you can walk to, words, a way home, a pay and a stake, and nothing else lets you in',
      run() {
        const wrong = placeFindings();
        return wrong.length ? fail(...wrong) : pass(`one Play button, Haven and ${TRIPS.length} gates (${TRIPS.join(', ')}): each can be walked to and leads home`);
      },
    },
    {
      id: 'rules-explained',
      what: 'Every exported number in sim/rules.ts says why it is that value',
      run() {
        const bare = undocumentedRules();
        return bare.length
          ? warn(`${bare.length} numbers in rules.ts have no comment: ${bare.join(', ')}`)
          : pass('every exported number in rules.ts has a comment');
      },
    },
  ],
};
