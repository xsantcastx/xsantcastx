import { fameView, readFame } from './fame';
import { type LedgerEntry, record } from './ledger';
import { FallenSave, loadSoldier, saveSoldier, SoldierSave } from './save';
import { BANNER_RANK, bookOf, rankOf, readSeason, SEASON, SEASON_POINTS, SEASON_RANKS, seasonEnds, seasonOf } from './season';
import { hasBanner, BANNERS, setBanner } from './territory';
import { addSoldier, createWorld, drainEvents, step, type World } from './world';

const at = (iso: string) => Date.parse(`${iso}Z`) / 1000;
const S1 = at('2026-12-23T18:00:00');
const front = (t = S1) => { const w = createWorld(3, 2, t); return { w, me: addSoldier(w, 'me', 'Me', false) }; };
const row = (w: World, kind: LedgerEntry['kind'], actor = 'me', more: Partial<LedgerEntry> = {}) => record(w.ledger, { t: w.time, kind, actor, x: 0, y: 0, ...more });

describe('Warfare: seasons', () => {
  it('a new one opens every two months at midnight UTC, the first with December 2026', () => {
    expect(['2026-11-30T23:59:59', '2026-12-01T00:00:00', '2027-01-31T23:59:59', '2027-02-01T00:00:00', '2027-12-01T00:00:00'].map(d => seasonOf(at(d)))).toEqual([0, 1, 1, 2, 7]);
    expect(seasonEnds(1)).toBe(at('2027-02-01T00:00:00'));
    expect(seasonOf(1000)).toBe(0);
    // Twenty years of season openings, the second before and the second itself.
    for (let n = 1; n < 120; n++) expect([seasonOf(seasonEnds(n) - 1), seasonOf(seasonEnds(n))]).toEqual([n, n + 1]);
  });

  it('points come from what you did, each at its price, and never from a repeat or a lost point', () => {
    const { w, me } = front();
    row(w, 'zombieKill'); row(w, 'kill', 'me', { target: 'bot-1' }); row(w, 'territory', 'me', { name: 'taken:docks' }); row(w, 'territory', 'me', { name: 'left:docks' });
    row(w, 'arenaWin', 'me', { n: 25 }); row(w, 'arenaWin', 'me', { n: 0 }); row(w, 'kingSlain'); row(w, 'kill', 'me', { target: 'bot-1', asZombie: true });
    step(w, 0.01);
    const p = SEASON_POINTS;
    expect(bookOf(me, 1)).toEqual({ n: 1, pts: p.dead + p.soldier + p.point + p.duel + p.king, kills: 1, won: [] });
    addSoldier(w, 'pal', 'Pal', false);
    row(w, 'kill', 'me', { target: 'pal' }); row(w, 'kill', 'me', { target: 'pal' }); step(w, 0.01);
    expect(me.season!.kills).toBe(2);
  });

  it('bots are not on the board; players are, best first, whoever got there first ahead when level', () => {
    const { w } = front();
    addSoldier(w, 'pal', 'Pal', false);
    row(w, 'kill', 'bot-0', { target: 'bot-1' }); row(w, 'kill', 'pal', { target: 'bot-1' }); row(w, 'kill', 'me', { target: 'bot-1' }); step(w, 0.01);
    expect(fameView(w, 'me').season.top).toEqual([[1, 'pal', 'Pal', 10], [2, 'me', 'Me', 10]]);
    row(w, 'zombieKill'); step(w, 0.01);
    expect(fameView(w, 'me').season.place).toBe(1);
  });

  it('tells you your new rank once, and the third brings the season\'s banner', () => {
    const { w, me } = front();
    const atom = BANNERS.find(b => b.season === 1)!;
    me.season = { n: 1, pts: SEASON_RANKS[BANNER_RANK].pts - 1, kills: 0, won: [] };
    drainEvents(w);
    expect(setBanner(w, me, atom.id)).toBeFalse();
    row(w, 'zombieKill'); step(w, 0.01); row(w, 'zombieKill'); step(w, 0.01);
    expect(drainEvents(w).filter(e => e.type === 'season')).toEqual([{ type: 'season', who: 'me', rank: BANNER_RANK }]);
    expect(hasBanner(me, atom)).toBeTrue();
    expect(setBanner(w, me, atom.id)).toBeTrue();
  });

  it('when it ends the best are carved, the board and the points start again, and the banner stays', () => {
    const { w, me } = front(at('2027-01-31T23:59:58'));
    addSoldier(w, 'pal', 'Pal', false);
    me.season = { n: 1, pts: 5000, kills: 3, won: [1] };
    row(w, 'zombieKill'); row(w, 'kill', 'pal', { target: 'bot-1' }); step(w, 0.01);
    const kp = me.stance; // nothing else about the soldier changes
    for (let i = 0; i < 8; i++) step(w, 0.5);
    expect(w.fame.champions).toEqual([{ n: 1, top: [{ id: 'me', name: 'Me', pts: 5001 }], killer: { name: 'Me', kills: 3 } }]);
    expect([w.fame.season, w.fame.ranks, bookOf(me, 2).pts, me.stance]).toEqual([2, [], 0, kp]);
    row(w, 'zombieKill'); step(w, 0.01);
    expect(me.season).toEqual({ n: 2, pts: 1, kills: 0, won: [1] });
  });

  it('a season nobody took seriously has no champion', () => {
    const { w } = front(at('2027-01-31T23:59:58'));
    row(w, 'zombieKill'); step(w, 0.01);
    for (let i = 0; i < 8; i++) step(w, 0.5);
    expect(w.fame.champions).toEqual([]);
  });

  it('is kept between visits, and a Hall from before seasons or a broken one still reads', () => {
    const { w, me } = front();
    row(w, 'zombieKill'); step(w, 0.01);
    const back = createWorld(4, 0, S1), again = addSoldier(back, 'me', 'Me', false);
    expect(loadSoldier(back, again, JSON.parse(JSON.stringify(saveSoldier(w, me) as SoldierSave | FallenSave)))).toBeTrue();
    expect(again.season).toEqual({ n: 1, pts: 1, kills: 0, won: [] });
    expect(readFame(JSON.parse(JSON.stringify(w.fame)))!.ranks).toEqual(w.fame.ranks);
    const old = readFame({ day: Math.floor(S1 / 86400) })!;
    expect([old.season, old.ranks, old.champions]).toEqual([1, [], []]);
    expect(readFame({ day: 1, season: 1, ranks: [{ id: 'x', pts: 'NaN' }, 7], champions: [{ n: 1, top: 'no' }] })!.ranks).toEqual([]);
    expect(readSeason({ n: 1, pts: -5, kills: 'x', won: [1, 9, 1, 'a'] })).toEqual({ n: 1, pts: 0, kills: 0, won: [1] });
    expect([readSeason(null), readSeason({ n: 0 })]).toEqual([undefined, undefined]);
  });

  it('ranks only go up with points, and the board keeps no more rows than it says', () => {
    expect(SEASON_RANKS.map(r => rankOf(r.pts))).toEqual(SEASON_RANKS.map((_, i) => i));
    const { w } = front();
    w.fame.ranks = Array.from({ length: SEASON.rows }, (_, i) => ({ id: `p${i}`, name: 'P', pts: 1000 - i, kills: 0 }));
    row(w, 'zombieKill'); step(w, 0.01);
    expect(w.fame.ranks.length).toBe(SEASON.rows);
    expect(w.soldiers.get('me')!.season!.pts).toBe(1); // below the board, your own points still count
  });
});
