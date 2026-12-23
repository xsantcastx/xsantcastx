"""The supply plane: Mehozavr's CC0 An-2 (imports.json), dirtied down to Ashfall's dead olive.

    python an2.py <folder with an2.fbx and An2Tex.png> <out.glb>

Two nodes come out, `body` and `prop`, so the client can spin the propeller. Nose toward -X, metres.
"""
import os
import sys

import bpy
import numpy as np

src, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=os.path.join(src, 'an2.fbx'))

# The clean hobby livery goes: mostly its brightness is kept, tinted olive and darkened.
img = bpy.data.images.load(os.path.join(src, 'An2Tex.png'))
if img.size[0] > 512:
    img.scale(512, 512)
px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
grey = (px[:, :3] @ np.array([.3, .6, .1], np.float32))[:, None]
px[:, :3] = np.clip((grey * .8 + px[:, :3] * .2) * np.array([.62, .60, .42], np.float32) * .85, 0, 1)
tex = bpy.data.images.new('an2', img.size[0], img.size[1])
tex.pixels[:] = px.ravel().tolist()
tex.pack()

mat = bpy.data.materials.new('an2')
mat.use_nodes = True
bsdf = mat.node_tree.nodes['Principled BSDF']
node = mat.node_tree.nodes.new('ShaderNodeTexImage')
node.image = tex
mat.node_tree.links.new(node.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = .75
bsdf.inputs['Metallic'].default_value = .15

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in meshes:
    o.data.materials.clear()
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.material_index = 0
    at = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = at


def only(*objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


prop = bpy.data.objects['Prop']
only(bpy.data.objects['An2'], *[o for o in meshes if o is not prop and o.name != 'An2'])
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name, prop.name = 'body', 'prop'
for o in (body, prop):
    only(o)
    # The propeller keeps its own centre: it turns about it.
    bpy.ops.object.transform_apply(location=o is body, rotation=True, scale=True)
bpy.ops.export_scene.gltf(filepath=out, export_animations=False, export_image_format='WEBP', export_image_quality=80)
