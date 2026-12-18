"""Hero stage: a night camp in a ruined town, lit by one campfire (key art, comparisons, store shots).

    campfire(focus=(0, 0, 1.0), cam=(0.9, -6.2, 1.35), lens=50, res=(1000, 1250), samples=64, fog=0.025)

A warm fire key low on one side, a cold moon raking from high behind, a weak cool fill, two cold rims
behind the figure, thin ground fog (knobs: FORGE_FIRE, FORGE_MOON, FORGE_RIM, FORGE_FILL). The set: a
broken brick town wall behind the figure, a timber-framed house front to the right, a far tower
against a clouded night sky; packed dirt with gravel, pebbles, dead grass tufts, sticks, fallen
bricks and split rocks; a log fire with flame tongues, glowing coals and embers. Cycles, CPU.
Everything here is built from code like the models; each material kind is one merged mesh."""
import math
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler, noise
from .util import link, apply_mod
from . import mats


# ---------------------------------------------------------------- materials

def _out(g, shader):
    out = g.n('ShaderNodeOutputMaterial'); g.link(shader, out.inputs['Surface'])


def _mat_ground():
    """Packed dirt: two scales of soil colour, gravel cells, damp dark patches, fine grit."""
    m = bpy.data.materials.new('ground'); m.use_nodes = True
    g = mats.G(m)
    tc = g.n('ShaderNodeTexCoord'); o = tc.outputs['Object']
    big = mats._noise(g, 0.35, 6, 0.6, o).outputs['Fac']
    mid = mats._noise(g, 2.2, 6, 0.6, mats._warp(g, o, 0.4, 0.8)).outputs['Fac']
    col = mats._mix(g, mats.rgb('#2b231c'), mats.rgb('#120e0b'), mats._ramp(g, mid, 0.35, 0.7))
    col = mats._mix(g, col, mats.rgb('#332c25'), mats._mul(g, mats._ramp_f(g, big, 0.55, 0.75), 0.6))
    # gravel: voronoi cells, each its own grey-brown, only where the gravel patches are
    vor = g.n('ShaderNodeTexVoronoi', Scale=55.0); g.set(vor, 'Vector', o)
    stone = mats._f(g, mats._ramp(g, vor.outputs['Distance'], 0.12, 0.3, (1, 1, 1, 1), (0, 0, 0, 1)))
    patch = mats._ramp_f(g, mats._noise(g, 1.1, 4, 0.6, o).outputs['Fac'], 0.42, 0.62)
    gmask = mats._mul(g, stone, mats._add(g, 0.25, patch))
    gcol = mats._mix(g, mats.rgb('#3c3631'), mats.rgb('#1e1b19'), mats._f(g, vor.outputs['Color']))
    col = mats._mix(g, col, gcol, gmask)
    damp = mats._ramp_f(g, mats._noise(g, 0.6, 4, 0.5, mats._warp(g, o, 0.6, 0.4)).outputs['Fac'], 0.58, 0.7)
    col = mats._mix(g, col, mats.rgb('#0b0807'), mats._mul(g, damp, 0.6))
    grit = mats._noise(g, 90, 2, 0.6, o).outputs['Fac']
    col = mats._mix(g, col, mats.rgb('#3a332b'), mats._mul(g, mats._ramp_f(g, grit, 0.62, 0.72), 0.5))
    r = mats._add(g, 0.95, mats._mul(g, damp, -0.35), mats._mul(g, gmask, -0.12))
    bsdf = g.n('ShaderNodeBsdfPrincipled', Roughness=r)
    g.set(bsdf, 'Base Color', col)
    bump = g.n('ShaderNodeBump', Strength=0.5, Distance=0.02)
    g.set(bump, 'Height', mats._add(g, mats._mul(g, gmask, 0.8), mats._mul(g, mid, 1.0), mats._mul(g, grit, 0.25)))
    g.set(bsdf, 'Normal', bump.outputs['Normal'])
    _out(g, bsdf.outputs['BSDF'])
    return m


