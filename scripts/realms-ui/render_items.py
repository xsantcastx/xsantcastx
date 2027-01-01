"""render_items.py: 3D pictures for the small things that only had a pixel icon (tools, blocks, fish, stones, papers).

    [RES=360] python render_items.py <poly haven dir> <out dir> [id ...]

Needs Blender's `bpy`. Each item is a few primitives, or a Poly Haven model (CC0), textured with Poly Haven stone, wood,
leather and cloth (CC0), lit like a painting against the dark. item_paintings.py crops and writes the finished files.
The Poly Haven dir holds `<model>/<model>.gltf` and `tex/<texture>_{d,n,r}.jpg` (1k).
"""
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix, noise

PH, OUT, ONLY = sys.argv[1], sys.argv[2], sys.argv[3:]
pi, sin, cos = math.pi, math.sin, math.cos


def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x < .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)


# ── materials ──
def mat(col='#888888', rough=.6, metal=0, tex=None, scale=1.0, glow=None, power=3, bump=.0, glass=0, mix=.6, bscale=12):
    m = bpy.data.materials.new('m'); m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links
    b = N['Principled BSDF']; b.inputs['Base Color'].default_value = rgb(col); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal; b.inputs['Transmission Weight'].default_value = glass
    co = N.new('ShaderNodeTexCoord')
    if tex:
        mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale,) * 3; L.new(co.outputs['Object'], mp.inputs[0])
        def img(s, cs):
            n = N.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(f'{PH}/tex/{tex}_{s}.jpg', check_existing=True)
            n.image.colorspace_settings.name = cs; n.projection = 'BOX'; n.projection_blend = .25; L.new(mp.outputs[0], n.inputs[0]); return n
        d, r = img('d', 'sRGB'), img('r', 'Non-Color')
        mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = mix
        L.new(d.outputs[0], mx.inputs[6]); mx.inputs[7].default_value = tuple(min(1, x * 1.6) for x in rgb(col)[:3]) + (1,)
        L.new(mx.outputs[2], b.inputs['Base Color']); L.new(r.outputs[0], b.inputs['Roughness'])
        bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .7; bp.inputs['Distance'].default_value = .05
        L.new(d.outputs[0], bp.inputs['Height']); L.new(bp.outputs[0], b.inputs['Normal'])
    elif bump:
        n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = bscale; n.inputs['Detail'].default_value = 8
        L.new(co.outputs['Object'], n.inputs['Vector']); bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump
        bp.inputs['Distance'].default_value = .08; L.new(n.outputs[0], bp.inputs['Height']); L.new(bp.outputs[0], b.inputs['Normal'])
        rp = N.new('ShaderNodeValToRGB'); rp.color_ramp.elements[0].position = .3; rp.color_ramp.elements[1].position = .75
        c = rgb(col); rp.color_ramp.elements[0].color = (c[0] * .35, c[1] * .35, c[2] * .35, 1); rp.color_ramp.elements[1].color = tuple(min(1, x * 1.35) for x in c[:3]) + (1,)
        L.new(n.outputs[0], rp.inputs[0]); L.new(rp.outputs[0], b.inputs['Base Color'])
    if glow:
        b.inputs['Emission Color'].default_value = rgb(glow); b.inputs['Emission Strength'].default_value = power * .32 if power > 1 else power * .22
    return m


def veined(col, glow, power=5, scale=2.2, width=.035, rough=.55, tex='rock_wall_02'):
    """Rock with lit cracks in it."""
    m = mat(col, rough, tex=tex, scale=.7); t = m.node_tree; N, L = t.nodes, t.links; b = N['Principled BSDF']
    v = N.new('ShaderNodeTexVoronoi'); v.feature = 'DISTANCE_TO_EDGE'; v.inputs['Scale'].default_value = scale
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3; co = N.new('ShaderNodeTexCoord')
    ad = N.new('ShaderNodeVectorMath'); ad.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Color'], ad.inputs[0]); ad.inputs[1].default_value = (.5,) * 3
    L.new(co.outputs['Object'], nz.inputs['Vector']); L.new(co.outputs['Object'], ad.inputs[2]); L.new(ad.outputs[0], v.inputs['Vector'])
    r = N.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].color = (power * .3,) * 3 + (1,); r.color_ramp.elements[1].color = (0, 0, 0, 1); r.color_ramp.elements[1].position = width
    L.new(v.outputs['Distance'], r.inputs[0]); L.new(r.outputs[0], b.inputs['Emission Strength']); b.inputs['Emission Color'].default_value = rgb(glow)
    return m


IRON = lambda c='#8b8f96': mat(c, .42, .9, bump=.25, bscale=9)
WOOD = lambda c='#a87a4c', s=.8: mat(c, .7, tex='weathered_brown_planks', scale=s, mix=.4)
DARK = lambda c='#8a6040': mat(c, .7, tex='dark_wood', scale=.8)
BARK = lambda c='#9a8068': mat(c, .9, tex='bark_brown_02', scale=.7)
ROCK = lambda c='#77757c': mat(c, .85, tex='rock_wall_02', scale=.6)
HIDE = lambda c='#8a5a34': mat(c, .6, tex='brown_leather', scale=1.2)
LINEN = lambda c='#c8b48c': mat(c, .95, tex='rough_linen', scale=1.2, mix=1)
BRASS = lambda c='#c8963c': mat(c, .32, .95, bump=.15, bscale=7)


# ── shapes ──
def add(o, m, smooth=True):
    if o.name not in bpy.context.collection.objects: bpy.context.collection.objects.link(o)
    o.data.materials.clear(); o.data.materials.append(m)
    if smooth and o.type == 'MESH':
        for p in o.data.polygons: p.use_smooth = True
    return o


def mesh(verts, faces, m, smooth=False):
    d = bpy.data.meshes.new('d'); d.from_pydata([tuple(v) for v in verts], [], faces); d.update(); return add(bpy.data.objects.new('o', d), m, smooth)


def prim(kind, m, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), bevel=0, smooth=True, **k):
    getattr(bpy.ops.mesh, f'primitive_{kind}_add')(location=loc, rotation=rot, **k)
    o = bpy.context.object; o.scale = scale; bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'
        smooth = False
    return add(o, m, smooth)


def box(x, y, z, m, loc=(0, 0, 0), rot=(0, 0, 0), bevel=.03): return prim('cube', m, loc, rot, (x / 2, y / 2, z / 2), bevel)
def ball(r, m, loc=(0, 0, 0), scale=(1, 1, 1)): return prim('uv_sphere', m, loc, scale=scale, radius=r, segments=40, ring_count=24)
def ring(R, r, m, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)): return prim('torus', m, loc, rot, scale, major_radius=R, minor_radius=r, major_segments=64)


def cyl(r, h, m, loc=(0, 0, 0), rot=(0, 0, 0), v=48, bevel=.02, scale=(1, 1, 1)):
    o = prim('cylinder', m, loc, rot, scale, bevel, radius=r, depth=h, vertices=v)
    if v > 12:
        for p in o.data.polygons: p.use_smooth = len(p.vertices) == 4
    return o


def tube(pts, rad, m, smooth=True, flat=1.0):
    """A bent rod through pts; rad is one radius or one per point."""
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = 1; c.bevel_resolution = 5; c.resolution_u = 12; c.use_fill_caps = True
    s = c.splines.new('NURBS' if smooth else 'POLY'); s.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        s.points[i].co = (p[0], p[1] / flat, p[2], 1); s.points[i].radius = rad[i] if isinstance(rad, (list, tuple)) else rad
    if smooth: s.use_endpoint_u = True; s.order_u = 4 if len(pts) > 3 else 3
    o = bpy.data.objects.new('t', c); o.scale = (1, flat, 1); return add(o, m)


def lathe(prof, m, loc=(0, 0, 0), n=56, scale=(1, 1, 1)):
    vs = [(r * cos(2 * pi * i / n), r * sin(2 * pi * i / n), z) for r, z in prof for i in range(n)]
    fs = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(prof) - 1) for i in range(n)]
    o = mesh(vs, fs, m, True); o.location = loc; o.scale = scale; return o


def rock(m, r=1, amp=.35, seed=1, loc=(0, 0, 0), scale=(1, 1, 1), facet=False, sub=5):
    o = prim('ico_sphere', m, loc, scale=scale, radius=r, subdivisions=3 if facet else sub, smooth=not facet)
    s = Vector((seed * 7.3, seed * 3.1, seed))
    for v in o.data.vertices:
        d = noise.noise(v.co * 1.1 / r + s) * amp + noise.noise(v.co * 3.1 / r + s) * amp * .35
        v.co *= 1 + d
    return o


def crystal(m, h, r, loc=(0, 0, 0), lean=(0, 0, 0), n=6, tip=.35, foot=.12):
    R = random.Random(h * 91 + r * 13); rs = [(r * .55, 0), (r, h * foot), (r * .92, h * (1 - tip))]
    a0 = R.random(); vs = [(rr * cos(2 * pi * i / n + a0) * (1 + .15 * sin(i * 2.3)), rr * sin(2 * pi * i / n + a0), z + (.1 * h * sin(i * 1.7) if k == 2 else 0)) for k, (rr, z) in enumerate(rs) for i in range(n)]
    vs.append((r * .15, 0, h)); fs = [tuple(range(n))[::-1]] + [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(2) for i in range(n)]
    fs += [(2 * n + i, 2 * n + (i + 1) % n, 3 * n) for i in range(n)]
    o = mesh(vs, fs, m); o.location = loc; o.rotation_euler = lean
    b = o.modifiers.new('b', 'BEVEL'); b.width = .015; b.segments = 2; return o


def extrude(outline, depth, m, bevel=.03, y=0):
    """A flat shape in the x-z plane, given thickness along y."""
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '2D'; c.fill_mode = 'BOTH'; c.extrude = depth / 2; c.bevel_depth = bevel; c.bevel_resolution = 3
    for line in (outline if isinstance(outline[0][0], (list, tuple)) else [outline]):
        s = c.splines.new('POLY'); s.points.add(len(line) - 1); s.use_cyclic_u = True
        for i, p in enumerate(line): s.points[i].co = (p[0], p[1], 0, 1)
    o = bpy.data.objects.new('e', c); o.rotation_euler = (pi / 2, 0, 0); o.location.y = y; return add(o, m)


def model(name, tint=None, amount=.6, turn=0, size=2, loc=(0, 0, 0), only=None, bright=1.0, tilt=(0, 0, 0)):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{PH}/{name}/{name}.gltf')
    obs = [o for o in bpy.data.objects if o not in before]; ms = [o for o in obs if o.type == 'MESH' and (not only or only in o.name)]
    for o in obs:
        if o.type == 'MESH' and o not in ms: bpy.data.objects.remove(o)
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in ms for c in o.bound_box]
    lo, hi = (Vector([f(p[i] for p in pts) for i in range(3)]) for f in (min, max)); s = size / max(hi - lo)
    M = Matrix.Translation(loc) @ Matrix.Rotation(math.radians(turn), 4, 'Z') @ Matrix.Rotation(tilt[0], 4, 'X') @ Matrix.Rotation(tilt[1], 4, 'Y') @ Matrix.Scale(s, 4) @ Matrix.Translation(-(lo + hi) / 2)
    for o in ms:
        o.matrix_world = M @ o.matrix_world
        for sl in o.material_slots:
            t = sl.material.node_tree if sl.material else None; b = t and t.nodes.get('Principled BSDF')
            if b and b.inputs['Base Color'].links and (tint or bright != 1) and not sl.material.get('done'):
                sl.material['done'] = 1; src = b.inputs['Base Color'].links[0].from_socket; mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'
                mx.inputs[0].default_value = 1; c = rgb(tint) if tint else (1, 1, 1, 1)
                t.links.new(src, mx.inputs[6]); mx.inputs[7].default_value = tuple((1 - amount + amount * x * 2) * bright for x in c[:3]) + (1,); mx.clamp_result = False; t.links.new(mx.outputs[2], b.inputs['Base Color'])
    return ms


