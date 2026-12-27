/**
 * TripRoom — what the Long Night (siege-room.ts) and the Front (battle-room.ts) share: one round after another, among
 * bots, with a copy of your gun; and when a round ends its pay goes onto the soldier you left in Haven (sim/trip.ts).
 *
 * The saved soldier never enters that world. Their save is read when they join, kept here as it was written, and written
 * again with each round's pay on it. That is safe because a soldier is in one place at a time (`live`): whoever else
 * wants them takes them out of this room first, and from then on nothing is written here.
 */
import { record } from '../../src/app/warfare/sim/ledger';
import { SAVE_VERSION } from '../../src/app/warfare/sim/save';
import type { TripPay } from '../../src/app/warfare/sim/trip';
import { deedsOf, payTrip } from '../../src/app/warfare/sim/trip-deeds';
import type { Soldier } from '../../src/app/warfare/sim/world';
import { frontConfig, FrontRoom, live, type Player } from './front-room';

export abstract class TripRoom extends FrontRoom {
  protected override readonly keeps = false;
  /** Each player's save, as read or as last written here. Missing: they have none yet. */
  private readonly saves = new Map<string, unknown>();
  private seen = 1;
  /** The last round that was paid for. */
  private paid = 0;

  protected abstract round(): { round: number; phase: string };
  /** What the round that just ended pays this player. */
  protected abstract payFor(id: string): TripPay;

  protected override restore(s: Soldier, raw: unknown): void { this.saves.set(s.id, raw); }

  protected override remove(p: Player): void {
    super.remove(p);
    this.saves.delete(p.id);
  }

  override stepOnce(): void {
    super.stepOnce();
    const { round, phase } = this.round();
    if (phase === 'over' && round !== this.paid) {
      this.paid = round;
      for (const p of this.players.values()) this.settle(p);
    }
    if (round === this.seen) return;
    this.seen = round;
    this.broadcastRoster(); // bots took the places of those who left
  }

  /** In one go, so nobody can take the soldier away in between. */
  private settle(p: Player): void {
    const s = this.world.soldiers.get(p.id), pay = this.payFor(p.id);
    if (!s || !p.keep || live.get(p.id) !== this || !(pay.scrap || pay.xp)) return;
    const raw = this.saves.get(p.id) ?? null;
    if (raw !== null && (raw as { v?: unknown }).v !== SAVE_VERSION) {
      console.error(`[front ${this.roomId}] the saved soldier ${p.id} could not be read: not paid, not touched`);
      return;
    }
    const save = payTrip(raw, pay, deedsOf(this.world, p.id), Date.now() / 1000), json = JSON.stringify(save);
    this.saves.set(p.id, save);
    // A deal of theirs may still be on its way to the disk with an older soldier: then this one goes in its place.
    if (!frontConfig.exchange.takes(p.id, s.name, json)) void frontConfig.soldiers.save(p.id, s.name, json);
    record(this.world.ledger, { t: this.world.time, kind: 'tripPay', actor: p.id, name: this.world.siege ? 'siege' : 'battle', n: pay.scrap, x: s.x, y: s.y });
  }
}
