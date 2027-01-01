"""
bodies.py: the people of the first playable town, each joined into one skinned body with the clips it needs.

  blender -b --factory-startup -P bodies.py -- <data folder> [who ...]

Reads models/characters, models/worn and the sword and shield; writes ue/people/P_<who>.glb. Clothes, body and clips share
one set of 24 bones, so a body is its pieces joined; the browser's packed coordinates are undone by Blender's reader.
What each wears is in src/app/play/realm3d/people.ts (HERO, FOLK).
"""
import os
import sys

import bpy
import numpy as np

ROOT, *ONLY = sys.argv[sys.argv.index('--') + 1:]
ROOT = os.path.abspath(ROOT)
OUT = f'{ROOT}/ue/people'
HERO = ['gravewarden_mail', 'gravewarden_legs', 'gravewarden_greaves', 'gravewarden_boots', 'gravewarden_chest', 'gravewarden_arms', 'gravewarden_gloves', 'gravewarden_belt', 'gravewarden_pauldrons',
        'gravewarden_cape', 'gravewarden_helm_cowl', 'beard_stubble']
FOLK = [['smock_padded', 'trousers_cargo_jeans', 'boots_combat_black', 'hair_long_greasy', 'beard_full'], ['tshirt', 'trousers_cargo', 'boots_combat', 'gravewarden_cape', 'hair_slick'],
        ['jacket_field', 'trousers_cargo_jeans', 'boots_combat_black', 'hair_crop', 'beard_stubble'], ['smock_padded', 'gravewarden_legs', 'boots_combat', 'gravewarden_helm_cowl'],
        ['tshirt', 'gravewarden_legs', 'boots_combat_black', 'hair_shaved_sides', 'beard_full'], ['jacket_field', 'gravewarden_legs', 'boots_combat', 'gravewarden_cape', 'hair_slick_silver']]
DYES = [(.54, .29, .22), (.34, .41, .25), (.28, .38, .48), (.60, .48, .26), (.43, .29, .41), (.49, .44, .36)]
HOSE = [(.17, .12, .08), (.10, .10, .11), (.20, .16, .10), (.09, .07, .06), (.13, .14, .11), (.16, .10, .07)]   # trousers: browns and greys, never near skin
PLAIN = ('smock', 'tshirt', 'jacket', 'trousers', 'cape')   # woven anew in one dye: their pictures have army patterns, or a panel near black
CLOTH = ('smock', 'tshirt', 'jacket', 'trousers', 'legs', 'cape', 'cowl')


def bring(path):
    """Objects of a file: (its armature, its meshes). Its clips stay in bpy.data.actions."""
    old = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in old]
    rig = next((o for o in new if o.type == 'ARMATURE'), None)
    # Blender adds a small ball to draw bones with; it is no part of anyone.
    return rig, [o for o in new if o.type == 'MESH' and (not rig or o.find_armature() == rig)]


