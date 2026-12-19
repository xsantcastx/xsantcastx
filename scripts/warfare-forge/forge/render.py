"""Preview renders in the game's light: isometric orthographic camera (45 deg round, ~35 deg down),
cold moon key, warm lantern, rim light, near-black ground. Cycles on CPU, denoised."""
import math
import bpy
from mathutils import Vector
from .util import link


def _light(name, kind, energy, color, loc, rot=None, size=0.5):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy; d.color = color
    if kind == 'AREA':
        d.size = size
    if kind in ('POINT', 'SPOT'):
        d.shadow_soft_size = size
    o = link(bpy.data.objects.new(name, d))
    o.location = loc
    if rot:
        o.rotation_euler = rot
    return o


def stage(center=(0, 0, 0.9), ortho=2.6, res=(900, 1100), samples=48, iso=True, ground=True):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.render.resolution_x, s.render.resolution_y = res
    s.render.film_transparent = False
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    w = bpy.data.worlds.new('night'); s.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.012, 0.013, 0.02, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    c = Vector(center)
    cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = ortho
    co = link(bpy.data.objects.new('cam', cam))
    if iso == 'side':
        d = Vector((1, -0.08, 0.12)).normalized()  # profile (prone and crawling poses)
    elif iso:
        d = Vector((1, -1, 1.15)).normalized()   # from front-left-above, like the game
    else:
        d = Vector((0.35, -1, 0.25)).normalized()
    co.location = c + d * 12
    co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    s.camera = co
    _light('moon', 'SUN', 2.2, (0.62, 0.72, 1.0), (0, 0, 10), rot=(math.radians(50), 0, math.radians(-30)))
    _light('lantern', 'POINT', 120, (1.0, 0.62, 0.32), c + Vector((-1.6, -1.4, 0.9)), size=0.15)
    _light('rim', 'AREA', 260, (0.8, 0.85, 1.0), c + Vector((0.8, 2.2, 1.6)), size=1.5)
    bpy.data.objects['rim'].rotation_euler = (Vector((0, 0, 0)) - Vector((0.8, 2.2, 0.7))).to_track_quat('-Z', 'Y').to_euler()
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
        g = bpy.context.active_object
        m = bpy.data.materials.new('ground'); m.use_nodes = True
        bsdf = m.node_tree.nodes['Principled BSDF']
        bsdf.inputs['Base Color'].default_value = (0.03, 0.028, 0.026, 1)
        bsdf.inputs['Roughness'].default_value = 0.95
        g.data.materials.append(m)
    return co


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
