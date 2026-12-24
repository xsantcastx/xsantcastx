/**
 * gun-build.ts — a gun put together before the round (Zombies vs Humans): which gun, what is on it and its finish.
 *
 * A build is plain JSON the client keeps (BUILD_KEY) and may send, so `cleanBuild` reads it as junk until proven.
 * `applyBuild` makes a gun out of nothing, so only the mode calls it, when it starts a round. Never wire it to a BagOp
 * or a message (sim/protocol.ts): in the war every gun is found, bought or taken.
 *
 * Whether the player has earned the gun, a part or the finish is not known here: a mode that sells them asks first.
 * Pure TypeScript, no DOM: the server runs it too.
 */
import { handsToBag, powered } from './bag';
import { dropGun, fitAttachment, gunRecord, issueGun } from './guns';
import { release } from './inventory';
import { fits, gunStats, itemDef, type Mount, MOUNTS } from './items';
import { type WeaponId, WEAPONS } from './rules';
import { skinDef, wearSkins } from './skins';
import type { Soldier, World } from './world';

/** No skin means the factory finish, as on a gun's record. */
export interface GunBuild { weapon: WeaponId; atts: Partial<Record<Mount, string>>; skin?: string }

/** Where the browser keeps the chosen build (localStorage). */
export const BUILD_KEY = 'xw.build';

/** A field the object holds itself: nothing off a prototype, and no getter is run. */
const own = (o: unknown, key: string): unknown => (o && typeof o === 'object' ? Object.getOwnPropertyDescriptor(o, key)?.value : undefined);

/** A build from anywhere (untrusted): always a gun that can be made. What is unknown or does not fit is left off. */
export function cleanBuild(raw: unknown): GunBuild {
  const id = own(raw, 'weapon'), atts = own(raw, 'atts'), skin = own(raw, 'skin');
  const weapon = typeof id === 'string' && Object.hasOwn(WEAPONS, id) ? id as WeaponId : 'ridgeback';
  const out: GunBuild = { weapon, atts: {} };
  for (const m of MOUNTS) {
    const a = own(atts, m);
    if (typeof a === 'string' && itemDef(a)?.attachment?.mount === m && fits(a, weapon)) out.atts[m] = a;
  }
  const paint = typeof skin === 'string' ? skinDef(skin)?.id : undefined;
  if (paint && paint !== 'factory') out.skin = paint;
  return out;
}

/** The build of the gun in a hand (0 main, 1 sidearm). */
export function buildOf(w: World, s: Soldier, hand: 0 | 1): GunBuild {
  const { id, serial } = s.guns[hand], g = gunRecord(w.armory, serial);
  const atts = Object.fromEntries((g?.attachments ?? []).map(a => [itemDef(a.id)?.attachment?.mount, a.id]));
  return cleanBuild({ weapon: id, atts, skin: g?.skin });
}

/**
 * Hand a soldier this build as a new gun, loaded, with a serial and a record of its own. False, with nothing changed,
 * for a dead or risen soldier, one in the Arena, or the wrong hand: a pistol goes in 1 and any other gun in 0
 * (`WEAPONS[weapon].slot`), because the bag's gun and sidearm places take nothing else.
 *
 * The gun it replaces is gone, with what was on it: not in the bag and not on the ground, or every round would print a
 * gun. Its record stays in the armory as dropped, held by nobody, so its history still reads right.
 */
export function applyBuild(w: World, s: Soldier, hand: 0 | 1, build: GunBuild): boolean {
  const { weapon, atts, skin } = cleanBuild(build);
  if (!s.alive || s.risen || s.pit || WEAPONS[weapon].slot !== hand) return false;
  const old = s.guns[hand].serial;
  // Out of the bag before it is dropped: handsToBag lays a gun nobody holds at your feet.
  for (const i of [...s.inv.items.values()]) if (i.serial === old) release(s.inv, i.uid);
  dropGun(w.armory, w.ledger, w.time, old, s);
  const g = issueGun(w.armory, w.ledger, w.time, weapon, s), ids = Object.values(atts);
  for (const id of ids) fitAttachment(w.armory, w.ledger, w.time, g.serial, { id, dmgPct: itemDef(id)?.attachment?.fx.dmgPct ?? 0 }, s);
  if (skin) g.skin = skin;
  s.guns[hand] = { id: weapon, ammo: powered(s, gunStats(weapon, ids)).magazine, serial: g.serial };
  if (s.active === hand) s.reloadUntil = 0; // a reload under way was the old gun's
  wearSkins(w, s);
  handsToBag(w, s);
  s.invRev = (s.invRev ?? 0) + 1;
  return true;
}
