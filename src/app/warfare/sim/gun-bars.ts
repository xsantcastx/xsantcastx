/**
 * gun-bars.ts — the seven bars of the gun screen (owner's reference: Modern Warfare's gunsmith, 2026-12-24).
 *
 * Every bar is a number the fight really uses, with the attachments, the gun's tier and your powers in it. Modern
 * Warfare's Recoil control and Mobility are not here because no gun in Warfare kicks its aim or slows its owner; in their
 * places stand the two things our attachments do change: how fast it reloads, and how far the dead hear it.
 *
 * Bars are drawn on a logarithmic scale: "15% tighter" is the same length on every gun, and a Hornet's 13 damage and a
 * Stag's 95 both read. Longer is always better. Pure TypeScript, no DOM.
 */
import { ANVIL, forgedOf, tempered } from './anvil';
import { powered } from './bag';
import { damageBonusPct, type GunRecord } from './guns';
import { gunStats, itemDef } from './items';
import { has, POWER } from './ranks';
import { SWAP_S, type WeaponId, WEAPONS } from './rules';
import type { Soldier } from './world';
import { GUN_NOISE } from './zombies';

export const GUN_BARS = ['damage', 'rate', 'range', 'accuracy', 'reload', 'quiet', 'handling'] as const;
export type GunBar = (typeof GUN_BARS)[number];
export type GunNumbers = Readonly<Record<GunBar, number>>;

/**
 * [empty, full] for each bar, a little past the worst and the best any gun reaches with everything on it. Where less is
 * better the empty end is the larger number.
 */
const SCALE: Readonly<Record<GunBar, readonly [empty: number, full: number]>> = {
  damage: [6, 170], // a shot, every pellet: Hornet 13 … Stag 95, +60% at most
  rate: [0.4, 18], // shots a second: Stag 0.67 … Hornet 14.3, faster with the Trigger power
  range: [150, 1600], // px: Mule 12 300 … Longreach 1,100 with an 8x
  accuracy: [0.2, 0.0015], // radians either side: Mule 12 0.11 … Longreach 0.004 on a bipod
  reload: [8, 0.6], // seconds: Gravedigger 4.5 with a drum … Warden 1.1 with quick hands
  quiet: [1100, 100], // px the dead hear it: Longreach 780 with a brake … a silenced Warden 140
  handling: [0.5, 0.12], // seconds to bring it up: 0.25, 0.39 with bipod and 8x, 0.18 with holo and angled grip
};

/** What this gun does in this soldier's hands with these attachments on it. */
export function gunNumbers(s: Soldier, weapon: WeaponId, rec: GunRecord | undefined, attachments: readonly string[]): GunNumbers {
  const d = WEAPONS[weapon], st = tempered(rec, powered(s, gunStats(weapon, attachments)));
  const pct = rec ? damageBonusPct({ ...rec, attachments: attachments.map(id => ({ id, dmgPct: itemDef(id)?.attachment?.fx.dmgPct ?? 0 })) }) : 0;
  return {
    damage: Math.round(d.damage * (1 + pct / 100) * ANVIL.dmg[forgedOf(rec)]) * (d.pellets ?? 1),
    rate: 1 / (d.interval * (has(s, 'trigger') ? POWER.trigger : 1)),
    range: st.range,
    accuracy: st.spread,
    reload: st.reloadS,
    quiet: GUN_NOISE[weapon] * st.noiseMul,
    handling: SWAP_S * st.swapMul,
  };
}

/** How full a bar is, 0 to 1. */
export function barFill(bar: GunBar, n: number): number {
  const [empty, full] = SCALE[bar];
  return Math.max(0, Math.min(1, Math.log(n / empty) / Math.log(full / empty)));
}
