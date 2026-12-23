import { ARENA, arenaGone, ARENA_ODDS, arenaVoid, everybody, GLADIATORS, inArena, joins, mayBet, PAIRS, pays, poolOf, winChance } from './arena';
import { applyBagOp, handStats, reserveAmmo } from './bag';
import { nearestKind } from '../client/guide-targets';
import { nearestCrate } from './loot';
import { circleFree, rayToWall, Tile, tileAt } from './map';
import { accept, invite } from './party';
import { sanitizeBagOp } from './protocol';
import { inPit, MAP_PX, PIT, SOLDIER_RADIUS, TILE, WEAPONS } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { addSoldier, canSee, createWorld, drainEvents, idleInput, step, type Soldier, type World } from './world';

const DT = 1 / 30;
const run = (w: World, seconds: number, each?: () => void) => { for (let t = 0; t < seconds; t += DT) { step(w, DT); each?.(); } };
const until = (w: World, done: () => boolean, most = 200) => { for (let t = 0; t < most && !done(); t += DT) step(w, DT); expect(done()).withContext('it never came to that').toBe(true); };
const rows = (w: World, kind: string) => w.ledger.pending.filter(r => r.kind === kind);

/** An empty front with these soldiers standing at Lucky's side. */
function lucky(...names: string[]): { w: World; s: Soldier[] } {
  const w = createWorld(7, 0, 1000);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const s = names.map(n => addSoldier(w, n, n, false));
  for (const q of s) { q.scrap = 500; applyBagOp(w, q, { op: 'arena', do: 'watch' }); }
  step(w, DT);
  return { w, s };
}
const fight = (w: World, s: Soldier, size: 1 | 2 = 1) => applyBagOp(w, s, { op: 'arena', do: 'fight', size });
const bet = (w: World, s: Soldier, side: 0 | 1, pay: number) => applyBagOp(w, s, { op: 'arena', do: 'bet', side, pay });
/** Everyone on the other side falls over, round after round. */
const winFor = (w: World, side: 0 | 1) => until(w, () => {
  if (w.arena.phase === 'fight') for (const q of w.arena.sides[side ? 0 : 1]) { const b = everybody(w).find(o => o.id === q.id)!; if (w.time > w.arena.goAt && !w.arena.next) b.alive = false; }
  return w.arena.phase === 'result';
});