# ── things ──
def sickle(blade='#9aa0a8', grip='#9a6a40', wrap=None, glow=None):
    a = [math.radians(d) for d in range(-62, 196, 9)]; n = len(a); out, inn = [], []
    for i, t in enumerate(a):
        k = i / (n - 1); w = .30 * (1 - k ** 2.2) + .015
        out.append((.95 * cos(t), .95 * sin(t) + .75)); inn.append(((.95 - w) * cos(t) + .02, (.95 - w * .95) * sin(t) + .75))
    extrude(out + inn[::-1], .035, mat(blade, .3, .95, bump=.3, bscale=6), .028)
    tube([(.95 * cos(t), 0, .95 * sin(t) + .75) for t in a[:-2]], [.045 * (1 - .7 * i / n) for i in range(n - 2)], IRON('#5a5c62'))
    x0, z0 = .8 * cos(a[0]), .8 * sin(a[0]) + .75
    tube([(x0 - .02, 0, z0), (.30, 0, -.35), (.22, 0, -.9), (.26, 0, -1.55)], [.085, .105, .1, .13], DARK(grip))
    for z, x in ((-.25, .335), (-.38, .29)): ring(.115, .03, IRON('#6a6c72') if not wrap else BRASS(wrap), (x, 0, z))
    if wrap:
        for i in range(7): ring(.108, .022, HIDE(wrap), (.225 + .002 * i, 0, -.72 - .07 * i))
    if glow: tube([(.9 * cos(t), -.05, .9 * sin(t) + .75) for t in a[4:20]], .012, mat(glow, glow=glow, power=6))


def torch():
    tube([(0, 0, -1.5), (.02, 0, -.6), (-.01, 0, .3)], [.1, .13, .17], DARK('#9a6a40')); lathe([(.17, .15), (.27, .3), (.3, .62), (.2, .75), (0, .76)], LINEN('#6a4a30'))
    for z in (.25, .42, .58): ring(.285, .03, IRON('#55565c'), (0, 0, z))
    flame((0, 0, .68), 1.0)


def flame(loc, s, a='#ff5a10', b='#ffd060'):
    R = random.Random(4); x, y, z = loc
    for i, (dx, h, r) in enumerate(((0, 1.25, .27), (-.15, .85, .2), (.17, .95, .2), (.05, .7, .22))):
        p = [(x + dx * s * .6, y - .02 * i, z), (x + dx * s * 1.2, y - .03 * i, z + h * .35 * s), (x + dx * s * .6 + .07 * s, y, z + h * .7 * s), (x + dx * s * 1.4, y, z + h * s)]
        tube(p, [r * s * .8, r * s, r * s * .5, .01], mat(a, glow=a, power=3.2))
    tube([(x, y - .28 * s, z + .02), (x - .02, y - .3 * s, z + .3 * s), (x + .03, y - .2 * s, z + .72 * s)], [.13 * s, .15 * s, .01], mat(b, glow=b, power=5))


def block(m, top=None):
    o = prim('cube', m, scale=(1, 1, 1), smooth=False, size=2); o.rotation_euler = (0, 0, .6)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=24, use_grid_fill=True); bm.to_mesh(o.data)
    for v in o.data.vertices:
        c = v.co; k = sum(abs(x) > .97 for x in c); q = Vector([max(-.9, min(.9, x)) for x in c]); d = c - q
        v.co = q + (d.normalized() * .1 if d.length else d) + noise.noise_vector(c * 2.2) * .05 + noise.noise_vector(c * 7) * .02
    if top:
        R = random.Random(2)
        for _ in range(26): rock(top, R.uniform(.06, .17), .5, R.random() * 9, (R.uniform(-.8, .8), R.uniform(-.8, .8), .98), sub=3)


def posts(m, cap, band):
    for x in (-.75, .75): box(.3, .3, 1.9, m, (x, 0, -.1), bevel=.04)
    box(2.3, .4, .3, cap, (0, 0, 1), bevel=.05)
    for x in (-1, 1): box(.14, .2, .8, m, (x * .48, 0, .62), (0, x * .8, 0), .02)
    for x in (-.75, .75):
        for z in (-.7, .55): box(.34, .34, .07, band, (x, 0, z), bevel=.01)


def ladder():
    for x in (-.5, .5): box(.17, .17, 3.0, WOOD('#b08656'), (x, 0, 0), bevel=.03)
    for i in range(6): cyl(.075, 1.15, DARK('#a87a4c'), (0, -.02, -1.2 + i * .48), (0, pi / 2, 0)); [ring(.13, .03, LINEN('#a89060'), (x, 0, -1.2 + i * .48), (0, .5, 0)) for x in (-.5, .5)]


def hammer():
    tube([(0, 0, -1.6), (.02, 0, -.5), (0, 0, .9)], [.1, .09, .11], DARK('#9a6a40')); m = IRON('#7a7c84'); box(1.5, .62, .62, m, (0, 0, .75), bevel=.07); [box(.16, .74, .74, BRASS('#a8702c'), (x, 0, .75), bevel=.04) for x in (-.66, .66)]
    box(.3, .7, .7, BRASS('#a8702c'), (0, 0, .75), bevel=.04); ball(.13, mat('#ff7a20', glow='#ff6a10', power=6), (0, -.34, .75), (1, .5, 1)); [ring(.11, .025, HIDE('#6a4028'), (.0, 0, -1.4 + i * .06)) for i in range(12)]


def tackle():
    g = mat('#3f8a52', .5, bump=.3, bscale=6); box(2.2, 1.3, .9, g, (0, 0, -.3), bevel=.05); box(2.28, 1.38, .32, g, (0, 0, .34), bevel=.08)
    for x in (-.75, .75): box(.16, 1.44, 1.3, BRASS('#a07838'), (x, 0, -.1), bevel=.02)
    box(.34, .1, .42, BRASS(), (0, -.72, .1)); tube([(-.45, 0, .5), (-.4, 0, .85), (.4, 0, .85), (.45, 0, .5)], .06, HIDE('#6a4028'))


def platform():
    for i in range(3): box(2.4, .42, .12, WOOD('#b08656', .6 + .1 * i), (0, -.45 + .45 * i, 0), bevel=.03)
    for x in (-.8, .8): box(.2, 1.4, .18, DARK(), (x, 0, -.15)); [cyl(.045, .04, IRON(), (x, -.45 + .45 * i, .07)) for i in range(3)]


def charge():
    for i, (x, y) in enumerate(((-.3, 0), (.3, 0), (0, -.3), (0, .25))):
        cyl(.27, 1.5, mat('#8a1c14', .6, tex='rough_linen', scale=.8, mix=1), (x, y, 0)); cyl(.2, 1.56, mat('#d8b890', .9), (x, y, 0))
    for z in (-.35, .35): ring(.52, .06, BARK('#c8a060'), (0, -.02, z), scale=(1.12, 1, 1))
    tube([(0, -.3, .75), (.05, -.3, 1.05), (.25, -.3, 1.15), (.35, -.3, 1.4)], .035, LINEN('#d8c8a0')); ball(.09, mat('#ffd060', glow='#ffb040', power=12), (.35, -.3, 1.42))


def tent():
    c = LINEN('#a87848')
    for s in (-1, 1):
        o = mesh([(0, y, 1.15 - .06 * sin((y + 1.2) * 1.3)) for y in (-1.2, 1.2)] + [(s * 1.25, y, -.6) for y in (-1.2, 1.2)], [(0, 1, 3, 2)], c)
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=14, use_grid_fill=True); bm.to_mesh(o.data)
        for v in o.data.vertices: v.co.x -= s * .13 * sin(pi * (v.co.z + .6) / 1.75) ; v.co += noise.noise_vector(v.co * 2) * .04
        m = o.modifiers.new('s', 'SOLIDIFY'); m.thickness = .04
    mesh([(-1.08, -1.0, -.6), (1.08, -1.0, -.6), (0, -1.0, .98)], [(0, 1, 2)], mat('#0a0706', 1))
    for s in (-1, 1): tube([(s * .2, -1.24, 1.5), (-s * 1.28, -1.22, -.65)], .05, DARK()); tube([(0, 1.1, 1.1), (s * 1.4, 1.5, -.6)], .015, LINEN())
    mesh([(-1.02, -1.1, -.6), (-.5, -1.3, -.6), (0, -1.12, 1.0)], [(0, 1, 2)], LINEN('#8a6038'))


def staff(wood, gem, metal):
    metal = metal()
    tube([(.02, 0, -2.1), (-.03, 0, -1), (.03, 0, .1), (0, 0, 1.0)], [.07, .09, .085, .11], DARK(wood)); crystal(mat(gem, .1, glow=gem, power=1.6, glass=.3), .85, .2, (0, 0, 1.05), tip=.45)
    for i in range(4):
        a = i * pi / 2 + .4; tube([(.07 * cos(a), .07 * sin(a), .85), (.36 * cos(a), .36 * sin(a), 1.1), (.34 * cos(a), .34 * sin(a), 1.5), (.14 * cos(a), .14 * sin(a), 1.8)], [.06, .055, .045, .012], metal)
    for z in (.8, .55, -.7, -.85): ring(.1, .03, metal, (.02 if z > 0 else -.02, 0, z))
    for i in range(8): ring(.1, .025, HIDE('#6a4028'), (.01, 0, -.1 - i * .055))


def quiver():
    b = HIDE('#8a5a34'); lathe([(0, -1.2), (.34, -1.2), (.42, -.9), (.5, .6), (.53, .75), (.47, .75), (.44, .55), (0, .5)], b, scale=(1, .7, 1))
    for z in (-.85, .1, .6): ring(.49 if z > 0 else .43, .05, HIDE('#4a2c18'), (0, 0, z), scale=(1, .7, 1))
    extrude([(0, .35), (.16, .0), (0, -.45), (-.16, .0)], .03, BRASS(), y=-.37)
    tube([(.5, 0, .55), (.95, 0, .3), (.9, 0, -.5), (.45, 0, -.85)], .05, HIDE('#4a2c18'), flat=1.4)
    for i, (x, y) in enumerate(((-.25, 0), (-.08, -.12), (.1, .06), (.26, -.05), (0, .15))):
        h = 1.35 + .12 * (i % 3); tube([(x * .7, y, .3), (x, y, h)], .025, WOOD())
        for a in (0, 2.1, 4.2): mesh([(x, y, h), (x + .14 * cos(a), y + .14 * sin(a), h - .02), (x + .14 * cos(a), y + .14 * sin(a), h - .38), (x, y, h - .5)], [(0, 1, 2, 3)], mat(('#b8c49a', '#7f9a5a')[i % 2], .9, bump=.4, bscale=30))


