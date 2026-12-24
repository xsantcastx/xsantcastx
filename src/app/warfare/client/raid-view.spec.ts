import type { RaidView } from '../sim/raid';
import type { Soldier } from '../sim/world';
import { raidNotice, raidScreen, waysOut } from './raid-view';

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
    expect(over).toEqual(jasmine.objectContaining({ phase: 'over', out: false, own: true, by: 'Rook', scrap: 7, more: 5 }));
  });
});
