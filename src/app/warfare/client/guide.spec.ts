import { createWorld, addSoldier } from '../sim/world';
import { WARFARE_PLACES_I18N } from '../warfare-places.i18n';
import { FormHints, GATE_STEPS, Guide, Next, type NextNews } from './guide';
import { sawPlace } from './travel';

const NOTHING: NextNews = { arena: false, judge: false, claim: false, friend: null };

describe('Warfare guide: what comes after the first steps', () => {
  const KEYS = ['xw.guide', 'xw.next', 'xw.form', 'xw.places'];
  const keep = KEYS.map(k => [k, localStorage.getItem(k)] as const);
  beforeEach(() => KEYS.forEach(k => localStorage.removeItem(k)));
  const beenEverywhere = () => GATE_STEPS.forEach(sawPlace);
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
    const again = new Guide(); // and it stays skipped
    again.next.update(1, true, NOTHING);
    expect(again.next.step).toBeNull();
  });

  it('leads to each gate you have not been through, one at a time and only in Haven', () => {
    const seen: (string | null)[] = [];
    for (let i = 0; i < 5; i++) {
      const n = new Next(); // every trip starts a new world, and so does a reload
      n.begin();
      n.update(1, false, { ...NOTHING, claim: true });
      expect(n.step).toBeNull();
      n.update(1, true, NOTHING);
      seen.push(n.step);
      const me = addSoldier(createWorld(1), 'me', 'Me', false);
      if (i < 4) {
        expect(n.target(me)?.name).toBe(`warfare.place.${n.step}`);
        expect(WARFARE_PLACES_I18N[`warfare.next.${n.step}`]).toBeDefined();
        expect(n.pay > 0).toBe(n.step === 'siege' || n.step === 'battle');
        sawPlace(GATE_STEPS[i]);
      }
    }
    expect(seen).toEqual(['raid', 'base', 'siege', 'battle', 'arena']);
  });

  it('lets a gate rest once it was said, and says it again on the next visit until you have been there', () => {
    const n = new Next();
    n.begin();
    for (let i = 0; i < 45; i++) n.update(1, true, NOTHING);
    expect(n.step).toBe('base');
    const again = new Next();
    again.update(1, true, NOTHING);
    expect(again.step).toBe('raid');
  });

  it('tells whoever finished the first steps before there were gates about them, and nothing else over again', () => {
    for (const old of [null, '["arena","judge","claim"]']) {
      localStorage.setItem('xw.guide', '7');
      if (old) localStorage.setItem('xw.next', old); else localStorage.removeItem('xw.next');
      localStorage.removeItem('xw.places');
      const g = new Guide();
      g.next.update(1, true, NOTHING);
      expect(g.next.step).toBe('raid');
      beenEverywhere();
      const after = new Guide();
      after.next.update(1, true, NOTHING);
      expect(after.next.step).toBeNull();
    }
  });

  it('counts a gate you found before the first steps were over', () => {
    sawPlace('raid');
    sawPlace('war');
    const n = new Next();
    n.begin();
    n.update(1, true, NOTHING);
    expect(n.step).toBe('base');
  });

  it('names the Arena and the Judge in Haven, and only the territory out in the streets', () => {
    beenEverywhere();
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
    beenEverywhere();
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