def mushrooms(cap='#38c8d8', stem='#c8e0d8'):
    for x, y, h, r, lean in ((0, 0, 1.3, .72, 0), (-.72, -.2, .75, .45, -.2), (.68, -.3, .6, .4, .22)):
        tube([(x * .5, y, -.9), (x * .8, y, -.9 + h * .5), (x, y, -.9 + h)], [.16 * r / .6, .11 * r / .6, .12 * r / .6], mat(stem, .6, glow=stem, power=.06)); z = -.9 + h
        lathe([(0, .62 * r), (.45 * r, .55 * r), (.82 * r, .3 * r), (r, -.05 * r), (.95 * r, -.12 * r), (.5 * r, .05 * r), (.1 * r, .08 * r)], mat(cap, .35, glow=cap, power=.22, bump=.3, bscale=5), (x, y, z))
        R = random.Random(r)
        for _ in range(9):
            a, k = R.uniform(0, 2 * pi), R.uniform(.2, .8); ball(.055, mat('#e8ffff', glow='#a8ffff', power=4), (x + k * r * cos(a), y + k * r * sin(a), z + r * .6 * (1 - k ** 2.6)))
    rock(mat('#3a4a30', .95, tex='brown_mud_03'), .8, .3, 3, (0, 0, -1.05), (1, .8, .3))


def roots(col, glow):
    for i in range(6):
        a = -1.1 + i * .44; R = random.Random(i); x = sin(a)
        tube([(0, 0, -1.1), (x * .3, R.uniform(-.2, .2), -.45), (x * .75, R.uniform(-.3, .2), .1), (x * 1.0 + R.uniform(-.2, .2), 0, .65 + .3 * cos(a))], [.15, .11, .07, .015], BARK(col))
        tube([(x * .5, 0, -.15), (x * .5 + .3, 0, .15), (x * .5 + .28, 0, .5)], [.06, .04, .01], BARK(col)); ball(.07, mat(glow, glow=glow, power=5), (x * .5 + .28, -.02, .52))


def cluster(col, glow, hs=((0, 0, 1.9, .42, 0), (.5, .1, 1.2, .27, .4), (-.5, 0, 1.35, .3, -.35), (.15, -.4, .8, .22, .12), (-.3, -.35, .6, .18, -.3)), power=.35, base=None):
    m = mat(col, .12, glass=.35, glow=glow, power=power)
    for x, y, h, r, l in hs: crystal(m, h, r, (x * .7, y, -.9), (0, l, 0))
    if base: rock(ROCK(base), .7, .35, 2, (0, 0, -.95), (1.1, .8, .45))


def shard(col, glow, power=.35):
    m = mat(col, .1, glass=.4, glow=glow, power=power); o = crystal(m, 1.5, .5, (0, 0, 0), tip=.75, foot=.05); crystal(m, 1.0, .5, (0, 0, .02), (pi, 0, 0), tip=.8, foot=.05)
    for x, z, s in ((.62, -.5, .5), (-.6, .55, .4)): crystal(m, s, .11, (x, -.1, z), (0, .3 * x, 0), tip=.5)


def sun(col='#e8b040', glow='#ffe090'):
    lathe([(0, .16), (.4, .14), (.55, .05), (.55, -.05), (0, -.12)], BRASS(col)).rotation_euler = (pi / 2, 0, 0)
    ball(.36, mat('#fff0c0', .2, glow=glow, power=3), (0, -.1, 0), (1, .6, 1))
    for i in range(16):
        a = i * pi / 8; L = 1.35 if i % 2 == 0 else .95; w = .13
        o = mesh([(.5, -.0, w), (.5, 0, -w), (L, 0, 0), (.5, -.1, 0), (.5, .1, 0)], [(0, 3, 2), (3, 1, 2), (1, 4, 2), (4, 0, 2)], BRASS(col)); o.rotation_euler = (0, a, 0)


def bell():
    lathe([(0, 1.0), (.3, .97), (.42, .8), (.48, .3), (.62, -.2), (.9, -.62), (.98, -.78), (.93, -.84), (.8, -.7), (.5, -.2), (.4, .4), (0, .7)], BRASS('#c89a40')); ring(.19, .06, BRASS('#8a6428'), (0, 0, 1.15), (pi / 2, 0, 0))
    for z, r in ((.6, .47), (-.5, .84), (-.38, .76)): ring(r, .025, BRASS('#8a6428'), (0, 0, z))
    ball(.16, IRON('#55565c'), (0, 0, -.9))


def jar(fill, glow, lid=True, power=2.5, ink=False):
    g = mat('#d8e8f0', .04, glass=1); lathe([(0, -.95), (.62, -.95), (.72, -.85), (.74, .3), (.62, .55), (.42, .68), (.42, .9), (.37, .9), (.37, .66), (.57, .5), (.68, .28), (.66, -.8), (0, -.87)], g)
    lathe([(0, -.84), (.63, -.8), (.64, .0 if ink else .2), (0, .0 if ink else .2)], mat(fill, .2, glow=glow, power=power))
    if lid: cyl(.45, .25, HIDE('#8a6a44') if ink else IRON('#8a6a3a'), (0, 0, 1.0)); ring(.44, .04, LINEN(), (0, 0, .8))


def paper(strokes=(), col='#e0cfa4', ink='#3a2a20', extra=None, w=1.0, h=1.3, glow=None, curl=.18, rip=.05):
    f = lambda x, z: -curl * (x / w) ** 2 - .12 * (z / h) ** 3 * (1 + x / w) + .03 * noise.noise(Vector((x * 2, 0, z * 2)))
    nx, nz = 40, 52; vs = []
    for j in range(nz + 1):
        for i in range(nx + 1):
            x, z = (i / nx * 2 - 1) * w, (j / nz * 2 - 1) * h; e = max(abs(x / w), abs(z / h))
            if e > .96: q = noise.noise(Vector((x * 5, 3, z * 5))) * rip * 2 + noise.noise(Vector((x * 14, 3, z * 14))) * rip; x -= math.copysign(abs(q), x) * (abs(x / w) > .96); z -= math.copysign(abs(q), z) * (abs(z / h) > .96)
            vs.append((x, f(x, z), z))
    o = mesh(vs, [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(nz) for i in range(nx)], mat(col, .95, bump=.35, bscale=3.5), True)
    s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = .02
    k = mat(ink, .9) if not glow else mat(glow, glow=glow, power=2.5)
    for st in strokes:
        r = st[0]; tube([(x, f(x, z) - .025, z) for x, z in st[1:]], r, k, len(st) > 3, flat=.3)
    return f


def lines(n=7, w=.7, top=.9, step=.24, skip=(), seed=1):
    R = random.Random(seed); out = []
    for i in range(n):
        if i in skip: continue
        x = -w
        while x < w - .1:
            e = min(w, x + R.uniform(.18, .45)); z = top - i * step; out.append((.022, *[(x + (e - x) * k / 5, z + R.uniform(-.03, .03)) for k in range(6)])); x = e + .08
    return out


def circ(x, z, r, n=18): return [(x + r * cos(2 * pi * i / n), z + r * sin(2 * pi * i / n)) for i in range(n + 1)]


def letter():
    c = mat('#dcc9a0', .95, bump=.3, bscale=4); box(2.2, .08, 1.5, c, bevel=.02)
    for s in (-1, 1): mesh([(s * 1.1, -.045, -.75), (s * 1.1, -.045, .75), (0, -.07, -.05)], [(0, 1, 2)], mat('#cdb88c', .95))
    extrude([(-1.1, .75), (1.1, .75), (0, -.18)], .02, mat('#e6d5ac', .95, bump=.3, bscale=4), .012, -.1); rock(mat('#5a2aa0', .35, bump=.2), .27, .18, 3, (0, -.16, -.1), (1, .35, 1)); ring(.15, .025, mat('#8a5ad8', .35), (0, -.26, -.1), (pi / 2, 0, 0))


def log(bark, wood, glow=None):
    for x, y, z, r, L, a in ((0, 0, 0, .52, 2.3, 0), (.1, .75, .1, .4, 2.0, .12), (-.05, .35, .72, .36, 1.9, -.1)):
        o = cyl(r, L, BARK(bark), (x, y, z), (0, pi / 2, a), 40, 0)
        for v in o.data.vertices: pass
        m = mat(wood, .8); t = m.node_tree; N, K = t.nodes, t.links; w = N.new('ShaderNodeTexWave'); w.wave_type = 'RINGS'; w.rings_direction = 'Z'; w.inputs['Scale'].default_value = 5; w.inputs['Distortion'].default_value = 2
        cr = N.new('ShaderNodeValToRGB'); c = rgb(wood); cr.color_ramp.elements[0].color = tuple(v * .45 for v in c[:3]) + (1,); cr.color_ramp.elements[1].color = c; co = N.new('ShaderNodeTexCoord')
        K.new(co.outputs['Object'], w.inputs[0]); K.new(w.outputs[0], cr.inputs[0]); K.new(cr.outputs[0], N['Principled BSDF'].inputs['Base Color'])
        if glow: N['Principled BSDF'].inputs['Emission Color'].default_value = rgb(glow); N['Principled BSDF'].inputs['Emission Strength'].default_value = .5
        cyl(r * .87, L + .03, m, (x, y, z), (0, pi / 2, a), 40, 0)


