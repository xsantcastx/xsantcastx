import { CHALLENGE_PAY, CHALLENGES, challengesOn, dailyOf, dayOf, LONG_SHOT } from './challenges';
import { type LedgerEntry, record } from './ledger';
import { loadSoldier, saveSoldier } from './save';
import { addSoldier, createWorld, drainEvents, step, type World } from './world';

const DAY = 20000;
const front = (day = DAY) => {
  const w = createWorld(7, 1, day * 86400 + 100);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const me = addSoldier(w, 'me', 'Me', false);
  step(w, 0.01);
  return { w, me };
};
const row = (w: World, kind: LedgerEntry['kind'], more: Partial<LedgerEntry> = {}, actor = 'me') => record(w.ledger, { t: w.time, kind, actor, x: 0, y: 0, ...more });
/** A day on which this challenge is on, and its place among the three. */
const when = (id: string) => {
  for (let d = DAY; d < DAY + 60; d++) { const k = challengesOn(d).findIndex(c => c.id === id); if (k >= 0) return { d, k }; }
  throw new Error(id);
};

describe('Warfare: daily challenges', () => {
  it('gives everyone the same three a day, never the same goal two days running, and every goal gets its turn', () => {
    const seen = new Set<string>();
    for (let d = DAY; d < DAY + 60; d++) {
      const ids = challengesOn(d).map(c => c.id);
      expect(new Set(ids).size).toBe(3);
      for (const id of challengesOn(d + 1).map(c => c.id)) expect(ids).not.toContain(id);
      ids.forEach(id => seen.add(id));
    }
    expect(seen.size).toBe(CHALLENGES.flat().length);
  });

  it('counts each goal from the ledger rows that mean it, and nothing else', () => {
    const c = (id: string) => CHALLENGES.flat().find(q => q.id === id)!;
    const r = (kind: LedgerEntry['kind'], more: Partial<LedgerEntry> = {}) => ({ seq: 1, t: 0, kind, actor: 'me', x: 0, y: 0, ...more });
    expect(c('dead').counts(r('zombieKill'))).toBe(1);
    expect(c('dead').counts(r('kill'))).toBe(0);
    expect(c('bank').counts(r('bank', { n: 37 }))).toBe(37);
    expect(c('runner').counts(r('zombieKill', { zombieType: 'walker' }))).toBe(0);
    expect(c('runner').counts(r('zombieKill', { zombieType: 'runner' }))).toBe(1);
    expect(c('sidearm').counts(r('zombieKill', { weapon: 'ridgeback' }))).toBe(0);
    expect(c('sidearm').counts(r('kill', { weapon: 'warden' }))).toBe(1);
    expect(c('far').counts(r('zombieKill', { dist: LONG_SHOT - 1 }))).toBe(0);
    expect(c('far').counts(r('zombieKill', { dist: LONG_SHOT }))).toBe(1);
    expect(c('soldier').counts(r('kill', { asZombie: true }))).toBe(0);
    expect(c('supply').counts(r('supplyDrop', { name: 'kept' }))).toBe(0);
    expect(c('supply').counts(r('supplyDrop', { name: 'opened' }))).toBe(1);
  });

  it('pays once, the moment it is done, and says so', () => {
    const { d, k } = when('dead');
    const { w, me } = front(d);
    drainEvents(w);
    for (let i = 0; i < 14; i++) row(w, 'zombieKill');
    step(w, 0.01);
    expect(dailyOf(w, me).n[k]).toBe(14);
    expect(me.scrap ?? 0).toBe(0);
    for (let i = 0; i < 10; i++) row(w, 'zombieKill');
    step(w, 0.01);
    expect(me.scrap).toBe(CHALLENGE_PAY[k]);
    expect(dailyOf(w, me).n[k]).toBe(15);
    step(w, 0.01);
    expect(me.scrap).toBe(CHALLENGE_PAY[k]);
    expect(drainEvents(w).filter(e => e.type === 'challenge').length).toBe(1);
    expect(w.ledger.pending.filter(r => r.kind === 'challenge' && r.n === CHALLENGE_PAY[k]).length).toBe(1);
  });

  it('is for players only, and starts again at midnight UTC', () => {
    const { w, me } = front(when('dead').d);
    for (let i = 0; i < 20; i++) row(w, 'zombieKill', {}, 'bot-0');
    step(w, 0.01);
    expect(w.soldiers.get('bot-0')!.daily).toBeUndefined();
    expect(w.soldiers.get('bot-0')!.scrap ?? 0).toBe(0);
    row(w, 'zombieKill'); step(w, 0.01);
    const day = dailyOf(w, me).day;
    w.time += 86400; w.supply.turn = Math.floor(w.time / 600);
    expect(dailyOf(w, me)).toEqual({ day: day + 1, n: [0, 0, 0] });
  });

  it('is kept in the save, alive or dead, until the day ends; a broken one is ignored', () => {
    const { w, me } = front(when('dead').d);
    const k = challengesOn(dayOf(w.time)).findIndex(c => c.id === 'dead');
    for (let i = 0; i < 5; i++) row(w, 'zombieKill');
    step(w, 0.01);
    const alive = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    me.alive = false;
    const dead = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    for (const save of [alive, dead]) {
      const again = front(dayOf(w.time));
      expect(loadSoldier(again.w, again.me, save)).toBeTrue();
      expect(dailyOf(again.w, again.me).n[k]).toBe(5);
      const next = front(dayOf(w.time) + 1);
      loadSoldier(next.w, next.me, save);
      expect(dailyOf(next.w, next.me).n).toEqual([0, 0, 0]);
      const bad = front(dayOf(w.time));
      loadSoldier(bad.w, bad.me, { ...save, daily: { day: dayOf(w.time), n: ['x', -4, 1e9] } });
      const n = dailyOf(bad.w, bad.me).n;
      expect(n.slice(0, 2)).toEqual([0, 0]);
      expect(n[2]).toBe(challengesOn(dayOf(w.time))[2].need);
    }
  });
});
