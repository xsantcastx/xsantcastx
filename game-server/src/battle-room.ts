/**
 * BattleRoom — the zone battle (sim/battle.ts) on the big map: eight a side, one battle after another.
 *
 * Everything else is the front's (front-room.ts), as in siege-room.ts: bots hold every place until a player takes it, and
 * nobody's saved soldier is read or written.
 */
import { BATTLE, battleSeat, battleStart } from '../../src/app/warfare/sim/battle';
import { FRONT_SEED } from '../../src/app/warfare/sim/protocol';
import { addSoldier, createWorld, type Soldier, type World } from '../../src/app/warfare/sim/world';
import { FrontRoom } from './front-room';

export class BattleRoom extends FrontRoom {
  override maxClients: number = BATTLE.team * 2;
  protected override readonly keeps = false;
  private round = 1;

  protected override open(): World { return createWorld(FRONT_SEED, BATTLE.team * 2, battleStart(Date.now() / 1000), 'battle'); }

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
