import { CHALLENGE_PAY, CHALLENGES, challengesOn, TRIP_CHALLENGES, TRIPS_FROM } from './challenges';
import { createBattle } from './battle';
import { type Kills, killsOf, type LedgerEntry, record, statsOf } from './ledger';
import { loadSoldier, saveSoldier, type SoldierSave } from './save';
import { BANNER_RANK, SEASON, SEASON_POINTS, SEASON_RANKS, seasonOf } from './season';
import { SIEGE, siegeStart } from './siege';
import { creditDeeds, DEEDS, deedsOf, payTrip, type TripDeeds } from './trip-deeds';
import { creditSave, NO_PAY } from './trip';
import { addSoldier, createWorld, drainEvents, quitRaid, step, type World } from './world';
import { applyBagOp } from './bag';

const NOON = 43_200, at = (day: number) => day * 86400 + NOON;
const kills = (k: Partial<Kills> = {}): Kills => ({ dead: 0, runners: 0, soldiers: 0, guns: {}, ...k });
/** The first day this goal is among the three, and where. */
const when = (id: string) => {
  for (let d = TRIPS_FROM; d < TRIPS_FROM + 40; d++) { const k = challengesOn(d).findIndex(c => c.id === id); if (k >= 0) return { d, k }; }
  throw new Error(id);
};
/** The first day none of the three is any of these. */
const without = (...ids: string[]) => { let d = TRIPS_FROM; while (challengesOn(d).some(c => ids.includes(c.id))) d++; return d; };
const fresh = () => creditSave(null, NO_PAY);
const TRIP_IDS = TRIP_CHALLENGES.map(([, c]) => c.id);

describe('Warfare: challenges that send you through a gate', () => {
  it('at most one of the three, every second day, each in its turn, and every other goal still comes round', () => {
    const seen = new Map<string, number>();
    for (let d = TRIPS_FROM; d < TRIPS_FROM + 96; d++) {
      const ids = challengesOn(d).map(c => c.id);
      expect(ids.filter(id => TRIP_IDS.includes(id)).length).toBe((d - TRIPS_FROM) % 2 ? 0 : 1);
      expect(new Set(ids).size).toBe(3);
      for (const id of challengesOn(d + 1).map(c => c.id)) expect(ids).not.toContain(id);
      expect(challengesOn(d).map(c => c.id)).toEqual(ids);
      ids.forEach(id => seen.set(id, (seen.get(id) ?? 0) + 1));
    }
    expect(seen.size).toBe(CHALLENGES.flat().length + TRIP_IDS.length);
  });

  it('a day somebody has begun before them keeps the three it had', () => {
    for (let d = TRIPS_FROM - 40; d < TRIPS_FROM; d++) {
      expect(challengesOn(d).map(c => c.id)).toEqual([d, d, d + Math.floor(d / 4)].map((n, i) => CHALLENGES[i][n % CHALLENGES[i].length].id));
    }
  });

  it('finishing all three still pays the same a day', () => {
    expect(CHALLENGE_PAY.reduce<number>((a, b) => a + b, 0)).toBe(150);
    for (const [k, c] of TRIP_CHALLENGES) {
      const { d, k: slot } = when(c.id);
      expect(slot).toBe(k);
      const all: TripDeeds = { kills: kills(), dawn: true, zones: 9, won: true };
      if (c.trip) expect(creditDeeds(fresh(), all, at(d)).scrap).toBe(CHALLENGE_PAY[k]);
    }
  });
});

