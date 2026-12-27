import { applyBagOp } from './bag';
import { BASE_PAY } from './basepay';
import { CHALLENGE_PAY, dayOf } from './challenges';
import { FRONT_SEED, sanitizeBagOp } from './protocol';
import { MAP_PX } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { addSoldier, createWorld, drainEvents, type Soldier, type World } from './world';

describe('Warfare: Scrap from your base', () => {
  let w: World, s: Soldier;
  const come = (level: 1 | 2 | 3) => applyBagOp(w, s, { op: 'basepay', level });
  beforeEach(() => {
    w = createWorld(FRONT_SEED, 0, 20_000 * 86_400);
    s = addSoldier(w, 'me', 'Me', false);
    Object.assign(s, { x: MAP_PX / 2, y: MAP_PX / 2, scrap: 10 });
  });

  it('pays by the level of the heart, once a day', () => {
    expect(come(2)).toBeTrue();
    expect(s.scrap).toBe(10 + BASE_PAY[1]);
    expect(come(3)).toBeFalse();
    expect(s.scrap).toBe(10 + BASE_PAY[1]);
    expect(drainEvents(w).filter(e => e.type === 'basePay').map(e => e.type === 'basePay' && e.n)).toEqual([BASE_PAY[1], 0]);
    expect(w.ledger.pending.filter(r => r.kind === 'basePay').map(r => r.n)).toEqual([BASE_PAY[1]]);
    w.time += 86_400;
    expect(come(1)).toBeTrue();
    expect(s.scrap).toBe(10 + BASE_PAY[1] + BASE_PAY[0]);
  });
  it('only in Haven, alive, in the war', () => {
    s.x = 100;
    expect(come(1)).toBeFalse();
    s.x = MAP_PX / 2; s.alive = false;
    expect(come(1)).toBeFalse();
    for (const mode of ['siege', 'battle', 'raid'] as const) {
      const o = createWorld(FRONT_SEED, 0, 0, mode), q = addSoldier(o, 'me', 'Me', false);
      Object.assign(q, { x: MAP_PX / 2, y: MAP_PX / 2, alive: true });
      expect(applyBagOp(o, q, { op: 'basepay', level: 3 })).withContext(mode).toBeFalse();
      expect(q.scrap ?? 0).withContext(mode).toBe(0);
    }
    expect(s.scrap).toBe(10);
  });
  it('is remembered on the save, dead or alive, and a broken day does not hold it back for ever', () => {
    come(1);
    for (const alive of [true, false]) {
      s.alive = alive;
      const raw = JSON.parse(JSON.stringify(saveSoldier(w, s))), again = addSoldier(w, `r${alive}`, 'Me', false);
      expect(loadSoldier(w, again, raw)).toBeTrue();
      expect(again.basePay).toBe(dayOf(w.time));
      for (const [bad, ok] of [[1e12, dayOf(w.time) + 1], ['x', undefined], [-1, undefined], [undefined, undefined]] as const) {
        const q = addSoldier(w, `b${alive}${bad}`, 'Me', false);
        expect(loadSoldier(w, q, { ...raw, basePay: bad })).toBeTrue();
        expect(q.basePay).toBe(ok);
      }
    }
  });
  it('from the wire only the three levels there are, and a liar gets less than the day\'s challenges', () => {
    for (const level of [1, 2, 3]) expect(sanitizeBagOp({ op: 'basepay', level, more: 1 })).toEqual({ op: 'basepay', level } as never);
    for (const level of [0, 4, 1.5, '3', null, undefined, NaN, 1e9]) expect(sanitizeBagOp({ op: 'basepay', level })).toBeNull();
    expect(Math.max(...BASE_PAY)).toBeLessThan(CHALLENGE_PAY.reduce<number>((a, b) => a + b, 0));
  });
});
