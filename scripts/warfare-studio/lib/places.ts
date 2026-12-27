/**
 * places.ts — is Warfare still one game? (docs/warfare/design/one-world.md; owner, 2026-12-27: "it should only be one".)
 *
 * A place is somewhere a gate in Haven leads. This looks for the four ways a second game creeps back in: a world without a
 * gate, a gate nobody can use, a place without words or a way home, and an entrance that is not a gate. Each finding says what to do.
 */
import * as path from 'node:path';
import { centreOf, findPath, floorKind, tileOf } from '../../../src/app/warfare/sim/nav';
import { GATE_REACH, gateAt, GATES, TRIPS } from '../../../src/app/warfare/sim/places';
import { FRONT_SEED } from '../../../src/app/warfare/sim/protocol';
import { HAVEN_KEEPERS, HAVEN_RADIUS, HAVEN_STASH, MAP_PX, TILE } from '../../../src/app/warfare/sim/rules';
import { addSoldier, createWorld } from '../../../src/app/warfare/sim/world';
import { WARFARE_PLACES_I18N } from '../../../src/app/warfare/warfare-places.i18n';
import { listFiles, read, rel, ROOT, SIM } from './kit';

const APP = path.join(ROOT, 'src', 'app'), CARD = 'docs/warfare/design/one-world.md';
const HOW = 'a new place is a line in TRIPS and HAVEN_GATES (sim/places.ts), its words, a way home and a row in one-world.md; a new way to play an old place belongs inside that place';
/** The words between quotes in a union type, or null when the source no longer reads as expected. */
const union = (src: string, re: RegExp): string[] | null => { const m = re.exec(src); return m && [...m[1].matchAll(/'([\w-]+)'/g)].map(x => x[1]); };
/** Comments may tell the history; only code counts. */
const code = (src: string): string => src.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '');

/** Every world the sim can make is the war or has its gate. */
export function worldFindings(places = read(path.join(SIM, 'places.ts')), world = read(path.join(SIM, 'world.ts'))): string[] {
  const modes = union(code(places), /export type Mode\s*=([^;]+);/), mode = /export function createWorld\([\s\S]*?\bmode\??\s*:\s*([^=,)]+)/.exec(code(world))?.[1];
  if (!modes || !mode) return ['cannot read `type Mode` in sim/places.ts or the `mode` of createWorld in sim/world.ts: teach scripts/warfare-studio/lib/places.ts how they are written now'];
  const known: readonly string[] = ['war', ...TRIPS], out: string[] = [];
  for (const m of new Set([...modes, ...[...mode.matchAll(/'([\w-]+)'/g)].map(x => x[1])])) if (!known.includes(m)) out.push(`createWorld can make a "${m}" world but no gate in Haven leads there: ${HOW}`);
  return out;
}

/** Each gate stands in Haven, and somebody who has just arrived can walk up to it and be asked. */
export function gateFindings(): string[] {
  const out: string[] = [], w = createWorld(FRONT_SEED, 0), me = addSoldier(w, 'me', 'Me', false), { map } = w, c = MAP_PX / 2;
  const others = [...HAVEN_KEEPERS, HAVEN_STASH].map(k => ({ x: c + k.dx * TILE, y: c + k.dy * TILE }));
  for (const id of TRIPS) {
    const here = GATES.filter(g => g.id === id), [g] = here;
    if (here.length !== 1) { out.push(`"${id}" has ${here.length} gates in Haven, not one: fix HAVEN_GATES in sim/places.ts`); continue; }
    // Where the use key would go through: near this gate, in Haven's safety, nobody to talk to nearer.
    const spots: { i: number; d: number }[] = [];
    for (let i = 0; i < map.size * map.size; i++) {
      const p = centreOf(map, i), d = Math.hypot(p.x - g.x, p.y - g.y);
      if (d < GATE_REACH && floorKind(map, i) === 1 && gateAt(p.x, p.y) === id && Math.hypot(p.x - c, p.y - c) < HAVEN_RADIUS && others.every(o => Math.hypot(p.x - o.x, p.y - o.y) > d)) spots.push({ i, d });
    }
    if (!spots.some(s => findPath(map, tileOf(map, me.x, me.y), s.i).whole)) out.push(`nobody can walk to the gate of "${id}" on the real map: move it in HAVEN_GATES (sim/places.ts), clear of walls, props and keepers`);
  }
  return out;
}

