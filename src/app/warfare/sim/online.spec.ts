/** What the server says must build the same picture in the browser's world (sim/online.ts, sim/wanted.ts). */
import { applyBagState, bagState } from './bag';
import { postBounty } from './bounty';
import { gunRecord } from './guns';
import { applyBoard, applyGround, applyLook, applyRecord, applySupply, applyTracks, boardFor, boardKey, groundFor, lookOf, recordOf, supplyNow, tracksInSight } from './online';
import { TILE } from './rules';
import { wantedList } from './wanted';
import { addSoldier, createWorld } from './world';

const over = <T>(m: T): T => JSON.parse(JSON.stringify(m)) as T;
function pair() {
  const server = createWorld(5, 0), a = addSoldier(server, 'a', 'Ana', false), b = addSoldier(server, 'b', 'Ben', false);
  const browser = createWorld(5, 0), me = addSoldier(browser, 'a', 'Ana', false), other = addSoldier(browser, 'b', 'Ben', false);
  return { server, a, b, browser, me, other };
}

describe('Warfare online messages', () => {
  it('dresses another soldier the same', () => {
    const { server, b, browser, other } = pair();
    b.inv.items.set(900, { uid: 900, id: 'frag', qty: 2 });
    b.inv.equip.throwable = 900;
    gunRecord(server.armory, b.guns[0].serial)!.skin = 'some-skin';
    applyLook(browser, other, over(lookOf(server, b)));
    expect(lookOf(browser, other)).toEqual(lookOf(server, b));
  });

  it('fits another soldier\'s guns with their parts, but for one this browser does not know', () => {
    const { server, b, browser, other } = pair(), on = (ids: string[]) => ids.map(id => ({ id, dmgPct: 0 }));
    const parts = () => gunRecord(browser.armory, other.guns[0].serial)?.attachments.map(a => a.id);
    gunRecord(server.armory, b.guns[0].serial)!.attachments = on(['barrel_long', 'stock_light', 'from_tomorrow']);
    const look = over(lookOf(server, b));
    applyLook(browser, other, look);
    expect(parts()).toEqual(['barrel_long', 'stock_light']);
    expect(JSON.stringify(look)).not.toContain(b.guns[0].serial);
    gunRecord(server.armory, b.guns[0].serial)!.attachments = [];
    applyLook(browser, other, over(lookOf(server, b)));
    expect(parts()).toEqual([]);
  });

  it('carries your bag, your guns and their papers', () => {
    const { server, a, browser, me } = pair();
    a.scrap = 321;
    browser.armory.guns.clear();
    applyBagState(browser, me, over(bagState(server, a)));
    expect(me.scrap).toBe(321);
    expect(me.guns.map(g => g.serial)).toEqual(a.guns.map(g => g.serial));
    gunRecord(server.armory, a.guns[0].serial)!.kp = 700;
    applyRecord(browser, me, over(recordOf(server, a, new Map([['b', 'Ben']]))));
    expect(gunRecord(browser.armory, me.guns[0].serial)!.kp).toBe(700);
  });

  it('shows the loot near you and nobody else\'s far away', () => {
    const { server, a, browser } = pair(), items = [{ uid: 1, id: 'bandage', qty: 2 }];
    server.loot.piles.push({ id: 1, x: a.x + TILE, y: a.y, until: server.time + 90, items },
      { id: 2, x: a.x + TILE * 60, y: a.y, until: server.time + 90, items }, { id: 3, x: a.x + TILE * 60, y: a.y, until: server.time + 90, items, of: 'a' });
    applyGround(browser, over(groundFor(server, a)));
    expect(browser.loot.piles.map(p => p.id)).toEqual([1, 3]);
    expect(browser.loot.piles[0].items[0]).toEqual(jasmine.objectContaining({ id: 'bandage', qty: 2 }));
  });

  it('keeps the board of prices, and stays silent while nothing on it changes', () => {
    const { server, a, browser, me } = pair();
    a.scrap = 5000; a.inSafe = true;
    expect(postBounty(server, a, 'b', 500)).toBeTrue();
    const m = boardFor(server, a);
    applyBoard(browser, 'a', over(m));
    expect(wantedList(browser, me).map(p => p.id)).toEqual(wantedList(server, a).map(p => p.id));
    server.time += 0.5;
    expect(boardKey(boardFor(server, a))).toBe(boardKey(m));
  });

  it('tells each footprint in sight once, and never whose it is', () => {
    const { server, a, browser } = pair();
    server.map.tiles.fill(0);
    Object.assign(a, { x: 1600, y: 1600, aim: 0, inSafe: false });
    const at = (id: number, x: number) => ({ id, x, y: 1600, a: 0, at: server.time, left: id % 2 === 1 });
    server.weather.tracks = [at(1, 1700), at(2, 1400)]; // one ahead, one behind
    const told = new Set<number>(), m = tracksInSight(server, a, told);
    expect(m.map(t => t[0])).toEqual([1]);
    applyTracks(browser, over(m));
    applyTracks(browser, over(m)); // told again after a dropped line
    expect(browser.weather.tracks).toEqual([at(1, 1700)]);
    expect(tracksInSight(server, a, told)).toEqual([]);
    a.aim = Math.PI;
    expect(tracksInSight(server, a, told).map(t => t[0])).toEqual([2]);
  });

  it('shows the supply drop where it lands', () => {
    const { server, browser } = pair();
    server.supply.drop = { ...(server.supply.drop ?? {}), x: 100, y: 200, lands: 5, until: 50, solid: false } as never;
    applySupply(browser, 'a', over(supplyNow(server)));
    expect([browser.supply.drop!.x, browser.supply.drop!.y, browser.supply.drop!.lands]).toEqual([100, 200, 5]);
  });
});