describe('Warfare: what you did on a trip goes onto the save', () => {
  it('a dawn, zones and a win: the challenge once, its pay, and the season', () => {
    const { d, k } = when('dawn'), t = at(d), p = SEASON_POINTS;
    const one = creditDeeds(fresh(), { kills: kills(), dawn: true }, t), two = creditDeeds(one, { kills: kills(), dawn: true }, t);
    expect(one.scrap).toBe(CHALLENGE_PAY[k]);
    expect(one.daily!.n[k]).toBe(1);
    expect(one.season).toEqual({ n: seasonOf(t), pts: p.dawn + p.challenge, kills: 0, won: [] });
    expect([two.scrap, two.season!.pts]).toEqual([one.scrap, p.dawn * 2 + p.challenge]);
    const front = creditDeeds(fresh(), { kills: kills(), zones: 40, won: true }, at(without('zone', 'win')));
    expect(front.season!.pts).toBe(DEEDS.zones * p.zone + p.win);
    expect([front.scrap, front.daily]).toEqual([0, undefined]);
    expect(creditDeeds(fresh(), { kills: kills(), dawn: false, zones: 0, won: false }, t)).toEqual(fresh());
  });

  it('kills there count toward the ordinary challenges as well', () => {
    const { d, k } = when('dead');
    const half = creditDeeds(fresh(), { kills: kills({ dead: 7 }) }, at(d));
    expect([half.daily!.n[k], half.scrap, half.season]).toEqual([7, 0, undefined]);
    const done = creditDeeds(half, { kills: kills({ dead: 100 }) }, at(d));
    expect([done.daily!.n[k], done.scrap, done.season!.pts]).toEqual([15, CHALLENGE_PAY[k], SEASON_POINTS.challenge]);
  });

  it('five kills with the copy are one on that gun\'s skins, and what was bought stays', () => {
    const old = { ...fresh(), skins: { ridgeback: { kills: 10, bought: 2, patterned: 1, on: 'moss' } } };
    const out = creditDeeds(old, { kills: kills({ guns: { ridgeback: 34, warden: 4 } }) }, at(TRIPS_FROM));
    expect(out.skins).toEqual({ ridgeback: { kills: 16, bought: 2, patterned: 1, on: 'moss' } });
    expect(old.skins.ridgeback.kills).toBe(10);
    expect(creditDeeds(fresh(), { kills: kills({ guns: { warden: 5 } }) }, at(TRIPS_FROM)).skins).toEqual({ warden: { kills: 1, bought: 0, on: 'factory' } });
  });

  it('enough points bring the season\'s banner; an old season starts again and keeps its banners', () => {
    const t = at(TRIPS_FROM + 60), n = seasonOf(t), d: TripDeeds = { kills: kills(), won: true };
    expect(n).toBe(2);
    const near = { ...fresh(), season: { n, pts: SEASON_RANKS[BANNER_RANK].pts - 1, kills: 4, won: [1] } };
    expect(creditDeeds(near, d, t).season!.won).toEqual([1, 2]);
    const last = { ...fresh(), season: { n: 1, pts: 5000, kills: 9, won: [1] } };
    const now = creditDeeds(last, d, t).season!;
    expect([now.n, now.kills, now.won]).toEqual([2, 0, [1]]);
    expect(now.pts).toBeLessThan(100);
    const ahead = { ...fresh(), season: { n: 3, pts: 7, kills: 0, won: [] } };
    expect(creditDeeds(ahead, d, t).season).toEqual(ahead.season);
  });

  it('a day begun on the war\'s own clock, just past midnight, is not begun again', () => {
    const { d, k } = when('dead'), n = [0, 0, 0]; n[k] = 15;
    const out = creditDeeds({ ...fresh(), daily: { day: d, n } }, { kills: kills({ dead: 50 }) }, d * 86400 - 60);
    expect([out.scrap, out.daily]).toEqual([0, { day: d, n }]);
  });

  it('nothing else on the save moves, and the soldier loads with it', () => {
    const { d, k } = when('zone'), w = createWorld(7, 0, at(d)), me = addSoldier(w, 'me', 'Me', false);
    me.scrap = 100;
    const raw = JSON.parse(JSON.stringify(saveSoldier(w, me))) as SoldierSave;
    const out = payTrip(raw, { scrap: 20, xp: 20 }, { kills: kills({ guns: { ridgeback: 10 } }), zones: 1 }, at(d)) as SoldierSave;
    for (const key of Object.keys(raw) as (keyof SoldierSave)[]) if (!['scrap', 'skills', 'daily', 'season', 'skins'].includes(key)) expect(out[key]).withContext(key).toEqual(raw[key]);
    const again = createWorld(7, 0, at(d)), s = addSoldier(again, 'me', 'Me', false);
    expect(loadSoldier(again, s, JSON.parse(JSON.stringify(out)))).toBeTrue();
    expect([s.scrap, s.daily!.n[k], s.skins!.ridgeback!.kills, s.season!.pts]).toEqual([120 + CHALLENGE_PAY[k], 1, 2, SEASON_POINTS.zone + SEASON_POINTS.challenge]);
    // Back in the war they are on the season's board, without having to kill somebody first.
    step(again, 0.01);
    expect(again.fame.ranks.find(r => r.id === 'me')?.pts).toBe(s.season!.pts);
  });

  it('never invents progress: a save that cannot be read, no deeds, or no clock is the pay alone', () => {
    const d: TripDeeds = { kills: kills({ dead: 99, guns: { ridgeback: 99 } }), dawn: true, zones: 3, won: true }, pay = { scrap: 5, xp: 5 }, t = at(TRIPS_FROM);
    for (const raw of ['junk', 7, {}, [], { v: 99, scrap: 4 }]) expect(payTrip(raw, pay, d, t)).toEqual(creditSave(raw, pay));
    expect(payTrip(null, pay)).toEqual(creditSave(null, pay));
    expect(payTrip(null, pay, d, NaN)).toEqual(creditSave(null, pay));
    expect(payTrip(null, pay, d, t).season!.pts).toBeGreaterThan(0); // nobody yet: their first soldier
    const odd = creditDeeds(fresh(), { kills: kills({ dead: NaN, guns: { ridgeback: -50 } }), zones: Infinity }, t);
    expect(odd).toEqual(fresh());
  });
});

