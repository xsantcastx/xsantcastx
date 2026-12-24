/**
 * machine-sound.ts — what the machines sound like (sim/machines.ts). sound.ts plays them and knows what is heard where;
 * this only says which sound, when. The whole group is fetched the first time a machine is near enough to be heard.
 */
import { isMachine, type MachineEvent, type MachineKind, MACHINES } from '../sim/machines';
import type { World, Zombie } from '../sim/world';
import type { SoundName } from './sound-bank';

type At = { x: number; y: number };
type Play = (name: SoundName, at: At, from: string, vol?: number, rate?: number) => void;

/** World px between two footfalls (client/machines3d.ts GAITS); a mender's wheels and a drone's rotors run on by time instead. */
const STRIDE: Readonly<Record<MachineKind, number>> = { android: 58, sentinel: 24, colossus: 38, drone: 0, mender: 0 };
/** The hum's recording fades out over the start of the next one. */
const HUM_S = 1.7;
/** Machines further than this are silent but for their guns. */
const NEAR = 700;

interface Ear { x: number; y: number; walked: number; next: number; seen: number }

export class MachineSound {
  private readonly ears = new Map<number, Ear & { kind: MachineKind }>();
  constructor(private readonly world: World, private readonly play: Play, private readonly fetch: () => void) {}

  event(e: MachineEvent): void {
    const from = `m${e.id}`;
    this.fetch();
    switch (e.what) {
      case 'boot': this.play('machine_boot', e, from, e.kind === 'colossus' ? 1.3 : 0.8, e.kind === 'colossus' ? 0.75 : e.kind === 'drone' ? 1.35 : 1); break;
      case 'shot':
        if (e.kind === 'sentinel') { this.play('sentinel_shot', e, from); if (e.x2 !== undefined) this.play('hit_wall', { x: e.x2, y: e.y2! }, from, 2, 0.7); }
        else if (e.kind === 'drone') this.play('drone_zap', e, from);
        else this.play('android_shot', e, from);
        break;
      case 'aim': this.play('sentinel_charge', e, from); break;
      // The cannons take a breath before the sweep: the same charge, deeper.
      case 'sweep': this.play('sentinel_charge', e, from, 1.3, 0.7); break;
      case 'stomp': this.play('servo_heavy', e, from, 1.4, 0.7); break;
      case 'beam': this.play('weld', e, from); break;
      case 'mark': this.play('drone_zap', e, `${from}m`, 0.7, 1.7); break;
      case 'down': this.play('machine_down', e, from, e.kind === 'colossus' ? 1.5 : 1, e.kind === 'colossus' ? 0.6 : e.kind === 'drone' ? 1.4 : 1); break;
    }
  }

  /** A blow that was shown has landed. */
  landed(kind: 'stomp' | 'sweep', at: At): void {
    if (kind === 'stomp') { this.play('machine_stomp', at, 'land'); this.play('blast', at, 'land', 0.5, 0.7); }
    else { this.play('sentinel_shot', at, 'land', 1.3, 0.75); this.play('blast', at, 'land', 0.8, 0.9); }
  }

  /** Did a machine stand here a moment ago? Plate rings; it does not bleed or groan. */
  near(at: At, reach = 44): boolean {
    for (const e of this.ears.values()) if (Math.hypot(e.x - at.x, e.y - at.y) < reach) return true;
    return false;
  }

  /** One machine, `d` px from you: its feet, its rotors. */
  walk(z: Zombie & { kind: MachineKind }, d: number): void {
    const now = this.world.time;
    let e = this.ears.get(z.id);
    if (!e) this.ears.set(z.id, e = { x: z.x, y: z.y, walked: 0, next: now + Math.random() * 0.4, seen: now, kind: z.kind });
    const moved = Math.hypot(z.x - e.x, z.y - e.y), stride = STRIDE[z.kind];
    e.x = z.x; e.y = z.y; e.seen = now;
    if (d > NEAR) return;
    this.fetch();
    if (moved < 30) e.walked += moved;
    const from = `m${z.id}s`;
    if (z.kind === 'drone') { if (now >= e.next) { e.next = now + HUM_S; this.play('drone_hum', z, from); } return; }
    if (z.kind === 'mender') { if (e.walked > MACHINES.mender.speed * 0.5) { e.walked = 0; this.play('servo_step', z, from, 0.35, 0.8); } return; }
    if (e.walked < stride) return;
    e.walked = 0;
    if (z.kind === 'colossus') this.play('servo_heavy', z, from); else this.play('servo_step', z, from, z.kind === 'sentinel' ? 0.9 : 0.6, z.kind === 'sentinel' ? 0.85 : 1.15);
  }

  /** Forget whoever has not been seen for a moment. */
  tidy(): void { for (const [id, e] of this.ears) if (this.world.time - e.seen > 1 || e.seen > this.world.time) this.ears.delete(id); }
}

export { isMachine };
