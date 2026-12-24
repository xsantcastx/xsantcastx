import { createWorld, addSoldier } from '../sim/world';
import { FormHints, Guide, Next, type NextNews } from './guide';

const NOTHING: NextNews = { arena: false, judge: false, claim: false, friend: null };

describe('Warfare guide: what comes after the first steps', () => {
  const keep = ['xw.guide', 'xw.next', 'xw.form'].map(k => [k, localStorage.getItem(k)] as const);
  beforeEach(() => { localStorage.removeItem('xw.guide'); localStorage.removeItem('xw.next'); localStorage.removeItem('xw.form'); });
  afterAll(() => keep.forEach(([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v))));

  it('ticks "carry it home" only with something found in this life, never by a new visit or a respawn in Haven', () => {
    const w = createWorld(1), me = addSoldier(w, 'me', 'Me', false), none = { killed: false, looted: false, traded: false };
    const at = (safe: boolean) => { me.inSafe = safe; };
    localStorage.setItem('xw.guide', '4'); // left the game on the way home
    const g = new Guide();
    at(true);
    g.update(w, me, none);
    expect(g.step).toBe('search');
    at(false);
    g.update(w, me, { ...none, looted: true });
    expect(g.step).toBe('home');
    me.alive = false;
    g.update(w, me, none);
    me.alive = true;
    at(true);
    g.update(w, me, none);
    expect(g.step).toBe('search');
    at(false);
    g.update(w, me, { ...none, looted: true });
    at(true);
    g.update(w, me, none);
    expect(g.step).toBe('trade');
    expect(g.target(w, me)?.name).toBe('warfare.spot.mags');
  });

  it('says nothing to somebody who never did the first steps, or skipped them', () => {
    const g = new Guide();
    g.next.update(1, true, NOTHING);
    expect(g.next.step).toBeNull();
    g.set(false);
    g.next.update(1, true, NOTHING);
    expect(g.next.step).toBeNull();
  });

  it('names the Arena and the Judge in Haven, and only the territory out in the streets', () => {
    const n = new Next();
    n.begin();
    n.update(1, true, NOTHING);
    expect(n.step).toBe('arena');
    n.update(1, false, NOTHING);
    expect(n.step).toBe('claim');
    n.update(1, true, { ...NOTHING, arena: true });
    expect(n.step).toBe('judge');
    n.update(1, true, { ...NOTHING, judge: true, claim: true });
    n.update(1, true, NOTHING);
    expect(n.step).toBeNull();
  });

  it('gives up on a step nobody wants, and remembers it on the next visit', () => {
    const n = new Next();
    n.begin();
    for (let i = 0; i < 80; i++) n.update(1, true, NOTHING);
    expect(n.step).toBe('judge');
    const again = new Next();
    again.update(1, true, NOTHING);
    expect(again.step).toBe('judge');
  });

  it('points out a friend to everybody, first steps done or not, and then lets it go', () => {
    const n = new Next(), friend = { id: 'p1', name: 'Beto' };
    n.update(1, true, { ...NOTHING, friend });
    expect(n.friend).toEqual(friend);
    for (let i = 0; i < 60; i++) n.update(1, true, { ...NOTHING, friend });
    expect(n.friend).toBeNull();
  });

  it('says how to turn into your creature once, then its keys once, and only counts the time you can read them', () => {
    const h = new FormHints();
    h.update(1, false, false, true);
    expect(h.now).toBeNull();
    for (let i = 0; i < 60; i++) h.update(1, true, false, false); // the skill screen is over it
    expect(h.now).toBe('ready');
    h.update(1, false, true, true); // turned: that line is done
    expect(h.now).toBe('on');
    for (let i = 0; i < 20; i++) h.update(1, false, true, true);
    expect(h.now).toBeNull();
    const again = new FormHints();
    again.update(1, true, false, true);
    expect(again.now).toBeNull();
  });
});