describe('Haven Arena', () => {
  it('has a closed pit that is the same from both corners', () => {
    const { w } = lucky();
    const t = (x: number, y: number) => tileAt(w.map, PIT.x + x, PIT.y + y);
    for (let i = 0; i < PIT.size; i++) for (const [x, y] of [[i, 0], [i, PIT.size - 1], [0, i], [PIT.size - 1, i]]) expect(t(x, y)).toBe(Tile.Wall);
    for (let y = 0; y < PIT.size; y++) for (let x = 0; x < PIT.size; x++) expect(t(x, y)).toBe(t(PIT.size - 1 - x, PIT.size - 1 - y));
  });

  // The first-steps arrow and the studio's newcomer once walked to these: new players stood at the pit's wall and were shot.
  it('has cover that is not a crate to search, for the first-steps arrow either', () => {
    const { w, s: [ana] } = lucky('Ana');
    let seen = 0;
    for (let y = PIT.y; y < PIT.y + PIT.size; y++) for (let x = PIT.x; x < PIT.x + PIT.size; x++) {
      if (tileAt(w.map, x, y) !== Tile.Crate) continue;
      seen++;
      expect(nearestCrate(w, (x + 0.5) * TILE, (y + 1.5) * TILE)).toBeNull();
      Object.assign(ana, { x: (x + 0.5) * TILE, y: (y + 1.5) * TILE });
      const to = nearestKind(w, ana, 'loot')!;
      expect(inPit(to.x, to.y)).toBeFalse();
    }
    expect(seen).toBe(3);
  });

  it('stands still until somebody is with Lucky, and again when they go', () => {
    const w = createWorld(7, 0, 1000), s = addSoldier(w, 'Ana', 'Ana', false);
    run(w, 1);
    expect(w.arena.phase).toBe('idle');
    applyBagOp(w, s, { op: 'arena', do: 'watch' });
    run(w, 0.1);
    expect(w.arena.phase).toBe('bets');
    applyBagOp(w, s, { op: 'arena', do: 'leave' });
    run(w, 0.1);
    expect(w.arena.phase).toBe('idle');
  });

  it('puts the house on and pays a winning bet out of the pool, less the cut', () => {
    const { w, s: [ana] } = lucky('Ana');
    expect(bet(w, ana, 0, 50)).toBe(true);
    expect(ana.scrap).toBe(450);
    expect(bet(w, ana, 1, 10)).withContext('one side only').toBe(false);
    expect(bet(w, ana, 0, 50)).toBe(true);
    expect(bet(w, ana, 0, 10)).withContext('over the cap').toBe(false);
    const mine = poolOf(w.arena, 0), all = mine + poolOf(w.arena, 1);
    winFor(w, 0);
    expect(ana.scrap).toBe(400 + Math.floor(100 * all * (1 - ARENA.keep) / mine));
    expect(rows(w, 'arenaPaid').length).toBe(1);
    expect(drainEvents(w).find(e => e.type === 'arena' && e.what === 'paid')).withContext('what it won, not the stake again').toEqual({ type: 'arena', what: 'paid', who: 'Ana', n: ana.scrap! - 500 });
  });

  it('keeps a lost bet', () => {
    const { w, s: [ana] } = lucky('Ana');
    bet(w, ana, 0, 100);
    winFor(w, 1);
    expect(ana.scrap).toBe(400);
  });

  it('lends guns, and gives everything back: kit, health, place, and no kill or death on the record', () => {
    const { w, s: [ana] } = lucky('Ana');
    const guns = ana.guns, inv = ana.inv, at = [ana.x, ana.y];
    ana.hp = 63;
    fight(w, ana);
    until(w, () => w.arena.phase === 'fight');
    expect(inPit(ana.x, ana.y)).toBe(true);
    expect(ana.guns[0].id).toBe(w.arena.gun);
    expect(handStats(w, ana).magazine).toBe(WEAPONS[w.arena.gun].magazine);
    expect(reserveAmmo(ana)).toBe(Infinity);
    expect(applyBagOp(w, ana, { op: 'buy', id: 'bandage' })).toBe(false);
    winFor(w, 1);
    until(w, () => w.arena.phase !== 'result');
    expect(ana.guns).toBe(guns);
    expect(ana.inv).toBe(inv);
    expect([ana.x, ana.y]).toEqual(at);
    expect(ana.alive).toBe(true);
    for (const k of ['kill', 'death', 'hit', 'shot']) expect(rows(w, k).length).toBe(0);
  });

  it('pays the first three wins of a day against the house, and meets you with a harder one each time', () => {
    const { w, s: [ana] } = lucky('Ana');
    const met: number[] = [];
    for (let n = 0; n < 4; n++) {
      until(w, () => w.arena.phase === 'bets');
      fight(w, ana);
      met.push(w.arena.sides[1][0].house!);
      winFor(w, 0);
      until(w, () => w.arena.phase !== 'result');
    }
    expect(met).toEqual([1, 2, 3, 4]);
    expect(ana.scrap).toBe(500 + 3 * ARENA.prize);
    expect(rows(w, 'arenaWin').map(r => r.n)).toEqual([25, 25, 25, 0]);
  });

  it('puts two friends against each other in a duel, side by side in twos, and pays neither the house prize', () => {
    const { w, s: [ana, ben] } = lucky('Ana', 'Ben');
    invite(w, 'Ana', 'Ben'); accept(w, 'Ben');
    fight(w, ana); fight(w, ben);
    expect(w.arena.sides.map(l => l.map(q => q.id))).toEqual([['Ana'], ['Ben']]);
    winFor(w, 0);
    expect(ana.scrap).toBe(500);
    until(w, () => w.arena.phase === 'bets');
    fight(w, ana, 2); fight(w, ben, 2);
    expect(w.arena.sides[0].map(q => q.id)).toEqual(['Ana', 'Ben']);
    until(w, () => w.arena.phase === 'fight');
    expect(everybody(w).length).toBe(4);
  });

  it('lets a fighter bet on themselves only and their party on them only, and hands back a pool with one side', () => {
    const { w, s: [ana, ben, cid] } = lucky('Ana', 'Ben', 'Cid');
    invite(w, 'Ana', 'Ben'); accept(w, 'Ben');
    bet(w, cid, 0, 50);
    fight(w, ana);
    expect(cid.scrap).withContext('another fight now').toBe(500);
    expect([mayBet(w, 'Ana', 0), mayBet(w, 'Ana', 1), mayBet(w, 'Ben', 0), mayBet(w, 'Ben', 1), mayBet(w, 'Cid', 1)]).toEqual([true, false, true, false, true]);
    expect(poolOf(w.arena, 0) + poolOf(w.arena, 1)).withContext('no crowd money on a soldier').toBe(0);
    bet(w, ben, 0, 100);
    until(w, () => w.arena.phase === 'fight');
    expect(ben.scrap).toBe(500);
    expect(drainEvents(w).filter(e => e.type === 'arena')).withContext('both are told why').toEqual([
      { type: 'arena', what: 'back', who: 'Cid', n: 50, side: 0, moved: true }, { type: 'arena', what: 'back', who: 'Ben', n: 100, side: 0, moved: false },
    ]);
  });

  it('names the friend a press of 2v2 puts you beside, and nobody once the place is gone', () => {
    const { w, s: [ana, ben, cid] } = lucky('Ana', 'Ben', 'Cid');
    invite(w, 'Ana', 'Ben'); accept(w, 'Ben');
    expect(joins(w, 'Ben')).toBeNull();
    fight(w, ana, 2);
    expect([joins(w, 'Ben'), joins(w, 'Cid'), joins(w, 'Ana')]).toEqual(['Ana', null, null]);
    fight(w, cid, 2);
    fight(w, ben, 2);
    expect(w.arena.sides[0].map(q => q.id)).toEqual(['Ana', 'Ben']);
    expect(joins(w, 'Ben')).toBeNull();
  });

  it('shares a pool between players without making or losing Scrap but for the cut', () => {
    const { w, s } = lucky('Ana', 'Ben', 'Cid');
    fight(w, s[0]);
    bet(w, s[0], 0, 50); bet(w, s[1], 1, 100); bet(w, s[2], 0, 25);
    winFor(w, 0);
    expect(s.map(q => q.scrap)).toEqual([450 + Math.floor(50 * 175 * 0.95 / 75) + ARENA.prize, 400, 475 + Math.floor(25 * 175 * 0.95 / 75)]);
  });

  it('writes down the real soldier in the middle of a fight, and the open bet but not the one at stake', () => {
    const { w, s: [ana] } = lucky('Ana');
    bet(w, ana, 0, 100);
    expect(saveSoldier(w, ana).scrap).toBe(500);
    until(w, () => w.arena.phase === 'fight');
    expect(inArena(w, 'Ana')).toBe(true);
    expect(saveSoldier(w, ana).scrap).toBe(400);
    until(w, () => w.arena.phase === 'bets');
    fight(w, ana);
    until(w, () => w.arena.phase === 'fight');
    ana.alive = false;
    const save = JSON.parse(JSON.stringify(saveSoldier(w, ana)));
    expect(save.dead).toBeUndefined();
    const w2 = createWorld(7, 0, 1000), back = addSoldier(w2, 'Ana', 'Ana', false);
    expect(loadSoldier(w2, back, save)).toBe(true);
    expect(back.guns.map(g => g.id)).toEqual(['ridgeback', 'warden']);
    expect(back.inv.bag.length).toBeGreaterThan(2);
  });

  it('gives the round to whoever stays when the other leaves, and every bet back when the front closes', () => {
    const { w, s: [ana, ben] } = lucky('Ana', 'Ben');
    fight(w, ana); fight(w, ben);
    until(w, () => w.arena.phase === 'fight');
    arenaGone(w, 'Ben');
    w.soldiers.delete('Ben');
    run(w, 0.2);
    expect(w.arena.phase).toBe('result');
    expect(w.arena.winner).toBe(0);
    until(w, () => w.arena.phase === 'bets');
    bet(w, ana, 0, 100);
    until(w, () => w.arena.phase === 'fight');
    arenaVoid(w);
    expect(ana.scrap).toBe(500);
    expect(w.arena.phase).toBe('idle');
  });

  it('is its own world: seen from Lucky and from inside only, no way in, and no corner in sight of another at the start', () => {
    const { w, s: [ana, ben] } = lucky('Ana', 'Ben');
    fight(w, ana);
    until(w, () => w.arena.phase === 'fight');
    const [foe] = w.arena.house;
    expect(canSee(w, ana, foe.x, foe.y)).toBe(true);
    expect(canSee(w, ben, foe.x, foe.y)).toBe(true);
    ben.x = (PIT.x - 0.6) * TILE; ben.y = foe.y; ben.inSafe = false;
    w.arena.watching.delete('Ben');
    expect(canSee(w, ben, (PIT.x + 1.5) * TILE, foe.y)).toBe(false);
    const d = Math.hypot(foe.x - ana.x, foe.y - ana.y);
    expect(rayToWall(w.map, ana.x, ana.y, (foe.x - ana.x) / d, (foe.y - ana.y) / d, d, 0.8, 0.9)).toBeLessThan(d);
    expect(circleFree(w.map, ana.x, ana.y, SOLDIER_RADIUS)).toBe(true);
  });

  it('really ends: the house fights itself to a winner, and beats a soldier who stands still', () => {
    const { w, s: [ana] } = lucky('Ana');
    until(w, () => w.arena.phase === 'result');
    expect(Math.max(...w.arena.wins)).toBe(ARENA.wins);
    until(w, () => w.arena.phase === 'bets');
    fight(w, ana);
    until(w, () => w.arena.phase === 'result');
    expect(w.arena.winner).toBe(1);
  });

  it('never pays back a whole Scrap on average, whatever you pick', () => {
    for (const gun of Object.keys(ARENA_ODDS) as (keyof typeof WEAPONS)[]) {
      expect(ARENA_ODDS[gun].length).toBe(PAIRS.length);
      for (const [a, b] of PAIRS) for (const stake of ARENA.chips) {
        const p = winChance(gun, a, b), red = Math.round(400 * p), pool = { crowd: [red, 400 - red], bets: [] } as unknown as World['arena'];
        expect(p * pays(pool, 0, 0, stake)).toBeLessThan(stake);
        expect((1 - p) * pays(pool, 1, 0, stake)).toBeLessThan(stake);
      }
    }
    expect(GLADIATORS.length).toBeGreaterThan(ARENA.prizes + 1);
  });

  it('takes only what the buttons send', () => {
    expect(sanitizeBagOp({ op: 'arena', do: 'bet', side: 1, pay: 25, junk: 1 })).toEqual({ op: 'arena', do: 'bet', side: 1, pay: 25 });
    for (const bad of [{ do: 'bet', side: 2, pay: 25 }, { do: 'bet', side: 0, pay: -25 }, { do: 'bet', side: 0, pay: 1e9 }, { do: 'fight', size: 9 }, { do: 'win' }, {}]) expect(sanitizeBagOp({ op: 'arena', ...bad })).toBeNull();
  });

  it('is off limits from outside Haven', () => {
    const { w, s: [ana] } = lucky('Ana');
    applyBagOp(w, ana, { op: 'arena', do: 'leave' });
    ana.x = MAP_PX / 2 + 600; ana.inSafe = false; ana.input = idleInput();
    expect(applyBagOp(w, ana, { op: 'arena', do: 'watch' })).toBe(false);
    expect(fight(w, ana)).toBe(false);
  });
});
