import { COPY_B, COPY_M, COPY_U, levelOf, readCopy } from './copy';
import {
  army, claim, clear, createFrontier, freeLands, type Frontier, heartOf, load, make, ME, pick, place, raid, save, shareCopy, step, suggest, type Visitor, welcome,
} from './frontier';
import { BALANCE, BUILDINGS, HALF, type Job, kindFor, MUTATIONS, type Side, SIDES, TILE, UNITS } from './kit';

const run = (w: Frontier, s: number): void => { for (let t = 0; t < s; t += 1 / 30) { step(w, 1 / 30); if (w.draft) pick(w, w.draft[0]); } };
/** A base with these buildings and as many small fighters as fit. */
const base = (side: Side, jobs: Job[], fighters = true): Frontier => {
  const w = createFrontier(5);
  claim(w, side, 0);
  const me = w.bases.find(b => b.id === ME)!;
  me.salvage = 1e6;
  run(w, 3);
  for (const j of jobs) { const k = kindFor(side, j), at = suggest(w, ME, k)!; place(w, ME, k, at.x, at.y); }
  run(w, 7);
  if (fighters) { while (make(w, ME, BUILDINGS[kindFor(side, 'small')].makes!) === null) { /* until it is full */ } run(w, 40); }
  return w;
};
const visitor = (side: Side, jobs: Job[], id = 'p:ann'): Visitor => ({ id, copy: shareCopy(base(side, jobs))! });
const mine = (w: Frontier) => JSON.stringify(w.buildings.filter(b => b.owner === ME).map(b => [b.id, b.kind, b.x, b.y, b.level]));

