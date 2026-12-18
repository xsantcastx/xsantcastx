"""Render a preview PNG of any spec in the game's isometric light (Cycles, CPU).

    python scripts/warfare-forge/preview.py <spec.json> out.png [--clip aim] [--frame 1] [--gun ridgeback]
        [--front] [--samples 20] [--size 560x760] [--base base_female]

spec kinds: loadout (base + items), item (worn on the bare base), base, character (NPC/undead), gun.
Soldiers (base, items, loadouts) hold --gun on the weapon bone when posed with a soldier clip;
--clip relaxed stands them unarmed with arms down. LOOK at the result before you ship a model."""
import argparse
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('spec'); ap.add_argument('out')
    ap.add_argument('--clip', default=None); ap.add_argument('--frame', type=int, default=1)
    ap.add_argument('--gun', default='ridgeback'); ap.add_argument('--front', action='store_true'); ap.add_argument('--side', action='store_true'); ap.add_argument('--center', default=None); ap.add_argument('--ortho', type=float, default=None)
    ap.add_argument('--base', default=None, help='wear it on this body (specs/players/<id>, e.g. base_female)')
    ap.add_argument('--samples', type=int, default=20); ap.add_argument('--size', default='560x760')
    a = ap.parse_args(argv)
    import bpy
    from mathutils import Matrix
    from forge import modular, character, guns, anim, render, util, bake
    spec = json.load(open(a.spec))
    bake.register(spec)
    kind = spec.get('kind') or ('gun' if 'receiver' in spec else 'character')
    W, H = (int(x) for x in a.size.split('x'))
    rig = None
    soldier = False
    if kind in ('loadout', 'item', 'base'):
        base = modular.loadout_base(spec, a.base) if kind != 'base' else spec
        items = [modular.load(n, 'items') for n in spec.get('items', [])] if kind == 'loadout' else ([spec] if kind == 'item' else [])
        for s in items:
            bake.register(s)
        B, _ = modular.assemble(base, items, spec.get('variants'))
        rig, soldier = B.rig, True
        center, ortho = (0, 0, 0.92), 2.15
    elif kind == 'character':
        _, rig, _ = character.build(spec, None, do_bake=True, do_anim=bool(a.clip))
        h = spec.get('body', {}).get('height', 1.8)
        soldier = spec.get('clips', 'soldier') == 'soldier'
        center, ortho = (0, 0, 0.5 * h), 1.2 * h
    else:
        util.reset()
        guns.build_gun(spec)
        center, ortho, W, H = (0, -0.3, 0), 1.3, 900, 560
    if a.ortho:
        ortho = a.ortho
    if a.center:
        center = tuple(float(v) for v in a.center.split(','))
    clip = a.clip or ('relaxed' if soldier else None)
    if rig is not None and clip == 'relaxed':
        anim.apply_pose(rig, anim.RELAXED)
    elif rig is not None and clip:
        if not rig.animation_data or clip not in bpy.data.actions:
            anim.bake_clips(rig, anim.soldier_clips() if soldier else character.CLIPS[spec.get('clips', 'zombie')][0](), soldier)
        rig.animation_data.action = bpy.data.actions[clip]
        bpy.context.scene.frame_set(a.frame)
        if soldier and a.gun:
            g, emp = guns.build_gun(json.load(open(os.path.join(HERE, 'specs', 'guns', a.gun + '.json'))))
            for e in emp:
                bpy.data.objects.remove(e)
            g.parent = rig; g.parent_type = 'BONE'; g.parent_bone = 'weapon'
            g.matrix_parent_inverse = Matrix.Identity(4)
            g.location = (0, -0.2, 0)          # bone children sit at the tail; the grip is the head
            g.rotation_euler = (0, 0, math.pi)  # gun barrel -Y -> along the bone
    render.stage(center=center, ortho=ortho, res=(W, H), samples=a.samples, iso='side' if a.side else not a.front)
    render.render(os.path.abspath(a.out))


if __name__ == '__main__':
    main(sys.argv[1:])
