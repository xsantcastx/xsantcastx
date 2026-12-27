/**
 * gun-spec.ts — a gun as a few words of JSON (which one, what is on it, its finish), and how to read one that may be junk.
 * Apart from gun-build.ts, which makes the gun: your base only draws it and has no use for the rest of the war.
 */
import { fits, itemDef, type Mount, MOUNTS } from './items';
import { type WeaponId, WEAPONS } from './rules';
import { skinDef } from './skins';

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
