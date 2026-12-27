import type { MateView } from '../sim/protocol';
import { Mates } from './mates';

const ana = (place: MateView[2]): MateView[] => [['a', 'Ana', place]];

describe('Warfare: your party in the other places', () => {
  it('says so when one of them goes, waits until you are safe, and is gone after half a minute or when they move on', () => {
    const m = new Mates('war');
    expect(m.take([])).toEqual([]);
    expect(m.take(ana('raid')).map(q => q.name)).toEqual(['Ana']);
    expect(m.take(ana('raid'))).toEqual([]); // told again after a dropped line
    expect(m.chip(0, false)).toBeNull();
    const c = m.chip(500, true)!;
    expect([c.name, c.place]).toEqual(['Ana', 'raid']);
    expect(m.chip(529, true)).toBe(c);
    expect(m.chip(531, true)).toBeNull();
    m.take(ana('battle'));
    expect(m.chip(532, true)!.place).toBe('battle');
    m.take([]); // back beside you
    expect(m.chip(533, true)).toBeNull();
  });

  it('you know whom you left behind; by their link you do not know where they are', () => {
    const left = new Mates('raid');
    expect(left.take(ana('war'))).toEqual([]);
    expect(left.chip(1, true)).toBeNull();
    const invited = new Mates('war', true);
    expect(invited.take(ana('siege')).length).toBe(1);
    expect(invited.chip(1, true)!.place).toBe('siege');
  });

  it('nobody follows to a base, to the place you are in, or to one this browser does not know', () => {
    const m = new Mates('war');
    m.take([]);
    expect(m.take(ana('base')).length).toBe(1); // a line in the chat
    expect(m.take(ana('war'))).toEqual([]);
    expect(m.take(ana('moon' as 'war'))).toEqual([]);
    expect(m.take(ana(null))).toEqual([]);
    expect(m.list).toEqual([{ id: 'a', name: 'Ana', place: null }]);
    expect(m.chip(1, true)).toBeNull();
  });
});
