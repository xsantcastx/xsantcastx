import * as keep from './keep';
import { profileMine, readProfile, takeProfile, writeProfile } from './profile';

const KEYS = ['xw.profile', 'xw.profile.page', 'xw.profile.unreadable'];
describe('Warfare: what is kept in this browser', () => {
  let was: (string | null)[];
  beforeEach(() => { was = KEYS.map(k => localStorage.getItem(k)); KEYS.forEach(k => keep.drop(k)); });
  afterEach(() => KEYS.forEach((k, i) => { keep.drop(k); if (was[i] !== null) localStorage.setItem(k, was[i]!); }));

  it('storage full or shut: the soldier lasts from place to place, and is written once there is room', () => {
    writeProfile({ scrap: 1 });
    const set = spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    expect(writeProfile({ scrap: 2 })).toBeFalse();
    expect(readProfile()).toEqual({ scrap: 2 });
    set.and.callThrough();
    expect(writeProfile({ scrap: 3 })).toBeTrue();
    expect(JSON.parse(localStorage.getItem('xw.profile')!)).toEqual({ scrap: 3 });
  });
  it('another page took the soldier over: this one knows, until it takes them back', () => {
    takeProfile();
    expect(profileMine()).toBeTrue();
    localStorage.setItem('xw.profile.page', 'another');
    expect(profileMine()).toBeFalse();
    takeProfile();
    expect(profileMine()).toBeTrue();
  });
  it('a save that is not even JSON is kept beside the new one', () => {
    localStorage.setItem('xw.profile', '{"v":1,"scr');
    expect(readProfile()).toBeNull();
    writeProfile({ scrap: 0 });
    expect(localStorage.getItem('xw.profile.unreadable')).toBe('{"v":1,"scr');
  });
});
