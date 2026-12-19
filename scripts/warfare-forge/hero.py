"""Hero render: a loadout (or several, side by side) at full detail by a campfire at night.

    python scripts/warfare-forge/hero.py specs/loadouts/gravewarden.json out.png [--samples 64] [--size 1000x1250]
        [--base base_female] [--quick]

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


SKIN = ('skin', 'hair', 'eyeball', 'iris')


def split_skin(meshes):
    """Bare skin, hair and eyes into their own objects, so the stage can light them apart from the
    iron and cloth (a pale face takes the gear's cold rims as a white blowout). Returns (gear, skin)."""
    import bmesh
    gear, skin = [], []
    for m in meshes:
        names = [s.material.name if s.material else '' for s in m.material_slots]
        hit = {i for i, n in enumerate(names) if n.split(':')[-1] in SKIN}
        if not hit or len(hit) == len(names):
            (skin if hit else gear).append(m); continue
        sk = m.copy(); sk.data = m.data.copy(); sk.name = m.name + '_skin'
        for c in m.users_collection:
            c.objects.link(sk)
        for o, keep in ((m, lambda i: i not in hit), (sk, lambda i: i in hit)):
            bm = bmesh.new(); bm.from_mesh(o.data)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.material_index)], context='FACES')
            bm.to_mesh(o.data); bm.free()
        gear.append(m); skin.append(sk)
    return gear, skin


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('spec'); ap.add_argument('out')
    ap.add_argument('--samples', type=int, default=64); ap.add_argument('--size', default='1000x1250')
    ap.add_argument('--quick', action='store_true'); ap.add_argument('--fog', type=float, default=0.02)
    ap.add_argument('--cam', default='0.9,-6.2,1.35'); ap.add_argument('--focus', default='0,0,1.0')
    ap.add_argument('--lens', type=float, default=50); ap.add_argument('--fire', default='0.9,-1.5,0')
    ap.add_argument('--cards', action='store_true', help='render the game hair (lock cards) instead of strands')
    ap.add_argument('--base', default=None, help='wear the loadout on this body (specs/players/<id>, e.g. base_female)')
    ap.add_argument('--gun', default=None, help='soldiers: hold this gun (specs/guns/<id>) at low ready')
    a = ap.parse_args(argv)
    import bpy
    from forge import modular, anim, stage
    spec = json.load(open(a.spec))
    base = modular.loadout_base(spec, a.base)
    base['tris'] = 60000 if not a.quick else 20000
    items = [modular.load(n, 'items') for n in spec.get('items', [])]
    B, meshes = modular.assemble(base, items, spec.get('variants'), do_bake=False)
    if a.gun:                     # low ready: the idle clip (hands on the gun by IK), gun on the weapon bone
        from mathutils import Matrix
        from forge import guns
        anim.bake_clips(B.rig, anim.soldier_clips(), True)
        B.rig.animation_data.action = bpy.data.actions['idle']
        bpy.context.scene.frame_set(1)
        g, emp = guns.build_gun(json.load(open(os.path.join(HERE, 'specs', 'guns', a.gun + '.json'))))
        for e in emp:
            bpy.data.objects.remove(e)
        g.parent = B.rig; g.parent_type = 'BONE'; g.parent_bone = 'weapon'
        g.matrix_parent_inverse = Matrix.Identity(4)
        g.location = (0, -0.2, 0); g.rotation_euler = (0, 0, math.pi)   # as preview.py
        meshes.append(g)
    else:
        pose = dict(anim.RELAXED)
        pose.update(anim.HERO)        # contrapposto key-art stance (forge/anim.py)
        anim.apply_pose(B.rig, pose)
    bpy.context.view_layer.update()
    pb = B.rig.pose.bones['hand.R']
    grip = B.rig.matrix_world @ pb.head.lerp(pb.tail, 0.45)
    for m in meshes:
        if 'staff' in m.name:      # planted staves ride 'root': stand them in the posed hand
            m.location = (grip.x + 0.01, grip.y - 0.015, 0)
    meshes, skin = split_skin(meshes)
    hair = []                     # strand hair: lit apart from the skin (a cold rim edge)
    if not items:                 # a bare base body: its undershirt and shorts are soft cloth, not iron, so
        skin, meshes = skin + meshes, []   # light them like the skin (the iron-tuned rims blow them out)
    from forge import groom
    style = B.b.get('hair') or next((g.get('style') for g in base.get('gear', []) if g['type'] == 'hair'), None)
    if not a.cards and (style in groom.STYLES or B.b.get('beard') in groom.BEARDS):
        # key art grows real strand hair (forge/groom.py, Blender's CC0 hair nodes) on the scalp in
        # place of the game's cards; long hair falls over whatever the figure wears (cape, collar)
        import bmesh
        for o in skin:
            idx = {i for i, sl in enumerate(o.material_slots) if sl.material and sl.material.name.startswith('hair_strands:')}
            if idx:
                bm = bmesh.new(); bm.from_mesh(o.data)
                bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in idx], context='FACES')
                bm.to_mesh(o.data); bm.free()
        hair += groom.grow(B, style=style if style in groom.STYLES else 'none', colour=base['materials'].get('hair', {}).get('color', '#2a2119'),
                           rig=B.rig, quality=1.0 if not a.quick else 0.8, collide=[m for m in meshes if 'staff' not in m.name])
    # feet and knee gear: small curved plates and pads right over the fire-lit ground mirror the cold rims as white
    # glare, so the stage gives them a weak share of the rims (like the skin)
    slot_of = {it['id']: it.get('slot') for it in items}
    feet = [m for m in meshes if slot_of.get(m.name.split('.')[0]) == 'feet']
    low_rim = {it['id'] for it in items if it.get('rim') == 'low'}   # big curved leg plates mirror the rims like sabatons
    knees = [m for m in meshes if slot_of.get(m.name.split('.')[0]) == 'knees' or m.name.split('.')[0] in low_rim]
    meshes = [m for m in meshes if m not in feet and m not in knees]
    hb = B.rig.pose.bones.get('head')
    head_at = tuple(B.rig.matrix_world @ hb.head.lerp(hb.tail, 0.45)) if hb else None
    from forge.mats import rgb
    if 'FORGE_HAIR_RIM' not in os.environ and sum(rgb(base['materials'].get('hair', {}).get('color', '#2a2119'))[:3]) > 1.2:
        stage.HAIR_RIM = 0.22         # pale (silver, white) hair: the full rims turn it into a white halo
    W, H = (int(x) for x in a.size.split('x'))
    stage.campfire(focus=tuple(float(x) for x in a.focus.split(',')), cam=tuple(float(x) for x in a.cam.split(',')),
                   lens=a.lens, fire=tuple(float(x) for x in a.fire.split(',')), subjects=meshes, skin=skin, hair=hair, feet=feet, knees=knees, head_at=head_at, res=(W, H), samples=a.samples if not a.quick else (32 if hair else 16), fog=a.fog)
    bpy.context.scene.render.filepath = os.path.abspath(a.out)
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main(sys.argv[1:])
