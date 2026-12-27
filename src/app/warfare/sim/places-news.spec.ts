import { away, claim, createFrontier, freeLands, ME, place, save, step as frontierStep, suggest } from '../frontier/sim/frontier';
import { WARFARE_NEWS_I18N } from '../warfare-news.i18n';
import { WARFARE_PLACES_I18N } from '../warfare-places.i18n';
import { BATTLE } from './battle';
import { TRIPS } from './places';
import { baseNews, cleanBest, cleanPlaces, gateNews, NOTICE, Notices, noticesOf, placeNow, type PlacesMsg, samePlaces, type Say } from './places-news';
import { FRONT_SEED } from './protocol';
import { SIEGE } from './siege';
import { createWorld } from './world';
import { DAY_CYCLE_S, NIGHT_S } from './zombies';

const none = cleanBest(null), noBase = () => ({ is: 'new' as const });
const keys = (s: Say[]) => s.map(p => p.key.replace('warfare.news.', ''));

describe('Warfare: news from beyond the gates', () => {
  it('a room is told as numbers, on the reader\'s own clock', () => {
    const w = createWorld(FRONT_SEED, SIEGE.seats, 5000, 'siege');
    expect(placeNow(w, 3, ['a', 'b', 'c'], 90000)).toEqual({ siege: [3, 0, 90000 + SIEGE.readyS, 1, 0] });
    const f = createWorld(FRONT_SEED, 0, 5000, 'battle');
    f.battle!.side.set('a', 'hive'); f.battle!.side.set('b', 'robots');
    expect(placeNow(f, 2, ['a', 'b'], 100)).toEqual({ battle: [2, 0, 100 + BATTLE.readyS, 1, 0, 1, 1] });
  });

  it('only a real change is worth a message', () => {
    const a: PlacesMsg = { siege: [2, 1, 500, 1, 3], raid: [1] };
    expect(samePlaces(a, { siege: [2, 1, 501, 1, 3], raid: [1] })).toBeTrue();
    expect(samePlaces(a, { siege: [2, 1, 520, 1, 3], raid: [1] })).toBeFalse();
    expect(samePlaces(a, { siege: [2, 1, 500, 1, 4], raid: [1] })).toBeFalse();
    expect(samePlaces(a, { siege: [2, 1, 500, 1, 3] })).toBeFalse();
    expect(samePlaces({}, {})).toBeTrue();
  });

  it('rubbish from the wire is left out', () => {
    const good: PlacesMsg = { raid: [2], siege: [1, 0, 10.5, 1, 0] };
    expect(cleanPlaces({ ...good, war: [3] })).toEqual(good);
    for (const bad of [null, 'x', [], { raid: 3 }, { raid: ['3'] }, { raid: [0] }, { siege: [1] }, { siege: [1, 7, 0, 0, 0] }, { battle: [1, 0, NaN, 1, 0, 0, 0] }]) expect(cleanPlaces(bad)).toEqual({});
  });

  it('a gate says who is there and what is on', () => {
    const say = (m: PlacesMsg, to: 'raid' | 'siege' | 'battle') => gateNews(to, m, 100, none, noBase);
    expect(say({ siege: [3, 0, 140, 2, 0] }, 'siege')).toEqual([{ key: 'warfare.news.players', n: 3 }, { key: 'warfare.news.siege.ready', s: 40, r: 2 }]);
    expect(keys(say({ siege: [1, 1, 400, 1, 0] }, 'siege'))).toEqual(['player', 'siege.on']);
    expect(keys(say({ siege: [1, 1, 400, 1, 2] }, 'siege'))).toEqual(['player', 'siege.wave']);
    expect(say({ siege: [2, 2, 110, 1, 5] }, 'siege')[1]).toEqual({ key: 'warfare.news.siege.next', s: 10 + SIEGE.readyS });
    expect(keys(say({ battle: [2, 1, 90, 1, 1, 1, 0] }, 'battle'))).toEqual(['players']); // extra time: no clock to show
    expect(keys(say({ raid: [2] }, 'raid'))).toEqual(['players']);
  });

  it('with nobody there it says what this device knows, and never speaks of players', () => {
    const best = cleanBest({ night: 312.7, won: 1, haul: 140 });
    expect(gateNews('siege', {}, 0, best, noBase)).toEqual([{ key: 'warfare.news.best.siege', s: 312 }]);
    expect(keys(gateNews('siege', {}, 0, cleanBest({ night: NIGHT_S }), noBase))).toEqual(['best.dawn']);
    expect(keys(gateNews('battle', {}, 0, best, noBase))).toEqual(['best.battle1']);
    expect(keys(gateNews('raid', {}, 0, best, noBase))).toEqual(['best.raid']);
    for (const to of TRIPS) for (const p of gateNews(to, {}, 0, none, noBase)) expect((WARFARE_NEWS_I18N[p.key] ?? WARFARE_PLACES_I18N[p.key]).en).not.toMatch(/player/i);
    expect(cleanBest({ night: 'x', won: -2, haul: Infinity })).toEqual(none);
  });

  it('every word it can ask for exists in both languages', () => {
    const day = DAY_CYCLE_S * 3, all = [
      ...TRIPS.flatMap(to => [{}, { night: 5, won: 1, haul: 1 }, { night: NIGHT_S, won: 2 }].flatMap(b => gateNews(to, {}, 0, cleanBest(b), noBase))),
      ...[0, 1, 2].flatMap(p => [0, 1].flatMap(wave => [...gateNews('siege', { siege: [1, p as 0, 9, 1, wave] }, 0, none, noBase), ...gateNews('battle', { battle: [2, p as 0, 9, 1, 1, 1, 0] }, 0, none, noBase)])),
      ...(['new', 'cards', 'due', 'quiet'] as const).flatMap(is => gateNews('base', {}, 0, none, () => ({ is }))),
      ...gateNews('base', {}, 0, none, () => ({ is: 'soon', s: 3 })), ...gateNews('base', {}, 0, none, () => ({ is: 'mined', n: 3 })),
      ...noticesOf({ siege: [2, 0, day + 40, 1, 0], battle: [2, 0, day, 1, 0, 1, 1] }, day - NIGHT_S - 30).map(q => q.say),
      ...noticesOf({ battle: [2, 0, 0, 1, 1, 0, 1] }, 0).map(q => q.say), ...noticesOf({ battle: [2, 0, 0, 1, 1, 1, 0] }, 0).map(q => q.say),
    ];
    for (const { key } of all) { const at = WARFARE_NEWS_I18N[key] ?? WARFARE_PLACES_I18N[key]; expect(at?.en && at.es).withContext(key).toBeTruthy(); }
    expect(new Set(all.map(p => p.key).filter(k => k in WARFARE_NEWS_I18N)).size).withContext('no word is left over').toBe(Object.keys(WARFARE_NEWS_I18N).length);
  });
});

