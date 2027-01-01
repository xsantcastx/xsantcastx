import { DEFAULT_LOOK, randomLook } from '../sim/zombie-look';
import { drop } from './keep';
import { savedLook, saveLook } from './zombie-closet';

describe('Warfare zombie closet', () => {
  let had: string | null;
  beforeEach(() => { had = localStorage.getItem('xw.zombie'); drop('xw.zombie'); }); // and what a blocked storage left in memory
  afterEach(() => (had === null ? localStorage.removeItem('xw.zombie') : localStorage.setItem('xw.zombie', had)));

  it('starts with the common zombie and gives back what you saved', () => {
    expect(savedLook()).toEqual(DEFAULT_LOOK);
    const l = randomLook();
    saveLook(l);
    expect(savedLook()).toEqual(l);
  });
  it('gives a whole look for any rubbish stored', () => {
    for (const raw of ['', '{', 'null', '7', '[]', '{"body":"dragon"}']) { localStorage.setItem('xw.zombie', raw); expect(savedLook()).withContext(raw).toEqual(DEFAULT_LOOK); }
    localStorage.setItem('xw.zombie', '{"head":"brute","speed":900}');
    expect(savedLook()).toEqual({ ...DEFAULT_LOOK, head: 'brute' });
  });
  it('never throws when storage is blocked', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('blocked');
    spyOn(Storage.prototype, 'setItem').and.throwError('blocked');
    expect(() => saveLook(DEFAULT_LOOK)).not.toThrow();
    expect(savedLook()).toEqual(DEFAULT_LOOK);
  });
});