describe('Warfare: reading a round', () => {
  const kill = (w: World, more: Partial<LedgerEntry> = {}) => record(w.ledger, { t: w.time, kind: 'zombieKill', actor: 'me', weapon: 'ridgeback', zombieType: 'runner', x: 0, y: 0, ...more });

  it('a night: the dawn for whoever is still human, and only this night\'s kills', () => {
    const w = createWorld(7, 0, siegeStart(at(TRIPS_FROM)), 'siege');
    addSoldier(w, 'me', 'Me', false); addSoldier(w, 'pal', 'Pal', false);
    const night = () => {
      w.time = w.siege!.until; step(w, 0.01);
      const turned = [...w.soldiers.values()].find(s => s.risen)!.id;
      w.siege!.waveAt = Infinity;
      expect(deedsOf(w, 'me')).toBeUndefined();
      kill(w); kill(w, { weapon: undefined, name: 'frag', zombieType: 'walker' }); kill(w, { kind: 'kill', weapon: 'warden', zombieType: undefined });
      w.time = w.siege!.until; step(w, 0.01);
      expect(w.siege!.win).toBe('humans');
      const d = deedsOf(w, 'me')!;
      expect(d.kills).toEqual({ dead: 2, runners: 1, soldiers: 1, guns: { ridgeback: 1, warden: 1 } });
      for (const id of ['me', 'pal']) expect(deedsOf(w, id)!.dawn).withContext(id).toBe(id !== turned);
      expect(deedsOf(w, 'nobody')).toBeUndefined();
    };
    night();
    w.time += SIEGE.overS + 1; step(w, 0.01);
    expect(w.siege!.phase).toBe('ready');
    for (const s of [...w.soldiers.values()]) if (s.bot) w.soldiers.delete(s.id);
    night();
  });

  it('a battle: zones and the win from the board', () => {
    const w = createWorld(7, 0, at(TRIPS_FROM), 'battle');
    addSoldier(w, 'me', 'Me', false);
    w.battle = { ...createBattle(w.time, w), phase: 'over', win: 'humans', board: [['me', 'Me', 'humans', 9, 3, 1], ['x', 'X', 'hive', 2, 1, 0]], before: new Map([['me', [0, 0, killsOf(statsOf(w.ledger, 'me'))]]]) };
    kill(w);
    expect(deedsOf(w, 'me')).toEqual({ kills: kills({ dead: 1, runners: 1, guns: { ridgeback: 1 } }), zones: 3, won: true });
    expect(deedsOf(w, 'x')!.won).toBeFalse();
    w.battle.win = null;
    expect(deedsOf(w, 'me')!.won).toBeFalse();
  });
});

