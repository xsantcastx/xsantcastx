import { applyBuild } from './gun-build';
import { saveSoldier } from './save';
import { cleanWho, whoSaved } from './who';
import { addSoldier, createWorld } from './world';

const NEW = { name: '', level: 1, gun: { weapon: 'ridgeback', atts: {} }, worn: [], pet: null };

describe('Warfare: who you are at your base', () => {
  it('nothing, or rubbish, is a newcomer', () => {
    for (const raw of [null, undefined, 3, 'x', [], { name: 5, level: NaN, worn: 'x', gun: 7, pet: 'cow' }, { worn: [null, {}, 'nope', 'ridgeback', 'bandage'], level: -4 }]) expect(cleanWho(raw)).toEqual(NEW as never);
  });

  it('keeps one piece for a slot, a known pet and a level there is', () => {
    const w = cleanWho({ name: '  A name far too long to fit  ', level: 999.5, worn: ['helmet_combat', 'helmet_combat'], pet: 'crow', gun: { weapon: 'stag', atts: {}, skin: 'rust' } });
    expect(w).toEqual({ name: 'A name far too l', level: 40, worn: ['helmet_combat'], pet: 'crow', gun: { weapon: 'stag', atts: {}, skin: 'rust' } });
    expect(cleanWho(JSON.parse(JSON.stringify(w)))).toEqual(w);
  });

  it('reads the soldier an older browser saved, and leaves the save alone', () => {
    const w = createWorld(7, 0, 1000), s = addSoldier(w, 'me', 'Me', false);
    applyBuild(w, s, 0, { weapon: 'ridgeback', atts: { muzzle: 'suppressor' }, skin: 'rust' });
    s.skills = { xp: 30, got: [] };
    s.inv.items.set(900, { uid: 900, id: 'helmet_combat', qty: 1 });
    s.inv.equip.head = 900;
    const text = JSON.stringify(saveSoldier(w, s)), raw = JSON.parse(text), who = whoSaved(raw, 'Me');
    expect(who.gun).toEqual({ weapon: 'ridgeback', atts: { muzzle: 'suppressor' }, skin: 'rust' });
    expect(who.worn).toEqual(['helmet_combat']);
    expect(who.level).toBeGreaterThan(4);
    expect(JSON.stringify(raw)).toBe(text);
    for (const bad of [null, {}, { guns: [null], records: [null], items: [null], equip: { head: 9 } }, { v: 1, dead: true, skills: { xp: 'x' } }]) expect(whoSaved(bad, '')).toEqual(NEW as never);
  });
});
