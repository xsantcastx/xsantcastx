/**
 * stash3d.ts — your stash as it stands in Haven (sim/rules.ts HAVEN_STASH): two of the Forge's army boxes, the top one
 * open on what is in it.
 */
import { Group } from 'three';
import { HAVEN_STASH, MAP_PX, TILE } from '../sim/rules';
import { MODEL_SCALE, type WarModels } from './models';

export async function stashArt(models: WarModels): Promise<Group> {
  const g = new Group(), [low, top] = await Promise.all([models.prop('env/ammo_box'), models.prop('env/ammo_box_open')]);
  if (low) { low.scale.setScalar(MODEL_SCALE * 1.35); g.add(low); }
  if (top) { top.scale.setScalar(MODEL_SCALE * 1.2); top.position.set(0.04, 0.45 * MODEL_SCALE * 1.35, 0); top.rotation.y = 0.1; g.add(top); }
  g.position.set(MAP_PX / 2 / TILE + HAVEN_STASH.dx, 0, MAP_PX / 2 / TILE + HAVEN_STASH.dy);
  g.rotation.y = HAVEN_STASH.rot;
  return g;
}
