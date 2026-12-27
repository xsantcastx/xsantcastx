/**
 * SiegeRoom — the Long Night (Zombies vs Humans, sim/siege.ts) on a front of its own: twelve places, one night after another.
 *
 * Everything else is the front's (front-room.ts): inputs, snapshots, sight, chat. Bots hold every place until a player
 * takes it, and whoever joins late takes a bot's place on its side. What a night pays: trip-room.ts.
 */
import { FRONT_SEED } from '../../src/app/warfare/sim/protocol';
import { isHuman, SIEGE, siegeStart, takeSeat } from '../../src/app/warfare/sim/siege';
import { siegePay } from '../../src/app/warfare/sim/trip';
import { addSoldier, createWorld, type Soldier, type World } from '../../src/app/warfare/sim/world';
import { TripRoom } from './trip-room';

export class SiegeRoom extends TripRoom {
  override maxClients: number = SIEGE.seats;
  override readonly place = 'siege';

  protected override open(): World { return createWorld(FRONT_SEED, SIEGE.seats, siegeStart(Date.now() / 1000), 'siege'); }

  protected override enter(id: string, name: string): Soldier {
    const s = takeSeat(this.world, () => addSoldier(this.world, id, name, false));
    if (!s) throw new Error('every place is taken');
    return s;
  }

  protected round() { return this.world.siege!; }
  protected payFor(id: string) {
    const g = this.world.siege!, s = this.world.soldiers.get(id);
    return siegePay(g.board?.find(r => r[0] === id), g.win, s && isHuman(s) ? 'humans' : 'dead');
  }
}
