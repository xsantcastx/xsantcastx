/**
 * SiegeRoom — Zombies vs Humans (sim/siege.ts) on a front of its own: twelve places, one night after another.
 *
 * Everything else is the front's (front-room.ts): inputs, snapshots, sight, chat. Bots hold every place until a player
 * takes it, nobody's saved soldier is read or written, and whoever joins late takes a bot's place on its side.
 */
import { FRONT_SEED } from '../../src/app/warfare/sim/protocol';
import { SIEGE, siegeStart, takeSeat } from '../../src/app/warfare/sim/siege';
import { addSoldier, createWorld, type Soldier, type World } from '../../src/app/warfare/sim/world';
import { FrontRoom } from './front-room';

export class SiegeRoom extends FrontRoom {
  override maxClients: number = SIEGE.seats;
  override readonly place = 'siege';
  protected override readonly keeps = false;
  private round = 1;

  protected override open(): World { return createWorld(FRONT_SEED, SIEGE.seats, siegeStart(Date.now() / 1000), 'siege'); }

  protected override enter(id: string, name: string): Soldier {
    const s = takeSeat(this.world, () => addSoldier(this.world, id, name, false));
    if (!s) throw new Error('every place is taken');
    return s;
  }

  override stepOnce(): void {
    super.stepOnce();
    const { round } = this.world.siege!;
    if (round === this.round) return;
    this.round = round;
    this.broadcastRoster(); // bots took the places of those who left
  }
}
