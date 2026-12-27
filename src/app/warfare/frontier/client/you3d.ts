/**
 * you3d.ts — you, at your base: the soldier who came through the gate (sim/who.ts), dressed by the war's own wardrobe
 * (client/models.ts), with their gun, their skin on it and their pet. The side you took shows on that same soldier, so
 * you always know which one is you:
 *  - people: just as you are, gun up;
 *  - the hive: bare hands and face in your own zombie's colours, its burning eyes and its horns, moving like the dead;
 *    you fight with your claws there, so the gun hangs on your back;
 *  - the machines: gun up, skin gone grey, blue lamps for eyes.
 */
import { Group, Matrix4, type Object3D, Vector3 } from 'three';
import { setEdgeLight } from '../../client/fx/figure-light';
import { gunSkinTime } from '../../client/fx/gun-skins';
import { animateFallen, animateSoldierModel, fallModel, kick, modelRig, RAGS, WarModels } from '../../client/models';
import { type Owner, PetArt } from '../../client/pets3d';
import { savedLook } from '../../client/zombie-closet';
import { itemDef } from '../../sim/items';
import { noPets } from '../../sim/pets';
import { TILE } from '../../sim/rules';
import { skinDef } from '../../sim/skins';
import type { Who } from '../../sim/who';
import type { Unit } from '../sim/frontier';
import type { Side } from '../sim/kit';
import { type Figure, moves } from './figures3d';
import { bodies } from './parts';
import { uTime } from './tools';

/** The war's figures are drawn smaller than this land's. */
const SIZE = 1.62;
/** Along the back, muzzle down past the left hip: the gun's own right, up and barrel, in the body's space. */
const SLUNG = new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(-0.82, -0.57, 0), new Vector3(0.57, -0.82, 0)).setPosition(-0.02, 1.28, -0.2);

let closet: Promise<WarModels> | null = null;

export class You {
  private models: WarModels | null = null;
  private readonly yard = new Group();
  private readonly pets = new PetArt(this.yard);
  private readonly owners = new Map<string, Owner>();
  constructor(readonly who: Who) { this.yard.scale.setScalar(SIZE); }

  /** Fetch your things. Should they not come, the base goes on with its own plain soldier. */
  async load(scene: Object3D): Promise<void> {
    try {
      const m = await (closet ??= WarModels.wardrobe()), { gun, worn, pet } = this.who;
      await Promise.all([m.fetch([...worn, ...Object.values(RAGS), ...Object.values(gun.atts)], [gun.weapon]), pet === 'stray' ? m.raise('walker') : null]);
      setEdgeLight(0.7);
      scene.add(this.yard);
      this.models = m;
    } catch (e) { closet = null; console.warn('[frontier] your soldier did not load', e); }
  }

  figure(side: Side): Figure | null {
    const m = this.models, { worn, gun } = this.who;
    if (!m) return null;
    const has = new Set(worn.map(id => itemDef(id)?.slot as string));
    if (side === 'hive') has.add('hands').add('face'); // no rags there: you see what became of you
    const fig = m.soldier(m.loaded([...worn.filter(id => m.wearable(id)), ...Object.keys(RAGS).filter(slot => !has.has(slot)).map(slot => RAGS[slot])]), true);
    if (side === 'hive') m.turn(fig, savedLook());
    if (side === 'machine') m.turn(fig, { skin: 'ash', eyes: 'blue', growth: 'none', glow: 'none' });
    m.holdGun(fig, gun.weapon, skinDef(gun.skin), Object.values(gun.atts).map(id => ({ id })));
    const o = new Group(), body = fig.children[0].children[0], rig = modelRig(fig)!;
    fig.rotation.y = -Math.PI / 2; // the war's figures face +x, this land's +z
    o.scale.setScalar(SIZE);
    o.add(fig);
    if (side === 'hive') {
      const slung = rig.bones.get('weapon')?.children[0], chest = rig.bones.get('chest');
      if (slung && chest) {
        body.add(slung);
        SLUNG.decompose(slung.position, slung.quaternion, slung.scale);
        body.updateWorldMatrix(true, true);
        chest.attach(slung);
      }
      return { o, tall: 2.9, ...moves(body, bodies.soldier_zombie.animations, 'attack', 'idle') };
    }
    const was = new Vector3();
    let dead = false, shot = 9;
    return {
      o, tall: 2.9,
      pose: (dt, p) => {
        gunSkinTime(uTime.value);
        if (dead) { animateFallen(fig, dt); return; }
        // It may walk one way and shoot another: the legs go where the body goes.
        const way = Math.atan2(o.position.x - was.x, o.position.z - was.z) - o.rotation.y;
        was.copy(o.position);
        if (p.shotAge < shot) kick(fig, gun.weapon);
        shot = p.shotAge;
        animateSoldierModel(fig, p.moving > 0.3 ? { speed: p.moving / o.scale.x, turn: -Math.atan2(Math.sin(way), Math.cos(way)) } : null, 'stand', false, dt);
      },
      die: () => { dead = true; fallModel(fig, 'stand', 'die'); return true; },
    };
  }

  /** Your pet keeps to your footsteps. */
  walk(h: Unit | undefined, seen: boolean, dt: number): void {
    const { pet } = this.who, k = TILE / SIZE;
    if (!pet) return;
    if (h) this.owners.set('me', { id: 'me', x: h.x * k, y: h.y * k, aim: h.face, alive: true, pets: { ...noPets(), on: pet } }); else this.owners.clear();
    this.pets.update({ soldiers: this.owners, map: null }, this.models, dt, () => seen);
  }
  cheer(): void { this.pets.cheer('me'); }
}
