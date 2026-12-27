/**
 * BattleRoom — the Front (the zone battle, sim/battle.ts) on the big map: six on each of three sides, one battle after another.
 *
 * Everything else is the front's (front-room.ts), as in siege-room.ts: bots hold every place until a player takes it, and
 * nobody's saved soldier is read or written.
 */
import { battleSeat, battleStart, SEATS } from '../../src/app/warfare/sim/battle';
import { FRONT_SEED } from '../../src/app/warfare/sim/protocol';
import { addSoldier, createWorld, type Soldier, type World } from '../../src/app/warfare/sim/world';
import { FrontRoom } from './front-room';

export class BattleRoom extends FrontRoom {
  override maxClients: number = SEATS;
  protected override readonly keeps = false;
  private round = 1;

  protected override open(): World { return createWorld(FRONT_SEED, SEATS, battleStart(Date.now() / 1000), 'battle'); }

  protected override enter(id: string, name: string): Soldier {
    const s = battleSeat(this.world, () => addSoldier(this.world, id, name, false));
    if (!s) throw new Error('every place is taken');
    return s;
  }

  override stepOnce(): void {
    super.stepOnce();
    const { round } = this.world.battle!;
    if (round === this.round) return;
    this.round = round;
    this.broadcastRoster(); // bots took the places of those who left
  }
}