describe('Warfare: the Raid counts as you play it', () => {
  const inside = (d: number) => {
    const w = createWorld(7, 0, at(d), 'raid'), me = addSoldier(w, 'me', 'Me', false);
    w.zombies.length = 0; w.raid!.deadAt = Infinity;
    applyBagOp(w, me, { op: 'raid', do: 'go', own: false }); step(w, 0.01);
    expect(me.raid!.phase).toBe('in');
    drainEvents(w);
    return { w, me };
  };

  it('getting out is the challenge and season points, kept in the save', () => {
    const { d, k } = when('raid'), { w, me } = inside(d);
    [me.x, me.y] = me.raid!.exits[0]; me.raid!.outAt = w.time;
    for (let i = 0; i < 3 && me.raid!.phase === 'in'; i++) { [me.x, me.y] = me.raid!.exits[0]; step(w, 0.01); if (me.raid!.outAt) me.raid!.outAt = w.time; }
    expect(me.raid!.phase).toBe('home');
    step(w, 0.01);
    expect(me.scrap).toBe(CHALLENGE_PAY[k]);
    expect(drainEvents(w).filter(e => e.type === 'challenge').map(e => 'id' in e && e.id)).toEqual(['raid']);
    const save = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    expect([save.scrap, save.daily.n[k], save.season.pts]).toEqual([CHALLENGE_PAY[k], 1, SEASON_POINTS.raid + SEASON_POINTS.challenge]);
  });

  it('being lost there is not, but what you killed first still counts', () => {
    const { w, me } = inside(without('dead', 'horde', 'runner'));
    record(w.ledger, { t: w.time, kind: 'zombieKill', actor: 'me', x: 0, y: 0 });
    step(w, 0.01);
    quitRaid(w, me); step(w, 0.01);
    expect(me.raid!.phase).toBe('lost');
    expect(me.season!.pts).toBe(SEASON_POINTS.dead);
    expect(me.scrap ?? 0).toBe(0);
  });

  it('the same player again within ten minutes gives the season nothing', () => {
    const { w, me } = inside(without('soldier'));
    addSoldier(w, 'pal', 'Pal', false);
    for (let i = 0; i < 2; i++) record(w.ledger, { t: w.time, kind: 'kill', actor: 'me', target: 'pal', x: 0, y: 0 });
    step(w, 0.01);
    expect([me.season!.pts, me.season!.kills]).toEqual([SEASON_POINTS.soldier, 1]);
    expect(w.fame.rows).toEqual([]);
  });

  it('the season\'s board does not churn for somebody below a full one', () => {
    const w = createWorld(7, 0, at(TRIPS_FROM)), me = addSoldier(w, 'me', 'Me', false);
    w.fame.ranks = Array.from({ length: SEASON.rows }, (_, i) => ({ id: `p${i}`, name: 'P', pts: 1000 - i, kills: 0 }));
    me.season = { n: w.fame.season, pts: 5, kills: 0, won: [] };
    const rev = w.fame.rev;
    for (let i = 0; i < 3; i++) step(w, 1);
    expect(w.fame.rev).toBe(rev);
  });
});
