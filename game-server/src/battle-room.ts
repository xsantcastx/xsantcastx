/**
 * BattleRoom — the Front (the zone battle, sim/battle.ts) on the big map: six on each of three sides, one battle after another.
 *
 * Everything else is the front's (front-room.ts), as in siege-room.ts: bots hold every place until a player takes it.
 * What a battle pays: trip-room.ts.
 */
import { battleSeat, battleStart, SEATS, sideIn } from '../../src/app/warfare/sim/battle';
import { FRONT_SEED } from '../../src/app/warfare/sim/protocol';
import { battlePay } from '../../src/app/warfare/sim/trip';
import { addSoldier, createWorld, type Soldier, type World } from '../../src/app/warfare/sim/world';
import { matesOf } from './party-book';
import { TripRoom } from './trip-room';

export class BattleRoom extends TripRoom {
  override maxClients: number = SEATS;
  override readonly place = 'battle';

  protected override open(): World { return createWorld(FRONT_SEED, SEATS, battleStart(Date.now() / 1000), 'battle'); }

  protected override enter(id: string, name: string): Soldier {
    const mate = matesOf(id).find(m => this.players.has(m));
    const s = battleSeat(this.world, () => addSoldier(this.world, id, name, false), mate ? { id, side: sideIn(this.world, mate) } : undefined);
    if (!s) throw new Error('every place is taken');
    return s;
  }

  protected round() { return this.world.battle!; }
  protected payFor(id: string) { const b = this.world.battle!; return battlePay(b.board?.find(r => r[0] === id), b.win); }
}
