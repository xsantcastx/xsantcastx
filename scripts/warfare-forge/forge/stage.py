"""Hero stage: a night camp in a ruined town, lit by one campfire (key art, comparisons, store shots).

    campfire(focus=(0, 0, 1.0), cam=(0.9, -6.2, 1.35), lens=50, res=(1000, 1250), samples=64, fog=0.025)

Low warm firelight from in front and below, a cold moon rim from behind, thin ground fog, rocks,
logs, a stone wall behind. Cycles, CPU. Everything here is built from code like the models."""
import math
import random
import bpy
import bmesh
from mathutils import Vector
from .util import link, apply_mod
from . import mats


def _mat_ground():
    m = bpy.data.materials.new('ground'); m.use_nodes = True
    g = mats.G(m)
    tc = g.n('ShaderNodeTexCoord')
    n1 = mats._noise(g, 0.6, 8, 0.6, tc.outputs['Object'])
    vor = g.n('ShaderNodeTexVoronoi', Scale=38.0); g.set(vor, 'Vector', tc.outputs['Object'])
    col = mats._mix(g, mats.rgb('#1c1713'), mats.rgb('#0b0807'), mats._ramp(g, n1.outputs['Fac'], 0.35, 0.7))
    col = mats._mix(g, col, mats.rgb('#3a332c'), mats._ramp(g, vor.outputs['Distance'], 0.0, 0.18, (1, 1, 1, 1), (0, 0, 0, 1)))
    bsdf = g.n('ShaderNodeBsdfPrincipled', Roughness=0.93)
    g.set(bsdf, 'Base Color', col)
    bump = g.n('ShaderNodeBump', Strength=0.6, Distance=0.02)
    g.set(bump, 'Height', mats._math(g, 'ADD', vor.outputs['Distance'], mats._math(g, 'MULTIPLY', n1.outputs['Fac'], 2.0)))
    g.set(bsdf, 'Normal', bump.outputs['Normal'])
    out = g.n('ShaderNodeOutputMaterial'); g.link(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return m


def _mat_emit(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True
    g = mats.G(m)
    tc = g.n('ShaderNodeTexCoord')
    sep = g.n('ShaderNodeSeparateXYZ', Vector=tc.outputs['Generated'])
    n = mats._noise(g, 6, 4, 0.6, tc.outputs['Object'])
    hot = mats._ramp(g, mats._math(g, 'ADD', sep.outputs['Z'], mats._math(g, 'MULTIPLY', n.outputs['Fac'], 0.5)), 0.3, 1.2,
                     (1.0, 0.55, 0.12, 1), (0.6, 0.06, 0.0, 1))
    em = g.n('ShaderNodeEmission', Strength=strength); g.set(em, 'Color', hot)
    tr = g.n('ShaderNodeBsdfTransparent')
    mix = g.n('ShaderNodeMixShader')
    g.set(mix, 'Fac', mats._ramp(g, mats._math(g, 'ADD', sep.outputs['Z'], mats._math(g, 'MULTIPLY', n.outputs['Fac'], 0.6)), 0.75, 1.1, (1, 1, 1, 1), (0, 0, 0, 1)))
    g.link(tr.outputs[0], mix.inputs[1]); g.link(em.outputs[0], mix.inputs[2])
    out = g.n('ShaderNodeOutputMaterial'); g.link(mix.outputs[0], out.inputs['Surface'])
    return m


def _rock(at, r, mat, seed):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r)
    rg = random.Random(seed)
    sq = (rg.uniform(0.8, 1.3), rg.uniform(0.8, 1.3), rg.uniform(0.45, 0.8))
    for v in bm.verts:
        v.co = Vector((v.co.x * sq[0], v.co.y * sq[1], max(-0.2 * r, v.co.z * sq[2])))
    me = bpy.data.meshes.new('rock'); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('rock', me)); me.materials.append(mat)
    tex = bpy.data.textures.new('rockn', 'VORONOI'); tex.noise_scale = r * 0.9
    o = apply_mod(o, 'DISPLACE', texture=tex, strength=r * 0.25)
    o.location = at; o.rotation_euler = (0, 0, rg.uniform(0, 6.3))
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def campfire(focus=(0, 0, 1.0), cam=(0.9, -6.2, 1.35), lens=50, res=(1000, 1250), samples=64, fog=0.02,
             fire=(0.35, -2.4, 0.0), seed=3, subjects=None):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'
    s.cycles.samples = samples; s.cycles.use_denoising = True
    s.cycles.max_bounces = 6; s.cycles.volume_bounces = 1
    s.render.resolution_x, s.render.resolution_y = res
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    s.view_settings.exposure = 0.35
    w = bpy.data.worlds.new('night'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.006, 0.008, 0.014, 1)
    rg = random.Random(seed)
    # camera
    c = bpy.data.cameras.new('cam'); c.lens = lens
    c.dof.use_dof = True; c.dof.aperture_fstop = 2.8
    co = link(bpy.data.objects.new('cam', c)); co.location = cam
    d = Vector(focus) - Vector(cam)
    co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    c.dof.focus_distance = d.length
    s.camera = co
    # ground
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    gnd = bpy.context.active_object
    gnd = apply_mod(gnd, 'SUBSURF', subdivision_type='SIMPLE', levels=7, render_levels=7)
    tex = bpy.data.textures.new('gn', 'CLOUDS'); tex.noise_scale = 0.9
    gnd = apply_mod(gnd, 'DISPLACE', texture=tex, strength=0.06, mid_level=0.5)
    gnd.data.materials.append(_mat_ground())
    rock_m = _mat_ground()
    fx, fy, _ = fire
    # fire ring and scattered rocks
    for i in range(11):
        a = i * math.tau / 11 + rg.uniform(-0.1, 0.1)
        _rock((fx + math.cos(a) * 0.42, fy + math.sin(a) * 0.42, 0.02), rg.uniform(0.07, 0.11), rock_m, rg.randint(0, 999))
    for i in range(26):
        x, y = rg.uniform(-5, 5), rg.uniform(-5.5, 4)
        if abs(x) < 1.2 and -1.0 < y < 1.0:
            continue
        _rock((x, y, 0.0), rg.uniform(0.08, 0.45) * (1.6 if y < -3.5 else 1), rock_m, rg.randint(0, 999))
    # logs
    wood = mats.make('wood', 'logs', '#2a1b12', wear=0.3, dirt=0.5)
    char = mats.make('metal_painted', 'char', '#0c0908', wear=0.0, dirt=0.0, rough=0.95)
    for i in range(6):
        a = i * math.tau / 6
        bpy.ops.mesh.primitive_cylinder_add(radius=0.045, depth=0.62, location=(fx + math.cos(a) * 0.13, fy + math.sin(a) * 0.13, 0.17),
                                            rotation=(math.radians(62) * math.sin(a), -math.radians(62) * math.cos(a), 0))
        lg = bpy.context.active_object; lg.data.materials.append(char if i % 2 else wood)
    # flames: noisy cones with a hot-to-dark emission, then lights
    fm = _mat_emit('flame', (1, 0.5, 0.1), 14.0)
    for i in range(7):
        h = rg.uniform(0.35, 0.65)
        bpy.ops.mesh.primitive_cone_add(radius1=rg.uniform(0.07, 0.12), radius2=0.0, depth=h,
                                        location=(fx + rg.uniform(-0.08, 0.08), fy + rg.uniform(-0.08, 0.08), 0.12 + h / 2),
                                        rotation=(rg.uniform(-0.25, 0.25), rg.uniform(-0.25, 0.25), 0), vertices=16)
        f = bpy.context.active_object
        f = apply_mod(f, 'SUBSURF', levels=2, render_levels=2)
        tex = bpy.data.textures.new('fl', 'CLOUDS'); tex.noise_scale = 0.08
        f = apply_mod(f, 'DISPLACE', texture=tex, strength=0.05)
        f.data.materials.append(fm)
    def light(name, kind, energy, color, loc, size=0.3, rot=None):
        L = bpy.data.lights.new(name, kind); L.energy = energy; L.color = color
        if kind == 'AREA':
            L.size = size
        else:
            L.shadow_soft_size = size
        o = link(bpy.data.objects.new(name, L)); o.location = loc
        if rot:
            o.rotation_euler = rot
        return o
    light('fire', 'POINT', 300, (1.0, 0.6, 0.32), (fx, fy, 0.45), size=0.25)
    light('fire_low', 'POINT', 120, (1.0, 0.35, 0.08), (fx, fy, 0.15), size=0.2)
    # soft warm bounce from behind the camera: something for metal to reflect
    light('bounce', 'AREA', 2, (1.0, 0.6, 0.35), (cam[0], cam[1] - 1.0, 1.6), size=4.0, rot=(math.radians(80), 0, 0))
    moon = light('moon', 'SUN', 1.7, (0.55, 0.65, 1.0), (0, 0, 10), rot=(math.radians(50), 0, math.radians(-35)))
    moon.data.angle = math.radians(2)
    rim = light('rim', 'AREA', 1800, (0.6, 0.7, 1.0), (focus[0] - 1.6, focus[1] + 2.6, 2.6), size=1.6)
    rim.rotation_euler = (Vector(focus) - rim.location).to_track_quat('-Z', 'Y').to_euler()
    rim2 = light('rim2', 'AREA', 1400, (0.6, 0.7, 1.0), (focus[0] + 1.8, focus[1] + 2.2, 2.2), size=1.2)
    rim2.rotation_euler = (Vector(focus) - rim2.location).to_track_quat('-Z', 'Y').to_euler()
    if subjects:                 # rims light only the figures (light linking), never the ground or fog
        coll = bpy.data.collections.new('subjects')
        for o in subjects:
            coll.objects.link(o)
        for r_ in (rim, rim2):
            r_.light_linking.receiver_collection = coll
    # wall behind: big stone blocks, a gate gap
    wall_m = mats.make('metal_painted', 'wall', '#040404', wear=0.5, dirt=0.9, rough=0.95, scale=0.3)
    for i in range(14):
        x = -7 + i * 1.05 + rg.uniform(-0.05, 0.05)
        if 0.2 < x < 2.2:
            continue
        hgt = rg.uniform(2.8, 4.2)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, 5.2 + rg.uniform(-0.1, 0.1), hgt / 2), scale=(1.0, 0.8, hgt))
        bpy.context.active_object.data.materials.append(wall_m)
    # ground fog
    if fog:
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 1.5), scale=(30, 30, 3))
        fogo = bpy.context.active_object
        fm2 = bpy.data.materials.new('fog'); fm2.use_nodes = True
        nt = fm2.node_tree; nt.nodes.clear()
        pv = nt.nodes.new('ShaderNodeVolumePrincipled'); pv.inputs['Density'].default_value = fog
        pv.inputs['Color'].default_value = (0.6, 0.65, 0.75, 1)
        out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(pv.outputs[0], out.inputs['Volume'])
        fogo.data.materials.append(fm2)
    return co
