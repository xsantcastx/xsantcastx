"""Cloth for the Forge: hoods, mantles, robes, capes and tabards (soft pieces with folds and torn
hems). Hard plate and bone live in armour.py; both register into gear.GEAR.
"""
import math
import random
import bmesh
import bpy
from mathutils import Vector
from .util import link, apply_mod
from .armour import shell, sculpt, tube


def g_hood(ctx, p):
    """A deep cowl: a closed hood with a face-shaped opening whose rim stands forward as a tunnel
    and whose brow sags over the face (the face sits in shadow), creases running back from the
    rim, a soft point falling down the back; a mantle under it on the shoulders. p: mantle (true;
    false drops it for a slim, vertical read), skirt (0.5: how far the hood's hem spreads onto the
    shoulders), scale (hood size), depth, droop, open; peak (0..1: the back draws up into a point at
    the back-top instead of a soft fall), hem (lowest elevation, degrees, -58; lower = a longer cowl
    skirt), rag (0..1 torn hem), creases (crease depth scale), sim (drop the skirt as real cloth onto the
    shoulders, the head part pinned), frames, bending, push (collider offset: rest the skirt
    over armour and a standing collar), skirt_y (spread the skirt front and back too), seed."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'cloak'))
    out = []
    sc = p.get('scale', 1.0)
    R = (0.165 * hs * sc, 0.2 * hs * sc, 0.19 * hs * sc)
    c = hc + Vector((0, 0.015, 0.0))
    deep, droop = p.get('depth', 0.06) * hs, p.get('droop', 0.035) * hs
    ow, tc, oh = math.radians(p.get('open', 40)), -0.25, 0.62   # opening: half width, centre and half height (t units)
    nu, nv = 56, 22 + int(max(0, -58 - p.get('hem', -58)) / 6)
    ph0, ph1 = math.radians(p.get('hem', -58)), math.radians(88)
    peak, cr = p.get('peak', 0.0), p.get('creases', 1.0)
    rg = random.Random(p.get('seed', 5))
    bm = bmesh.new()
    rows, keep = [], []
    for i in range(nv + 1):
        ph = ph0 + (ph1 - ph0) * i / nv
        row = []
        for j in range(nu):
            th = -math.pi / 2 + 2 * math.pi * j / nu          # j = 0 looks straight ahead (-Y)
            d = Vector((R[0] * math.cos(ph) * math.cos(th), R[1] * math.cos(ph) * math.sin(th), R[2] * math.sin(ph)))
            t = d.z / R[2]
            df = abs((th + math.pi / 2 + math.pi) % (2 * math.pi) - math.pi)   # 0 ahead, pi behind
            q = math.hypot(df / ow, (t - tc) / oh)          # < 1 inside the face opening
            e = max(0.0, min(1.0, 1 - (q - 1) / 0.9))         # 1 on the rim, fading back over the head
            up = max(0.0, min(1.0, (t - tc + 0.2) / 0.9))     # the brow and above
            co = c + d
            co.y -= deep * e * (0.3 + 0.7 * up)
            co.z -= droop * e * up * up
            co += d.normalized() * (0.007 * cr * hs * math.sin(df * 7 + 2.2 * t) * (1 - 0.7 * e))   # creases
            b = max(0.0, (df - 1.9) / 1.24)
            co.y += (0.07 + 0.06 * peak) * hs * b * max(0.0, t) ** 2                    # the back point
            co.z -= 0.03 * (1 - peak) * hs * b * max(0.0, t) ** 4
            if peak:                                                                   # drawn up and pinched to a peak
                bb = max(0.0, (df - 1.2) / 1.94)
                co.z += 0.035 * peak * hs * bb ** 2 * max(0.0, t) ** 3
                co.y += 0.05 * peak * hs * bb ** 2 * max(0.0, t) ** 2
                co.x = c.x + (co.x - c.x) * (1 - 0.45 * peak * bb * max(0.0, t) ** 2)
            if t < -0.4:                                                               # skirt onto the shoulders
                co.x *= 1 + p.get('skirt', 0.5) * (-0.4 - t)
                if p.get('skirt_y'):                                                       # spread front and back too
                    co.y = c.y + (co.y - c.y) * (1 + p['skirt_y'] * (-0.4 - t))
                co.y += 0.06 * (-0.4 - t) * (1 if df > 1.2 else 0.3)
            row.append((bm.verts.new(co), q))
        rows.append(row)
    rag = p.get('rag', 0.0)
    cut, cc = [], 0.0
    for j in range(nu):                    # ragged hem: each column ends at its own row, a few long tongues
        cc = 0.5 * cc + 0.5 * rg.random() * 3 * rag
        cut.append(int(cc) + (rg.randint(2, 3) if rg.random() < 0.12 * rag else 0))
    for i in range(nv):
        for j in range(nu):
            ring = [rows[i][j], rows[i][(j + 1) % nu], rows[i + 1][(j + 1) % nu], rows[i + 1][j]]
            if sum(q for _, q in ring) / 4 < 1.0 or i < cut[j]:
                continue
            bm.faces.new([v for v, _ in ring])
    crown = [bm.edges.get((rows[nv][j][0], rows[nv][(j + 1) % nu][0])) for j in range(nu)]
    bmesh.ops.contextual_create(bm, geom=[e for e in crown if e])
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    # the opening was cut along quads: relax its rim along itself so it reads as one soft curve
    rim = [v for v in bm.verts if any(e.is_boundary for e in v.link_edges) and v.co.z < c.z + 0.6 * R[2]]
    for _ in range(6):
        nxt = {}
        for v in rim:
            nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(nb) == 2:
                nxt[v] = v.co * 0.4 + (nb[0].co + nb[1].co) * 0.3
        for v, co in nxt.items():
            v.co = co
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('hood'); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('hood', me)); me.materials.append(m)
    if p.get('sim') and getattr(ctx, 'ref', None) is not None:
        # the head part holds its cut; everything below the jaw falls as cloth onto the shoulders
        pin = o.vertex_groups.new(name='pin')
        zp = c.z - 0.35 * R[2]
        for vx in me.vertices:
            w = max(0.0, min(1.0, (vx.co.z - zp) / (0.25 * R[2]) + 1))
            if w > 0:
                pin.add([vx.index], w, 'REPLACE')
        o = _drape(o, ctx, frames=p.get('frames', 60), bending=p.get('bending', 40.0), mass=0.9, push=p.get('push', 0.03))
        bm2 = bmesh.new(); bm2.from_mesh(o.data)
        bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces); bm2.to_mesh(o.data); bm2.free()
    o = apply_mod(o, 'SOLIDIFY', thickness=0.01, offset=0)
    out.append((sculpt(o, 0.06, 0.004), 'head'))
    if not p.get('mantle', True):
        return out
    # mantle on the shoulders
    nz = ctx.J['neck'].z - 0.02
    mt = shell(Vector((0, ctx.J['neck'].y + 0.01, nz)), (0.2 * ctx.k, 0.15 * ctx.k, 0.11 * ctx.k), (0, 360), (-35, 40), m, nu=48, nv=8, flare=0.35, thick=0.007, scallop=-8, name='mantle')
    for v in mt.data.vertices:            # the front falls into a soft cowl under the chin, not a flat bib
        f = max(0.0, min(1.0, (ctx.J['neck'].y - v.co.y) / (0.12 * ctx.k)))
        w = max(0.0, 1 - abs(v.co.x) / (0.13 * ctx.k))
        low = max(0.0, min(1.0, (nz + 0.06 * ctx.k - v.co.z) / (0.1 * ctx.k)))
        v.co.z -= 0.05 * ctx.k * f * w * w * low
        v.co.y -= 0.015 * ctx.k * f * w * low
    out.append((sculpt(mt, 0.045, 0.006), 'chest'))
    return out


def _collider(ctx, push=0.03):
    """The bare body (no arms: they swing in the poses), pushed out past the plate, as a cloth
    collider. None when the context has no body copy (old character path): no sim then."""
    ref, vreg = getattr(ctx, 'ref', None), getattr(ctx, 'vreg', None)
    if ref is None or vreg is None:
        return None
    me = ref.data.copy()
    bm = bmesh.new(); bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    arms = [v for v in bm.verts if vreg[v.index] in ('upper_arm', 'forearm', 'hand')]
    bmesh.ops.delete(bm, geom=arms, context='VERTS')
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * push
    bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('cloth_collider', me))
    n = len(me.polygons)
    if n > 5000:
        o = apply_mod(o, 'DECIMATE', ratio=5000 / n)
    o.hide_render = True
    o.modifiers.new('collision', 'COLLISION')
    o.collision.thickness_outer = 0.01
    o.collision.cloth_friction = 8
    return o


def _drape(o, ctx, frames=80, bending=70.0, mass=0.8, push=0.03):
    """Drop the cloth under gravity for `frames` (its 'pin' vertex group held), colliding with the
    body; keep the last frame as plain mesh. A real cloth bake, headless."""
    col = _collider(ctx, push)
    if col is None:
        return o
    sc = bpy.context.scene
    f0 = sc.frame_current
    m = o.modifiers.new('cloth', 'CLOTH')
    s = m.settings
    s.quality = 7
    s.mass = mass
    s.air_damping = 3.0
    s.tension_stiffness = s.compression_stiffness = 60
    s.shear_stiffness = 20
    s.bending_stiffness = bending
    s.vertex_group_mass = 'pin'
    s.pin_stiffness = 10
    c = m.collision_settings
    c.collision_quality = 3
    c.distance_min = 0.008
    c.use_self_collision = True
    c.self_distance_min = 0.005
    m.point_cache.frame_start = 1
    m.point_cache.frame_end = frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    old = o.data
    o.modifiers.remove(m)
    o.data = me
    bpy.data.meshes.remove(old)
    o.vertex_groups.clear()
    cm = col.data
    bpy.data.objects.remove(col); bpy.data.meshes.remove(cm)
    sc.frame_set(f0)
    return o


def g_robe(ctx, p):
    """A long split robe from the belt to the ankles (or, with "top": "shoulders", a cape hung from
    the shoulders behind the pauldrons): open at the front (gap in degrees), riding the hips/chest.
    Folds gather fine at the top and open into a few heavy ones at the hem; the hem is ragged, cut
    into strips. With "sim": true it is dropped as real cloth onto the body (pinned at the top).
    "lining": a material key for the inside face (a cape dark outside, oxblood within); "rag" (0..1)
    scales the torn hem (0 = a clean, heavy hem); "girth_x": how far out (m) the body is measured
    for the top's width (a cape's default 0.45 can catch the arms of an A-posed body and float wide); "trim": a material key for a rolled edge down the
    front opening and round the hem (an iron- or bone-bound coat skirt); "weight": hem mass factor."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'cloak'))
    rg = random.Random(p.get('seed', 7))
    cape = p.get('top') == 'shoulders'
    sim = p.get('sim', False) and getattr(ctx, 'ref', None) is not None
    z0 = (J['neck'].z - 0.06 * ctx.k) if cape else (J['hips'].z + 0.05 * ctx.k)
    fy, by, hw, cy = ctx.girth(z0, x_max=p.get('girth_x', 0.3 if not cape else 0.45))
    rx0, ry0 = hw + (0.05 if cape else 0.03), (by - fy) / 2 + (0.06 if cape else 0.035)
    L = p.get('length', 0.9) * ctx.k
    hem = p.get('hem', 1.9)                # hem width over waist width
    gap = math.radians(p.get('gap', 50))
    folds = p.get('folds', 13)
    nu, nv = p.get('nu', 80), p.get('nv', 36)
    ph = [rg.uniform(0, 2 * math.pi) for _ in range(5)]

    def fold(a, v):
        # heavy folds with uneven depth that wander a little down the length, fine gathers at the top
        big = (0.02 + 0.1 * v) * math.sin(a * folds + ph[0] + 0.7 * v * math.sin(a * 2 + ph[1])) * (0.6 + 0.4 * math.sin(a * 3.3 + ph[2]))
        fine = 0.03 * (1 - v) ** 2 * math.sin(a * folds * 2.4 + ph[3])
        broad = 0.05 * v * math.sin(a * folds * 0.45 + ph[4])
        return 1 + big + fine + broad

    bm = bmesh.new()
    rows = []
    for i in range(nv + 1):
        v = i / nv
        z = z0 - L * v
        k = 1 + (hem - 1) * v ** 1.3
        row = []
        for j in range(nu + 1):
            a = -math.pi / 2 + gap / 2 + (2 * math.pi - gap) * j / nu
            f = fold(a, v)
            row.append(bm.verts.new((math.cos(a) * rx0 * k * f, cy + math.sin(a) * ry0 * k * f, z)))
        rows.append(row)
    # ragged hem: each column ends at its own length, with a few long tears and dangling strips
    rag = p.get('rag', 1.0)
    cut, c = [], 0.0
    for j in range(nu):
        c = 0.5 * c + 0.5 * rg.random() * 4 * rag
        cut.append(int(c + (rg.randint(3, 6) if rg.random() < 0.1 * rag else 0)))
    for i in range(nv):
        for j in range(nu):
            if i >= nv - cut[j]:
                continue
            bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
    slits, j = set(), rg.randint(3, 6)
    while j < nu - 2 and rag > 0.3:                      # tears every few columns: strips a hand wide, not threads
        for i in range(nv - rg.randint(4, 11), nv):
            slits.add((i, j))
        j += rg.randint(4, 9)
    tear = []
    for (i, j) in slits:
        e = bm.edges.get((rows[i][j], rows[i + 1][j]))
        if e is not None and len(e.link_faces) == 2:
            tear.append(e)
    if tear:
        bmesh.ops.split_edges(bm, edges=tear)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.verts.index_update()
    # the edges a trim follows (indices survive the drape: cloth keeps the vertex order)
    edges = []
    if p.get('trim'):
        for jj in (0, nu):
            edges.append([rows[i][jj].index for i in range(nv + 1) if rows[i][jj].is_valid])
        hem_i = nv - max(cut) - 1 if rag > 0 else nv
        edges.append([rows[hem_i][jj].index for jj in range(nu + 1) if rows[hem_i][jj].is_valid])
    me = bpy.data.meshes.new('robe'); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('robe', me)); me.materials.append(m)
    if sim:
        top = z0 - L * (1.5 if cape else 1.0) / nv
        pin = o.vertex_groups.new(name='pin')
        for vx in me.vertices:
            if vx.co.z > top + 1e-4:
                pin.add([vx.index], 1.0, 'REPLACE')
        o = _drape(o, ctx, frames=p.get('frames', 80), bending=p.get('bending', 70.0), mass=0.8 * p.get('weight', 1.0))
    me = o.data
    # point every face out from the body axis, so the solidify's second shell is the inside
    ax = Vector((0, cy, 0))
    s_ = sum((f.center - ax - Vector((0, 0, f.center.z))).dot(f.normal) for f in me.polygons)
    if s_ < 0:
        me.flip_normals()
    trims = [[me.vertices[i].co.copy() for i in e] for e in edges if len(e) > 2]
    lining = p.get('lining')
    if lining:
        me.materials.append(ctx.mat(lining))
    o = apply_mod(o, 'SOLIDIFY', thickness=p.get('thick', 0.005), offset=0, material_offset=1 if lining else 0,
                  material_offset_rim=1 if lining else 0)
    out = [(sculpt(o, 0.05, 0.007 if sim else 0.012, levels=1), 'chest' if cape else 'hips')]
    tm = ctx.mat(p['trim']) if p.get('trim') else None
    for pts in trims:
        out.append((tube(pts, p.get('trim_r', 0.007) * ctx.k, tm, ring=7, name='robe_trim'), 'chest' if cape else 'hips'))
    return out