def fish(top, belly, fin, kind='perch', eye='#e8c860', glow=None, stripe=None, cooked=False, loc=(0, 0, 0), size=1.0, tilt=.28, plate=False):
    H = {'perch': .5, 'carp': .6, 'minnow': .33, 'deep': .72, 'pike': .27, 'eel': .17}[kind]; n, k = 48, 28; L = 1.35 if kind not in ('pike', 'eel') else 1.75; g = []
    def hh(t):  # half height along the body, nose (0) to tail root (1)
        if kind == 'eel': return H * min(1, (t * 9) ** .5) * (1 - .75 * t ** 2.2)
        return H * (sin(pi * min(1, t ** .62 * .97 + .012)) ** .8 * .88 + .13 * (1 - t) * (t > .02) + .1 * t)
    def mid(t):
        if kind == 'eel': return Vector((0, .12 * sin(t * 9), .42 * sin(t * 2 * pi * 1.05 + .5)))
        return Vector((0, .1 * sin(t * 3.2), 0))
    px = lambda t: L - 2 * L * t
    vs, fs = [], []
    for i in range(n + 1):
        t = i / n; h = max(.012, hh(t)); c = mid(t)
        for j in range(k): a = 2 * pi * j / k; vs.append((px(t), c.y + h * (.5 if kind != 'eel' else .95) * sin(a), c.z + h * cos(a) * (1 if cos(a) > 0 else .92)))
    for i in range(n):
        for j in range(k): fs.append((i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j))
    m = mat(top, .28 if not cooked else .5, .25 if not cooked else 0); t = m.node_tree; N, K = t.nodes, t.links; b = N['Principled BSDF']; ge = N.new('ShaderNodeNewGeometry'); se = N.new('ShaderNodeSeparateXYZ'); K.new(ge.outputs['Normal'], se.inputs[0])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 4; ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; K.new(nz.outputs[0], ad.inputs[0]); ad.inputs[1].default_value = .5; K.new(se.outputs['Z'], ad.inputs[2])
    cr = N.new('ShaderNodeValToRGB'); e = cr.color_ramp.elements; e[0].position, e[0].color = .0, rgb(belly); e[1].position, e[1].color = .85, tuple(v * .55 for v in rgb(top)[:3]) + (1,); q = e.new(.38); q.color = rgb(top); K.new(ad.outputs[0], cr.inputs[0]); col = cr.outputs[0]
    co = N.new('ShaderNodeTexCoord')
    if stripe:
        w = N.new('ShaderNodeTexWave'); w.bands_direction = 'X'; w.inputs['Scale'].default_value = 1.3; w.inputs['Distortion'].default_value = 3; K.new(co.outputs['Object'], w.inputs[0]); rr = N.new('ShaderNodeValToRGB'); rr.color_ramp.elements[0].position = .6; rr.color_ramp.elements[1].position = .75
        K.new(w.outputs[0], rr.inputs[0]); mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; K.new(rr.outputs[0], mx.inputs[0]); K.new(col, mx.inputs[6]); mx.inputs[7].default_value = rgb(stripe); col = mx.outputs[2]
    K.new(col, b.inputs['Base Color'])
    if glow and not cooked: K.new(col, b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = .35
    v = N.new('ShaderNodeTexVoronoi'); v.inputs['Scale'].default_value = 15 if kind != 'eel' else 22; v.inputs['Randomness'].default_value = .25; K.new(co.outputs['Object'], v.inputs['Vector']); bp = N.new('ShaderNodeBump'); bp.invert = True; bp.inputs['Strength'].default_value = .55; bp.inputs['Distance'].default_value = .04; K.new(v.outputs[0], bp.inputs['Height']); K.new(bp.outputs[0], b.inputs['Normal'])
    before = set(bpy.data.objects); mesh(vs, fs, m, True); F = mat(fin, .45, bump=.5, bscale=9, glow=glow if glow and not cooked else None, power=.25)
    def finm(pts): o = mesh([(x, y, z) for x, y, z in pts], [(0, i, i + 1) for i in range(1, len(pts) - 1)], F); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = .025; return o
    e1 = mid(1); tx = px(1)
    if kind == 'eel':
        tube([(px(t / 20), mid(t / 20).y, mid(t / 20).z + hh(t / 20) * 1.15) for t in range(3, 21)], [.03 + .03 * sin(pi * t / 20) for t in range(3, 21)], F, flat=.4)
    else:
        q = H * 1.05 + .12; tail = [(tx + .1, e1.y, e1.z)] + [(tx - .5, e1.y + .05, q), (tx - .42, e1.y, q * .6), (tx - .3, e1.y, .0), (tx - .42, e1.y, -q * .6), (tx - .5, e1.y + .05, -q)]; finm(tail)
        a0, a1 = (.3, .72) if kind != 'pike' else (.68, .88); nn = 11; spk = kind in ('perch', 'deep')
        base = [(px(a0 + (a1 - a0) * i / nn), mid(a0).y, hh(a0 + (a1 - a0) * i / nn) * .93) for i in range(nn + 1)]
        up = [(x - .1, y, z + (.34 * sin(pi * min(1, (i + 1.6) / nn) ** .8) + .05) * (1.12 if spk and i % 2 else 1) * (H / .5) ** .4) for i, (x, y, z) in enumerate(base)]
        o = mesh(base + up, [(i, i + 1, nn + 2 + i, nn + 1 + i) for i in range(nn)], F); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = .025
        finm([(px(.68), .0, -hh(.68) * .85), (px(.78), .0, -hh(.72) - .3), (px(.85), .0, -hh(.85) - .14), (px(.84), 0, -hh(.84) * .8)]); finm([(px(.36), -.06, -hh(.36) * .85), (px(.44), -.1, -hh(.4) - .32), (px(.52), -.06, -hh(.5) - .1), (px(.5), -.04, -hh(.5) * .85)])
        yy = -hh(.33) * .5 + mid(.33).y; finm([(px(.31), yy - .02, -.06), (px(.46), yy - .16, .06), (px(.5), yy - .18, -.16), (px(.4), yy - .08, -.24)])
        gx = px(.235); gh = hh(.235) * .8; tube([(gx + .06, -.5 * hh(.2) * .55, gh * .8), (gx - .03, -.5 * hh(.235) * 1.0, 0), (gx + .06, -.5 * hh(.2) * .6, -gh * .8)], [.008, .02, .008], mat('#1a1210', .8))
    et = .1 if kind not in ('eel', 'pike') else .055; c = mid(et); ey = hh(et) * (.5 if kind != 'eel' else .95); r = .075 if kind not in ('eel', 'pike') else .05
    ez = c.z + hh(et) * .28; yo = c.y - ey * .93
    ball(r, mat(eye if not cooked else '#e8e0d0', .15, glow=eye if glow else None, power=2), (px(et), yo, ez), (1, .5, 1)); ball(r * .55, mat('#050505', .1), (px(et) + .005, yo - r * .35, ez), (1, .5, 1))
    new = [o for o in bpy.data.objects if o not in before]; M = Matrix.Translation(loc) @ (Matrix.Rotation(-tilt, 4, 'Y')) @ Matrix.Scale(size, 4)
    for o in new: o.matrix_basis = M @ o.matrix_basis
    return new


def lure(col):
    tube([(1.0, 0, .5), (1.15, 0, 1.0), (1.5, 0, 1.15), (1.7, 0, .95)], [.04, .03, .025, .02], mat('#3a2a40', .5)); ball(.15, mat(col, glow=col, power=8), (1.72, 0, .88))


def meal(top, belly, kind='perch', garnish='#5a8a30', sauce=None, stripe='#4a2410'):
    lathe([(0, -.06), (1.3, -.06), (1.62, .12), (1.7, .12), (1.68, .06), (1.35, -.16), (0, -.16)], DARK('#a87448')); fl = fish(top, belly, top, kind, cooked=True, stripe=stripe, size=.95, tilt=0)
    M = Matrix.Translation((0, -.1, .17)) @ Matrix.Rotation(.18, 4, 'Z') @ Matrix.Rotation(-pi / 2 + .25, 4, 'X')
    for o in fl: o.matrix_basis = M @ o.matrix_basis
    R = random.Random(5)
    for i in range(11): a = R.uniform(0, 6.28); k = R.uniform(1.0, 1.3); rock(mat(garnish if i % 3 else '#d8a030', .6), R.uniform(.07, .14), .5, i, (k * cos(a), k * sin(a) * .9, .05), (1.3, 1, .5), sub=2)


def crate(tint, band, gem):
    for z in (-.55, -.18, .18, .55): box(2.1, 1.5, .33, WOOD(tint, .7), (0, 0, z), bevel=.04)
    for x in (-.85, .85): box(.22, 1.6, 1.6, DARK(tint), (x, 0, 0), bevel=.03)
    for z in (-.42, .42): box(2.2, 1.62, .14, IRON(band) if band[0] == '#' else BRASS(), (0, 0, z), bevel=.02)
    box(.42, .12, .5, IRON('#55565c'), (0, -.82, 0)); ball(.13, mat(gem, glow=gem, power=3), (0, -.89, 0), (1, .6, 1))


def rod(wood, line, lure_c, glow=None, wrap='#6a4028'):
    tube([(0, 0, -2), (0, 0, -.6), (.04, 0, .8), (.3, 0, 2.0)], [.1, .075, .05, .018], WOOD(wood) if not glow else mat(wood, .3, glow=glow, power=.4)); 
    for i in range(8): ring(.095, .03, HIDE(wrap), (0, 0, -1.85 + i * .07))
    for z, x in ((-.3, .0), (.5, .03), (1.3, .13)): ring(.07, .016, BRASS(), (x + .09, 0, z))
    cyl(.24, .2, BRASS('#a07838'), (.24, 0, -1.05), (pi / 2, 0, 0)); tube([(.24, -.12, -1.05), (.24, -.22, -1.05), (.42, -.22, -1.15)], .03, IRON())
    L = mat(line, .6, glow=line if glow else None, power=2); tube([(.3, 0, 2.0), (.62, 0, 1.3), (.8, 0, .5)], .014, L); ball(.11, mat(lure_c, .35, glow=lure_c if glow else None), (.8, 0, .42), (1, 1, 1.25)); tube([(.8, 0, .3), (.8, 0, .08), (.9, 0, 0), (.97, 0, .12)], .018, IRON())


def bucket(tint='#8a8a90', fill=None, glow=None):
    M = IRON(tint); lathe([(0, -.8), (.58, -.8), (.86, .7), (.91, .74), (.91, .68), (.8, .62), (.55, -.7), (0, -.7)], M); [ring(r, .035, IRON('#5a5c62'), (0, 0, z)) for r, z in ((.89, .7), (.66, -.45), (.79, .2))]
    tube([(-.9, 0, .6), (-.85, -.1, 1.3), (0, -.15, 1.75), (.85, -.1, 1.3), (.9, 0, .6)], .035, IRON('#5a5c62'))
    if fill: o = cyl(.8, .1, mat(fill, .05 if not glow else .5, glow=glow, power=2.6, bump=0 if not glow else .01) if not glow else veined('#3a1008', glow, 9, 3.2, .16), (0, 0, .52), bevel=0)


def flask(fill, glow):
    g = mat('#f0e8d0', .05, glass=1); lathe([(0, -.9), (.5, -.9), (.82, -.5), (.85, -.1), (.6, .35), (.24, .6), (.22, 1.0), (.3, 1.04), (.3, 1.1), (.16, 1.1), (.16, .6), (.53, .3), (.78, -.1), (.75, -.45), (.46, -.82), (0, -.82)], g)
    lathe([(0, -.8), (.45, -.8), (.73, -.45), (.76, -.1), (.66, .1), (0, .1)], mat(fill, .15, glow=glow, power=.9)); cyl(.17, .35, DARK('#a87a4c'), (0, 0, 1.2)); ring(.25, .04, LINEN(), (0, 0, .68))


def slate(glass_c, glow, frame):
    box(1.6, .16, 2.2, frame, bevel=.06); box(1.3, .1, 1.9, mat(glass_c, .06, .6, glow=glow, power=.25), (0, -.06, 0), bevel=.02)
    for x in (-.8, .8):
        for z in (-1.1, 1.1): ball(.16, BRASS(), (x, -.02, z))
    ball(.09, mat(glow, glow=glow, power=4), (0, -.1, 1.02)); extrude([(-.55, .8), (.0, .8), (-.55, -.1)], .005, mat('#ffffff', .1, glow='#ffffff', power=.25), .002, -.115)


def sigil(col, glow, shape):
    b = BRASS(col); o = lathe([(0, .1), (.85, .1), (.92, .17), (1.12, .17), (1.2, .08), (1.2, -.08), (0, -.1)], b); o.rotation_euler = (pi / 2, 0, 0)
    d = lathe([(0, .115), (.84, .115), (.84, .05)], mat('#141018', .6, bump=.3)); d.rotation_euler = (pi / 2, 0, 0); g = mat(glow, .2, glow=glow, power=2.6)
    for i in range(12): a = i * pi / 6; ball(.05, g if i % 3 == 0 else b, (1.02 * cos(a), -.18, 1.02 * sin(a)))
    def st(n, R, r, rot=pi / 2): return [((R if i % 2 == 0 else r) * cos(rot + i * pi / n), (R if i % 2 == 0 else r) * sin(rot + i * pi / n)) for i in range(2 * n)]
    if shape == 'sun': extrude(st(8, .74, .36), .05, b, .02, -.15); ball(.24, g, (0, -.18, 0), (1, .5, 1))
    if shape == 'star': extrude(st(4, .78, .2), .05, b, .02, -.15); extrude(st(4, .45, .16, pi / 4), .04, b, .02, -.14); ball(.16, g, (0, -.2, 0), (1, .5, 1))
    if shape == 'moon':
        p = [(.62 * cos(a), .62 * sin(a)) for a in [math.radians(x) for x in range(60, 301, 10)]] + [(.2 + .5 * cos(a), .5 * sin(a)) for a in [math.radians(x) for x in range(270, 89, -10)]]; extrude(p, .05, b, .02, -.15); ball(.2, g, (.22, -.17, 0), (1, .5, 1))
    if shape == 'leaf':
        for k in (-.75, 0, .75):
            q = [(.0 + .2 * sin(pi * t) * s * 1.0, .75 * t) for s, ts in ((1, [i / 10 for i in range(11)]), (-1, [i / 10 for i in range(9, 0, -1)])) for t in ts]; q = [(x * cos(k) + z * sin(k), z * cos(k) - x * sin(k) - .35) for x, z in q]; extrude(q, .05, b, .015, -.15 - .02 * (k == 0))
        ball(.15, g, (0, -.2, -.4), (1, .5, 1))


def stone(glow=None, marks=()):
    a = [(cos(t) * r, sin(t) * r * 1.12) for t, r in [(2 * pi * i / 9 + .3, .95 + .09 * sin(i * 5.1)) for i in range(9)]]; o = extrude(a, .3, ROCK('#5c5a64'), .13)
    for st in marks:
        tube([(x, -.3, z) for x, z in st], .075, mat('#0c0a0e', .9), flat=.3); tube([(x, -.315, z) for x, z in st], .04, mat(glow, glow=glow, power=4.5), flat=.4)


def honeycomb():
    w = mat('#e09a20', .3, glass=.15, glow='#e08a10', power=.12, bump=.15); hny = mat('#ffb020', .08, glass=.5, glow='#ff9a10', power=.35)
    for q in range(-2, 3):
        for r in range(-2, 3):
            if abs(q + r) > 2 or (q, r) in ((2, -2), (-2, 1)): continue
            x, z = .46 * (q + r / 2), .4 * r
            pts = lambda R: [(x + R * cos(pi / 6 + i * pi / 3), z + R * sin(pi / 6 + i * pi / 3)) for i in range(6)]
            extrude([pts(.26), pts(.19)], .5, w, .012); 
            if (q * 3 + r * 5) % 4: extrude(pts(.19), .3, hny, .0, -.03)
    tube([(.1, -.2, -.85), (.12, -.25, -1.1), (.1, -.25, -1.3)], [.09, .05, .1], hny)


def hatbox():
    cyl(.95, 1.0, mat('#5a3aa0', .7, tex='rough_linen', scale=.9, mix=1), (0, 0, -.2)); cyl(1.02, .32, mat('#7a52c8', .7, tex='rough_linen', scale=.9, mix=1), (0, 0, .42)); rb = mat('#c84a8a', .4, tex='rough_linen', mix=1)
    box(.26, 2.06, 1.32, rb, (0, 0, -.06), bevel=.01); box(2.05, .25, 1.30, rb, (0, 0, -.06), bevel=.01); ring(.97, .03, BRASS(), (0, 0, -.68)); ring(1.02, .03, BRASS(), (0, 0, .28))
    for s in (-1, 1): ring(.28, .09, rb, (s * .3, 0, .78), (pi / 2, s * .5, 0), (1, 1, .9))
    ball(.13, rb, (0, 0, .68))


def loupe(glassc='#c8a8ff', metal='#c89a40', glow='#b88cff'):
    ring(.75, .11, BRASS(metal), (0, 0, .5), (pi / 2, 0, 0)); ring(.63, .035, IRON('#55565c'), (0, -.05, .5), (pi / 2, 0, 0)); ball(.66, mat(glassc, .04, glass=.55, glow=glow, power=.45), (0, 0, .5), (1, .16, 1)); ball(.1, mat('#ffffff', glow='#ffffff', power=2), (-.27, -.12, .8), (1.4, .3, .8))
    tube([(0, 0, -.33), (0, 0, -.7), (0, 0, -1.9)], [.08, .12, .14], DARK()); [ring(.13, .035, BRASS(metal), (0, 0, z)) for z in (-.38, -.5, -1.82)]


def prism_lens(): loupe('#fff0c0', '#d8b860', '#ffe090')


def bloom(petal, glow, core, n=7, rows=3):
    tube([(0, .1, -1.6), (.1, .1, -.9), (0, .05, -.1)], [.07, .06, .08], mat('#4a6a40', .7))
    for s, z in ((-1, -1.0), (1, -.75)): leaf((.07, .08, z), s * .9, .85, '#4a7040')
    for r in range(rows):
        for i in range(n):
            a = 2 * pi * (i + r * .5) / n; L = 1.0 - .24 * r; lift = .12 + .28 * r
            p = [(0, 0)] + [(L * t, .27 * L * sin(pi * t ** .8)) for t in (.2, .4, .6, .8, .93)] + [(L, 0)] + [(L * t, -.27 * L * sin(pi * t ** .8)) for t in (.93, .8, .6, .4, .2)]
            o = mesh([(x * cos(a) - y * sin(a), -lift * (x / L) ** 1.5 * L - .03 * r, x * sin(a) + y * cos(a) + .15) for x, y in p], [tuple(range(len(p)))], mat(petal, .45, glow=glow, power=.25 + .15 * r, bump=.25, bscale=6))
            s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = .025
    ball(.16, mat(core, glow=core, power=4), (0, -.2, .15))


def leaf(loc, lean, L, col):
    p = [(0, 0)] + [(.2 * L * sin(pi * t), L * t) for t in (.15, .35, .55, .75, .9)] + [(0, L)] + [(-.2 * L * sin(pi * t), L * t) for t in (.9, .75, .55, .35, .15)]
    o = mesh([(loc[0] + x * cos(lean) + z * sin(lean), loc[1] - .15 * sin(z * 2), loc[2] + z * cos(lean) - x * sin(lean)) for x, z in p], [tuple(range(len(p)))], mat(col, .6, bump=.3)); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = .02


def egg(col, glow, leafy=None):
    lathe([(.0, -1.0), (.35, -.9), (.62, -.5), (.66, -.1), (.5, .35), (.22, .7), (0, .85)], veined(col, glow, 3, 1.8, .03, tex='bark_brown_02'))
    tube([(0, 0, .8), (.04, 0, 1.05), (.2, 0, 1.25)], [.06, .04, .03], BARK()); 
    if leafy: leaf((.15, 0, 1.15), .9, .6, leafy); leaf((.1, 0, 1.1), -.7, .5, leafy)


def cloth(col, glow):
    o = prim('grid', mat(col, .8, tex='rough_linen', scale=1, mix=1), smooth=True, x_subdivisions=60, y_subdivisions=60, size=2.4)
    for v in o.data.vertices: x, y = v.co.x, v.co.y; v.co.z = .16 * sin(x * 5 + 1.5 * sin(y * 2)) * (.4 + abs(y) * .5) + .3 * noise.noise(Vector((x, y, 1))) ; v.co.x *= .86 + .12 * y
    o.rotation_euler = (1.15, 0, .2); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = .05; R = random.Random(8)
    for _ in range(9): ball(.03, mat(glow, glow=glow, power=6), (R.uniform(-.8, .8), -.35 - R.random() * .2, R.uniform(-.7, .7)))


def rivet():
    m = mat('#9a5a34', .8, .5, tex='rusty_metal_02', scale=.5); lathe([(0, .95), (.45, .88), (.72, .65), (.78, .42), (.74, .36), (.3, .36), (.28, -1.0), (.2, -1.08), (0, -1.08)], m, n=40)


def grub():
    for i in range(8):
        a = -1.25 + i * .36; r = .33 + .1 * sin(pi * (i + .5) / 8); ball(r, mat(('#e07a40', '#d0603a')[i % 2], .3, glow='#ff6a20', power=.35, bump=.2), (1.05 * sin(a), 0, .9 * cos(a) - .5), (.75, 1, 1))
    ball(.2, mat('#5a2414', .3), (-1.18, -.05, -.45)); [ball(.04, mat('#ffd060', glow='#ffd060', power=4), (-1.3, -.17 + .1 * k, -.38)) for k in (0, 1)]
    for i in range(6): a = -.9 + i * .33; tube([(.72 * sin(a), -.2, .6 * cos(a) - .55), (.55 * sin(a), -.3, .45 * cos(a) - .75)], [.05, .015], mat('#5a2414', .4))


def reel(a='#a07838', b='#8a5a34', gem='#7fb04a', hook=False):
    for y in (-.3, .3): ring(.8, .1, BRASS(a), (0, y, .2), (pi / 2, 0, 0)); cyl(.2, .1, BRASS(a), (0, y, .2), (pi / 2, 0, 0)); [tube([(0, y, .2), (.78 * cos(k * pi / 3), y, .2 + .78 * sin(k * pi / 3))], .045, BRASS(a)) for k in range(6)]
    cyl(.55, .5, LINEN('#d8c8a0'), (0, 0, .2), (pi / 2, 0, 0)); ball(.13, mat(gem, glow=gem, power=2), (0, -.38, .2)); tube([(0, -.35, .2), (.3, -.5, .45), (.45, -.5, .6)], .05, IRON()); ball(.13, DARK(), (.45, -.62, .62)); box(.34, .5, .2, DARK(b), (0, 0, -.75)); box(.9, .2, .14, DARK(b), (0, 0, -.9))
    if hook: tube([(.5, .0, -.1), (.95, 0, -.4), (.95, 0, -1.0), (.7, 0, -1.25), (.5, 0, -1.0)], [.02, .03, .04, .04, .01], IRON('#c8ccd4'))


def cart():
    m = WOOD('#7a6a68', .6); v = [(-1.1, -.6, .8), (1.1, -.6, .8), (1.1, .6, .8), (-1.1, .6, .8), (-.8, -.45, -.25), (.8, -.45, -.25), (.8, .45, -.25), (-.8, .45, -.25)]
    o = mesh(v, [(4, 5, 1, 0), (5, 6, 2, 1), (6, 7, 3, 2), (7, 4, 0, 3), (7, 6, 5, 4)], IRON('#6a6468')); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = .08
    for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)): tube([v[a], v[b]], .07, mat('#9a5a34', .7, .6, tex='rusty_metal_02'), False)
    for x in (-.55, 0, .55): tube([(x * 1.3, -.64, .8), (x, -.5, -.25)], .045, mat('#9a5a34', .7, .6, tex='rusty_metal_02'), False)
    for x in (-.55, .55):
        for y in (-.5, .5): cyl(.28, .12, IRON('#55565c'), (x, y, -.5), (pi / 2, 0, 0)); cyl(.1, .2, BRASS(), (x, y, -.5), (pi / 2, 0, 0))
    R = random.Random(3)
    for i in range(22): rock(veined('#4a3a40', '#ff7a20', 6, 3, .05) if i % 2 else ROCK('#5a5058'), R.uniform(.16, .3), .4, i, (R.uniform(-.8, .8), R.uniform(-.35, .35), .8 + R.uniform(0, .25)), sub=3)