describe('Frontier: a base as other players see it', () => {
  it('stands up on another plot exactly as it was built, for every side', () => {
    for (const side of SIDES) {
      const a = base(side, ['small', 'mine', 'gun', 'gun', 'helper', 'big']), l = a.lands[0], copy = shareCopy(a)!;
      expect(copy.b).toMatch(COPY_B);
      expect(copy.m).toMatch(COPY_M);
      expect(copy.u).toMatch(COPY_U);
      const b = base('human', []);
      expect(welcome(b, [{ id: 'p:ann', copy }])).toEqual(['p:ann']);
      const at = b.lands[b.bases.find(x => x.id === 'p:ann')!.land];
      const flat = (w: Frontier, id: string, o: { x: number; y: number }) => w.buildings.filter(x => x.owner === id).map(x => [x.kind, x.x - o.x, x.y - o.y, x.level].join()).sort();
      expect(flat(b, 'p:ann', at)).withContext(side).toEqual(flat(a, ME, l));
      expect(army(b, 'p:ann').used).withContext(side).toBe(army(a, ME).used);
    }
  });

  it('never moves a bot or touches your base, and takes only free plots', () => {
    const w = base('hive', ['small', 'gun']), before = mine(w), bots = w.bases.filter(b => b.id !== ME).map(b => [b.id, b.land].join());
    expect(freeLands(w).length).toBe(2);
    expect(welcome(w, ['a', 'b', 'c'].map(n => visitor('machine', ['small'], `p:${n}`)))).toEqual(['p:a', 'p:b']);
    expect(mine(w)).toBe(before);
    expect(w.bases.filter(b => b.id !== ME && !b.copy).map(b => [b.id, b.land].join())).toEqual(bots);
    clear(w, 'b1');
    clear(w, ME);
    expect(w.bases.length).toBe(7);
    clear(w, 'p:a');
    expect(w.units.some(u => u.owner === 'p:a') || w.buildings.some(b => b.owner === 'p:a')).toBeFalse();
    expect(freeLands(w).length).toBe(1);
  });

  it('can be raided for loot, does not grow, never raids by itself, and makes room for the next player', () => {
    const w = base('human', ['small', 'mine']);
    welcome(w, [visitor('hive', [], 'p:a'), visitor('hive', [], 'p:b')]);
    heartOf(w, 'p:a')!.hp = 1;
    expect(raid(w, 'p:a')).toBeNull();
    const level = w.bases.find(b => b.id === 'p:a')!.level;
    run(w, 60);
    expect(w.wins).toBe(1);
    expect(w.bases.find(b => b.id === 'p:a')).toEqual(jasmine.objectContaining({ beaten: true, level, salvage: 0 }));
    expect(welcome(w, [visitor('human', [], 'p:b'), visitor('human', [], 'p:c')])).toEqual(['p:c']);
    expect(w.bases.some(b => b.id === 'p:a')).toBeFalse();
    for (let i = 0; i < 40; i++) { w.nextRaidAt = 0; w.raids = w.raids.filter(r => r.by === ME); run(w, 0.1); for (const r of w.raids) expect(r.by).not.toMatch(/^p:/); }
  });

  it('survives a save, and an older save without players still opens', () => {
    const w = base('human', ['small']);
    expect(load(JSON.parse(JSON.stringify(save(w, 1))))).not.toBeNull();
    welcome(w, [visitor('machine', ['gun'])]);
    const back = load(JSON.parse(JSON.stringify(save(w, 1))))!.w;
    expect(back.bases.find(b => b.id === 'p:ann')?.copy).toEqual(w.bases.find(b => b.id === 'p:ann')!.copy);
    run(back, 5);
  });

  it('refuses what is not a base, and drops pieces that lie', () => {
    const ok = { side: 'human', b: 'H1', m: '000000000000', u: '000' };
    expect(readCopy(ok)).not.toBeNull();
    for (const bad of [null, 7, 'x', {}, { ...ok, side: 'cats' }, { ...ok, side: 'constructor' }, { ...ok, b: 'H9' }, { ...ok, b: 'H1Zaa1' }, { ...ok, b: `H1${'G001'.repeat(61)}` }, { ...ok, m: '900000000000' }, { ...ok, m: '0' }, { ...ok, u: 'zz!' }, { ...ok, b: ['H1'] }]) {
      expect(readCopy(bad)).withContext(JSON.stringify(bad)).toBeNull();
    }
    // On the heart, off the edge, twice on one spot: one gun is left.
    expect(readCopy({ ...ok, b: 'H1G771Mff1G001G001' })!.pieces.length).toBe(1);
    // An army of thousands is cut to what the heart allows.
    const p = readCopy({ ...ok, u: 'zzz' })!;
    expect(p.units.reduce((n, u) => n + u.n * UNITS[u.kind].room, 0)).toBeLessThanOrEqual(BALANCE.army);
    for (const x of readCopy({ ...ok, b: `H3${'G003M223B5a2'.repeat(9)}` })!.pieces) expect(Math.max(Math.abs(x.dx), Math.abs(x.dy)) + (BUILDINGS[x.kind].size * TILE) / 2).toBeLessThanOrEqual(HALF);
  });

  it('random copies never break the game', () => {
    let seed = 9;
    const r = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
    for (let i = 0; i < 12; i++) {
      const b = `H${1 + r(3)}` + Array.from({ length: r(60) }, () => 'GRSBM'[r(5)] + r(16).toString(16) + r(16).toString(16) + (1 + r(3))).join('');
      const w = base('human', ['small']);
      expect(welcome(w, [{ id: 'p:x', copy: { side: SIDES[r(3)], b, m: MUTATIONS.map(() => r(4)).join(''), u: [r(36), r(36), r(36)].map(n => n.toString(36)).join('') } }])).toEqual(['p:x']);
      raid(w, 'p:x');
      run(w, 20);
      expect(w.units.every(u => Number.isFinite(u.x + u.y + u.hp))).toBeTrue();
    }
  });

  it('is as hard as it is strong', () => {
    const level = (side: Side, jobs: Job[], fighters = true) => levelOf(readCopy(shareCopy(base(side, jobs, fighters)))!);
    for (const side of SIDES) {
      const few = level(side, ['small'], false), some = level(side, ['small', 'gun', 'gun']), many = level(side, ['small', 'gun', 'gun', 'gun', 'gun', 'gun', 'gun', 'helper', 'helper']);
      expect(few).withContext(side).toBe(1);
      expect(some).withContext(side).toBeLessThan(many);
      expect(many).withContext(side).toBeGreaterThanOrEqual(3);
    }
  });
});
