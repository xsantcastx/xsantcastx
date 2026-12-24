/** gun-view.ts — what the gun screen shows (gunsmith.component.ts), read from the world a few times a second. */
import { equipped, type ItemInst } from '../sim/inventory';
import { GUN_BARS, type GunBar, type GunNumbers, gunNumbers } from '../sim/gun-bars';
import { GUN_TIERS, gunRecord, type TierDef } from '../sim/guns';
import { powered } from '../sim/bag';
import { ammoFor, fits, GUN_CLASS, type GunClass, gunStats, itemDef, ITEMS, type Mount, mountsOf } from '../sim/items';
import type { WeaponId } from '../sim/rules';
import { skinDef } from '../sim/skins';
import type { Soldier, World } from '../sim/world';

/** One thing a part changes: a bar, or `rounds`, `view`, `light`, `laser` or `pulse` (i18n warfare.smith.bar.* and .does.*). */
export interface Does { what: string; up: boolean }
export interface GunOption { id: string; /** One in your bag, or null when you have none. */ uid: number | null; does: readonly Does[] }
export interface GunMount { mount: Mount; att: string | null; /** What the part on it does. */ does: readonly Does[]; options: readonly GunOption[] }
export interface GunView {
  uid: number;
  weapon: WeaponId;
  cls: GunClass;
  /** The name its owner gave it. */
  name: string | null;
  tier: number;
  tierId: TierDef['id'];
  tiers: number;
  mounts: readonly GunMount[];
  fitted: number;
  /** The gun as it is, and as it would be bare. */
  now: GunNumbers;
  bare: GunNumbers;
  ammo: number;
  reserve: number;
  ammoId: string;
  skin: { id: string; color?: string };
  /** Which hand holds it (0 main, 1 sidearm), or null for a spare. */
  hand: 0 | 1 | null;
  /** The guns you carry, to switch between. */
  guns: readonly { uid: number; weapon: WeaponId }[];
}

/** What a part does, in a few words: the good first, then what it costs. */
export function doesOf(id: string): Does[] {
  const fx = itemDef(id)?.attachment?.fx, out: Does[] = [];
  if (!fx) return out;
  const say = (what: string, mul: number | undefined, less: boolean) => { if (mul !== undefined && mul !== 1) out.push({ what, up: mul < 1 === less }); };
  for (const [what, on] of [['light', fx.light], ['laser', fx.laser], ['pulse', fx.heartbeat], ['rounds', fx.magPct]] as const) if (on) out.push({ what, up: true });
  say('quiet', fx.noiseMul, true);
  say('range', fx.rangeMul, false);
  say('view', fx.viewMul, false);
  say('accuracy', fx.spreadMul, true);
  say('handling', fx.handlingMul, true);
  say('reload', fx.reloadMul, true);
  return out.sort((a, b) => Number(b.up) - Number(a.up));
}

const SLOTS = ['gun1', 'gun2', 'sidearm'] as const;

const find = (s: Soldier, uid: number): ItemInst | null => { const it = s.inv.items.get(uid); return it?.serial && itemDef(it.id)?.gun ? it : null; };
const attached = (w: World, serial: string): string[] => gunRecord(w.armory, serial)?.attachments.map(a => a.id) ?? [];

/** The gun's numbers if `mount` held `id` instead of what it holds now (null: nothing). */
export function numbersWith(w: World, s: Soldier, uid: number, mount: Mount, id: string | null): GunNumbers | null {
  const it = find(s, uid);
  if (!it) return null;
  const rest = attached(w, it.serial!).filter(a => itemDef(a)?.attachment?.mount !== mount);
  return gunNumbers(s, itemDef(it.id)!.gun!.weapon, gunRecord(w.armory, it.serial!), id ? [...rest, id] : rest);
}

export function gunView(w: World, s: Soldier, uid: number): GunView | null {
  const it = find(s, uid), rec = it && gunRecord(w.armory, it.serial!);
  if (!it || !rec) return null;
  const weapon = itemDef(it.id)!.gun!.weapon, cls = GUN_CLASS[weapon], atts = attached(w, it.serial!);
  const bag = s.inv.bag.map(p => s.inv.items.get(p.uid)!);
  const mounts = mountsOf(weapon).map(mount => {
    const att = atts.find(a => itemDef(a)?.attachment?.mount === mount) ?? null;
    const options = [...ITEMS.values()].filter(d => d.attachment?.mount === mount && fits(d.id, weapon) && d.id !== att)
      .map(d => ({ id: d.id, uid: bag.find(i => i.id === d.id)?.uid ?? null, does: doesOf(d.id) })).sort((a, b) => Number(b.uid !== null) - Number(a.uid !== null));
    return { mount, att, does: att ? doesOf(att) : [], options };
  });
  const hand = s.guns.findIndex(g => g.serial === it.serial), ammoId = ammoFor(weapon);
  const skin = rec.skin ?? 'factory';
  return {
    uid, weapon, cls, name: rec.name, tier: rec.tier, tierId: GUN_TIERS[rec.tier].id, tiers: GUN_TIERS.length,
    mounts, fitted: atts.length,
    now: gunNumbers(s, weapon, rec, atts), bare: gunNumbers(s, weapon, rec, []),
    // As on the war HUD: what is loaded, and what the bag holds for it.
    ammo: hand >= 0 ? s.guns[hand].ammo : it.ammo ?? powered(s, gunStats(weapon, atts)).magazine,
    reserve: bag.reduce((n, i) => n + (i.id === ammoId ? i.qty : 0), 0), ammoId,
    skin: { id: skin, color: skin === 'factory' ? undefined : skinDef(skin)?.color },
    hand: hand === 0 || hand === 1 ? hand : null,
    guns: SLOTS.map(k => equipped(s.inv, k)).filter((g): g is ItemInst => !!g?.serial && !!itemDef(g.id)?.gun).map(g => ({ uid: g.uid, weapon: itemDef(g.id)!.gun!.weapon })),
  };
}

export { GUN_BARS, type GunBar };
