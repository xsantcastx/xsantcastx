/**
 * Assets: the Warfare Forge (scripts/warfare-forge/, owned by its own thread) is the model for every
 * department: spec in, one command, checked output. The studio only fronts it: lists what exists,
 * builds through it, and checks that every shipped model has a spec (nothing bought or hand-placed).
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { listFiles, pass, read, rel, ROOT, warn, fail, worst, type Department, type GateResult } from '../lib/kit';

const FORGE = path.join(ROOT, 'scripts', 'warfare-forge');
const SPECS = path.join(FORGE, 'specs');
const MODELS = path.join(ROOT, 'src', 'assets', 'warfare', 'models');
const forgeHere = () => fs.existsSync(path.join(FORGE, 'forge.py'));

export function checkAssets(): GateResult {
  if (!forgeHere()) return warn('the Forge is not on this branch yet (scripts/warfare-forge/): asset checks start when it lands');
  const out: GateResult[] = [];
  const ids = new Map<string, string>();
  for (const f of listFiles(SPECS, n => n.endsWith('.json'))) {
    let spec: { id?: string };
    try { spec = JSON.parse(read(f)); } catch (e) { out.push(fail(`${rel(f)}: not valid JSON (${(e as Error).message})`)); continue; }
    if (spec.id !== path.basename(f, '.json')) out.push(fail(`${rel(f)}: id "${spec.id}" must match the file name`));
    if (spec.id && ids.has(spec.id)) out.push(fail(`${rel(f)}: id "${spec.id}" already used by ${ids.get(spec.id)}`));
    if (spec.id) ids.set(spec.id, rel(f));
  }
  // Attachments are built from code (guns.ATTACHMENTS), not from spec files.
  const orphans = listFiles(MODELS, n => n.endsWith('.glb')).filter(f => !f.includes(`${path.sep}attachments${path.sep}`) && !ids.has(path.basename(f, '.glb')));
  if (orphans.length) out.push(fail(`models with no Forge spec (every model must be rebuildable): ${orphans.map(rel).join(', ')}`));
  out.push(pass(`${ids.size} Forge specs, every shipped model has one`));
  return worst(out);
}

export const assets: Department = {
  id: 'assets',
  title: 'Assets (the Forge)',
  playbook: 'scripts/warfare-studio/departments/assets.md',
  commands: {
    list: {
      help: 'Every Forge spec and whether its model is built.',
      run() {
        if (!forgeHere()) { console.log('The Forge is not on this branch yet (scripts/warfare-forge/).'); return; }
        for (const f of listFiles(SPECS, n => n.endsWith('.json'))) {
          const kind = path.basename(path.dirname(f));
          const id = path.basename(f, '.json');
          const glb = path.join(MODELS, kind, `${id}.glb`);
          console.log(`${kind.padEnd(11)} ${id.padEnd(14)} ${fs.existsSync(glb) ? `built, ${Math.round(fs.statSync(glb).size / 1024)} KB` : 'not built'}`);
        }
      },
    },
    build: {
      help: 'Build specs through the Forge (needs its Python venv with bpy; see the Forge README).',
      usage: '<specs/characters/soldier.json ...> [--attachments]',
      run(a) {
        if (!forgeHere()) throw new Error('The Forge is not on this branch yet (scripts/warfare-forge/).');
        const py = process.env['FORGE_PYTHON'] ?? (fs.existsSync(path.join(FORGE, '.venv', 'bin', 'python')) ? path.join(FORGE, '.venv', 'bin', 'python') : 'python3');
        const args = [path.join(FORGE, 'forge.py'), ...a._.map(s => path.resolve(FORGE, s)), ...(a['attachments'] ? ['--attachments'] : [])];
        const r = spawnSync(py, args, { cwd: ROOT, stdio: 'inherit' });
        if (r.status !== 0) process.exitCode = r.status ?? 1;
      },
    },
  },
  gates: [{ id: 'forge', what: 'Every Forge spec is valid and every shipped model can be rebuilt from a spec', run: checkAssets }],
};
