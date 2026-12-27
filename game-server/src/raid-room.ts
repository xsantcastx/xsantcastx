/**
 * RaidRoom — the Raid (sim/raid.ts) online: up to twelve players in one sealed district, bots making up the numbers.
 *
 * Everything else is the front's (front-room.ts). It is the saved soldier of the war who goes in, so what matters here is
 * when they are written down: never while their raid is under way, and the
 * moment it is over; a server that goes down lets everybody out with what they carry. Whoever leaves the page stands there for the usual grace; gone longer, or off to another room, it
 * counts as lost.
 */
import { matchMaker } from '@colyseus/core';
import { FRONT_SEED } from '../../src/app/warfare/sim/protocol';
import { RAID, raidOver, unsettled } from '../../src/app/warfare/sim/raid';
import { createWorld, quitRaid, type Soldier, type World } from '../../src/app/warfare/sim/world';
import { FrontRoom, live, type Player } from './front-room';
import { soldierId } from './soldier-store';

export class RaidRoom extends FrontRoom {
  override maxClients: number = RAID.seats;
  override readonly place = 'raid';

  protected override open(): World { return createWorld(FRONT_SEED, RAID.raiders, Date.now() / 1000, 'raid'); }

  protected override withheld(s: Soldier): boolean { return unsettled(s); }

  /** In the middle of a raid here, their player connected or not. */
  inside(id: string): boolean { const s = this.world.soldiers.get(id); return !this.closing && !!s && unsettled(s); }

  protected override remove(p: Player): void {
    const s = this.world.soldiers.get(p.id);
    if (s && !this.closing) quitRaid(this.world, s);
    super.remove(p);
  }

  override onBeforeShutdown(): void {
    raidOver(this.world);
    super.onBeforeShutdown();
  }

  override async onDispose(): Promise<void> {
    if (!this.closing) raidOver(this.world);
    await super.onDispose();
  }

  override stepOnce(): void {
    const was = [...this.players.values()].map(p => [p, this.world.soldiers.get(p.id)?.raid?.phase] as const);
    super.stepOnce();
    for (const [p, phase] of was) {
      const now = this.world.soldiers.get(p.id)?.raid?.phase;
      if (now === phase || this.players.get(p.id) !== p) continue;
      p.raid = ''; // told with the next snapshot
      if (phase === 'in') this.save(p);
    }
  }
}

/** Whoever comes back in the middle of a raid is sent to that same district, not to the first one with a place: there it would be lost. */
export function backToTheirRaid(): void {
  const { controller } = matchMaker, any = controller.invokeMethod;
  controller.invokeMethod = async function (method, name, options, auth) {
    const id = soldierId((options as { token?: unknown } | undefined)?.token), room = id ? live.get(id) : undefined;
    if (method === 'joinOrCreate' && id && room instanceof RaidRoom && name === room.roomName && room.inside(id)) {
      try { return await matchMaker.joinById(room.roomId, options, auth); } catch { /* full meanwhile: like anybody else */ }
    }
    return any.call(this, method, name, options, auth);
  };
}
