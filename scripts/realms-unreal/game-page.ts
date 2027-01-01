// game-page.ts: runs in a browser (export-game.mjs opens it; the sprites that name each object need a canvas).
// Hands back the world, the creatures, the skills and the quests as plain data. Lengths are centimetres (Unreal's unit).
import { TILE, spriteKey } from '../../src/app/play/td/td-art';
import { BLOCK } from '../../src/app/play/td/maps/ember-isle';
import { HandLevel, type TdLevel } from '../../src/app/play/td/td-level';
import { CONTINENTS, LEVELS } from '../../src/app/play/td/td-levels';
import { MOBS } from '../../src/app/play/td/td-mobs';
import { CLASS_SKILLS, SKILLS, VOCATION_BODY } from '../../src/app/play/td/td-skills';
import { TdWorld } from '../../src/app/play/td/td-world';
import { ZONES } from '../../src/app/play/td/td-zones';
import { AFFIX_DEFS } from '../../src/app/play/td/td-elites';
import { DAILY_QUESTS, EPIC_QUESTS, WEEKLY_QUESTS } from '../../src/app/shared/quests/quest.model';
import { QUEST_NAMES_I18N } from '../../src/app/shared/quests/quest-names.i18n';
import * as hud from '../../src/app/play/world/hud.i18n';
import { LANTERN_I18N } from '../../src/app/play/td/td-lantern.i18n';
import { ASHGUARD_I18N } from '../../src/app/play/td/td-ashguard.i18n';
import { THORN_I18N } from '../../src/app/play/td/td-thorn.i18n';

/** One world pixel is 5 cm (realm3d/frame.ts U = 1/20 m). */
const CM = 5;
const cm = (n: number) => Math.round(n * CM);
const plain = <T>(v: T): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (x instanceof Set ? [...x] : typeof x === 'function' ? undefined : x)));

/** The level's tiles [c0, c1) x [r0, r1): ground as runs [index, length, …], and everything standing on it. */
function area(l: TdLevel, c0: number, r0: number, c1: number, r1: number) {
  const names: string[] = [], runs: number[] = [], shut: number[] = [];
  const run = (into: number[], v: number) => { if (into.length && into[into.length - 2] === v) into[into.length - 1]++; else into.push(v, 1); };
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
    const g = l.ground(c, r); let i = names.indexOf(g);
    if (i < 0) i = names.push(g) - 1;
    run(runs, i); run(shut, l.walkable(c, r) ? 0 : 1);
  }
  const box = [c0 * TILE, r0 * TILE, c1 * TILE, r1 * TILE] as const, seen = new Set<string>();
  const things = [], spawns = [];
  // A chunk at a time: a world keeps only so many in memory.
  const step = 32 * TILE;
  for (let y = box[1]; y < box[3]; y += step) for (let x = box[0]; x < box[2]; x += step) {
    const x1 = Math.min(x + step, box[2]), y1 = Math.min(y + step, box[3]), here = (o: { x: number; y: number }) => o.x >= x && o.x < x1 && o.y >= y && o.y < y1;
    for (const o of l.objectsIn(x, y, x1, y1)) {
      if (!here(o)) continue;
      const key = spriteKey(o.sprite()) ?? o.id ?? '', k = `${key}@${o.x},${o.y}`;
      if (!seen.has(k)) { seen.add(k); things.push({ key, x: cm(o.x), y: cm(o.y), kind: o.kind, block: o.block }); }
    }
    for (const s of l.spawnsIn(x, y, x1, y1)) if (here(s) && !seen.has('s' + s.key)) { seen.add('s' + s.key); spawns.push({ type: s.type, x: cm(s.x), y: cm(s.y), level: s.level, zone: l.zoneAt(s.x, s.y) }); }
  }
  return {
    id: l.id, dark: l.dark, fog: l.fog ?? 0, tileCm: TILE * CM, origin: [c0, r0], size: [c1 - c0, r1 - r0], grounds: names, ground: runs, blocked: shut, things, spawns,
    stalls: l.stalls.map(s => ({ station: plain(s.station), x: cm(s.x), y: cm(s.y), keeper: s.keeper && { ...s.keeper, x: cm(s.keeper.x), y: cm(s.keeper.y) } })),
  };
}

const api = {
  lands: () => Object.keys(CONTINENTS),
  floors: () => Object.keys(LEVELS),
  land(id: string) {
    const d = CONTINENTS[id], w = new TdWorld(d), c0 = -d.ox * BLOCK, r0 = -d.oy * BLOCK;
    const { map: _m, town: _t, ...def } = d;
    return { ...area(w, c0, r0, c0 + Math.max(...d.map.map(r => r.length)) * BLOCK, r0 + d.map.length * BLOCK), id, spawn: { x: cm(w.spawn.x), y: cm(w.spawn.y) },
      settlements: w.settlements.map(s => ({ name: s.name, tile: [s.c0, s.r0], size: [s.map.cols, s.map.rows] })), def: plain(def) };
  },
  floor(id: string) {
    const d = LEVELS[id], l = new HandLevel(d);
    return { ...area(l, 0, 0, l.cols, l.rows), id, name: d.name, outside: d.outside, exits: Object.fromEntries(l.exits) };
  },
  tables() {
    const texts = { ...Object.values(hud).find(v => typeof v === 'object' && v && 'skill.ember-bolt' in v) as object, ...LANTERN_I18N, ...ASHGUARD_I18N, ...THORN_I18N } as Record<string, { en: string; es: string }>;
    const words = Object.fromEntries(Object.values(SKILLS).flatMap(s => [s.nameKey, s.textKey]).filter(k => texts[k]).map(k => [k, texts[k]]));
    return {
      creatures: plain(Object.values(MOBS)), elites: plain(AFFIX_DEFS), zones: plain(ZONES),
      skills: { skills: plain(Object.values(SKILLS).map(({ icon: _i, ...s }) => s)), classes: plain(CLASS_SKILLS), bodies: plain(VOCATION_BODY), texts: words },
      quests: { daily: plain(DAILY_QUESTS), weekly: plain(WEEKLY_QUESTS), epic: plain(EPIC_QUESTS), texts: plain(QUEST_NAMES_I18N) },
    };
  },
};
(window as unknown as { realms: typeof api }).realms = api;
