import type { RaidView } from '../sim/raid';
import type { Soldier } from '../sim/world';
import { homeWord, keepWord, raidNotice, raidScreen, waysOut } from './raid-view';

const view = (o: Partial<RaidView> = {}): RaidView => ({ phase: 'in', until: 300, exits: [[1000, 0], [0, 100]], own: false, finds: 0, worth: 0, ...o });
const me = { guns: [{ id: 'hornet' }, { id: 'warden' }], killedBy: 'Rook' } as unknown as Soldier;
const said = (key: string, vars?: object) => `${key} ${JSON.stringify(vars ?? {})}`;

describe('what a raid says', () => {
  it('counts down with the finds, and turns to alert for the last minute', () => {
    const calm = raidNotice(view({ finds: 5, worth: 230 }), 48, said);
    expect(calm.text).toContain('"time":"4:12"');
    expect(calm.text).toContain('warfare.raid.clock ');
    expect(calm.tone).toBe('info');
    expect(raidNotice(view(), 250, said).tone).toBe('alert');
    expect(raidNotice(view({ finds: 1, worth: 3 }), 0, said).text).toContain('clock1');
    expect(raidNotice(view({ worth: 3 }), 0, said).text).toContain('clockScrap');
  });

  it('names the nearer way out first', () => {
    expect(waysOut(view(), { x: 0, y: 0 }, n => n, said).map(p => [p.y, p.label.split(' ')[0]])).toEqual([[100, 'warfare.raid.way'], [0, 'warfare.raid.wayFar']]);
  });

  it('shows the choice, nothing inside, and a result that fits', () => {
    expect(raidScreen(view({ phase: 'ready' }), me)).toEqual({ phase: 'ready', gun: 'hornet' });
    expect(raidScreen(view(), me)).toBeNull();
    const finds = Array.from({ length: 12 }, () => ({ id: 'bandage', qty: 1, to: 'lost' as const }));
    const over = raidScreen(view({ phase: 'lost', result: { finds, scrap: 7, soldiers: 0, dead: 0, secs: 9, own: true } }), me);
    expect(over).toEqual(jasmine.objectContaining({ phase: 'over', out: false, own: true, by: 'Rook', scrap: 7, xp: 0, more: 5 }));
    expect(raidScreen(view({ phase: 'home', result: { finds, scrap: 0, soldiers: 0, dead: 9, xp: 9, secs: 9, own: false } }), me)).toEqual(jasmine.objectContaining({ out: true, xp: 9 }));
  });

  it('says in Haven, once and for a while, where the finds are', () => {
    const over = (phase: 'home' | 'lost', to: ('stash' | 'bag' | 'sold' | 'lost')[], scrap = 0) => keepWord(view({ phase, result: { finds: to.map(t => ({ id: 'medkit', qty: 1, to: t })), scrap, soldiers: 0, dead: 0, secs: 9, own: false } }));
    expect(homeWord(0, said)).toBeNull();
    for (const [to, key] of [[['stash', 'sold'], 'stash'], [['bag'], 'bag'], [['bag', 'stash'], 'both']] as const) { over('home', [...to]); expect(homeWord(5, said)!.text).toContain(`finds.${key} `); }
    over('lost', ['lost'], 40);
    expect(homeWord(9000, said)!.text).withContext('the finds of the raid before are still there').toContain('finds.both');
    expect(homeWord(60_000, said)).toBeNull();
    expect(homeWord(60_001, said)).toBeNull();
    over('home', [], 40);
    expect(homeWord(70_000, said)!.text).toContain('finds.scrap {"n":"40"}');
    homeWord(700_000, said);
  });
});
