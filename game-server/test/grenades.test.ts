/** What the server tells each player about smoke and flash grenades (src/visibility.ts). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventsFor, throwsInSight } from '../src/visibility';
import { MAP_PX, TILE } from '../../src/app/warfare/sim/rules';
import { addSoldier, canSee, createWorld } from '../../src/app/warfare/sim/world';

const front = () => {
  const w = createWorld(7, 0, 600);
  w.map.tiles.fill(0); w.map.openings?.clear(); w.map.coverCells = undefined;
  const at = (id: string, tiles: number) => { const s = addSoldier(w, id, id, false); s.x = MAP_PX / 4 + tiles * TILE; s.y = MAP_PX / 4; s.aim = Math.PI; return s; };
  return { w, at };
};

test('only the blinded are told they are blind', () => {
  const { w, at } = front();
  const hurt = at('hurt', 0), beside = at('beside', 1);
  const e = { type: 'blinded' as const, victim: 'hurt', until: 5 };
  assert.deepEqual(eventsFor(w, hurt, [e]), [e]);
  assert.deepEqual(eventsFor(w, beside, [e]), []);
});

test('a smoke that stands is told once to whoever is in reach, without its thrower; one in the air or a frag is not', () => {
  const { w, at } = front();
  const me = at('me', 0), far = at('far', 60); // both look away from it
  const thrown = (id: number, item: string, land: number) => ({ id, item, by: 'someone', x0: me.x + 20 * TILE, y0: me.y, x: me.x + 14 * TILE, y: me.y, at: w.time - 1, land, ends: w.time + 9, next: land });
  assert.equal(canSee(w, me, me.x + 14 * TILE, me.y), false);
  w.arms.live.push(thrown(1, 'smoke', w.time + 1), thrown(2, 'frag', w.time));
  const told = new Set<number>();
  assert.deepEqual(throwsInSight(w, me, told), []);
  w.arms.live[0].land = w.time;
  const heard = throwsInSight(w, me, told);
  assert.equal(heard.length, 1);
  assert.ok(heard[0].type === 'throw' && heard[0].item === 'smoke' && heard[0].by === '' && heard[0].x0 === heard[0].x);
  assert.deepEqual(throwsInSight(w, me, told), []);
  assert.deepEqual(throwsInSight(w, far, new Set()), []);
});
