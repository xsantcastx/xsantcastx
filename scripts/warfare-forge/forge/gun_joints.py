"""Where every long gun comes apart, for the game's swappable barrels, stocks and grips (client/gun-parts.ts).

A gun is one baked mesh, but its parts are loose shells inside it (joined, never fused), so the game can take the
factory barrel, stock or grip off by dropping the shells that lie inside these boxes, and hang another part at the
joint. Run from scripts/warfare-forge:  python -m forge.gun_joints > ../../src/app/warfare/client/gun-joints.json
Numbers are metres in the GLB's own axes (x left, y up, z down the barrel)."""
import contextlib
import glob
import json
import os
import sys

import bpy  # noqa: F401  (first: it brings mathutils)
from mathutils import Vector

from . import guns as G
from .util import reset


def _box(o):
    vs = [o.matrix_world @ Vector(c) for c in o.bound_box]
    # Blender (x, y, z) leaves the exporter as (x, z, -y)
    p = [(v.x, v.z, -v.y) for v in vs]
    return [round(f(q[i] for q in p), 4) for f in (min, max) for i in range(3)]


def joints(spec):
    P = G.Parts(G.materials(spec)); bz = spec.get('bore_z', 0.082)
    R = G.RECEIVERS[spec['receiver']['style']](P, spec, bz)
    if R.get('pistol'):
        return None
    HG = G.handguard(P, spec, bz, R)
    out = {}
    for part, make in (('barrel', lambda: G.barrel_and_muzzle(P, spec, bz, R, HG)), ('stock', lambda: G.stock(P, spec, bz, R)),
                       ('grip', lambda: G.grip_and_trigger(P, spec, bz, R))):
        n = len(P.objs)
        make()
        bpy.context.view_layer.update()
        objs = [o for o in P.objs[n:] if part != 'grip' or o.name.split('.')[0] in ('grip', 'texture')]
        out[part] = {'boxes': [_box(o) for o in objs]}
    out['barrel']['at'] = [0, bz, round(-HG['front'], 4)]
    out['stock']['at'] = [0, round(R['stock_z'], 4), round(-R['rb'], 4)]
    out['grip']['at'] = [0, round(R['lb'], 4), 0]
    # A sporter stock is stock and grip in one piece: neither comes off.
    if spec.get('stock', {}).get('style') == 'sporter':
        del out['stock'], out['grip']
    return out


if __name__ == '__main__':
    all_ = {}
    with contextlib.redirect_stdout(sys.stderr):
        for path in sorted(glob.glob(os.path.join(G.SPEC_DIR, '*.json'))):
            spec = json.load(open(path))
            reset()
            j = joints(spec)
            if j:
                all_[spec['id']] = j
    print(json.dumps(all_, separators=(',', ':')))
