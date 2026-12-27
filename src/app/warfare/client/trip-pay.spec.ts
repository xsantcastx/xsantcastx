import { FRONT_SEED } from '../sim/protocol';
import { loadSoldier, readableSave, saveSoldier } from '../sim/save';
import { creditSave, NO_PAY } from '../sim/trip';
import { addSoldier, createWorld } from '../sim/world';
import { takeHome } from './travel';
import { creditProfile, TripPurse } from './trip-pay';

const KEY = 'xw.profile', PAY = { scrap: 20, xp: 7 };

describe('the pay of a trip', () => {
  it('is written once for a round, however long its result is up and however you leave', () => {
    const paid: number[] = [], purse = new TripPurse(p => paid.push(p.scrap) > 0, p => `${p.scrap}/${p.xp}`);
    takeHome();
    purse.playing();
    expect(takeHome()).toEqual([]); // left before the end
    expect(purse.settle({ won: true, pay: PAY })).toEqual({ won: true, pay: PAY });
    expect(purse.settle({ won: false, pay: { scrap: 99, xp: 99 } })).toEqual({ won: true, pay: PAY }); // the page keeps to it
    expect(paid).toEqual([20]);
    purse.playing(); // again
    purse.settle({ won: false, pay: { scrap: 5, xp: 5 } });
    purse.settle({ won: false, pay: { scrap: 5, xp: 5 } });
    expect(paid).toEqual([20, 5]);
    expect(takeHome()).toEqual(['25/12']);
    expect(takeHome()).toEqual([]);
  });

  it('is not promised when it could not be written, or when you were not on the board', () => {
    const calls: number[] = [], no = new TripPurse(p => { calls.push(p.scrap); return false; }, () => 'x');
    expect(no.settle({ won: true, pay: PAY }).pay).toEqual(NO_PAY);
    expect(no.settle({ won: true, pay: PAY }).pay).toEqual(NO_PAY);
    expect(calls).toEqual([20]);
    const absent = new TripPurse(() => true, () => 'x');
    expect(absent.settle({ won: true, pay: NO_PAY }).pay).toEqual(NO_PAY);
    expect(takeHome()).toEqual([]);
  });

  describe('on this device', () => {
    let was: string | null;
    beforeEach(() => { was = localStorage.getItem(KEY); });
    afterEach(() => { if (was === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, was); });

    it('goes onto the soldier there, or waits for a new one', () => {
      const w = createWorld(FRONT_SEED, 0), s = addSoldier(w, 'me', 'Me', false);
      s.scrap = 100;
      const raw = JSON.stringify(saveSoldier(w, s));
      localStorage.setItem(KEY, raw);
      expect(creditProfile(PAY)).toBeTrue();
      const now = JSON.parse(localStorage.getItem(KEY)!);
      expect(now).toEqual({ ...JSON.parse(raw), scrap: 120, skills: { got: [], xp: 7 } });
      localStorage.removeItem(KEY);
      expect(creditProfile(PAY)).toBeTrue();
      expect(JSON.parse(localStorage.getItem(KEY)!).scrap).toBe(20);
    });

    it('never writes over a save it cannot read', () => {
      for (const bad of ['{"v":1,"scr', '{"v":2,"scrap":900}', '{"v":1,"scrap":900,"items":[]}', '7']) {
        localStorage.setItem(KEY, bad);
        expect(creditProfile(PAY)).withContext(bad).toBeFalse();
        expect(localStorage.getItem(KEY)).toBe(bad);
      }
    });
  });

  it('counts a save as readable exactly when the war loads it', () => {
    const w = createWorld(FRONT_SEED, 0), s = addSoldier(w, 'me', 'Me', false), good = JSON.parse(JSON.stringify(saveSoldier(w, s)));
    for (const raw of [good, { ...good, guns: [good.guns[0]] }, { ...good, records: [] }, { ...good, v: 9 }, { v: 1, dead: true, scrap: 1 }, { v: 1 }, null, 'x']) {
      const w2 = createWorld(FRONT_SEED, 0);
      expect(readableSave(raw)).toBe(loadSoldier(w2, addSoldier(w2, 'me', 'Me', false), raw));
    }
  });

  it('keeps the experience of a save from before the skills', () => {
    const out = creditSave({ v: 1, dead: true, scrap: 1, pity: 0, growth: { points: 500, perks: [] } }, PAY);
    expect(out.skills?.xp).toBe(507);
  });
});