def rail():
    for x in (-1.0, -.35, .35, 1.0): box(.28, 1.7, .16, DARK('#8a6040'), (x, 0, -.1))
    for y in (-.5, .5): box(2.7, .07, .2, IRON('#8a8c94'), (0, y, .12)); box(2.7, .15, .06, IRON('#a8aab0'), (0, y, .24)); box(2.7, .2, .04, IRON('#6a6c72'), (0, y, .0)); [ball(.05, IRON('#5a5c62'), (x, y - .13, .02)) for x in (-1, -.35, .35, 1)]


def rope(col='#b08a50', leafy='#7fb04a'):
    R = .8
    for k, (z, rr) in enumerate(((-.35, .85), (-.12, .9), (.12, .86), (.34, .9))):
        for s in range(3):
            n = 90; tube([((rr + .06 * cos(i * .9 + s * 2.1)) * cos(2 * pi * i / n), (rr + .06 * cos(i * .9 + s * 2.1)) * sin(2 * pi * i / n), z + .06 * sin(i * .9 + s * 2.1)) for i in range(n + 1)], .065, BARK(col))
    tube([(.0, -.95, .35), (-.05, -1.05, 0), (.0, -1.0, -.45)], .13, BARK(col)); tube([(.8, -.3, .4), (1.1, -.5, .1), (1.2, -.6, -.5)], .1, BARK(col))
    if leafy: leaf((-.1, -1.05, .3), -.9, .55, leafy); leaf((.5, -.85, .4), .6, .5, leafy)


