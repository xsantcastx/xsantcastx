import { applyBagOp, applyBagState, bagState } from './bag';
import { type LedgerEntry, record } from './ledger';
import { applyLook, lookOf } from './online';
import { callPet, givePet, petCount, PETS, readPets } from './pets';
import { sanitizeBagOp } from './protocol';
import { loadSoldier, saveSoldier } from './save';
import { addSoldier, createWorld, drainEvents, step, type World } from './world';

const front = (seed = 7, bots = 0) => {
  const w = createWorld(seed, bots, 1000);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const me = addSoldier(w, 'me', 'Me', false);
  step(w, 0.01);
  drainEvents(w);
  return { w, me };
};
const row = (w: World, kind: LedgerEntry['kind'], more: Partial<LedgerEntry> = {}, actor = 'me') => record(w.ledger, { t: w.time, kind, actor, x: 0, y: 0, ...more });
const ROWS: Record<string, [LedgerEntry['kind'], Partial<LedgerEntry>]> = { stray: ['zombieKill', {}], crow: ['kill', {}], drone: ['supplyDrop', { name: 'opened' }] };

describe('Warfare: pets', () => {
  it('gives the first of each by its last sure try, however bad the luck', () => {
    for (const p of PETS) {
      const { w, me } = front();
      w.rand = () => 0.9999;
      for (let i = 1; i < p.sure; i++) row(w, ...ROWS[p.id]);
      step(w, 0.01);
      expect(petCount(me, p.id)).withContext(p.id).toBe(0);
      expect(me.pets!.tries[p.id]).toBe(p.sure - 1);
      row(w, ...ROWS[p.id]);
      step(w, 0.01);
      expect(petCount(me, p.id)).toBe(1);
      expect(me.pets!.on).toBe(p.id); // the first one comes out by itself
      expect(drainEvents(w).filter(e => e.type === 'pet')).toEqual([{ type: 'pet', who: 'me', id: p.id, first: true }]);
    }
  });

  it('comes from its own deed only, never for a kill made as a zombie, and never for a bot', () => {
    const { w, me } = front(7, 2);
    w.rand = () => 0;
    row(w, 'kill', { asZombie: true });
    row(w, 'supplyDrop', { name: 'kept' });
    row(w, 'zombieKill', {}, 'bot-0');
    step(w, 0.01);
    expect(me.pets).toBeUndefined();
    expect(w.soldiers.get('bot-0')!.pets).toBeUndefined();
    row(w, 'zombieKill');
    step(w, 0.01);
    expect(me.pets!.own).toEqual({ stray: 1 });
  });

  it('has no sure try left once one was found, so selling it does not start the luck again', () => {
    const { w, me } = front();
    givePet(w, me, 'crow');
    me.pets = { ...me.pets!, own: {}, on: null };
    w.rand = () => 0.5;
    for (let i = 0; i < 100; i++) row(w, 'kill');
    step(w, 0.01);
    expect(petCount(me, 'crow')).toBe(0);
  });

  it('comes out and goes home when called, and only if it is yours', () => {
    const { w, me } = front();
    expect(applyBagOp(w, me, { op: 'pet', id: 'crow' })).toBeFalse();
    givePet(w, me, 'crow'); givePet(w, me, 'drone');
    expect(me.pets!.on).toBe('crow');
    expect(applyBagOp(w, me, { op: 'pet', id: 'drone' })).toBeTrue();
    expect(callPet(me, 'drone')).toBeFalse();
    expect(applyBagOp(w, me, { op: 'pet', id: null })).toBeTrue();
    expect(me.pets!.on).toBeNull();
    expect(sanitizeBagOp({ op: 'pet', id: 'drone' })).toEqual({ op: 'pet', id: 'drone' });
    expect(sanitizeBagOp({ op: 'pet', id: null })).toEqual({ op: 'pet', id: null });
    for (const id of ['dragon', undefined, 3, '__proto__']) expect(sanitizeBagOp({ op: 'pet', id })).toBeNull();
  });

  it('is saved, also with a fallen soldier, and a tampered save gives nothing', () => {
    for (const dead of [false, true]) {
      const { w, me } = front();
      givePet(w, me, 'drone'); givePet(w, me, 'drone');
      if (dead) me.alive = false;
      const b = front(8);
      expect(loadSoldier(b.w, b.me, JSON.parse(JSON.stringify(saveSoldier(w, me))))).toBeTrue();
      expect(b.me.pets).toEqual(me.pets);
    }
    expect(readPets({ own: { stray: -2, crow: 'x', dragon: 5 }, on: 'crow', tries: { stray: NaN }, met: 7 })).toEqual({ own: {}, on: null, tries: { stray: 0 }, met: [] });
    expect(readPets(null)).toBeUndefined();
  });

  it('is told to its owner in full, and to the others only as the one they see', () => {
    const { w, me } = front();
    givePet(w, me, 'stray'); givePet(w, me, 'crow');
    const far = front(9);
    applyBagState(far.w, far.me, JSON.parse(JSON.stringify(bagState(w, me))));
    expect(far.me.pets).toEqual(me.pets);
    const other = addSoldier(far.w, 'you', 'You', false);
    applyLook(far.w, other, JSON.parse(JSON.stringify(lookOf(w, me))));
    expect(other.pets!.on).toBe('stray');
    expect(other.pets!.own).toEqual({});
  });
});