def g_tabard(ctx, p):
    """Torn cloth panels hanging front and back from the belt, with folds and a ragged hem."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'cloak'))
    rg = random.Random(p.get('seed', 9))
    out = []
    z = J['hips'].z + 0.02
    fy, by, hw, cy = ctx.girth(z, x_max=0.25)
    L = p.get('length', 0.62) * ctx.k
    for y, sgn in ((fy - 0.03, -1), (by + 0.03, 1)):
        bm = bmesh.new()
        nx, nz = 10, 22
        W = p.get('width', 0.28) * ctx.k
        grid = []
        for i in range(nz + 1):
            row = []
            for j in range(nx + 1):
                x = (j / nx - 0.5) * W * (1 + 0.25 * i / nz)
                zz = z - L * i / nz
                fold = math.sin(j / nx * math.pi * 3 + rg.random() * 0.3) * 0.012 * (i / nz)
                row.append(bm.verts.new((x, y + sgn * (0.02 * (i / nz) ** 1.5) + fold, zz)))
            grid.append(row)
        for i in range(nz):
            for j in range(nx):
                hem = (nz - i) < rg.randint(1, 5) and rg.random() < 0.6
                if hem:
                    continue
                bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
        me = bpy.data.meshes.new('tabard'); bm.to_mesh(me); bm.free()
        o = link(bpy.data.objects.new('tabard', me)); me.materials.append(m)
        o = apply_mod(o, 'SOLIDIFY', thickness=0.004, offset=0)
        for f in o.data.polygons:
            f.use_smooth = True
        out.append((o, 'hips'))
    return out


PIECES = {k[2:]: v for k, v in dict(globals()).items() if k.startswith('g_') and callable(v)}