def grapple():
    for i in range(4):
        a = i * pi / 2 + .5; tube([(0, 0, -.9), (.45 * cos(a), .45 * sin(a), -1.05), (.85 * cos(a), .85 * sin(a), -.65), (.8 * cos(a), .8 * sin(a), -.15)], [.1, .1, .07, .012], BARK('#8a6a44')); ball(.05, mat('#7fb04a', glow='#9ad85a', power=2), (.8 * cos(a), .8 * sin(a), -.15))
    tube([(0, 0, -.9), (0, 0, .2)], .13, BARK('#8a6a44')); ring(.2, .06, IRON(), (0, 0, .4), (pi / 2, .0, 0)); tube([(0, 0, .55), (.15, 0, .95), (-.2, 0, 1.2), (.1, 0, 1.6)], .08, BARK('#c8a060')); leaf((.05, -.1, -.1), .9, .5, '#7fb04a')


def anchor():
    m = IRON('#6a5a7c'); g = mat('#b88cff', .1, glow='#a06cff', power=2.2, glass=.2); tube([(0, 0, -1.1), (0, 0, 1.0)], .13, m); ring(.24, .07, m, (0, 0, 1.25), (pi / 2, 0, 0)); tube([(-.6, 0, .75), (.6, 0, .75)], .09, m)
    tube([(-1.05, 0, -.25), (-.95, 0, -.85), (0, 0, -1.3), (.95, 0, -.85), (1.05, 0, -.25)], [.03, .12, .15, .12, .03], m); crystal(g, .6, .22, (0, -.15, -.15), tip=.5); crystal(g, .5, .22, (0, -.15, -.13), (pi, 0, 0), tip=.6)
    for s in (-1, 1): extrude([(s * 1.05, .0), (s * .75, -.35), (s * 1.25, -.4)], .06, m, .02); ball(.09, m, (s * .62, 0, .75))


def key():
    b = BRASS('#d8b060'); ring(.5, .1, b, (0, 0, .9), (pi / 2, 0, 0)); ring(.5, .04, IRON('#a8b8cc'), (0, 0, .9), (pi / 2, .9, 0)); ring(.5, .04, IRON('#a8b8cc'), (0, 0, .9), (pi / 2, -.9, 0)); ball(.17, mat('#5fb6ff', glow='#5fb6ff', power=3), (0, 0, .9))
    tube([(0, 0, .4), (0, 0, -1.6)], .1, b); [ring(.12, .05, b, (0, 0, z)) for z in (.32, .15, -1.0)]
    for z, w in ((-1.15, .5), (-1.35, .32), (-1.52, .5)): box(w, .12, .14, b, (w / 2, 0, z), bevel=.02)


def lantern(metal, glow, n=6):
    m = IRON(metal); lathe([(0, -.95), (.62, -.95), (.66, -.85), (.55, -.78), (0, -.78)], m, n=n); lathe([(0, 1.05), (.12, 1.0), (.2, .85), (.6, .6), (.66, .5), (0, .5)], m, n=n); ring(.2, .045, m, (0, 0, 1.25), (pi / 2, 0, 0))
    lathe([(0, -.78), (.46, -.78), (.46, .5), (0, .5)], mat(glow, .1, glow=glow, power=1.6), n=n); [tube([(.55 * cos(2 * pi * i / n), .55 * sin(2 * pi * i / n), -.8), (.55 * cos(2 * pi * i / n), .55 * sin(2 * pi * i / n), .55)], .045, m) for i in range(n)]; [ring(.55, .03, m, (0, 0, z)) for z in (-.15,)]


def tallystick():
    tube([(-1.4, 0, -.9), (-.3, 0, -.1), (1.4, 0, .95)], [.13, .16, .12], WOOD('#c8a878', .7)); d = mat('#2a1a10', .9)
    for i in range(11):
        t = -.95 + i * .19 + (.08 if i > 5 else 0); x, z = t, t * .66 + .07; box(.045, .36, .28, d, (x, 0, z + .09), (0, -.58, 0), 0)


def rings():
    o = cyl(1.0, .3, BARK(), (0, 0, 0), (pi / 2, 0, 0), 64, 0); m = mat('#d8a860', .7); t = m.node_tree; N, K = t.nodes, t.links; w = N.new('ShaderNodeTexWave'); w.wave_type = 'RINGS'; w.rings_direction = 'SPHERICAL'; w.inputs['Scale'].default_value = 3.2; w.inputs['Distortion'].default_value = 2.2; w.inputs['Detail Scale'].default_value = .8
    cr = N.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].color = rgb('#7a4a20'); cr.color_ramp.elements[1].color = rgb('#e8c080'); co = N.new('ShaderNodeTexCoord'); K.new(co.outputs['Object'], w.inputs[0]); K.new(w.outputs[0], cr.inputs[0]); K.new(cr.outputs[0], N['Principled BSDF'].inputs['Base Color']); cyl(.9, .33, m, (0, 0, 0), (pi / 2, 0, 0), 64, 0)


def moon():
    p = [(cos(a), sin(a)) for a in [math.radians(x) for x in range(50, 311, 6)]] + [(.38 + .82 * cos(a), .77 * sin(a)) for a in [math.radians(x) for x in range(290, 69, -6)]]
    extrude(p, .25, mat('#d8cfae', .7, bump=.9, bscale=5, glow='#e8dca8', power=.12), .09); R = random.Random(6)
    for i in range(5): ball(.035, mat('#ffffff', glow='#d8ecff', power=6), (R.uniform(.2, 1), -.1, R.uniform(-.6, .7)))


def locket():
    ball(.72, BRASS('#b8863a'), (0, 0, -.3), (1, .3, 1.05)); ring(.6, .05, BRASS('#e0b860'), (0, -.1, -.3), (pi / 2, 0, 0)); rock(mat('#4a7a2c', .95, bump=.9, bscale=20), .46, .25, 2, (0, -.14, -.3), (1, .35, 1)); ring(.13, .04, BRASS(), (0, 0, .55), (pi / 2, 0, 0))
    n = 26
    for i in range(n): a = pi * i / (n - 1); ring(.075, .022, BRASS(), (.75 * cos(a), 0, .62 + .85 * sin(a)), (pi / 2, a + (i % 2) * .9, 0), (1.3, 1, 1))


def candle():
    lathe([(0, -.9), (.75, -.9), (.8, -.8), (.55, -.74), (.3, -.7), (.3, -.5), (0, -.5)], BRASS('#a07838')); cyl(.25, .9, mat('#e8dcc0', .5, glow='#ffd8a0', power=.1), (0, 0, -.2)); [tube([(x, -.24 + abs(x) * .4, .25), (x * 1.05, -.26 + abs(x) * .4, -.1 - abs(x))], .05, mat('#e8dcc0', .5)) for x in (-.12, .1)]; ring(.25, .05, BRASS('#a07838'), (.85, 0, -.72), (pi / 2, 0, 0)); tube([(0, 0, .25), (.02, 0, .42)], .02, mat('#1a1210')); flame((0, 0, .38), .55)


def tinder():
    m = IRON('#8a7a68'); box(2.0, 1.2, .55, m, (0, 0, -.35), bevel=.08); o = box(2.0, 1.2, .1, m, (0, .75, .4), (-1.15, 0, 0), .04); rock(mat('#c8a468', 1, bump=1, bscale=25), .6, .45, 3, (-.35, 0, 0), (1.1, .8, .5)); rock(mat('#4a4c55', .3, bump=.3), .28, .3, 5, (.55, -.1, .05), facet=True); tube([(.3, -.45, .1), (.7, -.5, .25), (.95, -.3, .1), (.8, -.1, .08)], .05, IRON('#c0c4cc')); ball(.05, mat('#ffb040', glow='#ff9a30', power=12), (.52, -.35, .28))


def oilscale():
    for i, (x, z, r, a) in enumerate(((0, .1, 1.0, 0), (-.55, -.5, .6, .4), (.6, -.55, .55, -.5))):
        p = [(x + r * .78 * sin(t) * (1 - .25 * cos(t)), z + r * cos(t)) for t in [2 * pi * k / 30 for k in range(30)]]; extrude(p, .05, mat('#a8b8d8', .18, .7, bump=.35, bscale=3, glow='#88b0ff', power=.08), .05, -.12 * i); [tube([(x + .0, -.1 - .12 * i, z - r * .7), (x + k * r * .28, -.13 - .12 * i, z), (x + k * r * .36, -.1 - .12 * i, z + r * .6)], .012, mat('#e8f4ff', .2, .6)) for k in (-1, -.5, 0, .5, 1)]
    tube([(-.2, -.17, .8), (.05, -.17, .35), (-.1, -.17, .25), (.15, -.17, -.3)], .03, mat('#ffe060', glow='#ffd840', power=7), False)


