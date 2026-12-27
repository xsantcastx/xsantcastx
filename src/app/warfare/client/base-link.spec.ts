import { claim, createFrontier, heartOf, ME, save } from '../frontier/sim/frontier';
import { BALANCE } from '../frontier/sim/kit';
import { baseLevel, BasePayday, headHome, linkToday, sendHome, takeHome } from './base-link';

describe('Warfare: what your base and your soldier send each other', () => {
  const KEYS = ['xw.homeward', 'xw.frontier'], had = new Map<string, string | null>();
  beforeEach(() => { for (const k of KEYS) { had.set(k, localStorage.getItem(k)); localStorage.removeItem(k); } });
  afterEach(() => { for (const [k, v] of had) if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); });
  const settle = (level: number) => { const w = createFrontier(7); claim(w, 'hive', 0); heartOf(w, ME)!.level = level; localStorage.setItem('xw.frontier', JSON.stringify(save(w, 1))); };

  it('salvage waits, is taken in once, and adds up over the day', () => {
    sendHome('raid'); sendHome('dead');
    expect(takeHome()).toBe(62);
    expect(takeHome()).toBe(0);
    sendHome('soldier');
    expect(takeHome()).toBe(8);
    expect(linkToday()).toEqual({ came: 70, paid: null });
  });
  it('never more than the most, and one mine digs more in a night', () => {
    for (let i = 0; i < 999; i++) sendHome('night');
    expect(takeHome()).toBe(BALANCE.war.most);
    expect(BALANCE.war.most).toBeLessThan(BALANCE.awayPerHour * BALANCE.awayHours);
  });
  it('a broken note is a clean one', () => {
    for (const bad of ['{', '[]', '7', '{"n":-5}', '{"n":"9"}', '{"n":null,"day":"x"}']) { localStorage.setItem('xw.homeward', bad); expect(takeHome()).withContext(bad).toBe(0); }
    localStorage.setItem('xw.homeward', '{"n":1e99}');
    expect(takeHome()).toBe(BALANCE.war.most);
  });
  it('reads the heart of the base on this device', () => {
    expect(baseLevel()).toBeNull();
    settle(2);
    expect(baseLevel()).toBe(2);
    localStorage.setItem('xw.frontier', '{"w":{"buildings":[null,{"owner":"me","kind":"x","level":3}]}}');
    expect(baseLevel()).toBeNull();
  });
  it('asks once a day: at the gate, or anywhere in Haven when you come home', () => {
    expect(new BasePayday().due(5, true)).toBeNull();
    settle(3);
    const p = new BasePayday();
    expect(p.due(5, false)).toBeNull();
    expect(p.due(5, true)).toBe(3);
    expect(p.due(5, true)).toBeNull();
    expect(p.due(6, true)).toBe(3);
    headHome();
    const q = new BasePayday();
    expect(q.due(5, false)).toBe(3);
    expect(q.due(6, false)).toBeNull();
    expect(new BasePayday().due(5, false)).toBeNull();
    q.paid(60); q.paid(0);
    expect(linkToday().paid).toBe(60);
  });
});
