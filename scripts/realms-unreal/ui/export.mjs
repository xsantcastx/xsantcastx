#!/usr/bin/env node
/**
 * export.mjs: the game's words and its item list, in files Unreal Engine reads. Nothing is retyped here: the game's own
 * TypeScript is bundled and asked, so a change in the game shows up in the next export.
 *
 *   node scripts/realms-unreal/ui/export.mjs <out dir>
 *
 * Writes <out>/text/<table>.csv (a String Table each: Key, SourceString, es), <out>/text/item-names.csv and
 * <out>/items.json. Then run pictures.py on the same folder for the PNGs.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const APP = join(ROOT, 'src/app');
if (!process.argv[2]) { console.error('usage: node export.mjs <out dir>'); process.exit(2); }
const OUT = resolve(process.argv[2]);
const require = createRequire(join(ROOT, 'package.json'));
const esbuild = require('esbuild');
const ts = require('typescript');

// ── the tables ──
const SKIP = /warfare|(^|\/)store\/|sanctum|\/pwa\//; // another game, the website's front page, the browser app
const files = readdirSync(APP, { recursive: true }).map(f => f.replaceAll('\\', '/'))
  .filter(f => f.endsWith('.i18n.ts') && !SKIP.test(f)).sort();
const nameOf = f => {
  const base = basename(f, '.i18n.ts');
  return files.filter(g => basename(g, '.i18n.ts') === base).length > 1 ? `${basename(dirname(dirname(f))) || 'app'}-${base}`.replace(/^\.-/, 'app-') : base;
};

/** The eager table is a private field of an Angular service: cut its object literal out and read that. */
function eagerTable() {
  const file = join(APP, 'translation.service.ts');
  const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  let text = null;
  const walk = n => {
    if (ts.isPropertyDeclaration(n) && n.name.getText() === 'translations') text = n.initializer.getText();
    else ts.forEachChild(n, walk);
  };
  walk(src);
  if (!text) throw new Error('translation.service.ts: no `translations` field');
  return text;
}

const entry = `
import '@angular/compiler';
${files.map((f, i) => `import * as t${i} from ${JSON.stringify(join(APP, f))};`).join('\n')}
import { ITEM_DEFINITIONS } from '${APP}/shared/rpg/item-definition';
import { ALL_CHARMS } from '${APP}/shared/rpg/item.model';
import { COLLECTION_CATALOG } from '${APP}/shared/collection/collection.model';
import { ITEM_PAINTINGS } from '${APP}/shared/art/item-paintings.generated';
import { artFor, runeArt } from '${APP}/shared/art/art';
import { itemArt, materialDisplay } from '${APP}/shared/rpg/material-catalog';
import { itemBase } from '${APP}/shared/rpg/item-base';
import { IDENTICAL_PER_SLOT } from '${APP}/shared/rpg/item-groups';
import { GRID_W, SATCHEL_BASE_H, VAULT_TAB_H } from '${APP}/shared/rpg/inventory-grid';
import { ITEM_STAT_LABELS } from '${APP}/shared/rpg/item.model';
import { foundInWorld } from '${APP}/shared/world/found-in.data';
import { POTIONS } from '${APP}/shared/potions/potions.model';
import { SLATE_ITEMS } from '${APP}/shared/slate/slate-items.model';
import { CABINET_ITEMS } from '${APP}/shared/cabinets/cabinets.model';
import { CLOCK_ITEMS } from '${APP}/shared/world-clock/eclipse.model';
import { MAP_TOOLS } from '${APP}/shared/delve/map-tools.model';
import { GATHER_MEANING } from '${APP}/shared/gathering/gathering.model';
import { CATCHES, RODS, LODGE_CHARMS } from '${APP}/shared/fishing/fishing.model';

export const tables = [${files.map((f, i) => `[${JSON.stringify(nameOf(f))}, t${i}]`).join(', ')}];
export const eager = ${eagerTable()};
export const statLabels = ITEM_STAT_LABELS;
export const grid = { columns: GRID_W, rows: SATCHEL_BASE_H, vaultTabRows: VAULT_TAB_H, pile: IDENTICAL_PER_SLOT };

const rows = new Map();
const put = (id, r) => { const was = rows.get(id) ?? { id }; for (const [k, v] of Object.entries(r)) if (v !== undefined && v !== null && v !== '') was[k] ??= v; rows.set(id, was); };
for (const d of ITEM_DEFINITIONS) put(d.id, { name: d.name, lore: d.lore, family: d.family, slot: d.slot, style: d.style, base: itemBase({ id: d.id, definitionId: d.id, name: d.name, type: d.type }),
  stats: Object.keys(d.base).length ? d.base : undefined, art: itemArt({ id: d.id, definitionId: d.id, name: d.name, type: d.type })?.src });
for (const c of ALL_CHARMS) put(c.id, { name: c.name, family: 'charm', slot: 'charm' });
for (const c of COLLECTION_CATALOG) if (c.category !== 'recipe') put(c.id, { name: c.name, lore: c.lore, family: c.category, rarity: c.rarity, realm: c.realm,
  art: (c.category === 'rune' || c.category === 'runeword' ? runeArt(c.id) : artFor(c.artId ?? c.id))?.src });
for (const id of ITEM_PAINTINGS) { const m = materialDisplay(id); put(id, { name: m?.name, family: m ? 'material' : 'picture', art: artFor(id)?.src }); }
for (const x of [...POTIONS, ...SLATE_ITEMS, ...CABINET_ITEMS, ...CLOCK_ITEMS, ...MAP_TOOLS, ...GATHER_MEANING, ...CATCHES, ...RODS, ...LODGE_CHARMS]) if (rows.has(x.id)) put(x.id, { name: x.name, lore: x.lore, uses: x.uses ?? (x.use ? [x.use] : undefined) });
for (const r of rows.values()) { const f = foundInWorld(r.id); if (f.length) r.foundIn = f.map(p => p.label); }
export const items = [...rows.values()].sort((a, b) => a.id < b.id ? -1 : 1);
`;

