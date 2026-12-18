"""Hero render: a loadout (or several, side by side) at full detail by a campfire at night.

    python scripts/warfare-forge/hero.py specs/loadouts/gravewarden.json out.png [--samples 64] [--size 1000x1250]
        [--also specs/loadouts/soldier.json ...] [--quick]

Full detail means: no decimation, live procedural materials (no bake), a dense body. Use it for key
art and for judging a model against a reference; the game uses the baked GLBs from forge.py."""
import argparse
import copy
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


# Weight on the right leg, hips dropped left, chest turned back against them, head down a touch:
# the standing pose of key art (contrapposto), so nobody stands like a mannequin.
HERO_POSE = {'hips': {'rot': (0, 4, -9)}, 'spine': {'rot': (0, -2, 4)}, 'chest': {'rot': (2, -3, 7)},
             'head': {'rot': (8, 0, -10)}, 'thigh.L': {'rot': (-8, 0, -4)}, 'shin.L': {'rot': (14, 0, 0)},
             'thigh.R': {'rot': (2, 0, 5)}, 'forearm.L': {'rot': (-28, 0, 0)}}


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('spec'); ap.add_argument('out')
    ap.add_argument('--samples', type=int, default=64); ap.add_argument('--size', default='1000x1250')
    ap.add_argument('--quick', action='store_true'); ap.add_argument('--fog', type=float, default=0.02)
    ap.add_argument('--cam', default='0.9,-6.2,1.35'); ap.add_argument('--focus', default='0,0,1.0')
    ap.add_argument('--lens', type=float, default=50); ap.add_argument('--fire', default='0.9,-1.5,0')
    a = ap.parse_args(argv)
    import bpy
    from forge import modular, anim, stage
    spec = json.load(open(a.spec))
    base = copy.deepcopy(modular.load(spec.get('base', 'base'), 'players'))
    base.setdefault('body', {}).update(spec.get('body', {}))
    for k, d in spec.get('base_materials', {}).items():
        base['materials'].setdefault(k, {}).update(d)
    base['tris'] = 60000 if not a.quick else 20000
    items = [modular.load(n, 'items') for n in spec.get('items', [])]
    B, meshes = modular.assemble(base, items, spec.get('variants'), do_bake=False)
    pose = dict(anim.RELAXED)
    pose.update(HERO_POSE)
    anim.apply_pose(B.rig, pose)
    bpy.context.view_layer.update()
    pb = B.rig.pose.bones['hand.R']
    grip = B.rig.matrix_world @ pb.head.lerp(pb.tail, 0.45)
    for m in meshes:
        if 'staff' in m.name:      # planted staves ride 'root': stand them in the posed hand
            m.location = (grip.x + 0.01, grip.y - 0.015, 0)
    W, H = (int(x) for x in a.size.split('x'))
    stage.campfire(focus=tuple(float(x) for x in a.focus.split(',')), cam=tuple(float(x) for x in a.cam.split(',')),
                   lens=a.lens, fire=tuple(float(x) for x in a.fire.split(',')), subjects=meshes, res=(W, H), samples=a.samples if not a.quick else 16, fog=a.fog)
    bpy.context.scene.render.filepath = os.path.abspath(a.out)
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main(sys.argv[1:])
