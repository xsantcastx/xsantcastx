/** bring.ts — the gun you built in the war, kept in this browser so that the other modes start with a copy (sim/bring.ts). */
import { BUILD_KEY, buildOf, cleanBuild, type GunBuild } from '../sim/gun-build';
import { read, write } from './keep';
import { START_KIT, type Soldier, type World } from '../sim/world';

/** The last main gun of yours that was more than what everybody starts with; null when you never had one. */
export function savedBuild(): GunBuild | null {
  try { const raw = read(BUILD_KEY); return raw ? cleanBuild(JSON.parse(raw)) : null; } catch { return null; } // no storage, or rubbish in it
}

/** Write down the gun in your main hand. The bare one that death leaves you with never takes the place of a better one. */
export function keepBuild(w: World, s: Soldier): void {
  if (!s.alive || s.risen || s.pit) return;
  const b = buildOf(w, s, 0);
  if (b.weapon === START_KIT[0] && !b.skin && !Object.keys(b.atts).length) return;
  try { const now = JSON.stringify(b); if (read(BUILD_KEY) !== now) write(BUILD_KEY, now); } catch { /* a gun we cannot describe: the other places give the last one, or the standard one */ }
}