/** What it is called and what you do there, in both languages. */
export function wordFindings(words: Readonly<Record<string, { en: string; es: string }>> = WARFARE_PLACES_I18N): string[] {
  const keys = ['warfare.place.war', 'warfare.place.go', 'warfare.place.going', 'warfare.place.home', ...TRIPS.flatMap(id => [`warfare.place.${id}`, `warfare.place.${id}.does`])];
  return keys.flatMap(k => (['en', 'es'] as const).filter(l => !words[k]?.[l]?.trim()).map(l => `no ${l === 'en' ? 'English' : 'Spanish'} words for ${k}: add them to warfare-places.i18n.ts`));
}

/** Its page has a button that leads home. A place on the war's world is `<app-warfare-ID>`; your base is `<app-frontier>`. */
export function homeFindings(html = read(path.join(APP, 'warfare', 'warfare.component.html'))): string[] {
  const out: string[] = [];
  for (const id of TRIPS) {
    const base = id === 'base', tag = base ? 'app-frontier' : `app-warfare-${id}`;
    const page = path.join(APP, 'warfare', ...(base ? ['frontier', 'frontier.component.html'] : [`${id}.component.ts`]));
    const bound = new RegExp(`<${tag}\\b[^>]*\\(leave\\)="(goHome\\(\\)|travel\\('war'\\))"`).test(code(html));
    let asks = false;
    try { asks = /leave\.emit\(\)/.test(code(read(page))); } catch { /* no such page: said below */ }
    if (!bound || !asks) out.push(`"${id}" has no way home: ${bound ? `${rel(page)} needs a "Back to Haven" button that does leave.emit()` : `warfare.component.html needs <${tag} (leave)="goHome()">`}`);
  }
  return out;
}

/** The card's table says what each place pays or puts at stake. */
export function cardFindings(card = read(path.join(ROOT, CARD))): string[] {
  const rows = card.split('\n').filter(l => l.startsWith('|')).map(l => l.split('|').slice(1, -1).map(x => x.trim()));
  const head = rows.find(r => r[0] === 'Place'), at = head?.indexOf('What it pays') ?? -1, risk = head?.indexOf('What is at stake') ?? -1;
  if (at < 0 || risk < 0) return [`${CARD}: the table of places needs the columns "Place", "What it pays" and "What is at stake"`];
  return ['war', ...TRIPS].filter(id => { const r = rows.find(x => x[0] === `\`${id}\``); return !r?.[at] || !r[risk]; }).map(id => `${CARD}: write what "${id}" pays and what is at stake there, in the table of places`);
}

/** One address and one Play button: whatever else begins with it only leads back to it. */
export function doorFindings(routes = read(path.join(APP, 'app-routing.module.ts')), pages = outside()): string[] {
  const out: string[] = [], src = code(routes), at = [...src.matchAll(/\bpath:\s*(['"`])(.*?)\1/g)];
  let doors = 0;
  at.forEach((m, i) => {
    if (!/^play\/warfare(\/|$)/.test(m[2])) return;
    const rest = src.slice(m.index, at[i + 1]?.index), back = /redirectTo:\s*['"`]\/play\/warfare(\?[^'"`]*)?['"`]/.test(rest);
    if (m[2] === 'play/warfare' && !back) { doors++; if (!/\bchildren\b|\bloadChildren\b/.test(rest)) return; }
    if (!back) out.push(`the route "${m[2]}" is a second entrance: make it \`redirectTo: '/play/warfare?mode=…'\` and open the place with a gate; ${HOW}`);
  });
  if (doors !== 1) out.push(`${doors} routes open Warfare, not one: keep a single \`path: 'play/warfare'\` in app-routing.module.ts`);
  for (const p of pages) if (/play\/warfare(\/\w|\?mode)/.test(code(p.src))) out.push(`${p.name} links straight to a place: Play is /play/warfare and always begins in Haven, so take that link out`);
  return out;
}

/** The rest of the site's code, where a second Play button would stand. */
function outside(): { name: string; src: string }[] {
  return listFiles(APP, n => /\.(ts|html)$/.test(n) && !n.endsWith('.spec.ts') && !n.startsWith('app-routing.')).filter(p => !p.startsWith(path.join(APP, 'warfare') + path.sep)).map(p => ({ name: rel(p), src: read(p) }));
}

export const placeFindings = (): string[] => [...worldFindings(), ...gateFindings(), ...wordFindings(), ...homeFindings(), ...cardFindings(), ...doorFindings()];
