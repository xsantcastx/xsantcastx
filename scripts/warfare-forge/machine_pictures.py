"""Pictures of the machines: front, back and the game's camera, next to a soldier.

    /tmp/bpyenv/bin/python scripts/warfare-forge/machine_pictures.py <glb folder> <out folder> [sentinel ...]
        [--views=front,back,side,game,top,pose] [--samples=16] [--res=900] [--night] [--soldier=player.glb]

Reads uncompressed GLBs (Blender cannot open meshopt ones; `npx gltfpack -i a.glb -o b.glb -noq` unpacks).
`game` is drawn at 80 pixels to the metre, about what a player sees, then shown at three times the size."""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
from forge import util, render  # noqa: E402

SIZE = {'drone': (0.3, 1.15), 'sentinel': (0.75, 3.0), 'mender': (0.55, 2.1), 'colossus': (2.0, 6.4)}
DIRS = {'front': (0.55, -1, 0.55), 'back': (-0.6, 1, 0.75), 'side': (1, 0.0, 0.12), 'top': (0.02, -0.25, 1), 'low': (0.3, -1, 0.05), 'close': (0.8, -1, 0.8), 'pose': (0.9, -1, 0.7)}
PX = 80
# `pose`: every joint moved, in the game's terms (local x, y degrees), to see that nothing tears or pokes through
POSE = {'drone': {'body': (12, 0), 'eye': (15, 35), 'rotor_1': (0, 40), 'rotor_3': (0, 20)},
        'sentinel': {'turret': (0, 50), 'barrel': (-14, 0), 'hip_1': (-14, 22), 'knee_1': (-20, 0), 'foot_1': (30, 0), 'hip_2': (10, -20), 'knee_2': (-12, 0),
                     'hip_4': (-10, 18), 'knee_4': (12, 0)},
        'mender': {'head': (18, -30), 'arm_l': (28, 20), 'elbow_l': (30, 0), 'tip_l': (-20, 0), 'arm_r': (-20, -10), 'elbow_r': (-25, 0), 'wheel_1': (25, 0)},
        'colossus': {'turret': (0, 28), 'cannon_l': (14, 0), 'cannon_r': (-16, 0), 'hip_l': (-34, 0), 'knee_l': (30, 0), 'foot_l': (6, 0), 'hip_r': (16, 0), 'knee_r': (-12, 0), 'foot_r': (-4, 0)}}


def pose(objs, kind):
    from mathutils import Euler
    rig = next(o for o in objs if o.type == 'ARMATURE')
    for n, (x, y) in POSE[kind].items():
        b = rig.pose.bones[n]; b.rotation_mode = 'QUATERNION'          # glTF joints keep local X and Y as they are here
        b.rotation_quaternion = Euler((math.radians(x), math.radians(y), 0), 'ZXY').to_quaternion()



def load(path, at=(0, 0, 0), turn=0.0):
    old = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in old]
    for o in new:
        if o.name.startswith('Icosphere'):                              # the importer's bone widget
            o.hide_render = True
        if o.parent is None:
            o.location = Vector(o.location) + Vector(at)
            o.rotation_mode = 'XYZ'; o.rotation_euler.z += math.radians(turn)
    return new


def stage(center, ortho, res, samples, d, night):
    render.stage(center=center, ortho=ortho, res=res, samples=samples, iso=True)
    s = bpy.context.scene
    d = Vector(d).normalized()
    s.camera.location = Vector(center) + d * 30
    s.camera.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    if not night:                                                      # the grey day the base picture is lit by
        s.world.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.6, 0.7, 1)
        s.world.node_tree.nodes['Background'].inputs[1].default_value = 0.75
        sun = bpy.data.objects['moon']
        sun.data.energy = 4.2; sun.data.color = (1.0, 0.93, 0.82); sun.data.angle = 0.03
        side = d.cross(Vector((0, 0, 1))).normalized()
        L = d * 0.35 - side * 0.8 + Vector((0, 0, 1.1))                # over the camera's left shoulder
        sun.rotation_euler = L.to_track_quat('Z', 'Y').to_euler()
        bpy.data.objects['lantern'].data.energy = 0; bpy.data.objects['rim'].data.energy = 0
    g = bpy.data.materials['ground'].node_tree
    n = g.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 60; n.inputs['Detail'].default_value = 8
    r = g.nodes.new('ShaderNodeValToRGB')
    r.color_ramp.elements[0].color = (0.035, 0.026, 0.018, 1); r.color_ramp.elements[1].color = (0.17, 0.125, 0.08, 1)
    r.color_ramp.elements[0].position = 0.35; r.color_ramp.elements[1].position = 0.7
    g.links.new(n.outputs['Fac'], r.inputs[0]); g.links.new(r.outputs[0], g.nodes['Principled BSDF'].inputs['Base Color'])


def main(argv):
    opt = dict(a[2:].split('=', 1) if '=' in a else (a[2:], '1') for a in argv if a.startswith('--'))
    src, out, *kinds = [a for a in argv if not a.startswith('--')]
    views = opt.get('views', 'front,back,game').split(',')
    res, samples = int(opt.get('res', 900)), int(opt.get('samples', 16))
    os.makedirs(out, exist_ok=True)
    for kind in kinds or list(SIZE):
        zc, ortho = SIZE[kind]
        p = os.path.join(src, f'machine_{kind}{opt.get("lod", "")}.glb')
        for v in views:
            util.reset()
            if v == 'game':                                            # four ways round and a soldier, at game size
                w = max(ortho, 2.2)
                right, deep = Vector((1, 1, 0)).normalized(), Vector((-1, 1, 0)).normalized()
                for i, turn in enumerate((0, 90, 180, 270)):
                    load(p, right * (i - 1.6) * w * 0.82, turn)
                if opt.get('soldier'):
                    load(opt['soldier'], right * 2.4 * w * 0.82 - deep * 0.3, 0)
                W = w * 0.82 * 5.2
                stage((0.2 * w * 0.8, 0.2 * w * 0.8, zc), W, (int(W * PX), int(max(ortho * 1.0, 2.6) * PX)), samples, (1, -1, 1.15), 'night' in opt)
            else:
                new = load(p)
                if v == 'pose':
                    pose(new, kind)
                o = ortho
                if opt.get('soldier') and kind != 'drone' and v in ('front', 'back'):
                    s = 1 if v == 'front' else -1
                    load(opt['soldier'], (-s * ortho * 0.44, s * 0.2, 0), 0 if s > 0 else 180); o = ortho * 1.22
                stage((-(o - ortho) * 0.45 * (1 if v == 'front' else -1), 0, zc), o, (res, int(res * 0.86)), samples, DIRS[v], 'night' in opt)
            f = os.path.join(out, f'{kind}_{v}{"_night" if "night" in opt else ""}{opt.get("lod", "")}.png')
            render.render(f)
            if v == 'game':
                im = bpy.data.images.load(f); w_, h_ = im.size
                os.system(f'convert {f} -filter point -resize 300% {f}')


if __name__ == '__main__':
    main(sys.argv[1:])