def _mat_rock(name='rock', tone='#3d3934'):
    """Weathered field stone: grey-brown, mineral flecks, soot low down, grime in the cracks."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    g = mats.G(m)
    tc = g.n('ShaderNodeTexCoord'); o = tc.outputs['Object']
    base = mats.rgb(tone)
    mott = mats._noise(g, 3.0, 6, 0.65, mats._warp(g, o, 0.3, 1.5)).outputs['Fac']
    col = mats._mix(g, mats._tint(base, 0.55), mats._tint(base, 1.35), mott)
    fleck = mats._ramp_f(g, mats._noise(g, 60, 2, 0.5, o).outputs['Fac'], 0.64, 0.7)
    col = mats._mix(g, col, mats._tint(base, 1.9), mats._mul(g, fleck, 0.6))
    cr = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=7.0); g.set(cr, 'Vector', mats._warp(g, o, 0.2, 3))
    crack = mats._f(g, mats._ramp(g, cr.outputs['Distance'], 0.0, 0.03, (1, 1, 1, 1), (0, 0, 0, 1)))
    ao = g.n('ShaderNodeAmbientOcclusion', Distance=0.12)
    grime = mats._add(g, mats._mul(g, mats._math(g, 'SUBTRACT', 1.0, ao.outputs['AO']), 1.5), mats._mul(g, crack, 0.8))
    col = mats._mix(g, col, mats.rgb('#0d0a08'), grime)
    bsdf = g.n('ShaderNodeBsdfPrincipled', Roughness=mats._add(g, 0.78, mats._mul(g, mott, 0.15)))
    g.set(bsdf, 'Base Color', col)
    bump = g.n('ShaderNodeBump', Strength=0.6, Distance=0.02)
    g.set(bump, 'Height', mats._add(g, mott, mats._mul(g, mats._noise(g, 25, 3, 0.6, o).outputs['Fac'], 0.3), mats._mul(g, crack, -0.6)))
    g.set(bsdf, 'Normal', bump.outputs['Normal'])
    _out(g, bsdf.outputs['BSDF'])
    return m


def _mat_brick():
    """Old town masonry: ashlar blocks of uneven tone, recessed mortar, chipped arrises, rain streaks
    and soot running down from the broken top, grime in the joints."""
    m = bpy.data.materials.new('brick'); m.use_nodes = True
    g = mats.G(m)
    tc = g.n('ShaderNodeTexCoord'); o = tc.outputs['Object']
    sep = g.n('ShaderNodeSeparateXYZ', Vector=o)
    uv = g.n('ShaderNodeCombineXYZ'); g.set(uv, 'X', mats._add(g, sep.outputs['X'], sep.outputs['Y'])); g.set(uv, 'Y', sep.outputs['Z'])
    wuv = mats._warp(g, uv.outputs[0], 0.03, 3)
    br = g.n('ShaderNodeTexBrick', Scale=1.0, _offset=0.5, _squash=1.0)
    g.set(br, 'Vector', wuv)
    g.set(br, 'Brick Width', 0.44); g.set(br, 'Row Height', 0.21)
    g.set(br, 'Mortar Size', 0.008); g.set(br, 'Mortar Smooth', 0.7)
    g.set(br, 'Bias', -0.3)
    g.set(br, 'Color1', mats.rgb('#3a3632')); g.set(br, 'Color2', mats.rgb('#1c1a18'))
    g.set(br, 'Mortar', mats.rgb('#0e0c0b'))
    col = br.outputs['Color']
    mortar = br.outputs['Fac']
    mott = mats._noise(g, 4.0, 6, 0.6, o).outputs['Fac']
    col = mats._mix(g, col, mats._tint(mats.rgb('#3a3632'), 0.5), mats._mul(g, mats._ramp_f(g, mott, 0.4, 0.75), 0.7))
    big = mats._noise(g, 0.6, 4, 0.6, o).outputs['Fac']          # whole stretches of wall darker / sootier
    col = mats._mix(g, col, mats.rgb('#0a0908'), mats._mul(g, mats._ramp_f(g, big, 0.4, 0.7), 0.6))
    streak = mats._noise(g, 3.0, 5, 0.6, mats._vmul(g, o, (6.0, 6.0, 0.25))).outputs['Fac']
    col = mats._mix(g, col, mats.rgb('#0c0a09'), mats._mul(g, mats._ramp_f(g, streak, 0.5, 0.72), 0.75))
    chip = mats._ramp_f(g, mats._noise(g, 14, 4, 0.7, o).outputs['Fac'], 0.6, 0.66)
    col = mats._mix(g, col, mats.rgb('#5a554e'), mats._mul(g, chip, 0.4))
    ao = g.n('ShaderNodeAmbientOcclusion', Distance=0.25)
    col = mats._mix(g, col, mats.rgb('#070606'), mats._mul(g, mats._math(g, 'SUBTRACT', 1.0, ao.outputs['AO']), 1.3))
    bsdf = g.n('ShaderNodeBsdfPrincipled', Roughness=0.9)
    g.set(bsdf, 'Base Color', col)
    bump = g.n('ShaderNodeBump', Strength=0.45, Distance=0.03)
    g.set(bump, 'Height', mats._add(g, mats._mul(g, mortar, -0.7), mats._mul(g, mott, 0.35), mats._mul(g, chip, -0.4),
                                    mats._mul(g, mats._noise(g, 40, 3, 0.6, o).outputs['Fac'], 0.15)))
    g.set(bsdf, 'Normal', bump.outputs['Normal'])
    _out(g, bsdf.outputs['BSDF'])
    return m


def _mat_grass():
    m = bpy.data.materials.new('dead_grass'); m.use_nodes = True
    g = mats.G(m)
    tc = g.n('ShaderNodeTexCoord')
    n = mats._noise(g, 6, 3, 0.5, tc.outputs['Object']).outputs['Fac']
    gen = g.n('ShaderNodeSeparateXYZ', Vector=tc.outputs['Object'])
    tip = mats._ramp_f(g, gen.outputs['Z'], 0.02, 0.25)
    col = mats._mix(g, mats.rgb('#1d170f'), mats.rgb('#5e4f34'), mats._mul(g, mats._add(g, mats._mul(g, n, 0.6), tip), 0.75))
    bsdf = g.n('ShaderNodeBsdfPrincipled', Roughness=0.75)
    g.set(bsdf, 'Base Color', col)
    _out(g, bsdf.outputs['BSDF'])
    return m


def _mat_flame():
    """Flame tongues: white-gold core to orange to dark red tips, thinning to nothing at the top."""
    m = bpy.data.materials.new('flame'); m.use_nodes = True
    g = mats.G(m)
    tc = g.n('ShaderNodeTexCoord')
    sep = g.n('ShaderNodeSeparateXYZ', Vector=tc.outputs['Generated'])
    n = mats._noise(g, 5, 4, 0.6, mats._vmul(g, tc.outputs['Object'], (1.0, 1.0, 0.5))).outputs['Fac']
    h = mats._add(g, sep.outputs['Z'], mats._mul(g, n, 0.45))
    r = g.n('ShaderNodeValToRGB')
    els = r.color_ramp.elements
    els[0].position = 0.25; els[0].color = (1.0, 0.62, 0.22, 1)
    els[1].position = 0.95; els[1].color = (0.45, 0.04, 0.0, 1)
    e = els.new(0.55); e.color = (0.95, 0.3, 0.03, 1)
    g.set(r, 'Fac', h)
    em = g.n('ShaderNodeEmission', Strength=7.0); g.set(em, 'Color', r.outputs['Color'])
    tr = g.n('ShaderNodeBsdfTransparent')
    mix = g.n('ShaderNodeMixShader')
    g.set(mix, 'Fac', mats._ramp(g, h, 0.8, 1.15, (1, 1, 1, 1), (0, 0, 0, 1)))
    g.link(tr.outputs[0], mix.inputs[1]); g.link(em.outputs[0], mix.inputs[2])
    _out(g, mix.outputs[0])
    return m


def _mat_coals():
    """Charred wood and coals: black crust with orange heat glowing in the cracks."""
    m = bpy.data.materials.new('coals'); m.use_nodes = True
    g = mats.G(m)
    tc = g.n('ShaderNodeTexCoord'); o = tc.outputs['Object']
    cr = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=38.0); g.set(cr, 'Vector', mats._warp(g, o, 0.02, 20))
    crack = mats._f(g, mats._ramp(g, cr.outputs['Distance'], 0.0, 0.03, (1, 1, 1, 1), (0, 0, 0, 1)))
    sep = g.n('ShaderNodeSeparateXYZ', Vector=o)
    # heat lives low in the heart of the fire: cracks glow near the ground, the log tops are char
    low = mats._f(g, mats._ramp(g, sep.outputs['Z'], 0.02, 0.16, (1, 1, 1, 1), (0, 0, 0, 1)))
    heat = mats._mul(g, mats._mul(g, crack, low), mats._ramp_f(g, mats._noise(g, 6, 3, 0.5, o).outputs['Fac'], 0.35, 0.55))
    bsdf = g.n('ShaderNodeBsdfPrincipled', Roughness=0.9)
    g.set(bsdf, 'Base Color', mats._mix(g, mats.rgb('#0b0908'), mats.rgb('#2a2522'), mats._ramp_f(g, mats._noise(g, 30, 3, 0.6, o).outputs['Fac'], 0.55, 0.75)))
    g.set(bsdf, 'Emission Color', (1.0, 0.3, 0.04, 1))
    g.set(bsdf, 'Emission Strength', mats._mul(g, heat, 4.0))
    bump = g.n('ShaderNodeBump', Strength=0.6, Distance=0.01); g.set(bump, 'Height', mats._mul(g, crack, -1.0))
    g.set(bsdf, 'Normal', bump.outputs['Normal'])
    _out(g, bsdf.outputs['BSDF'])
    return m


def _mat_glow(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = color; em.inputs['Strength'].default_value = strength
    out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0], out.inputs['Surface'])
    return m


# ---------------------------------------------------------------- geometry

class _Batch:
    """Many small pieces in one mesh (fast to build and to render)."""

    def __init__(self, name, mat, smooth=False):
        self.bm = bmesh.new(); self.name = name; self.mat = mat; self.smooth = smooth

    def box(self, at, size, rot=(0, 0, 0)):
        M = Matrix.Translation(at) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))
        return bmesh.ops.create_cube(self.bm, size=1.0, matrix=M)['verts']

    def cyl(self, at, r, depth, rot=(0, 0, 0), seg=8, r2=None):
        M = Matrix.Translation(at) @ Euler(rot).to_matrix().to_4x4()
        return bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2,
                                     depth=depth, matrix=M)['verts']

    def rock(self, at, r, rg, flat=0.6, cuts=3, subdiv=2):
        """A split field stone: a lumpy sphere sliced by a few fracture planes, flattened, sunk a bit."""
        bm = self.bm
        vs = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)['verts']
        sq = Vector((rg.uniform(0.8, 1.3), rg.uniform(0.75, 1.2), flat * rg.uniform(0.8, 1.2)))
        off = Vector((rg.uniform(-50, 50), rg.uniform(-50, 50), rg.uniform(-50, 50)))
        for v in vs:
            d = noise.noise(v.co * 1.6 + off) * 0.22 + noise.noise(v.co * 4.0 + off) * 0.06
            v.co = Vector((v.co.x * sq.x, v.co.y * sq.y, v.co.z * sq.z)) * (1 + d)
        for _ in range(cuts):
            nrm = Vector((rg.uniform(-1, 1), rg.uniform(-1, 1), rg.uniform(-0.2, 1))).normalized()
            faces = {f for v in vs if v.is_valid for f in v.link_faces}
            edges = {e for f in faces for e in f.edges}
            geom = list({v for v in vs if v.is_valid}) + list(edges) + list(faces)
            res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=nrm * rg.uniform(0.55, 0.8), plane_no=nrm, clear_outer=True)
            cut_e = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge) and e.is_valid]
            new = bmesh.ops.holes_fill(bm, edges=cut_e, sides=0)['faces']
            for f in new:
                f.smooth = False
            vs = [v for v in vs if v.is_valid] + [v for f in new for v in f.verts]
            vs = list({v for v in vs if v.is_valid})
        rot = Euler((rg.uniform(-0.2, 0.2), rg.uniform(-0.2, 0.2), rg.uniform(0, 6.3))).to_matrix()
        for v in vs:
            v.co = rot @ (v.co * r) + Vector(at)
        for f in {f for v in vs for f in v.link_faces}:
            if self.smooth and len(f.verts) == 3:
                f.smooth = True

    def finish(self):
        me = bpy.data.meshes.new(self.name); self.bm.to_mesh(me); self.bm.free()
        o = link(bpy.data.objects.new(self.name, me)); me.materials.append(self.mat)
        return o


def _grass_tuft(b, at, rg, size=1.0):
    bm = b.bm
    for _ in range(rg.randint(9, 16)):
        a = rg.uniform(0, math.tau)
        h = rg.uniform(0.07, 0.24) * size
        lean = rg.uniform(0.2, 0.9)
        base = Vector(at) + Vector((math.cos(a), math.sin(a), 0)) * rg.uniform(0, 0.04) * size
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0)) * rg.uniform(0.004, 0.008)
        mid = base + d * h * lean * 0.35 + Vector((0, 0, h * 0.55))
        tip = base + d * h * lean + Vector((0, 0, h * (0.95 - 0.4 * lean)))
        v = [bm.verts.new(p) for p in (base - side, base + side, mid + side * 0.6, mid - side * 0.6, tip)]
        bm.faces.new((v[0], v[1], v[2], v[3])); bm.faces.new((v[3], v[2], v[4]))


def _wall(b, x0, x1, y, h_at, rg, thick=0.55, course=0.21, brick=0.44):
    """A masonry wall whose top is broken: solid core up to a ragged course line, loose blocks above."""
    x = x0
    while x < x1:
        w = min(brick * rg.choice((0.5, 1.0, 1.0)), x1 - x)
        h = max(course, round(h_at(x + w / 2) / course) * course)
        b.box((x + w / 2, y, h / 2), (w, thick, h))
        # a few loose blocks on the broken top, staggered and knocked askew
        top = h
        for k in range(rg.choice((0, 0, 1, 1, 2))):
            ww = brick * rg.uniform(0.45, 0.95)
            b.box((x + w / 2 + rg.uniform(-0.1, 0.1), y + rg.uniform(-0.12, 0.12), top + course / 2),
                  (ww, thick * rg.uniform(0.5, 0.9), course * 0.95), rot=(0, rg.uniform(-0.12, 0.12), rg.uniform(-0.15, 0.15)))
            top += course
        x += w


import os
RIM = float(os.environ.get('FORGE_RIM', 1.5))
MOON = float(os.environ.get('FORGE_MOON', 1.0))
FIRE = float(os.environ.get('FORGE_FIRE', 0.55))
FILL = float(os.environ.get('FORGE_FILL', 0.5))
LEGS = float(os.environ.get('FORGE_LEGS', 0.25))            # warm fire spill on the legs (figures only)
SKIN_LIGHT = float(os.environ.get('FORGE_SKIN_RIM', 0.06))  # share of the rims that bare skin takes
FEET_RIM = float(os.environ.get('FORGE_FEET_RIM', 0.15))  # share of the rims that feet gear takes (plates over lit ground glared white)
HEAD_KEY = float(os.environ.get('FORGE_HEAD_KEY', 0.5))   # hard raking key on the head only (carves scars and sockets)
HAIR_RIM = float(os.environ.get('FORGE_HAIR_RIM', 0.45))  # share of the rims that hair takes (D2's cold hair edge)
SKIN_FILL = float(os.environ.get('FORGE_SKIN_FILL', 0.1))   # share of the fill that bare skin takes


def campfire(focus=(0, 0, 1.0), cam=(0.9, -6.2, 1.35), lens=50, res=(1000, 1250), samples=64, fog=0.02,
             fire=(0.35, -2.4, 0.0), seed=3, subjects=None, skin=None, hair=None, feet=None, knees=None, head_at=None):
    """subjects: the figure's gear meshes; skin: its bare-skin meshes (face, hair, eyes). The cold rims
    and the fill are tuned for dark iron and cloth; pale skin takes a fraction of them (SKIN_LIGHT), so
    the face is modelled by the fire key instead of washed flat white."""
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'
    s.cycles.samples = samples; s.cycles.use_denoising = True
    s.cycles.max_bounces = 6; s.cycles.volume_bounces = 1
    s.render.resolution_x, s.render.resolution_y = res
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    s.view_settings.exposure = 0.35
    rg = random.Random(seed)
    # night sky: the camera sees dim moonlit cloud banks over the roofs; the scene gets only a
    # faint cold ambient from it, so the fire and the moon do the lighting
    w = bpy.data.worlds.new('night'); s.world = w; w.use_nodes = True
    wg = mats.G(w)
    wt = wg.n('ShaderNodeTexCoord')
    dsep = wg.n('ShaderNodeSeparateXYZ', Vector=wt.outputs['Generated'])
    cl = mats._noise(wg, 2.2, 6, 0.6, mats._vmul(wg, wt.outputs['Generated'], (1.0, 1.0, 2.6))).outputs['Fac']
    clouds = mats._ramp(wg, cl, 0.42, 0.72, (0.006, 0.008, 0.013, 1), (0.05, 0.055, 0.065, 1))
    sky = mats._mix(wg, (0.004, 0.005, 0.009, 1), clouds, mats._ramp_f(wg, dsep.outputs['Z'], -0.05, 0.25))
    bg_cam = wg.n('ShaderNodeBackground', Strength=1.0); wg.set(bg_cam, 'Color', sky)
    bg_amb = wg.n('ShaderNodeBackground', Strength=1.0); bg_amb.inputs['Color'].default_value = (0.006, 0.008, 0.014, 1)
    lp = wg.n('ShaderNodeLightPath')
    wmix = wg.n('ShaderNodeMixShader'); wg.set(wmix, 'Fac', lp.outputs['Is Camera Ray'])
    wg.link(bg_amb.outputs[0], wmix.inputs[1]); wg.link(bg_cam.outputs[0], wmix.inputs[2])
    wo = wg.n('ShaderNodeOutputWorld'); wg.link(wmix.outputs[0], wo.inputs['Surface'])
    # camera
    c = bpy.data.cameras.new('cam'); c.lens = lens
    c.dof.use_dof = True; c.dof.aperture_fstop = 2.8
    co = link(bpy.data.objects.new('cam', c)); co.location = cam
    d = Vector(focus) - Vector(cam)
    co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    c.dof.focus_distance = d.length
    s.camera = co
    # ground: gently uneven dirt
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    gnd = bpy.context.active_object
    gnd = apply_mod(gnd, 'SUBSURF', subdivision_type='SIMPLE', levels=7, render_levels=7)
    tex = bpy.data.textures.new('gn', 'CLOUDS'); tex.noise_scale = 0.9
    gnd = apply_mod(gnd, 'DISPLACE', texture=tex, strength=0.06, mid_level=0.5)
    gnd.data.materials.append(_mat_ground())
    fx, fy, _ = fire
    clear = lambda x, y, r=0.9: (x * x + (y * 1.3) ** 2) < r * r            # keep the figure's feet clear
    # rocks: a fire ring, field stones (bigger toward the camera), rubble along the wall foot
    rocks = _Batch('rocks', _mat_rock(), smooth=True)
    for i in range(10):
        a = i * math.tau / 10 + rg.uniform(-0.12, 0.12)
        rocks.rock((fx + math.cos(a) * 0.42, fy + math.sin(a) * 0.42, 0.01), rg.uniform(0.06, 0.1), rg, flat=0.65)
    for i in range(30):
        x, y = rg.uniform(-5, 5), rg.uniform(-5.5, 4)
        if clear(x, y, 1.3) or (abs(x - fx) < 0.7 and abs(y - fy) < 0.7):
            continue
        rocks.rock((x, y, -0.02), rg.uniform(0.07, 0.35) * (1.7 if y < -3.5 else 1), rg)
    for i in range(16):
        rocks.rock((rg.uniform(-6, 6), 4.7 + rg.uniform(-0.4, 0.2), 0.0), rg.uniform(0.12, 0.32), rg, flat=0.5)
    rocks.finish()
    # pebbles and gravel: small, many, one mesh
    peb = _Batch('pebbles', _mat_rock('pebble', '#46403a'))
    for i in range(420):
        if i < 160:              # thicker round the camp, where boots kicked the gravel about
            a, rr = rg.uniform(0, math.tau), rg.uniform(0.4, 2.2)
            x, y = math.cos(a) * rr, math.sin(a) * rr * 0.8
        else:
            x, y = rg.uniform(-4.5, 4.5), rg.uniform(-5, 4.5)
        if clear(x, y, 0.45):
            continue
        peb.rock((x, y, 0.0), rg.uniform(0.012, 0.04), rg, flat=0.5, cuts=1, subdiv=1)
    for i in range(70):
        x, y = rg.uniform(-4.5, 4.5), rg.uniform(-4.5, 4.5)
        if not clear(x, y, 0.5):
            peb.rock((x, y, 0.0), rg.uniform(0.03, 0.07), rg, cuts=1, subdiv=1)
    peb.finish()
    # dead grass: tufts at the wall foot, round rocks, along the edges of the camp
    grass = _Batch('grass', _mat_grass())
    for i in range(110):
        if i < 45:
            x, y = rg.uniform(-5, 5), rg.uniform(4.0, 4.9)
        else:
            x, y = rg.uniform(-4, 4), rg.uniform(-4.5, 3.8)
            if clear(x, y, 1.1) or (abs(x - fx) < 0.8 and abs(y - fy) < 0.8):
                continue
        _grass_tuft(grass, (x, y, 0.0), rg, size=rg.uniform(0.8, 1.6))
    grass.finish()
    # debris: sticks, a broken plank or two, fallen blocks
    wood = mats.make('wood', 'debris_wood', '#2e2219', wear=0.4, dirt=0.6)
    sticks = _Batch('sticks', wood)
    for i in range(26):
        x, y = rg.uniform(-3.5, 3.5), rg.uniform(-4, 3.5)
        if clear(x, y, 0.6):
            continue
        sticks.cyl((x, y, 0.012), rg.uniform(0.006, 0.014), rg.uniform(0.2, 0.6), rot=(math.pi / 2, 0, rg.uniform(0, 6.3)), seg=5)
    for i in range(5):
        x, y = rg.uniform(-3, 3), rg.uniform(1.5, 4.3)
        sticks.box((x, y, 0.02), (rg.uniform(0.6, 1.2), 0.14, 0.03), rot=(rg.uniform(-0.1, 0.1), rg.uniform(-0.15, 0.15), rg.uniform(0, 6.3)))
    # a stack of split logs by the house
    for i, (lx, lz) in enumerate(((0, 0.11), (0.21, 0.11), (0.42, 0.11), (0.1, 0.3), (0.31, 0.3), (0.2, 0.49))):
        sticks.cyl((2.9 + lx, 2.7 + rg.uniform(-0.05, 0.05), lz), 0.1, 1.0, rot=(math.pi / 2, 0, 0.3), seg=9)
    sticks.finish()
    # the town: a broken wall behind the camp, a timber-framed house front to the right, a far tower
    brick = _mat_brick()
    walls = _Batch('walls', brick)
    def h_wall(x):                       # tall where it stands, slumped into a breach behind the camp
        breach = 1.9 * math.exp(-((x - 0.9) / 1.5) ** 2)
        return 3.1 + 0.35 * noise.noise(Vector((x * 0.7, 0.3, 0.1))) - breach + rg.uniform(-0.15, 0.15)
    _wall(walls, -8.0, 2.4, 5.2, h_wall, rg)
    walls.box((2.6, 5.1, 2.4), (0.7, 0.75, 4.8))                               # a buttress where the house meets it
    _wall(walls, 2.9, 9.0, 5.9, lambda x: 4.9 + rg.uniform(-0.05, 0.05), rg, thick=0.5)
    _wall(walls, -0.6, 1.6, 16.0, lambda x: 6.6 + (0.6 if int((x + 1) * 2.4) % 2 else 0), rg, thick=2.2, brick=0.44)  # far tower, crenellated
    for i in range(14):                                                          # blocks fallen out of the breach
        x = 0.6 + rg.gauss(0, 0.9)
        walls.box((x, 4.6 + rg.uniform(-0.3, 0.3), 0.08), (0.42 * rg.uniform(0.5, 1), 0.22, 0.2),
                  rot=(rg.uniform(-0.3, 0.3), rg.uniform(-0.3, 0.3), rg.uniform(0, 6.3)))
    walls.finish()
    timber = mats.make('wood', 'timber', '#2a2018', wear=0.5, dirt=0.7, scale=0.6)
    beams = _Batch('beams', timber)
    beams.box((5.9, 5.55, 2.7), (6.0, 0.22, 0.24))                              # the house's floor beam
    beams.box((5.9, 5.55, 4.85), (6.0, 0.2, 0.2))                               # wall plate
    for px in (3.1, 4.6, 6.4):
        beams.box((px, 5.6, 3.8), (0.2, 0.18, 2.2))                             # upper-storey posts
    beams.box((3.85, 5.58, 3.8), (0.16, 0.16, 2.4), rot=(0, 0.62, 0))           # a brace
    beams.box((5.5, 5.45, 5.15), (6.4, 1.4, 0.06), rot=(0.35, 0, 0))           # broken eave boards
    beams.box((5.3, 5.82, 1.2), (1.0, 0.08, 1.9))                               # a dark door
    beams.box((5.5, 5.82, 3.8), (0.7, 0.08, 0.8))                               # shuttered window
    beams.finish()
    # the fire: logs in a cone, coals, flame tongues, embers, then the lights
    coals = _Batch('coals', _mat_coals(), smooth=True)
    for i in range(6):
        a = i * math.tau / 6 + 0.3
        coals.cyl((fx + math.cos(a) * 0.14, fy + math.sin(a) * 0.14, 0.15), 0.045, 0.62,
                  rot=(math.radians(62) * math.sin(a), -math.radians(62) * math.cos(a), 0), seg=8, r2=0.03)
    for i in range(24):
        a, rr = rg.uniform(0, math.tau), rg.uniform(0, 0.3)
        coals.rock((fx + math.cos(a) * rr, fy + math.sin(a) * rr, 0.01), rg.uniform(0.02, 0.05), rg, cuts=1, subdiv=1)
    coals.finish()
    fm = _mat_flame()
    for i in range(9):
        h = rg.uniform(0.4, 0.75) * (1.0 if i < 5 else 0.6)
        rr = 0.0 if i < 3 else rg.uniform(0.04, 0.12)
        a = rg.uniform(0, math.tau)
        bpy.ops.mesh.primitive_cone_add(radius1=rg.uniform(0.05, 0.1), radius2=0.0, depth=h,
                                        location=(fx + math.cos(a) * rr, fy + math.sin(a) * rr, 0.1 + h / 2),
                                        rotation=(rg.uniform(-0.3, 0.3), rg.uniform(-0.3, 0.3), 0), vertices=12)
        f = bpy.context.active_object
        f = apply_mod(f, 'SUBSURF', levels=2, render_levels=2)
        f = apply_mod(f, 'SIMPLE_DEFORM', deform_method='TWIST', angle=rg.uniform(-1.5, 1.5), deform_axis='Z')
        tex = bpy.data.textures.new('fl', 'CLOUDS'); tex.noise_scale = 0.06
        f = apply_mod(f, 'DISPLACE', texture=tex, strength=0.035)
        f.data.materials.append(fm)
    emb = _Batch('embers', _mat_glow('ember', (1.0, 0.38, 0.06, 1), 25.0))
    for i in range(16):
        hgt = 0.5 + rg.random() ** 1.5 * 1.1
        spread = 0.05 + hgt * 0.12
        emb.box((fx + rg.gauss(0, spread), fy + rg.gauss(0, spread), hgt), (0.004, 0.004, 0.004 + 0.008 * rg.random()),
                rot=(rg.uniform(0, 3), rg.uniform(0, 3), 0))
    emb.finish()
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
    light('fire', 'POINT', 300 * FIRE, (1.0, 0.58, 0.3), (fx, fy, 0.45), size=0.25)
    light('fire_low', 'POINT', 120 * FIRE, (1.0, 0.35, 0.08), (fx, fy, 0.15), size=0.2)
    # the fire's spill on the feet: a low warm panel at the fire aimed at the shins, so boots and greaves
    # catch the fire (the D2R campfire look) while the steel above stays cold grey. It was 4x stronger,
    # deep orange and aimed at the knees: on metallic iron that tinted the whole figure bronze.
    legs_at = Vector((fx, fy, 0.12)) + (Vector((focus[0], focus[1], 0.12)) - Vector((fx, fy, 0.12))).normalized() * 0.35
    fire_legs = light('fire_legs', 'AREA', 260 * FIRE * LEGS, (1.0, 0.6, 0.36), legs_at, size=0.4,
                      rot=(Vector((focus[0], focus[1], 0.3)) - legs_at).to_track_quat('-Z', 'Y').to_euler())
    fire_legs.data.spread = math.radians(70)
    # Night-key-art lighting: a warm fire key low on one side, a cold moon from high behind on the
    # other (it rakes the far side of the figure and leaves the wall faces toward the camera dark, so
    # the silhouette sits on black), a weak cool fill from the camera's other side so the shadow side
    # still reads, and two cold rims behind the figure that outline it.
    fd = Vector((fx, fy, 0)) - Vector(focus); fd.z = 0
    side = -1.0 if fd.x >= 0 else 1.0               # the moon and the fill come from the side away from the fire
    fill = light('fill', 'AREA', 70 * FILL, (0.62, 0.72, 1.0), (cam[0] + side * 2.2, cam[1] + 0.6, 2.2), size=3.0,
          rot=(Vector(focus) - Vector((cam[0] + side * 2.2, cam[1] + 0.6, 2.2))).to_track_quat('-Z', 'Y').to_euler())
    moon = light('moon', 'SUN', 1.7 * MOON, (0.55, 0.65, 1.0), (0, 0, 10),
                 rot=Vector((-side * 0.5, -0.75, -0.6)).to_track_quat('-Z', 'Y').to_euler())
    moon.data.angle = math.radians(2)
    # rims sit nearly straight behind the figure (opposite the camera), so they graze its outline;
    # further round to the side they flood a whole flank of the hood and pauldrons instead
    away = Vector((focus[0] - cam[0], focus[1] - cam[1], 0)).normalized()
    across = Vector((-away.y, away.x, 0))
    at = lambda u, dist, z: Vector(focus) + away * dist + across * u + Vector((0, 0, z - focus[2]))
    rim = light('rim', 'AREA', 1500 * RIM, (0.6, 0.72, 1.0), at(side * 1.5, 2.2, 2.0), size=0.8)
    rim.rotation_euler = (Vector(focus) - rim.location).to_track_quat('-Z', 'Y').to_euler()
    rim2 = light('rim2', 'AREA', 900 * RIM, (0.6, 0.72, 1.0), at(-side * 1.0, 2.6, 1.7), size=0.8)
    rim2.rotation_euler = (Vector(focus) - rim2.location).to_track_quat('-Z', 'Y').to_euler()
    if subjects or skin:         # rims light only the figures (light linking), never the ground or fog
        coll = bpy.data.collections.new('subjects')
        for o in subjects:
            coll.objects.link(o)
        for r_ in (rim, rim2, fire_legs):
            r_.light_linking.receiver_collection = coll
        if skin:                 # per-material balance: skin gets weak twins of the rims, the fill skips it
            skc = bpy.data.collections.new('skin')
            for o in list(skin) + list(hair or []):     # hair is pale too: same weak rims and fill
                skc.objects.link(o)
            for r_ in (rim, rim2):
                t = r_.copy(); t.data = r_.data.copy(); t.name = r_.name + '_skin'
                t.data.energy *= SKIN_LIGHT; link(t)
                t.light_linking.receiver_collection = skc
            fcoll = bpy.data.collections.new('fill_rx')       # fill: everything except the skin
            for o in list(skin) + list(hair or []):
                fcoll.objects.link(o)
            fill.light_linking.receiver_collection = fcoll
            for co_ in fcoll.collection_objects:
                co_.light_linking.link_state = 'EXCLUDE'
            fs = fill.copy(); fs.data = fill.data.copy(); fs.name = 'fill_skin'
            fs.data.energy *= SKIN_FILL; link(fs)
            fs.light_linking.receiver_collection = skc
        if hair:                 # hair: its own stronger cold rim twins, the silver edge on D2's necro
            hc = bpy.data.collections.new('hair')
            for o in hair:
                hc.objects.link(o)
            for r_ in (rim, rim2):
                t = r_.copy(); t.data = r_.data.copy(); t.name = r_.name + '_hair'
                t.data.energy *= HAIR_RIM; link(t)
                t.light_linking.receiver_collection = hc
        if feet or knees:        # feet gear: the warm fire spill in full, the cold rims at a small share;
            ftc = bpy.data.collections.new('feet')    # knee pads: the small rim share only (the spill
            for o in list(feet or []) + list(knees or []):  # is aimed at the shins and lit them up grey)
                ftc.objects.link(o)
            for r_ in (rim, rim2):
                t = r_.copy(); t.data = r_.data.copy(); t.name = r_.name + '_feet'
                t.data.energy *= FEET_RIM; link(t)
                t.light_linking.receiver_collection = ftc
            if feet:
                fc = bpy.data.collections.new('feet_only')
                for o in feet:
                    fc.objects.link(o)
                fl = fire_legs.copy(); fl.data = fire_legs.data.copy(); fl.name = 'fire_legs_feet'; link(fl)
                fl.light_linking.receiver_collection = fc
        if skin and head_at and HEAD_KEY > 0:
            # a hard, small key raking from high on the side away from the fire and a little in front:
            # it carves the brow, sunk sockets, cheekbones and scars like the D2 necro portrait, while the
            # fire keeps the other cheek warm. Head (skin) only, so the armour balance is untouched.
            hk_at = Vector(head_at) + across * (-side * 0.6) - away * 0.2 + Vector((0, 0, 0.55))
            hk = light('head_key', 'AREA', 22 * HEAD_KEY, (0.78, 0.85, 1.0), hk_at, size=0.12,
                       rot=(Vector(head_at) - hk_at).to_track_quat('-Z', 'Y').to_euler())
            # (not the hair: a key from above flattens strand hair into a bright cap; it keeps the rims)
            sko = bpy.data.collections.new('skin_only')
            for o in skin:
                sko.objects.link(o)
            hk.light_linking.receiver_collection = sko
        if not subjects:         # everything is skin-lit (a bare base body): an empty receiver collection
            for r_ in (rim, rim2, fire_legs):   # would light the whole scene, so the full rims go dark
                r_.data.energy = 0.0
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