describe('Warfare: news of your base', () => {
  const T0 = 1_700_000_000_000, later = (s: number) => T0 + s * 1000;
  const mine = (wins: number) => { const w = createFrontier(4); claim(w, 'hive', freeLands(w)[0].id); w.wins = wins; return w; };

  it('no save, an unreadable one, or no land yet: something to build', () => {
    for (const raw of [null, 7, {}, { w: {} }, save(createFrontier(4), T0)]) expect(baseNews(raw, T0)).toEqual({ is: 'new' });
  });

  it('raids: none before your first win, then the clock the base itself runs on', () => {
    expect(baseNews(save(mine(0), T0), later(10))).toEqual({ is: 'quiet' });
    const w = mine(1);
    w.nextRaidAt = w.time + 100;
    expect(baseNews(save(w, T0), later(40))).toEqual({ is: 'soon', s: 60 });
    expect(baseNews(save(w, T0), later(90))).toEqual({ is: 'due' });
    away(w, 90); frontierStep(w, 0.1);
    expect(w.warned).withContext('the base says so too').toBeTrue();
    expect(baseNews(save(mine(1), T0), later(3700))).toEqual({ is: 'due' });
    expect(away(mine(1), 3700)!.raid).not.toBeNull();
  });

  it('what the mines dug is what you find when you come in', () => {
    const w = mine(0), at = suggest(w, ME, 'maw')!;
    place(w, ME, 'maw', at.x, at.y);
    expect(baseNews(save(w, T0), later(7200))).toEqual({ is: 'mined', n: away(w, 7200)!.mined });
  });

  it('a card to pick comes first', () => {
    const w = mine(1);
    w.draft = ['giant'];
    expect(baseNews(save(w, T0), later(5))).toEqual({ is: 'cards' });
  });
});

