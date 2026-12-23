"""The pictures on the Pets page and the Exchange: src/assets/warfare/icons/pet_<id>.webp, 320 px, transparent.

    python scripts/warfare-forge/pet_pictures.py [stray crow drone]

Needs Pillow next to bpy (pip install pillow). Same light as the inventory icons (forge/icons.py), taken from the built GLBs with their loose parts in place."""
import math
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from forge import icons  # noqa: E402

SIZE = 320


def _load(glb, tmp):
    import bpy
    from mathutils import Matrix
    had = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=icons._decode(os.path.join(icons.MODELS, glb), tmp))
    new = [o for o in bpy.context.scene.objects if o not in had]
    root = bpy.data.objects.new('part', None)
    bpy.context.scene.collection.objects.link(root)
    for o in new:
        if o.parent is None:
            o.parent = root
    root.matrix_world = Matrix.Identity(4)
    return root, new


def shoot(pet, tmp):
    import bpy
    from mathutils import Euler, Matrix, Vector
    sc = icons._scene()
    if pet == 'stray':
        _, new = _load('characters/walker.glb', tmp)
        rig = next(o for o in new if o.type == 'ARMATURE')
        act = next((a for a in bpy.data.actions if 'idle' in a.name), None)
        if act:
            rig.animation_data_create().action = act
            sc.frame_set(12)
        yaw, el, focus, ortho = -62, 16, (0, 0, 0.98), 2.0
    elif pet == 'crow':
        _load('loot/pet_crow.glb', tmp)
        for sy in (1, -1):
            wing, _ = _load('loot/pet_crow_wing.glb', tmp)
            # about to take off
            wing.matrix_world = Matrix.Translation((0.05, -0.06 * sy, 0.225)) @ Matrix.Diagonal((1, sy, 1, 1)) @ Euler((math.radians(-48), math.radians(12), 0)).to_matrix().to_4x4()
        yaw, el, focus, ortho = -28, 14, (0, 0, 0.26), 0.8
    else:
        _load('loot/pet_drone.glb', tmp)
        for sx in (-1, 1):
            for sy in (-1, 1):
                r, _ = _load('loot/pet_drone_rotor.glb', tmp)
                r.matrix_world = Matrix.Translation((sx * 0.17, sy * 0.17, 0.15)) @ Euler((0, 0, 0.6 + sx + 2 * sy)).to_matrix().to_4x4()
        yaw, el, focus, ortho = 30, 26, (0, 0, 0.115), 0.66
    a, e = math.radians(yaw), math.radians(el)
    d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
    cam = bpy.data.cameras.new('cam')
    cam.type, cam.ortho_scale = 'ORTHO', ortho
    o = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(o)
    o.location = Vector(focus) + d * 5
    o.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = o
    side = d.cross(Vector((0, 0, 1))).normalized()
    icons._light(sc, 'key', d + side * -0.8 + Vector((0, 0, 0.9)), (1.0, 0.84, 0.62), 18 if pet == 'crow' else 10)
    icons._light(sc, 'rim', -d + side * 0.7 + Vector((0, 0, 1.0)), (0.6, 0.74, 1.0), 18 if pet == 'crow' else 9)
    icons._light(sc, 'fill', d + side * 1.2, (0.8, 0.85, 1.0), 4)
    sc.render.resolution_x = sc.render.resolution_y = SIZE
    png = os.path.join(tmp, pet + '.png')
    sc.render.filepath = png
    bpy.ops.render.render(write_still=True)
    from PIL import Image
    out = os.path.join(icons.ICONS, f'pet_{pet}.webp')
    Image.open(png).save(out, quality=82, method=6)
    print(f'{out}  {os.path.getsize(out) // 1024} KB')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as t:
        for name in sys.argv[1:] or ['stray', 'crow', 'drone']:
            shoot(name, t)
