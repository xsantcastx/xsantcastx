"""Campfire render of character specs side by side (live materials, shipping geometry).
usage: hero_char.py out.png spec1.json [spec2.json ...] [--clip walk --frame 8 --size 900x625]"""
import sys, os, json, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ap = argparse.ArgumentParser(); ap.add_argument('out'); ap.add_argument('specs', nargs='+')
ap.add_argument('--clip', default='idle'); ap.add_argument('--frame', type=int, default=6)
ap.add_argument('--size', default='900x625'); ap.add_argument('--samples', type=int, default=16)
ap.add_argument('--cam', default='0,-5.2,1.3'); ap.add_argument('--focus', default='0,0,1.0'); ap.add_argument('--lens', type=float, default=45)
ap.add_argument('--gap', type=float, default=1.25); ap.add_argument('--fire', default='1.2,-2.0,0')
a = ap.parse_args()
import bpy
from forge import character, util, stage
real_reset = util.reset
meshes = []
n = len(a.specs)
for i, p in enumerate(a.specs):
    if i == 1:
        util.reset = lambda: bpy.context.scene
    spec = json.load(open(p))
    before = set(bpy.data.actions)
    mesh, rig, _ = character.build(spec, None, do_bake=False, do_anim=True)
    print(spec['id'], util.tri_count(mesh), 'tris')
    rig.location.x = (i - (n - 1) / 2) * a.gap
    new = [x for x in bpy.data.actions if x not in before]
    act = next(x for x in new if x.name.split('.')[0] == a.clip)
    rig.animation_data.action = act
    meshes.append(mesh)
bpy.context.scene.frame_set(a.frame)
W, H = (int(x) for x in a.size.split('x'))
f = lambda s: tuple(float(x) for x in s.split(','))
stage.campfire(focus=f(a.focus), cam=f(a.cam), lens=a.lens, fire=f(a.fire), subjects=meshes, res=(W, H), samples=a.samples, fog=0.002)
bpy.context.scene.frame_set(a.frame)
bpy.context.scene.render.filepath = os.path.abspath(a.out)
bpy.ops.render.render(write_still=True)