def steep(mesh, dye, lift, plain=False):
    """The piece's own picture, multiplied by a dye; `plain` keeps only a little of its light and dark."""
    for m in mesh.data.materials:
        for n in m.node_tree.nodes if m and m.use_nodes else ():
            if n.type == 'TEX_IMAGE' and any(l.to_socket.name in ('Base Color', 'A', 'Color1') for l in n.outputs['Color'].links):
                im = n.image.copy()
                px = np.empty(len(im.pixels), np.float32)
                n.image.pixels.foreach_get(px)
                px = px.reshape(-1, 4)
                if plain:
                    grey = px[:, :3].mean(1)
                    drawn = grey > .012   # the rest is the empty ground between the pieces
                    wear = np.clip((grey / max(np.median(grey[drawn]), .02)) ** .1, .8, 1.15)
                    w, h = n.image.size
                    y, x = np.divmod(np.arange(w * h), w)
                    wear *= 1 + .09 * np.where((x // 2 + y // 2) % 2, 1, -1) + np.random.default_rng(7).normal(0, .05, w * h)   # over and under, and uneven thread
                    px[:, :3] = np.where(drawn[:, None], np.clip(np.sqrt(np.array(dye)) * .4 * wear[:, None], 0, 1), px[:, :3])
                else:
                    px[:, :3] = np.clip(px[:, :3] * np.sqrt(np.array(dye) * lift), 0, 1)
                im.pixels.foreach_set(px.ravel())
                im.update()
                im.pack()
                n.image = im


def rags(mesh):
    """Bright modern clothes gone grey and brown in the earth."""
    for m in mesh.data.materials:
        for n in m.node_tree.nodes if m and m.use_nodes else ():
            if n.type == 'TEX_IMAGE' and n.image.colorspace_settings.name == 'sRGB':
                px = np.empty(len(n.image.pixels), np.float32)
                n.image.pixels.foreach_get(px)
                px = px.reshape(-1, 4)
                grey = px[:, :3] @ [.4, .4, .2]
                px[:, :3] = np.clip((px[:, :3] * .22 + grey[:, None] * .78) * [1.12, .98, .8], 0, 1)
                n.image.pixels.foreach_set(px.ravel())
                n.image.update()
                n.image.pack()


def person(who, base, pieces, clips, steel=None, cloth=None):
    if ONLY and who not in ONLY:
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rig, meshes = bring(f'{ROOT}/models/characters/{base}.glb')
    keep = {}
    take = lambda wanted: [keep.__setitem__(wanted[k], a) for a in bpy.data.actions for k in wanted if a.name.split('.')[0] in (k, f'{k}_{rig.name}') and a not in keep.values() and wanted[k] not in keep]
    for src, wanted in clips.items():
        if src != base:
            for a in list(bpy.data.actions):
                if a not in keep.values():
                    a.name = 'old_' + a.name
            r2, m2 = bring(f'{ROOT}/models/characters/{src}.glb')
            for o in m2 + [r2]:
                bpy.data.objects.remove(o)
        take(wanted)
    for piece in pieces:
        r2, m2 = bring(f'{ROOT}/models/worn/{piece}.glb')
        for o in m2:
            if piece.startswith('gravewarden') and steel and not any(c in piece for c in CLOTH):
                steep(o, *steel)
            elif cloth and any(c in piece for c in CLOTH):
                dye, lift = cloth if isinstance(cloth, tuple) else cloth[len(piece) % len(cloth)]
                red = 'cape' in piece and isinstance(cloth, tuple)
                if 'trousers' in piece:
                    dye = HOSE[(len(piece) + int(who[-1])) % 6]
                steep(o, (.62, .05, .04) if red else dye, lift, any(c in piece for c in PLAIN))
            w = o.matrix_world.copy()
            o.parent = rig
            o.matrix_world = w
            next(m for m in o.modifiers if m.type == 'ARMATURE').object = rig
        meshes += m2
        bpy.data.objects.remove(r2)
    for a in list(bpy.data.actions):
        if a not in keep.values():
            bpy.data.actions.remove(a)
    if base == 'walker':
        for o in meshes:
            rags(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = body.data.name = who
    for name, a in keep.items():
        a.name = name
    rig.animation_data_clear()
    rig.animation_data_create()
    for name, a in keep.items():
        t = rig.animation_data.nla_tracks.new()
        t.name = name
        s = t.strips.new(name, int(a.frame_range[0]), a)
        if a.slots and not s.action_slot:
            s.action_slot = a.slots[0]
    bones = {b.name for b in rig.data.bones}
    for g in [g for g in body.vertex_groups if g.name not in bones]:
        body.vertex_groups.remove(g)
    bpy.context.view_layer.update()
    z = np.array([(body.matrix_world @ v.co)[:] for v in body.data.vertices])
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True), rig.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{who}.glb', use_selection=True, export_animations=True, export_animation_mode='NLA_TRACKS', export_image_format='AUTO', export_yup=True)
    print('REALMS person', who, len(body.data.polygons), 'faces', 'low', z.min(0).round(2), 'high', z.max(0).round(2), sorted(keep), flush=True)


EASE = {'idle': 'idle', 'walk': 'walk'}
person('P_hero', 'player', HERO, {'player': {'run': 'run', 'swing': 'swing', 'hit': 'hit', 'die': 'die'}, 'trader': EASE}, steel=((.72, .69, .64), 1.7), cloth=((.54, .16, .13), 4.2))
for i, wear in enumerate(FOLK):
    person(f'P_folk{i}', 'player', wear, {'trader': {**EASE, 'talk': 'talk'}}, cloth=[(DYES[(i + k) % 6], 3.2) for k in range(5)])
person('P_walker', 'walker', [], {'walker': {k: k for k in ('idle', 'walk', 'walk2', 'run', 'attack', 'hit', 'die', 'die_front')}})

for name in ('sword', 'shield') if not ONLY else ():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _, meshes = bring(f'{ROOT}/models/props/{name}.glb')
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    len(meshes) > 1 and bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.name = o.data.name = name
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', use_selection=True, export_animations=False, export_yup=True)