def pasty():
    c = mat('#c8843c', .5, bump=.5, bscale=5); o = ball(1.0, c, (0, 0, -.2), (1.25, .75, .62)); [ball(.17, c, (1.22 * cos(a), -.5 + .3 * sin(a), -.28 + .55 * sin(a)), (1, .9, 1)) for a in [pi * k / 11 for k in range(12)]]; [tube([(x - .12, -.62 - .05 * (x == 0), .18), (x + .12, -.6, .0)], .028, mat('#5a2c10', .8)) for x in (-.4, 0, .4)]


def cake():
    lathe([(0, -.06), (1.3, -.06), (1.5, .06), (1.5, 0), (1.2, -.14), (0, -.14)], DARK('#a87448'), (0, 0, -.55)); cyl(1.0, .8, mat('#c88a3c', .8, bump=.7, bscale=9), (0, 0, -.15), bevel=.1); cyl(1.02, .16, mat('#f0dca0', .45, bump=.1), (0, 0, .28), bevel=.07)
    R = random.Random(2); [tube([(1.0 * cos(a), 1.0 * sin(a), .28), (1.04 * cos(a), 1.04 * sin(a), .05 - .25 * R.random())], [.1, .07], mat('#f0dca0', .45)) for a in [i * .48 for i in range(13)]]; o = extrude([(.1, .55), (-.35, -.05), (-.05, -.05), (-.15, -.5), (.35, .12), (.05, .12), (.3, .55)], .09, mat('#ffd040', .3, glow='#ffc020', power=1.8), .03); o.location = (0, -.1, .95)


FISH = lambda *a, **k: (lambda: fish(*a, **k))
PAPER = lambda *a, **k: (lambda: paper(*a, **k))
def L(f, *a, **k): return lambda: f(*a, **k)


def both(*fs): return lambda: [f() for f in fs]


cut = lambda: paper(lines(5, skip=(2,), seed=4) + [(.04, *circ(.35, -.55, .3))], '#c8ccc0', ink='#3a4450')
hammer4 = lambda: paper([(.05, *circ(x, z, .2)) for x, z in ((-.45, .6), (.45, .6), (-.45, -.55), (.45, -.55))] + [(.03, (x - .1, z), (x + .1, z)) for x, z in ((-.45, .6), (.45, .6), (-.45, -.55), (.45, -.55))] + [(.03, (x, z - .1), (x, z + .1)) for x, z in ((-.45, .6), (.45, .6), (-.45, -.55), (.45, -.55))], '#d8c8a0')
chart = lambda: paper([(.022, (-.6, .8), (.1, .4), (.5, .8)), (.022, (.1, .4), (-.1, -.3), (.5, -.9)), (.022, (-.1, -.3), (-.65, -.6))] + [(.06, (x, z), (x + .01, z + .01)) for x, z in ((-.6, .8), (.1, .4), (.5, .8), (-.1, -.3), (.5, -.9), (-.65, -.6))] + [(.018, *circ(.0, 0, .8, 30))], '#1c3050', glow='#90d0ff')
keyrub = lambda: paper([(.07, *circ(0, .25, .3)), (.09, (0, .0), (0, -.35), (0, -.75)), (.05, (-.25, -.8), (.25, -.8))], '#a8a4b0', glow='#a8ffd0')
scrap = lambda: paper(lines(4, .6, .45, .3, seed=7), '#d8cba0', w=.85, h=.75, rip=.12)
blank = lambda: paper([], '#e8dcc0', rip=.06, curl=.3)
BURN = [[(-.25, -.55), (-.35, -.1), (0, .2), (-.05, .65)], [(.05, -.55), (.32, -.2), (.1, .1), (.25, .4)]]
ITEMS = {
    'starter-sickle': (L(sickle), 0), 'sickle-1': (L(sickle, '#a8b0ba', '#8a6a44', '#5a8a30'), 0), 'sickle-2': (L(sickle, '#8a868e', '#5a4038', '#c8501c', '#ff7a30'), 0), 'sickle-3': (L(sickle, '#d8ceb4', '#4a3440', '#7a4ac8'), 0), 'sickle-4': (L(sickle, '#55525e', '#5a3a28', '#c86a1c', '#ff5a18'), 0),
    'staff-1': (L(staff, '#a87a4c', '#40b8f0', IRON), 1), 'staff-2': (L(staff, '#8a6a3c', '#40d890', BRASS), 1), 'staff-3': (L(staff, '#4a3c50', '#b0b8ff', IRON), 1), 'staff-4': (L(staff, '#54443c', '#ff5a20', BRASS), 1),
    'torch': (torch, .35), 'ladder': (ladder, .15), 'platform': (platform, 0, 25), 'dirt-block': (lambda: block(mat('#9a7048', .95, tex='brown_mud_03', scale=.5), mat('#6a4a2c', .95, tex='brown_mud_03')), 0, 30), 'basalt-block': (lambda: block(ROCK('#7a747c')), 0, 30), 'obsidian-block': (lambda: block(veined('#2a2238', '#9a6cff', 3, 1.3, .02, .15)), 0, 30),
    'timber-support': (lambda: posts(WOOD('#a87a4c'), DARK(), IRON('#6a6c72')), 0), 'basalt-support': (lambda: posts(ROCK('#77717c'), ROCK('#5c5862'), IRON('#8a5a34')), 0), 'blast-charge': (charge, 0), 'chest': (L(model, 'treasure_chest', turn=-25, bright=1.3), 0, 20), 'camp': (tent, 0, 12),
    'warden-quiver': (quiver, .35), 'kaels-hammer': (hammer, .6), 'glowcap': (mushrooms, 0), 'shadow-root-cutting': (L(roots, '#5a4460', '#b06cff'), 0), 'godforge-fragment': (L(shard, '#e8b040', '#ffb030', .9), .4),
    'curio-unstruck-bell': (bell, 0), 'curio-jar-of-noon': (L(jar, '#ffe090', '#ffd060'), 0), 'curio-blank-page': (blank, .1), 'curio-lost-moon': (moon, 0), 'curio-stubborn-seed': (L(egg, '#9a6a38', '#a8d850', None), .2), 'curio-tally-stick': (tallystick, 0), 'curio-blinking-mirror': (L(loupe, '#c8d8f0', '#b89a58', '#a8c8ff'), .4),
    'curio-unsigned-letter': (letter, .1), 'curio-pressed-rose': (L(bloom, '#8ab0e0', '#6a9ae8', '#ffe8a0', 8, 2), .2), 'curio-moss-locket': (locket, 0), 'curio-lamp-wick': (candle, 0), 'curio-kept-coal': (lambda: rock(veined('#2a2224', '#ff6a18', 8, 1.6, .05), 1, .4, 3), 0), 'curio-clean-ink': (L(jar, '#f0f4ff', '#d8e0ff', True, .25, True), 0), 'curio-backward-rings': (rings, 0, 8), 'curio-folded-shadow': (L(cloth, '#2a2236', '#a06cff'), 0), 'curio-last-chart': (chart, .1),
    'courier-honeycomb': (honeycomb, 0), 'hatbox-of-small-crowns': (hatbox, 0, 20), 'curators-loupe': (loupe, .6), 'moonwake-bloom': (L(bloom, '#c8d4f4', '#a8b8ff', '#e8d0ff'), 0), 'eclipse-glass': (L(loupe, '#1a1020', '#d8b040', '#3a1a50'), .5),
    'basalt-blank': (stone, 0), 'spellstone-ember': (L(stone, '#ff7a20', BURN), 0), 'spellstone-bone': (L(stone, '#f0e0b8', [[(0, -.6), (0, .6)], [(-.35, .3), (0, .05), (.35, .3)], [(-.35, -.1), (0, -.35), (.35, -.1)]]), 0), 'spellstone-shadow': (L(stone, '#a05cff', [[(.3, .5), (-.3, .45), (-.5, 0), (-.3, -.45), (.3, -.5)], [(.1, .2), (.15, -.2)]]), 0), 'spellstone-common': (L(stone, '#ffd060', [[(0, -.6), (0, .6)], [(-.45, 0), (.45, 0)], [(-.25, .25), (.25, -.25)], [(-.25, -.25), (.25, .25)]]), 0),
    'ashwood-log': (L(log, '#a8a4a8', '#d8ccc0'), 0, 18), 'char-oak-log': (L(log, '#54443c', '#b87a48', '#c84a10'), 0, 18), 'rootglass-bough': (L(log, '#7a7a48', '#8af0c0', '#40e0a0'), 0, 18), 'cypress-log': (L(log, '#6a7050', '#b8a878'), 0, 18), 'ironwood': (L(log, '#4a4450', '#c86a34', '#a83a08'), 0, 18),
    'charcoal': (lambda: [rock(veined('#26222a', '#c83a08', 3, 2.4, .025), r, .4, s, (x, y, z), facet=False) for r, s, x, y, z in ((.7, 2, -.3, 0, 0), (.5, 5, .65, -.15, -.15), (.42, 8, .1, -.1, .65))], 0), 'stormscale': (oilscale, 0), 'thundercake': (cake, 0, 22), 'cold-miners-pasty': (pasty, 0, 12), 'margin-note-scrap': (scrap, .1), 'copy-seed': (L(egg, '#b08a48', '#70e0a0', '#6aa84a'), 0), 'keyhole-rubbing': (keyrub, .1), 'tinderbox': (tinder, 0, 28),
    'rusted-rivet': (rivet, .5), 'waterlogged-ledger-page': (cut, .1), 'root-crate': (L(crate, '#9a7448', '#6a5a3a', '#7fd04a'), 0, 16), 'seam-crate': (L(crate, '#7a6a70', '#c86a24', '#40e8c8'), 0, 16), 'hearth-crate': (L(crate, '#5a4440', '#a84a1c', '#ffb040'), 0, 16), 'ember-grub': (grub, 0),
    'worn-rod': (L(rod, '#9a7a58', '#d8d0c0', '#c8c0b0'), .6), 'root-rod': (L(rod, '#8a6a3c', '#c8d0a8', '#7fb04a', None, '#4a6a2c'), .6), 'seam-rod': (L(rod, '#6a5a68', '#e0b080', '#40d8c0', None, '#c8601c'), .6), 'glowline-rod': (L(rod, '#5a7a98', '#80e0ff', '#ff5a90', '#60b0ff'), .6),
    'seam-bucket': (bucket, 0, 22), 'seam-bucket-water': (L(bucket, '#8a8a90', '#2a78a8'), 0, 32), 'seam-bucket-lava': (L(bucket, '#7a6a68', '#ff6a10', '#ff6a10'), 0, 32), 'lampfish-oil': (L(flask, '#e8a820', '#e8a010'), 0), 'tackle-box': (tackle, 0, 20), 'anglers-patience': (L(reel, '#a07838', '#8a5a34', '#7fb04a', True), 0), 'lodge-reel': (L(reel, '#c89a40', '#6a4028', '#e8c860'), 0),
    'mirror-slate': (lambda: slate('#a8b4d0', '#d0dcff', DARK('#a87a4c')), .15), 'mirror-slate-ii': (lambda: slate('#7a58c0', '#b080ff', BRASS('#a07838')), .15), 'waystone-shard': (L(shard, '#8a50e0', '#9a5cff', .8), .2), 'rift-splinter': (L(shard, '#3a2c58', '#8a6cd8', .5), .5), 'nightglass': (L(cluster, '#3a3068', '#a090ff', power=.25), 0), 'rootglass': (L(cluster, '#2a8a50', '#40d880', power=.3), 0), 'prismite': (L(cluster, '#b8984c', '#e8c060', power=.2), 0), 'meridian-glass': (L(shard, '#2a68b0', '#40a0ff', .5), .2),
    'four-hammer-marks': (hammer4, .1), 'seam-cart': (cart, 0, 18), 'seam-rail': (rail, 0, 35), 'bark-rope': (rope, 0, 28), 'thornroot-grapple': (grapple, .2), 'rift-anchor': (anchor, 0), 'umbral-sigil': (L(sigil, '#8a78b0', '#9a6cff', 'moon'), 0), 'verdant-sigil': (L(sigil, '#7a9a50', '#60e0a0', 'leaf'), 0), 'luminous-sigil': (L(sigil, '#e0b860', '#ffe8a0', 'sun'), 0), 'celestial-sigil': (L(sigil, '#a8b4cc', '#50b0ff', 'star'), 0),
    'inkstone': (lambda: rock(veined('#2a2438', '#7a5cff', 5, 1.5, .03, .2), 1, .4, 4, scale=(1.15, .9, .85)), 0), 'heart-amber': (lambda: rock(mat('#d88a24', .1, glass=.45, glow='#ff9a20', power=.5), 1, .3, 6, scale=(1, .8, 1)), 0), 'dawnglass': (lambda: rock(mat('#c8a860', .1, glass=.3, glow='#e8c070', power=.2), 1, .4, 7, scale=(1.15, .8, .85), facet=True), 0), 'starsteel': (lambda: rock(mat('#98a8c0', .22, .95, bump=.4, bscale=4), 1, .4, 9, scale=(1.15, .9, .85), facet=True), 0),
    'veil-lantern': (L(lantern, '#7a6a94', '#a07cf0'), 0, 10), 'rootsever-billhook': (L(sickle, '#8ad8b0', '#b88a48', '#5a8a30', '#9affd0'), .5), 'dawn-lens': (prism_lens, .4), 'orrery-key': (key, .5),
    # the Gambler's boxes
    'iron-chest': (L(model, 'treasure_chest', '#7c8088', .9, -25, bright=1.3), 0, 20), 'silver-coffer': (L(model, 'treasure_chest', '#a8c0e0', .9, -25, bright=2.0), 0, 20), 'golden-reliquary': (L(model, 'treasure_chest', '#f0b030', .9, -25, bright=2.0), 0, 20),
    'void-cache': (L(model, 'treasure_chest', '#5a3a90', .95, -25, bright=1.5), 0, 20), 'eclipse-vault': (L(model, 'treasure_chest', '#b03018', .95, -25, bright=1.7), 0, 20),
    # fish
    'ash-perch': (FISH('#8a8088', '#c8c0c4', '#6a6068', stripe='#5a525a'), 0), 'mire-carp': (FISH('#6a7038', '#c0b878', '#54582c', 'carp'), 0), 'lampfish': (both(FISH('#4a3c6a', '#8a78a8', '#3a2c54', 'deep', tilt=0, glow='#4a3c6a'), L(lure, '#ffd060')), .2), 'moonbelly': (FISH('#8aa0d0', '#f4f6ff', '#a8b8e0', 'deep', glow='#c8d8ff'), 0), 'mirrorfin': (FISH('#a8b8cc', '#ffffff', '#d8e4f0', 'minnow', stripe='#e8f4ff'), 0), 'burnt-fish': (FISH('#2a2220', '#4a3a32', '#1c1614', cooked=True), 0),
    'blindfin': (FISH('#a894a8', '#e8dce0', '#8a7488', 'minnow', eye='#e8e0e8'), 0), 'rootling-eel': (FISH('#7a5a30', '#c8a868', '#7fb04a', 'eel', stripe='#4a6a24'), 0), 'glowcap-minnow': (FISH('#1c6a9a', '#80e8ff', '#40c0f0', 'minnow', eye='#a0ffff', glow='#40c0ff'), 0), 'mere-perch': (FISH('#3a7a50', '#b8d898', '#2a5a3c', stripe='#245038'), 0), 'emberling': (FISH('#c84a14', '#ffc060', '#8a2408', 'perch', glow='#ff6a20'), 0), 'slagjaw-eel': (FISH('#54586a', '#9aa0a8', '#40d8c8', 'eel', eye='#40ffe0', glow='#40d8c8'), 0),
    'the-kept-morning': (FISH('#e0a830', '#fff4d0', '#ffd870', 'deep', glow='#ffd060'), 0), 'the-unpaid-debt': (FISH('#9a2c10', '#e89040', '#5a1408', 'deep', eye='#ff4020', glow='#c83a10', stripe='#3a0c04'), 0), 'cold-coalfish': (FISH('#302a30', '#6a5c60', '#1c181c', 'carp', eye='#ff7a30'), 0), 'pressure-pike': (FISH('#4c4460', '#8a80a0', '#c8642c', 'pike', eye='#ffc060', stripe='#342c48'), 0), 'the-fifth-ember': (FISH('#e8701c', '#fff0d0', '#ffb040', 'deep', glow='#ff8a30', stripe='#fff0e0'), 0),
    'tallyfish': (FISH('#9a8060', '#e0d0a8', '#7a6448', stripe='#4a3826'), 0), 'overdue-dace': (FISH('#6a5478', '#c8b0d8', '#54406a', 'minnow'), 0), 'struck-through-shiner': (FISH('#a0a0ac', '#f0f0f4', '#787884', 'minnow', stripe='#3c3c48'), 0), 'countback-chub': (FISH('#8a5838', '#d8a880', '#6a4028', 'carp'), 0), 'duplicate-darter': (FISH('#8068a0', '#d0b8e8', '#604c80', 'minnow', stripe='#c090e8'), 0), 'quill-minnow': (FISH('#3c5484', '#a0b8e0', '#6078b0', 'minnow'), 0), 'waterline-loach': (FISH('#2c7080', '#90d0d8', '#245866', 'pike'), 0),
    'balance-bream': (FISH('#7c7040', '#d8d090', '#9a8c54', 'carp'), 0), 'carry-one-carp': (FISH('#8a6420', '#e8c078', '#c08a34', 'carp', stripe='#5c4010'), 0), 'closing-entry-carp': (FISH('#783858', '#e0a0c0', '#a8507c', 'carp'), 0), 'column-pike': (FISH('#3c5c48', '#8cc4a0', '#5a8a6c', 'pike', stripe='#22382c'), 0), 'errata-ray': (FISH('#6a6a58', '#d0d0b8', '#8c8c74', 'deep'), 0),
    'inkblot-gudgeon': (FISH('#302c3c', '#7c7094', '#4c445e', 'perch', eye='#c8b8f0', stripe='#14101c'), 0), 'ledgerfin': (FISH('#5c6c7c', '#c8d8e8', '#8098b0', stripe='#3c4a58'), 0), 'margin-loach': (FISH('#4c6c5c', '#a8dcb8', '#6a9480', 'eel'), 0), 'receipt-eel': (FISH('#b0a890', '#f4ead8', '#c8bc9c', 'eel', stripe='#7a705c'), 0), 'rivet-ruffe': (FISH('#6c5040', '#c8a080', '#a0785c', 'perch', stripe='#3e2c20'), 0),
    'seal-wax-snapper': (FISH('#8c2828', '#e88068', '#c03c30', 'deep', eye='#ffd080'), 0), 'tally-perch': (FISH('#4c6c38', '#a8d080', '#6a9450', stripe='#26381a'), 0), 'unsigned-sprat': (FISH('#98a0a8', '#f0f4f8', '#b8c0c8', 'minnow'), 0),
    'baked-ash-perch': (L(meal, '#c88a4c', '#e8c08a'), 0, 38), 'seared-mirrorfin': (L(meal, '#c8b090', '#f0e4d0', 'minnow'), 0, 38), 'smoked-rootling-eel': (L(meal, '#8a4a1c', '#c8803c', 'eel'), 0, 38), 'mire-carp-supper': (L(meal, '#a88a40', '#d8c880', 'carp'), 0, 38), 'lampfish-fry': (L(meal, '#e0a030', '#ffd870', 'deep'), 0, 38), 'moonbelly-fillet': (L(meal, '#d8c8c0', '#fff4ec', 'deep', '#7a9ad0'), 0, 38),
}