const work = mkdtempSync(join(tmpdir(), 'realms-export-'));
let game;
try {
  const outfile = join(work, 'game.mjs');
  await esbuild.build({ stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error' });
  game = await import(pathToFileURL(outfile));
} finally { rmSync(work, { recursive: true, force: true }); }

// ── writing ──
/** {{name}} is Unreal's {name}; a brace that is not a slot is escaped with a backtick, as FText::Format wants. */
const toUnreal = s => s.split(/(\{\{\w+\}\})/).map((p, i) => i % 2 ? p.slice(1, -1) : p.replace(/[`{}]/g, '`$&')).join('').replaceAll('\\', '\\\\').replaceAll('\n', '\\n');
const cell = s => `"${toUnreal(String(s)).replaceAll('"', '""')}"`;
const csv = rows => ['Key,SourceString,es', ...rows.map(r => `"${r[0]}",${cell(r[1])},${cell(r[2])}`)].join('\r\n') + '\r\n';

rmSync(join(OUT, 'text'), { recursive: true, force: true });
mkdirSync(join(OUT, 'text'), { recursive: true });
const seen = new Map(), problems = [];
let lines = 0;
const isTable = v => v && typeof v === 'object' && Object.keys(v).length && Object.values(v).every(x => x && typeof x.en === 'string' && typeof x.es === 'string');
function write(name, table) {
  const rows = Object.entries(table).map(([k, v]) => [k, v.en, v.es]);
  for (const [k, en, es] of rows) {
    if (seen.has(k) && seen.get(k)[1] !== en) problems.push(`${k}: ${seen.get(k)[0]} and ${name} say different things`);
    else if (!seen.has(k)) seen.set(k, [name, en]);
    const slots = s => [...s.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]).sort().join();
    if (slots(en) !== slots(es)) problems.push(`${k}: English and Spanish have different slots`);
  }
  writeFileSync(join(OUT, 'text', `${name}.csv`), csv(rows)); lines += rows.length;
}
const SITE = /^(appinstall|netstatus|cookies)\./;
write('core', Object.fromEntries(Object.entries(game.eager).filter(([k]) => !SITE.test(k))));
for (const [name, mod] of game.tables) {
  const found = Object.values(mod).filter(isTable);
  if (!found.length) { problems.push(`${name}: no table`); continue; }
  write(name, Object.assign({}, ...found));
}
// Words only the Unreal interface needs: the stats an item carries (the browser game says them in English only), and what a click does.
const STAT_ES = { goldPerSec: 'Hallazgo de oro', goldFind: 'Hallazgo de oro', magicFind: 'Hallazgo mágico', xpBonus: 'XP', strikePower: 'Golpe', ward: 'Protección', life: 'Vida', mana: 'Maná', defense: 'Defensa', spellDamage: 'Daño de hechizos', castSpeed: 'Velocidad de lanzamiento', moveSpeed: 'Velocidad de movimiento', critChance: 'Probabilidad de crítico', lifeRegen: 'Vida por segundo', manaRegen: 'Maná por segundo', fireResist: 'Resistencia al fuego', coldResist: 'Resistencia al frío', lightningResist: 'Resistencia al rayo', arcaneResist: 'Resistencia arcana', allResist: 'Todas las resistencias', attackDamage: 'Daño marcial', attackSpeed: 'Velocidad de ataque', minDamage: 'Daño mínimo', maxDamage: 'Daño máximo', lifeLeech: 'Robo de vida', pierceChance: 'Perforación', blockChance: 'Bloqueo', skillRanks: 'a los hechizos' };
write('unreal', {
  ...Object.fromEntries(Object.entries(game.statLabels).map(([k, en]) => { if (!STAT_ES[k]) problems.push(`no Spanish for the stat ${k}`); return [`ui.stat.${k}`, { en, es: STAT_ES[k] ?? en }]; })),
  'ui.hint.wear': { en: 'Right-click to equip', es: 'Clic derecho para equipar' },
  'ui.hint.stow': { en: 'Right-click to take off', es: 'Clic derecho para quitar' },
  'ui.hint.use': { en: 'Right-click to use', es: 'Clic derecho para usar' },
  'ui.hint.take': { en: 'Click to take', es: 'Clic para coger' },
  'ui.holding': { en: 'Holding {{name}}. Click where it goes.', es: 'Llevas {{name}}. Haz clic donde va.' },
  'ui.nearby.empty': { en: 'Nothing is lying near you.', es: 'No hay nada cerca de ti.' },
  'ui.stats.empty': { en: 'Nothing you wear adds to these yet.', es: 'Nada de lo que llevas suma todavía.' },
  'ui.noFit': { en: 'That does not go there.', es: 'Eso no va ahí.' },
  'ui.bothHands': { en: 'Your weapon needs both hands.', es: 'Tu arma necesita las dos manos.' },
});
// Names stay English in both languages (the owner's rule); the lore has no Spanish yet, so `es` repeats the English.
const named = game.items.filter(i => i.name);
const names = named.flatMap(i => [[`item.${i.id}.name`, i.name, i.name], ...(i.lore ? [[`item.${i.id}.lore`, i.lore, i.lore]] : [])]);
writeFileSync(join(OUT, 'text', 'item-names.csv'), csv(names)); lines += names.length;

const items = named.map(({ name, lore, art, ...i }) => ({ id: i.id, nameKey: `item.${i.id}.name`, loreKey: lore ? `item.${i.id}.lore` : null, picture: art ? `items/${i.id}.png` : null, source: art ?? null,
  grid: { w: 1, h: 1 }, slot: i.slot ?? null, rarity: i.rarity ?? null, family: i.family, base: i.base ?? null, style: i.style ?? null, realm: i.realm ?? null, stats: i.stats ?? null, foundIn: i.foundIn ?? [], uses: i.uses ?? [] }));
// Pictures of things that are not items (the Gambler's chests, the blank Spellstones): pictures.py makes those too.
const morePictures = game.items.filter(i => !i.name && i.art).map(i => ({ id: i.id, picture: `items/${i.id}.png`, source: i.art }));
writeFileSync(join(OUT, 'items.json'), JSON.stringify({ grid: game.grid, items, morePictures }, null, 1));
console.log(`${files.length + 3} tables, ${lines} lines; ${items.length} items, ${items.filter(i => !i.picture).length} without a picture, ${items.filter(i => !i.rarity).length} without a rarity`);
if (problems.length) console.log(problems.slice(0, 40).join('\n'), `\n${problems.length} to look at`);
