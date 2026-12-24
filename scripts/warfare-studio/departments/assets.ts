/**
 * Assets: the Warfare Forge (scripts/warfare-forge/, owned by its own thread) is the model for every
 * department: spec in, one command, checked output. The studio only fronts it: lists what exists,
 * builds through it, and checks that every shipped model has a spec (nothing bought or hand-placed).
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ITEMS } from '../../../src/app/warfare/sim/items';
import { listFiles, pass, read, rel, ROOT, warn, fail, worst, type Department, type GateResult } from '../lib/kit';

const FORGE = path.join(ROOT, 'scripts', 'warfare-forge');
const SPECS = path.join(FORGE, 'specs');
const MODELS = path.join(ROOT, 'src', 'assets', 'warfare', 'models');
const forgeHere = () => fs.existsSync(path.join(FORGE, 'forge.py'));

export function checkAssets(): GateResult {
  if (!forgeHere()) return warn('the Forge is not on this branch yet (scripts/warfare-forge/): asset checks start when it lands');
  const out: GateResult[] = [];
  // The Forge's own conventions (its README): a spec's "id" names its GLB (specs/players/base.json builds
  // characters/player.glb), and an item builds one file per skin, <id>_<skin>.glb. Ids are unique per kind.
  const ids = new Map<string, string>();
  const itemIds: string[] = [];
  const skins: string[] = []; // a character's skins, named in its spec like an item's
  for (const f of listFiles(SPECS, n => n.endsWith('.json'))) {
    const kind = path.basename(path.dirname(f));
    let spec: { id?: unknown; variants?: Record<string, unknown> };
    try { spec = JSON.parse(read(f)); } catch (e) { out.push(fail(`${rel(f)}: not valid JSON (${(e as Error).message})`)); continue; }
    if (typeof spec.id !== 'string' || !/^[a-z0-9_]+$/.test(spec.id)) { out.push(fail(`${rel(f)}: needs an "id" of lowercase letters, digits and _`)); continue; }
    const key = `${kind}/${spec.id}`;
    if (ids.has(key)) out.push(fail(`${rel(f)}: id "${spec.id}" already used by ${ids.get(key)}`));
    ids.set(key, rel(f));
    if (kind === 'items') itemIds.push(spec.id);
    if (kind === 'characters') for (const skin of Object.keys(spec.variants ?? {})) skins.push(`${spec.id}_${skin}`);
  }
  const built = new Set([...[...ids.keys()].map(k => k.split('/')[1]), ...skins]);
  // Free CC0 models brought in whole (scripts/warfare-forge/imports): each names its source, licence and script.
  const imports: Record<string, { source?: string; author?: string; licence?: string; script?: string }> = JSON.parse(read(path.join(FORGE, 'imports', 'imports.json'))).models;
  for (const [id, m] of Object.entries(imports)) {
    if (m.licence !== 'CC0' || !m.author || !m.source?.startsWith('https://') || !m.script || !fs.existsSync(path.join(FORGE, 'imports', m.script))) out.push(fail(`imports.json ${id}: needs a CC0 licence, an author, an https source and its script`));
    built.add(id);
  }
  // Creatures to turn into, sculpted and moved by a script of their own (form_<id>.py) instead of a spec.
  for (const f of [...fs.readdirSync(FORGE), ...fs.readdirSync(path.join(FORGE, 'imports'))]) if (/^form_[a-z]+\.py$/.test(f)) built.add(f.slice(0, -3));
  // Attachments are built from code (forge/guns.py ATTACHMENTS), not from spec files.
  const orphans = listFiles(MODELS, n => n.endsWith('.glb'))
    .filter(f => !f.includes(`${path.sep}attachments${path.sep}`))
    .filter(f => {
      // Per-body builds (<id>@base_female.glb) and LODs (<id>_lod1.glb) trace to the same spec.
      const name = path.basename(f, '.glb').replace(/@[a-z0-9_]+$/, '').replace(/_lod\d+$/, '');
      return !built.has(name) && !itemIds.some(id => name.startsWith(id + '_'));
    });
  if (orphans.length) out.push(fail(`models with no Forge spec (every model must be rebuildable): ${orphans.map(rel).join(', ')}`));
  // Without its line in the manifest an item shows as words in the Bag and the store (smoke and flash nearly shipped so).
  const manifest: Record<string, { icon?: string }> = JSON.parse(read(path.join(ROOT, 'src', 'assets', 'warfare', 'items.json')));
  const bare = [...ITEMS.keys()].filter(id => !manifest[id]?.icon || !fs.existsSync(path.join(ROOT, 'src', manifest[id].icon!)));
  if (bare.length) out.push(fail(`items with no icon in items.json (is the spec still "ingame": false? then forge/icons.py --manifest): ${bare.join(', ')}`));
  out.push(pass(`${ids.size} Forge specs; every shipped model (${listFiles(MODELS, n => n.endsWith('.glb')).length}) traces to a spec, a creature's script, the attachment list or a CC0 import`));
  return worst(out);
}

/** Sounds are made from recipes the way models are made from specs (scripts/warfare-sound). */
function checkSounds(): GateResult {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/warfare-sound/build.mjs'), '--check'], { encoding: 'utf8' });
  return r.status === 0 ? pass(r.stdout.trim()) : fail(r.stderr.trim());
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
        const glbs = listFiles(MODELS, n => n.endsWith('.glb'));
        for (const f of listFiles(SPECS, n => n.endsWith('.json'))) {
          const kind = path.basename(path.dirname(f));
          const id = String(JSON.parse(read(f)).id ?? path.basename(f, '.json'));
          const mine = glbs.filter(g => { const n = path.basename(g, '.glb'); return n === id || (kind === 'items' && n.startsWith(id + '_')); });
          const kb = mine.reduce((t, g) => t + fs.statSync(g).size, 0) / 1024;
          const note = kind === 'loadouts' ? 'preset (no model of its own)' : mine.length ? `built: ${mine.length} file${mine.length > 1 ? 's' : ''}, ${Math.round(kb)} KB` : 'not built';
          console.log(`${kind.padEnd(11)} ${id.padEnd(18)} ${note}`);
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
  gates: [{ id: 'forge', what: 'Every Forge spec is valid and every shipped model can be rebuilt from a spec', run: checkAssets },
    { id: 'sounds', what: 'Every sound has a recipe, its files and its entry in the client, inside the download budget', run: checkSounds }],
};
