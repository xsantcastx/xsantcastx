/**
 * The Warfare studio: one front door for every department.
 *
 *   npm run studio -- help                     every department and command
 *   npm run studio -- <dept> <command> [...]   e.g. `design new supply-drops "Supply drops"`
 *   npm run studio -- check [dept ...]         every quality gate (the merge gate for Warfare work)
 *
 * Each department lives in departments/<id>.ts (its commands and gates) with its playbook beside it
 * (departments/<id>.md). The standard they all follow is scripts/warfare-studio/README.md.
 */
import { assets } from './departments/assets';
import { design } from './departments/design';
import { economy } from './departments/economy';
import { gameplay } from './departments/gameplay';
import { liveops } from './departments/liveops';
import { netcode } from './departments/netcode';
import { qa } from './departments/qa';
import { security } from './departments/security';
import { parseArgs, type Department, type Level } from './lib/kit';

export const DEPARTMENTS: Department[] = [design, gameplay, netcode, economy, security, qa, liveops, assets];

function help(): void {
  console.log('Warfare studio. Usage: npm run studio -- <department> <command> [args]   |   npm run studio -- check [department ...]\n');
  for (const d of DEPARTMENTS) {
    console.log(`${d.title}  (${d.id}; playbook ${d.playbook})`);
    for (const [name, c] of Object.entries(d.commands)) console.log(`  ${`${d.id} ${name}${c.usage ? ' ' + c.usage : ''}`.padEnd(62)} ${c.help}`);
    console.log(`  gates: ${d.gates.map(g => g.id).join(', ')}\n`);
  }
}

async function check(only: string[]): Promise<boolean> {
  const mark: Record<Level, string> = { pass: 'PASS', warn: 'WARN', fail: 'FAIL' };
  const tally: Record<Level, number> = { pass: 0, warn: 0, fail: 0 };
  for (const d of DEPARTMENTS.filter(x => !only.length || only.includes(x.id))) {
    for (const g of d.gates) {
      const t0 = Date.now();
      let r;
      try { r = await g.run(); } catch (e) { r = { level: 'fail' as Level, lines: [`gate crashed: ${(e as Error).stack ?? e}`] }; }
      tally[r.level]++;
      console.log(`${mark[r.level]}  ${d.id}/${g.id}  ${g.what}  (${Date.now() - t0} ms)`);
      // Passing gates print one line; warnings and failures print everything.
      const lines = r.level === 'pass' ? r.lines.slice(-1) : r.lines.filter((_, i, all) => r.level === 'fail' ? true : i < 12 || i === all.length - 1);
      for (const l of lines) console.log(`        ${l}`);
    }
  }
  console.log(`\n${tally.pass} passed, ${tally.warn} warnings, ${tally.fail} failed`);
  return tally.fail === 0;
}

async function main(argv: string[]): Promise<void> {
  const a = parseArgs(argv);
  const [first, second] = a._;
  if (!first || first === 'help' || a['help']) return help();
  if (first === 'check') { if (!(await check(a._.slice(1)))) process.exitCode = 1; return; }
  const d = DEPARTMENTS.find(x => x.id === first);
  if (!d) throw new Error(`no department "${first}". Departments: ${DEPARTMENTS.map(x => x.id).join(', ')}`);
  const c = second ? d.commands[second] : undefined;
  if (!c) {
    console.log(`${d.title} commands (playbook ${d.playbook}):`);
    for (const [n, x] of Object.entries(d.commands)) console.log(`  ${d.id} ${n}${x.usage ? ' ' + x.usage : ''}  ${x.help}`);
    if (second) process.exitCode = 1;
    return;
  }
  await c.run({ ...a, _: a._.slice(2) });
}

main(process.argv.slice(2)).catch(e => { console.error(`studio: ${(e as Error).message}`); process.exitCode = 1; });
