import { Guide, Next, type NextNews } from './guide';

const NOTHING: NextNews = { arena: false, judge: false, claim: false, friend: null };

describe('Warfare guide: what comes after the first steps', () => {
  const keep = ['xw.guide', 'xw.next'].map(k => [k, localStorage.getItem(k)] as const);
  beforeEach(() => { localStorage.removeItem('xw.guide'); localStorage.removeItem('xw.next'); });
  afterAll(() => keep.forEach(([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v))));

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
});
