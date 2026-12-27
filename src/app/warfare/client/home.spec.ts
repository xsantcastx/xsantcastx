import { emptyStats } from '../sim/ledger';
import { addSoldier, createWorld } from '../sim/world';
import { loadSoldier, saveSoldier } from '../sim/save';
import { creditSave } from '../sim/trip';
import { levelOf } from '../sim/skills';
import { skinView } from '../sim/skins';
import { homeOf } from './home';
import { petsView } from './market-view';

const name = (id: string) => (id === 'zombie' ? 'The dead' : id === 'bot-1' ? 'Rook' : null);

describe('the soldier at home, as the Locker shows them elsewhere', () => {
  const soldier = () => {
    const w = createWorld(7, 0), s = addSoldier(w, 'me', 'Me', false);
    Object.assign(s, { scrap: 321, skills: { xp: 40, got: [] }, skins: { ridgeback: { kills: 6, bought: 2, on: 'factory' } }, pets: { own: { crow: 1 }, on: 'crow', tries: { drone: 4 }, met: ['crow'] } });
    w.ledger.stats.set('me', { ...emptyStats(), kills: 5, killsByVictim: { 'bot-1': 3, gone: 9 }, deathsByKiller: { 'z:1': 2, 'z:2': 2, 'bot-1': 3 }, byWeapon: { ridgeback: { shots: 10, hits: 4, kills: 5, zombieKills: 1 } } });
    return { w, s, raw: JSON.parse(JSON.stringify(saveSoldier(w, s))) as Record<string, unknown> };
  };

  it('is what Haven shows, read from the save', () => {
    const { w, s, raw } = soldier(), h = homeOf(raw, 0, name)!;
    expect(h.scrap).toBe(321);
    expect(h.level).toBe(levelOf(s));
    expect(h.skins).toEqual([skinView(w, s, 0), skinView(w, s, 1)]);
    expect(h.pets).toEqual(petsView(s));
    expect(h.stats.kills).toBe(5);
    expect(h.guns[0]).toEqual({ id: 'ridgeback', shots: 10, hits: 4, kills: 5, zombieKills: 1 });
    expect(h.victims).toEqual([{ name: 'Rook', n: 3 }]); // whoever nobody can name is left out
    expect(h.nemesis).toEqual({ name: 'The dead', n: 4 });
  });

  it('reads a soldier who is down, with a trip paid on top, and leaves the save as it was', () => {
    const { s, w } = soldier();
    s.alive = false;
    const raw = JSON.parse(JSON.stringify(creditSave(saveSoldier(w, s), { scrap: 10, xp: 0 }))), was = JSON.stringify(raw), h = homeOf(raw, 0, name)!;
    expect(h.scrap).toBe(331);
    expect(h.guns.map(g => g.id)).toEqual(['ridgeback', 'warden']);
    expect(JSON.stringify(raw)).toBe(was);
    expect(loadSoldier(createWorld(7, 0), s, raw)).toBeTrue();
  });

  it('has no numbers without a save it can read, and survives an old or damaged one', () => {
    for (const bad of [null, undefined, 3, 'x', {}, { v: 99, scrap: 5 }]) expect(homeOf(bad, 0, name)).toBeNull();
    const h = homeOf({ v: 1, scrap: 'lots', guns: [null, { id: 'nothing' }], records: [null], stats: null, skins: 4, pets: [] }, 0, name)!;
    expect(h.scrap).toBe(0);
    expect(h.stats).toEqual(emptyStats());
    expect(h.guns.length).toBe(2);
  });
});
