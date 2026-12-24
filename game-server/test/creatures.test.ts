/** Creatures (sim/forms.ts) through the server's eyes: who learns what, how little is sent, and what a save keeps. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventsFor, meView, visibleTo } from '../src/visibility';
import { type BeastEvent, FORM_IDS, turnInto } from '../../src/app/warfare/sim/forms';
import { Tile } from '../../src/app/warfare/sim/map';
import { meDelta } from '../../src/app/warfare/sim/protocol';
import { HAVEN_RADIUS, MAP_PX, TILE } from '../../src/app/warfare/sim/rules';
import { loadSoldier, saveSoldier } from '../../src/app/warfare/sim/save';
import { LEVELS, MAX_LEVEL } from '../../src/app/warfare/sim/skills';
import { addSoldier, createWorld, setInput, idleInput, step, type Soldier, type World } from '../../src/app/warfare/sim/world';

function open(): World {
  const w = createWorld(7, 0, 600);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  w.map.tiles.fill(Tile.Ground); w.map.openings?.clear(); w.map.coverCells = undefined;
  return w;
}
const at = (w: World, id: string, tiles: number): Soldier => Object.assign(addSoldier(w, id, id, false), { x: MAP_PX / 2 + HAVEN_RADIUS + (10 + tiles) * TILE, y: MAP_PX / 2, inSafe: false, shieldUntil: 0 });
const learned = (s: Soldier, ...got: string[]) => { s.skills = { xp: LEVELS[MAX_LEVEL - 1], got }; };
/** A wall two tiles east of `s`, `up` tiles to either side. */
const wall = (w: World, s: Soldier, up = 12) => { for (let y = -up; y <= up; y++) w.map.tiles[(Math.floor(s.y / TILE) + y) * w.map.size + Math.floor(s.x / TILE) + 2] = Tile.Wall; };
const news = (o: Soldier, more: Partial<BeastEvent> = {}): BeastEvent => ({ type: 'beast', what: 'on', by: o.id, form: 'wolf', x: o.x, y: o.y, ...more });

test('a creature behind a wall is heard, but not who it is nor exactly where', () => {
  const w = open(), me = at(w, 'me', 0), o = at(w, 'o', 8);
  assert.deepEqual(eventsFor(w, me, [news(o)]), [news(o)], 'in sight: all of it');
  wall(w, me);
  const [e] = eventsFor(w, me, [news(o)]) as BeastEvent[];
  assert.equal(e.by, '');
  assert.ok(Math.abs(e.x - o.x) <= 2 * TILE && Math.abs(e.y - o.y) <= 2 * TILE, 'roughly there');
  const near = { ...o, x: o.x + TILE / 4 };
  assert.deepEqual(eventsFor(w, me, [news(near)]), [e], 'a step more is the same news');
  assert.ok(!('x2' in (eventsFor(w, me, [news(o, { what: 'leap', x2: o.x + TILE, y2: o.y })])[0])), 'nor where it leapt to');
  assert.equal(eventsFor(w, me, [news(o, { what: 'shot', form: 'spider', x2: o.x + TILE, y2: o.y })]).length, 0, 'nobody hears a spider spit');
  o.x += 20 * TILE;
  assert.equal(eventsFor(w, me, [news(o)]).length, 0, 'too far to hear');
});

test('spit from the dark shows where it comes into sight, by nobody', () => {
  const w = open(), me = at(w, 'me', 0), o = at(w, 'o', 8);
  me.aim = 0;
  wall(w, me, 0);
  const e = eventsFor(w, me, [news(o, { what: 'shot', form: 'spider', x2: me.x + TILE, y2: me.y })])[0] as BeastEvent;
  assert.equal(e.by, '');
  assert.ok(e.x < o.x - 4 * TILE, `cut short at ${(o.x - e.x) / TILE} tiles from its mouth`);
});

test('the ninth part of a soldier in sight is there only for a creature, and your own costs nothing while nothing happens', () => {
  const w = open(), me = at(w, 'me', 0), o = at(w, 'o', 5);
  assert.equal(visibleTo(w, me).s[0].length, 6);
  for (const form of FORM_IDS) {
    learned(o, `${form}.form`);
    o.beast = undefined;
    assert.ok(turnInto(w, o));
    assert.deepEqual(visibleTo(w, me).s[0][8], [FORM_IDS.indexOf(form), 20, 0, 0]);
  }
  // A wolf without a clock, and any creature in Haven: the time left stands still, so it is not sent.
  learned(me, 'wolf.form', 'wolf.x', 'wolf.key');
  turnInto(w, me);
  step(w, 1 / 60);
  const was = meView(w, me);
  for (let i = 0; i < 40; i++) step(w, 1 / 60);
  assert.ok(!('beast' in meDelta(was, meView(w, me))), JSON.stringify([was.beast, meView(w, me).beast]));
  assert.ok(JSON.stringify(was.beast).length < 60);
});

test('coming back does not fill the charge, and nonsense in a save is no charge', () => {
  const w = open(), me = at(w, 'me', 0);
  learned(me, 'bat.form');
  setInput(w, 'me', { ...idleInput(), morph: true });
  step(w, 1 / 60);
  assert.ok(me.beast?.on);
  const back = (raw: unknown) => { const v = open(), s = addSoldier(v, 'me', 'me', false); assert.ok(loadSoldier(v, s, raw)); return s; };
  const save = JSON.parse(JSON.stringify(saveSoldier(w, me)));
  assert.equal(back(save).beast?.charge, 0);
  assert.equal(back(save).beast?.on, undefined);
  for (const charge of [NaN, -1, 9, 'x', {}, null]) assert.equal(back({ ...save, charge }).beast, undefined);
});
