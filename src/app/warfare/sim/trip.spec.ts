/** What a Long Night and a battle at the Front pay: for what you did, up to a most, and next to nothing for being there. */
import type { BattleRow } from './battle';
import type { Side } from './battle-map';
import { CHALLENGE_PAY } from './challenges';
import { statsOf } from './ledger';
import { type SiegeRow, siegeStart } from './siege';
import { BASE_PAY } from './basepay';
import { battlePay, PAY, siegePay } from './trip';
import { addSoldier, createWorld, step } from './world';
import { NIGHT_S } from './zombies';

const night = (zombies: number, turned = 0, bites = 0, lived = 600): SiegeRow => ['me', 'Me', lived, zombies, turned, bites];
const front = (side: Side, kills: number, zones = 0, built = 0): BattleRow => ['me', 'Me', side, kills, zones, built];
const SIDES: readonly Side[] = ['humans', 'hive', 'robots'];

describe('Warfare: what a night and a battle pay', () => {
  it('more done never pays less, and winning never pays less than losing', () => {
    for (const win of ['humans', 'dead'] as const) for (const k of [0, 1, 2]) {
      let was = -1;
      for (let n = 0; n < 150; n++) {
        const did = [0, 0, 0]; did[k] = n;
        const row = night(did[0], did[1], did[2]), pay = siegePay(row, win, 'humans');
        expect(pay.scrap).toBeGreaterThanOrEqual(was);
        expect(siegePay(row, 'humans', 'humans').scrap).toBeGreaterThanOrEqual(siegePay(row, 'dead', 'humans').scrap);
        was = pay.scrap;
      }
    }
    for (const side of SIDES) for (const win of [...SIDES, null]) for (const k of [0, 1, 2]) {
      let was = -1;
      for (let n = 0; n < 150; n++) {
        const did = [0, 0, 0]; did[k] = n;
        const pay = battlePay(front(side, did[0], did[1], did[2]), win).scrap;
        expect(pay).toBeGreaterThanOrEqual(was);
        was = pay;
      }
    }
  });

  it('never more than the most, whatever was done', () => {
    expect(siegePay(night(9999, 50, 999), 'humans', 'humans').scrap).toBe(PAY.siege.most);
    for (const side of SIDES) expect(battlePay(front(side, 9999, 99, 99), side)).toEqual({ scrap: PAY.battle.most, xp: Math.round(PAY.battle.most * PAY.xp) });
  });

  it('doing nothing pays the least, also on the side that wins and however long you lived', () => {
    const idle = siegePay(night(0), 'humans', 'humans').scrap;
    expect(idle).toBe(PAY.siege.there);
    expect(idle).toBeLessThan(siegePay(night(3), 'dead', 'humans').scrap);
    expect(siegePay(night(0, 0, 0, 5), 'humans', 'humans').scrap).toBe(idle);
    for (const side of SIDES) {
      expect(battlePay(front(side, 0), side).scrap).toBe(PAY.battle.there);
      expect(battlePay(front(side, 0, 1), null).scrap).toBeGreaterThan(PAY.battle.there);
    }
    expect(PAY.siege.there * 10).toBeLessThan(PAY.siege.most / 2);
  });

  it('nothing without a result, and a row from an older server still pays', () => {
    expect(siegePay(night(40), undefined, 'humans').scrap).toBe(0);
    expect(siegePay(undefined, 'humans', 'humans').scrap).toBe(0);
    expect(battlePay(front('hive', 9), undefined).scrap).toBe(0);
    expect(battlePay(undefined, 'hive').scrap).toBe(0);
    expect(siegePay(['me', 'Me', 0, 0, 2], 'humans', 'dead').scrap).toBe(PAY.siege.there + 2 * PAY.siege.perTurned);
  });

  it('counts the bites of the dead, each night anew', () => {
    const w = createWorld(7, 5, siegeStart(1_782_300_000), 'siege'), me = addSoldier(w, 'me', 'You', false);
    const st = statsOf(w.ledger, me.id), tick = (at: number) => { w.time = at; step(w, 1 / 60); }, bites = () => w.siege!.board!.find(r => r[0] === 'me')![5];
    tick(w.siege!.until);
    st.risenBites = 4;
    tick(w.siege!.dusk + NIGHT_S);
    expect(bites()).toBe(4);
    tick(w.siege!.until);
    expect(w.siege!.round).toBe(2);
    tick(w.siege!.until);
    tick(w.siege!.dusk + NIGHT_S);
    expect(bites()).toBe(0);
  });

  it('a base pays more with a higher heart, and never as much as the day\'s challenges', () => {
    expect([...BASE_PAY]).toEqual([...BASE_PAY].sort((a, b) => a - b));
    expect(BASE_PAY.length).toBe(3);
    expect(BASE_PAY[2]).toBeLessThan(CHALLENGE_PAY.reduce<number>((a, b) => a + b, 0));
  });
});