describe('Warfare: the rare notice in Haven', () => {
  const crowd: PlacesMsg = { siege: [2, 0, 40, 1, 0] };

  it('is only about what you could still join', () => {
    const ids = (m: PlacesMsg, now = 0) => noticesOf(m, now).map(q => q.id);
    expect(ids(crowd)).toEqual(['siege1']);
    expect(ids(crowd, 39)).withContext('too late to walk there').toEqual([]);
    expect(ids({ siege: [1, 0, 40, 1, 0] })).withContext('one is no crowd').toEqual([]);
    expect(ids({ siege: [5, 1, 400, 1, 2] })).toEqual([]);
    expect(ids({ siege: [2, 2, 5, 1, 2] })).withContext('the night after this one').toEqual(['siege2']);
    expect(ids({ battle: [3, 1, 600, 4, 1, 1, 1] })).withContext('every side has somebody').toEqual([]);
    expect(noticesOf({ battle: [2, 1, 600, 4, 1, 0, 1] }, 0)[0].say.key).toBe('warfare.news.call.hive');
    expect(ids({ battle: [2, 1, 60, 4, 1, 0, 1] })).withContext('nearly over').toEqual([]);
    const dusk = DAY_CYCLE_S * 5 - NIGHT_S;
    expect(ids({}, dusk - 30)).toEqual(['dusk4']);
    expect(ids({}, dusk + 1)).toEqual([]);
    expect(ids({}, dusk - 300)).toEqual([]);
  });

  it('waits after you arrive, stays a moment, and then leaves you alone', () => {
    const n = new Notices(), always = (id: string) => () => [{ id, say: { key: id } }];
    expect(n.next(0, true, always('a'))).toBeNull();
    expect(n.next(NOTICE.first, true, always('a'))).toEqual({ key: 'a' });
    expect(n.next(NOTICE.first + NOTICE.up - 1, true, always('a'))).toEqual({ key: 'a' });
    expect(n.next(NOTICE.first + NOTICE.up, true, always('b'))).toBeNull();
    expect(n.next(NOTICE.gap, true, always('b'))).toBeNull();
    const again = NOTICE.first + NOTICE.gap;
    expect(n.next(again, true, always('a'))).withContext('never the same twice').toBeNull();
    expect(n.next(again, true, () => [...always('a')(), ...always('b')()])).withContext('the next best').toEqual({ key: 'b' });
    n.arrive();
    expect(n.next(again + 1, true, always('b'))).toBeNull();
  });

  it('gives way at once to a fight or another line, and to its moment passing', () => {
    const n = new Notices(), find = () => [{ id: 'a', say: { key: 'a' } }];
    n.next(0, true, find);
    expect(n.next(50, false, find)).toBeNull();
    expect(n.next(51, true, find)).not.toBeNull();
    expect(n.next(52, false, find)).toBeNull();
    expect(n.next(53, true, find)).toBeNull();
    const m = new Notices();
    m.next(0, true, find);
    expect(m.next(50, true, find)).not.toBeNull();
    expect(m.next(51, true, () => [])).toBeNull();
  });
});
