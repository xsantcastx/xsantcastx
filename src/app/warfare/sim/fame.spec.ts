import { applyBagOp } from './bag';
import { createFame, FAME, fameView, prizePlaces, readFame } from './fame';
import { gunRecord } from './guns';
import { type LedgerEntry, record } from './ledger';
import { loadSoldier, saveSoldier } from './save';
import { daySkin, skinDef } from './skins';
import { addSoldier, createWorld, drainEvents, step, type World } from './world';

const DAY = 20000;
const front = (at = DAY * 86400 + 100) => {
  const w = createWorld(7, 3, at);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const me = addSoldier(w, 'me', 'Me', false);
  step(w, 0.01);
  return { w, me };
};
const row = (w: World, kind: LedgerEntry['kind'], actor: string, more: Partial<LedgerEntry> = {}) => record(w.ledger, { t: w.time, kind, actor, x: 0, y: 0, ...more });
const kills = (w: World, who: string, n: number, target = 'bot-1') => { for (let i = 0; i < n; i++) row(w, 'kill', who, { target }); step(w, 0.01); };

describe('Warfare: the daily board and the Hall of Fame', () => {
  it('counts soldiers killed today, the dead break a tie, and shows your place', () => {
    const { w } = front();
    kills(w, 'bot-0', 2);
    kills(w, 'me', 2);
    expect(fameView(w, 'me').top.map(r => r[1])).toEqual(['bot-0', 'me']);
    row(w, 'zombieKill', 'me'); step(w, 0.01);
    expect(fameView(w, 'me').top).toEqual([[1, 'me', 'Me', 2], [2, 'bot-0', w.soldiers.get('bot-0')!.name, 2]]);
    row(w, 'kill', 'me', { target: 'me' }); row(w, 'kill', 'me', { target: 'bot-1', asZombie: true }); step(w, 0.01);
    expect(fameView(w, 'me').top[0][3]).toBe(2);
  });

  it('the same player killed again within ten minutes counts once', () => {
    const { w } = front();
    addSoldier(w, 'pal', 'Pal', false);
    kills(w, 'me', 5, 'pal');
    expect(fameView(w, 'me').top[0][3]).toBe(1);
  });

  it('shows the people around you when you are below the ten', () => {
    const { w } = front();
    w.fame.rows = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, kills: 40 - i, dead: 0, at: 0 }));
    w.fame.rows[20].id = 'me';
    const v = fameView(w, 'me');
    expect([v.place, v.top.length, v.near.map(r => r[0])]).toEqual([21, 10, [20, 21, 22]]);
  });

  it('at midnight UTC it starts again, and the best are handed the day\'s skin once', () => {
    const { w, me } = front(DAY * 86400 + 86390);
    kills(w, 'bot-0', 1); kills(w, 'bot-2', 1);
    kills(w, 'me', FAME.least);
    drainEvents(w);
    for (let i = 0; i < 30; i++) step(w, 0.5);
    expect(w.fame.day).toBe(DAY + 1);
    expect(w.fame.rows).toEqual([]);
    expect(me.days).toEqual([DAY]);
    expect(drainEvents(w).filter(e => e.type === 'dayPrize').length).toBe(1);
    expect(fameView(w, 'me').last?.name).toBe('Me');
    expect(applyBagOp(w, me, { op: 'paint', hand: 0, id: daySkin(DAY) })).toBeTrue();
    expect(gunRecord(w.armory, me.guns[0].serial)!.skin).toBe(daySkin(DAY));
    expect(applyBagOp(w, me, { op: 'paint', hand: 0, id: daySkin(DAY - 1) })).toBeFalse();
    const back = front((DAY + 2) * 86400);
    loadSoldier(back.w, back.me, JSON.parse(JSON.stringify(saveSoldier(w, me))));
    expect([back.me.days, back.me.skins!.ridgeback!.on]).toEqual([[DAY], daySkin(DAY)]);
  });

  it('few kills or a near empty board win nothing much', () => {
    const r = (n: number, k: number) => Array.from({ length: n }, (_, i) => ({ id: `${i}`, name: '', kills: k, dead: 0, at: 0 }));
    expect([prizePlaces(r(3, 1)), prizePlaces(r(3, 9)), prizePlaces(r(8, 9)), prizePlaces(r(90, 9))]).toEqual([0, 1, 3, 10]);
  });

  it('each day\'s skin has a colour of its own', () => {
    const c = Array.from({ length: 30 }, (_, i) => skinDef(daySkin(DAY + i))!.color);
    expect(new Set(c).size).toBe(30);
    for (const x of c) expect(x).toMatch(/^#[0-9a-f]{6}$/);
    expect(skinDef('day-')).toBeUndefined();
  });

  it('the Hall keeps killers, famous guns, King slayers and the first Legend of each gun', () => {
    const { w, me } = front(), g = gunRecord(w.armory, me.guns[0].serial)!;
    g.tier = 2; g.kp = 1500; g.name = 'Widow';
    row(w, 'kill', 'me', { target: 'bot-1', serial: g.serial, weapon: g.weapon });
    row(w, 'kingSlain', 'me', { serial: g.serial, weapon: g.weapon });
    for (const who of ['me', 'bot-0']) row(w, 'gunTier', who, { tier: 5, serial: g.serial, weapon: g.weapon });
    step(w, 0.01);
    const v = fameView(w, 'me');
    expect(v.killers[0]).toEqual(jasmine.objectContaining({ id: 'me', kills: 1 }));
    expect(v.guns[0]).toEqual(jasmine.objectContaining({ name: 'Widow', kp: 1500, owners: ['Me'] }));
    expect(v.slayers[0]).toEqual(jasmine.objectContaining({ id: 'me', gun: 'Widow' }));
    expect(v.legends.map(l => l.id)).toEqual(['me']);
    const kept = readFame(JSON.parse(JSON.stringify(w.fame)))!;
    expect({ ...kept, rev: 0 }).toEqual({ ...w.fame, rev: 0 });
  });

  it('reads any junk without breaking', () => {
    for (const j of [null, 1, 'x', {}, { day: 'x' }]) expect(readFame(j)).toBeNull();
    const f = readFame({ day: 5, rows: [null, { id: 3 }, { id: 'a', kills: -1 }], prizes: 'x', guns: [{ weapon: 'constructor' }], killers: {}, legends: [{ weapon: 'x' }] })!;
    expect({ ...f, rev: 0 }).toEqual({ ...createFame(5 * 86400), rev: 0 });
  });
});