def scene(roll, up):
    sc = bpy.context.scene; bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); el = math.radians(up)
    V = Matrix.Rotation(-roll, 3, 'Y'); piv = bpy.data.objects.new('p', None); bpy.context.collection.objects.link(piv)
    for o in list(bpy.data.objects):
        if o is not piv and o.parent is None: o.matrix_world = Matrix.Rotation(-roll * -1, 4, 'Y') @ o.matrix_world
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
    d = Vector((.28, -1, 0)).normalized() * cos(el) + Vector((0, 0, sin(el))); q = (-d).to_track_quat('-Z', 'Y'); inv = q.inverted(); pts = []
    for o in bpy.data.objects:
        if o.type in ('MESH', 'CURVE'):
            e = o.evaluated_get(dg); m = e.to_mesh(); pts += [inv @ (o.matrix_world @ v.co) for v in m.vertices]; e.to_mesh_clear()
    lo, hi = (Vector([f(p[i] for p in pts) for i in range(3)]) for f in (min, max)); c = (lo + hi) / 2; s = max(hi.x - lo.x, hi.y - lo.y)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); bpy.context.collection.objects.link(cam); cam.data.type = 'ORTHO'; cam.data.ortho_scale = s * 1.08; cam.rotation_euler = q.to_euler(); cam.location = q @ Vector((c.x, c.y, hi.z + 10)); cam.data.clip_end = 100; sc.camera = cam
    for v, e, col, sz in (((-.8, .9, .9), 4.6, (1, .93, .82), .06), ((1, .35, -.5), 3.2, (.55, .68, 1), .05), ((.5, .1, 1), .7, (1, .8, .6), .3)):
        l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'SUN')); l.data.energy = e; l.data.color = col; l.data.angle = sz; l.rotation_euler = (q @ Vector(v)).to_track_quat('Z', 'Y').to_euler(); bpy.context.collection.objects.link(l)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes.get('Background'); bg.inputs[0].default_value = (.5, .52, .6, 1); bg.inputs[1].default_value = .4
    r = sc.render; r.engine = 'CYCLES'; sc.cycles.samples = 20; sc.cycles.use_denoising = True; r.film_transparent = True; sc.cycles.film_transparent_glass = True; r.resolution_x = r.resolution_y = int(os.environ.get('RES', 360)); r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'; sc.view_settings.view_transform = 'Standard'; sc.view_settings.exposure = .25; r.threads_mode = 'FIXED'; r.threads = 1


if __name__ == '__main__':
    for iid in ONLY or ITEMS:
        bpy.ops.wm.read_factory_settings(use_empty=True); f, roll, *up = ITEMS[iid]
        try:
            f(); scene(roll, up[0] if up else 9); bpy.context.scene.render.filepath = f'{OUT}/it_{iid}.png'; bpy.ops.render.render(write_still=True)
        except Exception as e:
            import traceback; print('FAILED', iid, repr(e), traceback.format_exc().splitlines()[-3])
