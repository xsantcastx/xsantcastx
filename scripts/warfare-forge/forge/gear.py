"""Gear and clothing that sit on a body: every piece is placed from the body's joints and measured
girth, rides one bone rigidly, and takes a material key from the spec's `materials` table.

Add a new piece: write `def g_<name>(ctx, p)` returning [(obj, bone), ...] and it is usable in any
spec as {"type": "<name>", ...params}. ctx gives J (joints), M (materials by key), girth(z), k (scale).
"""
import math
from mathutils import Matrix, Vector
from .shapes import box, cyl, sphere, torus

# ── body measurement ──────────────────────────────────────────────────────────


class Ctx:
    def __init__(self, J, mats, body_obj, b):
        self.J, self.M, self.b = J, mats, b
        self.k = b['height'] / 1.8
        self.hs = b['head'] * self.k
        self._v = [v.co.copy() for v in body_obj.data.vertices]
        from mathutils.bvhtree import BVHTree
        self._bvh = BVHTree.FromPolygons(self._v, [tuple(p.vertices) for p in body_obj.data.polygons])

    def surface(self, origin, d, dist=1.0):
        """First body surface hit going from origin (inside the body) along d: (point, outward normal) or None."""
        loc, nrm, _i, _d = self._bvh.ray_cast(Vector(origin), Vector(d).normalized(), dist)
        if loc is None:
            return None
        return loc, (nrm if nrm.dot(d) > 0 else -nrm)

    def girth(self, z, band=0.03, x_max=0.35, x_min=None):
        """Body cross-section at height z (torso only: |x| < x_max): (front y, back y, half width, centre y)."""
        pts = [v for v in self._v if abs(v.z - z) < band and abs(v.x) < x_max and (x_min is None or abs(v.x) > x_min)]
        if not pts:
            return (-0.1, 0.1, 0.15, 0.0)
        fy = min(p.y for p in pts); by = max(p.y for p in pts); hw = max(abs(p.x) for p in pts)
        return (fy, by, hw, (fy + by) / 2)

    def limb(self, a, b, t):
        """Radius of the body around a point on a limb segment (for pads, cuffs, bands)."""
        A, B = self.J[a], self.J[b]
        c = A.lerp(B, t)
        d = (B - A).normalized()
        rs = []
        for v in self._v:
            w = v - c
            along = w.dot(d)
            if abs(along) < 0.015:
                r = (w - d * along).length
                if r < 0.13:
                    rs.append(r)
        rs.sort()
        return (rs[int(len(rs) * 0.5)] if rs else 0.05), c, d

    def reach(self, a, b, t, d):
        """Distance from a point on limb a->b out to the body surface along direction d (a ray cast),
        for gear that sits on one side of a limb (holsters, cargo pockets, pads). limb()'s median
        radius over-reads muscular MakeHuman thighs (the other thigh and the glutes fall in its
        slab), which left the holster and cargo pockets floating off the leg."""
        r, c, _ = self.limb(a, b, t)
        hit = self.surface(c, d, 0.3)
        return ((hit[0] - c).length if hit else r), c

    def mat(self, key, fallback='gear'):
        return self.M.get(key) or self.M.get(fallback) or next(iter(self.M.values()))

    @property
    def head_c(self):
        if self.b.get('head_c'):          # MakeHuman heads: measured from the eyes (body.build_body)
            return Vector(self.b['head_c'])
        return self.J['head'] + Vector((0, 0, 0.1 * self.hs))


def _rot_to(d):
    """Euler degrees turning +Z onto direction d (for rings around limbs)."""
    q = Vector((0, 0, 1)).rotation_difference(d)
    e = q.to_euler()
    return tuple(math.degrees(a) for a in e)


def _ring_on(ctx, a, b, t, mat, pad=0.012, thick=0.012, name='ring'):
    r, c, d = ctx.limb(a, b, t)
    return torus(c, r + pad, thick, mat, rot=_rot_to(d), name=name)


def _sweep(pts, prof, mat, name='sweep', normals=None):
    """Sweep a 2D profile [(u, v), ...] (u across, v outward) along points. normals: per-point outward
    direction (defaults to a stable frame). A closed profile gives tubes, a 4-point one flat bands."""
    import bmesh
    import bpy
    from .util import link
    pts = [Vector(p) for p in pts]
    bm = bmesh.new()
    rows = []
    prev_n = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if normals is not None:
            n = Vector(normals[i])
        else:
            n = prev_n if prev_n is not None else (Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0)))
        n = (n - t * n.dot(t)).normalized()
        prev_n = n
        b = t.cross(n).normalized()
        w = prof[i] if isinstance(prof[0], list) else prof
        rows.append([bm.verts.new(p + b * u + n * v) for u, v in w])
    k = len(rows[0])
    for a, c in zip(rows, rows[1:]):
        for j in range(k):
            bm.faces.new((a[j], a[(j + 1) % k], c[(j + 1) % k], c[j]))
    if k > 2:
        bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1])
    me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me)); me.materials.append(mat)
    for f in o.data.polygons:
        f.use_smooth = True
    return o


def _tube(pts, r, mat, segs=6, name='tube', r2=None):
    """A round tube through points (cables, hoses, guts, chain). r2 tapers to the end."""
    n = len(pts)
    prof = []
    for i in range(n):
        rr = r if r2 is None else r + (r2 - r) * i / max(1, n - 1)
        prof.append([(math.cos(2 * math.pi * j / segs) * rr, math.sin(2 * math.pi * j / segs) * rr) for j in range(segs)])
    return _sweep(pts, prof, mat, name)


def _band(pts, normals, w, t, mat, name='band', w2=None):
    """A flat strap through points lying on a surface (normals = outward at each point)."""
    n = len(pts)
    prof = []
    for i in range(n):
        ww = (w if w2 is None else w + (w2 - w) * i / max(1, n - 1)) / 2
        prof.append([(-ww, 0), (ww, 0), (ww, t), (-ww, t)])
    return _sweep(pts, prof, mat, name, normals=normals)


def _torso_pt(ctx, z, ang, x_max=None, out=0.0):
    """Point on the torso surface at height z, angle ang degrees round the body (0 = front, 90 = left
    side +X, 180 = back) and its outward (horizontal) normal."""
    a = math.radians(ang)
    want = Vector((math.sin(a), -math.cos(a), 0))
    if x_max is None:                               # the torso only, scaled to the build (Brutes are wide)
        x_max = 0.22 * ctx.k * ctx.b.get('shoulders', 1.0) * max(1.0, ctx.b.get('bulk', 1.0))
    fy, by, hw, cy = ctx.girth(z, x_max=x_max)
    hit = ctx.surface(Vector((0, cy, z)), want, 0.8)
    if hit is not None:
        n = hit[1].lerp(want, 0.5).normalized()
        return hit[0] + n * out, n
    best, br = None, -1
    for v in ctx._v:
        if abs(v.z - z) < 0.02 and abs(v.x) < x_max:
            w = Vector((v.x, v.y - cy, 0))
            L = w.length
            if L > 1e-4 and w.dot(want) / L > 0.985 and L > br:
                best, br = v, L
    if best is None:
        best, br = Vector((0, cy, z)) + want * 0.12, 0.12
    return Vector((best.x, best.y, z)) + want * out, want


def _limb_pt(ctx, a, b, t, ang=0.0, out=0.0):
    """Point on a limb's surface: ang degrees round the limb from its front (-Y side)."""
    r, c, d = ctx.limb(a, b, t)
    f = Vector((0, -1, 0)); f = (f - d * f.dot(d)).normalized()
    n = f.copy(); n.rotate(__import__('mathutils').Quaternion(d, math.radians(ang)))
    hit = ctx.surface(c, n, 0.3)
    if hit is not None:
        return hit[0] + n * out, n, d, (hit[0] - c).length
    return c + n * (r + out), n, d, r


def _bone_of_z(ctx, z):
    J = ctx.J
    return 'chest' if z > J['spine'].z + 0.06 else ('spine' if z > J['hips'].z + 0.06 else 'hips')

# ── head ─────────────────────────────────────────────────────────────────────


def _brow_fit(ctx, out):
    """MakeHuman heads: the measured head centre sits about at eye level, so a shell hung from it hides
    the eyes. Tip the whole helmet up about a pivot at the back of the skull, and lift it a little, until
    the front of the brim clears the brows (eyes + 3.5 cm), the way a real ballistic helmet sits."""
    if not ctx.b.get('eye_at') or not ctx.b.get('head_c'):
        return
    import math
    from mathutils import Matrix
    hc, hs = ctx.head_c, ctx.hs
    eye = hc + Vector(ctx.b['eye_at'])
    brow = eye.z + 0.035 * hs + 0.006                      # brim edge just over the brow ridge
    front = hc + Vector((0, -0.137 * hs, 0))               # the brim's front point as built
    need = brow - front.z
    if need <= 0:
        return
    lift = need * 0.35                                     # some straight lift, the rest is tilt: the back stays down
    pivot = hc + Vector((0, 0.137 * hs, 0))
    ang = math.atan2(need - lift, (front - pivot).length)
    M = (Matrix.Translation((0, 0, lift)) @ Matrix.Translation(pivot) @ Matrix.Rotation(-ang, 4, 'X')
         @ Matrix.Translation(-pivot))
    import bpy
    bpy.context.view_layer.update()
    for obj, _ in out:
        obj.data.transform(M @ obj.matrix_world)
        obj.matrix_world = Matrix.Identity(4)


def g_helmet(ctx, p):
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'helmet'))
    style = p.get('style', 'combat')
    out = []
    if style == 'combat':
        shell = sphere(hc + Vector((0, 0.008, 0.028 * hs)), 0.128 * hs, m, scale=(1.0, 1.1, 0.92), cut=-0.22, segs=20, rings=12, name='helmet')
        from .shapes import solidify
        out.append((solidify(shell, 0.012), 'head'))
        out.append((torus(hc + Vector((0, 0.008, 0.0)), 0.124 * hs, 0.009, m, scale=(1.0, 1.1, 1.0), name='helmet_rim'), 'head'))
        if p.get('nvg_mount', True):
            out.append((box(hc + Vector((0, -0.135 * hs, 0.075 * hs)), (0.05, 0.03, 0.04), ctx.mat('metal'), rot=(-25, 0, 0)), 'head'))
        for s in (1, -1):
            out.append((box(hc + Vector((s * 0.125 * hs, 0.0, 0.03 * hs)), (0.012, 0.09, 0.025), ctx.mat('metal'), rot=(0, s * 12, 0)), 'head'))
        if p.get('band'):
            out.append((torus(hc + Vector((0, 0.008, 0.07 * hs)), 0.122 * hs, 0.012, ctx.mat(p['band']), scale=(1.0, 1.1, 1.0), name='band'), 'head'))
        if p.get('headset'):                         # comms ear cups under the shell, boom mic on the left
            cm = ctx.mat(p['headset'])
            for s in (1, -1):
                out.append((cyl(hc + Vector((s * 0.112 * hs, 0.01 * hs, -0.03 * hs)), 0.038, 0.032, cm, rot=(0, 90, 0), segs=12, bevel=0.006, name='ear_cup'), 'head'))
                out.append((box(hc + Vector((s * 0.118 * hs, 0.01 * hs, 0.02 * hs)), (0.012, 0.03, 0.06), cm, bevel=0.004, name='cup_arm'), 'head'))
            out.append((_tube([hc + Vector((0.12 * hs, -0.01 * hs, -0.04 * hs)), hc + Vector((0.1 * hs, -0.07 * hs, -0.06 * hs)),
                               hc + Vector((0.05 * hs, -0.105 * hs, -0.065 * hs))], 0.0045, cm, segs=5, name='boom'), 'head'))
        if p.get('counterweight'):                   # NVG counterweight pouch and an IR strobe at the back
            pm = ctx.mat(p['counterweight'])
            out.append((box(hc + Vector((0, 0.128 * hs, 0.0)), (0.09, 0.035, 0.055), pm, bevel=0.01, rot=(-15, 0, 0), name='counterweight'), 'head'))
            out.append((box(hc + Vector((0, 0.08 * hs, 0.115 * hs)), (0.03, 0.03, 0.018), ctx.mat('metal'), bevel=0.004, rot=(-40, 0, 0), name='strobe'), 'head'))
        if p.get('velcro'):                          # loop patches on the sides of the shell
            vm = ctx.mat(p['velcro'])
            for s in (1, -1):
                out.append((box(hc + Vector((s * 0.1 * hs, 0.03 * hs, 0.09 * hs)), (0.008, 0.05, 0.035), vm, bevel=0.002, segs=1, rot=(0, s * 40, 0), name='velcro'), 'head'))
        _brow_fit(ctx, out)
    elif style == 'cap':
        out.append((sphere(hc + Vector((0, 0.005, 0.03 * hs)), 0.118 * hs, m, scale=(1.0, 1.08, 0.8), cut=0.0, name='cap'), 'head'))
        out.append((box(hc + Vector((0, -0.14 * hs, 0.035 * hs)), (0.15, 0.09, 0.012), m, rot=(-8, 0, 0)), 'head'))
    elif style == 'beanie':
        out.append((sphere(hc + Vector((0, 0.01, 0.035 * hs)), 0.12 * hs, m, scale=(1.0, 1.08, 1.0), cut=-0.15, name='beanie'), 'head'))
    elif style == 'hood':
        from .shapes import solidify
        h = sphere(hc + Vector((0, 0.02, 0.0)), 0.135 * hs, m, scale=(1.05, 1.15, 1.15), cut=-0.55, name='hood')
        # open the face: delete verts in front
        import bmesh
        bm = bmesh.new(); bm.from_mesh(h.data)
        cut = [v for v in bm.verts if v.co.y < hc.y - 0.06 * hs and v.co.z < hc.z + 0.07 * hs]
        bmesh.ops.delete(bm, geom=cut, context='VERTS'); bm.to_mesh(h.data); bm.free()
        out.append((solidify(h, 0.01), 'head'))
    return out


def g_hair(ctx, p):
    """Hair (style: crop | buzz | slick | none; the body knob `hair` overrides the spec's style).
    crop/buzz: a cap shrink-wrapped onto the skull (ray cast) behind a natural hairline;
    slick: grey-white combed-back clumps following the skull to the nape (see _hair_slick)."""
    style = ctx.b.get('hair') or p.get('style', 'crop')
    if style == 'none':
        return []
    m = _hair_mat(ctx, p.get('mat', 'hair'))
    beard = _beard(ctx, p, m) if ctx.b.get('beard', 'stubble') == 'full' else []
    if style == 'slick':
        # no cap under slicked locks: the head's own skin shows in the gaps between them
        return _hair_slick(ctx, p, m) + beard
    return [(_scalp(ctx, m, 0.0045 if style == 'buzz' else 0.009), 'head')] + beard


def _beard(ctx, p, m):
    """A full beard (body knob beard = full; 'stubble' and 'none' are painted by the skin shader): stringy
    locks rooted over the jaw, chin, cheeks and upper lip, falling down and a little forward, longest at
    the chin. The mouth stays clear."""
    import random
    rr = random.Random(p.get('seed', 5) + 17)
    hs = ctx.hs
    out = []
    blen = ctx.b.get('beard_len', 0.1)
    sid = 500
    for i in range(p.get('beard_strands', 70)):
        az = rr.uniform(-95, 95)
        top = -14 - 18 * (1 - abs(az) / 95)                 # cheek line: high at the sideburns, lower by the nose
        el = rr.uniform(top - 50 + 10 * abs(az) / 95, top)
        if abs(az) < 24 and -50 < el < -30:                  # keep the lips clear
            continue
        q0, n0 = _on_skull(ctx, _head_dir(az, el), 0.0015 * hs)
        L = blen * (0.4 + 0.6 * (1 - abs(az) / 95)) * rr.uniform(0.7, 1.15) + 0.012
        down = Vector((0, -0.25, -1)).normalized()
        pts, nrm, prof = [], [], []
        rows = 8
        for k in range(rows + 1):
            t = k / rows
            d = n0.lerp(down, min(1.0, t * 2.5)).normalized()
            q = q0 + n0 * 0.006 * hs * min(1.0, t * 3) + down * L * t * t + d * L * 0.3 * t
            pts.append(q); nrm.append(n0)
            ww = 0.007 * hs * (1 - 0.8 * t)
            th = 0.002 * hs * (1 - 0.6 * t)
            prof.append([(-ww / 2, 0), (0, th), (ww / 2, 0), (0, -th * 0.3)])
        o = _sweep(pts, prof, m, 'beard', normals=nrm)
        _strand_attr(o, rows + 1, 4, sid); sid += 1
        out.append((o, 'head'))
    return out


def _hair_mat(ctx, key):
    """The spec's hair colour as real hair (mats kind 'hair': fibre lines along each strand, per-strand
    tone, dark roots, a soft sheen) rather than the fabric weave it is declared with."""
    from . import mats
    src = ctx.mat(key)
    if src.get('forge_kind') in (None, 'hair') or ('hair_strands:' + key) in ctx.M:
        return ctx.M.get('hair_strands:' + key, src)
    ctx.M['hair_strands:' + key] = mats.make('hair', 'hair_strands:' + key, color=src['forge_color'], wear=0,
                                             dirt=src.get('forge_dirt', 0.3), rough=0.5)
    return ctx.M['hair_strands:' + key]


def _strand_attr(o, n_rows, k, strand_id):
    """Point attribute `strand` = (across 0..1, along 0..1, a random per-strand tone) for the hair shader."""
    import random
    a = o.data.attributes.new('strand', 'FLOAT_VECTOR', 'POINT')
    tone = random.Random(strand_id).random()
    for i in range(n_rows):
        for j in range(k):
            a.data[i * k + j].vector = (j / max(1, k - 1), i / max(1, n_rows - 1), tone)


def _hairline(az):
    """Lowest elevation (degrees) the hair reaches at azimuth az (degrees, 0 = front, 180 = back)."""
    pts = ((0, 40), (35, 34), (62, 22), (80, 14), (98, 12), (125, -10), (150, -32), (180, -40))
    az = abs(az)
    for (a0, e0), (a1, e1) in zip(pts, pts[1:]):
        if a0 <= az <= a1:
            return e0 + (e1 - e0) * (az - a0) / (a1 - a0)
    return -40


def _head_dir(az, el):
    a, e = math.radians(az), math.radians(el)
    return Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))


def _on_skull(ctx, d, lift):
    hit = ctx.surface(ctx.head_c + Vector((0, 0.01 * ctx.hs, 0)), d, 0.3)
    if hit is None:
        return ctx.head_c + d * 0.1 * ctx.hs, d
    return hit[0] + hit[1] * lift, hit[1]


def _scalp(ctx, m, lift, recede=0.0):
    """A cap shrink-wrapped onto the skull, cut at the hairline (recede raises it at the temples)."""
    import bmesh
    import bpy
    from .util import link
    bm = bmesh.new()
    nu, nv = 36, 16
    rows = []
    for i in range(nv + 1):
        t = i / nv
        row = []
        for j in range(nu):
            az = -180 + 360 * j / nu
            lo = _hairline(az) + ctx.b.get('hairline', 0.0) * (1 - min(1.0, abs(az) / 120)) + recede * 30 * max(0.0, 1 - abs(abs(az) - 45) / 30)
            el = lo - 3 + (90 - lo + 3) * t ** 0.9
            q, _n = _on_skull(ctx, _head_dir(az, min(el, 89.5)), lift * (1 - 0.6 * (1 - t) ** 6))
            row.append(bm.verts.new(q))
        rows.append(row)
    for a, c in zip(rows, rows[1:]):
        for j in range(nu):
            bm.faces.new((a[j], a[(j + 1) % nu], c[(j + 1) % nu], c[j]))
    top = bm.verts.new(_on_skull(ctx, Vector((0, 0, 1)), lift)[0])
    for j in range(nu):
        bm.faces.new((rows[-1][j], rows[-1][(j + 1) % nu], top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('hair'); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('hair', me)); me.materials.append(m)
    for f in me.polygons:
        f.use_smooth = True
    return o


def _hair_slick(ctx, p, m):
    """Slicked-back hair as stringy locks: oiled locks combed from the hairline over the crown to the
    nape, each a thick, narrow ribbon that tapers to a point, laid with gaps so the scalp shows
    between them; a top layer of thinner strands crossing the gaps; a few loose strands that lift off
    the skull; longer at the nape, where the tips curl out. Each strand carries a `strand` attribute
    (across, along, tone) the hair shader turns into fibre lines, dark roots and silver tips."""
    import random
    rr = random.Random(p.get('seed', 5))
    hs = ctx.hs
    out = []
    rows = p.get('rows', 14)
    # (layer, count, width, lift, jitter, thickness)
    layers = ((0, p.get('locks', 26), 0.0085, 0.002, 0.3, 0.0036), (1, p.get('strands', 24), 0.0042, 0.0045, 0.7, 0.0024),
              (2, p.get('loose', 7), 0.0028, 0.0, 1.0, 0.0012))
    hang = ctx.b.get('hair_len', p.get('length', 0.0))          # metres the hair falls below the nape
    sid = 0
    for layer, n, w0, lift0, jit, th_k in layers:
        for i in range(n):
            a = -1 + 2 * (i + 0.5) / n + rr.uniform(-1, 1) * jit / n * 2
            a = max(-1.05, min(1.05, a))
            az0 = a * 92
            el0 = _hairline(az0) + ctx.b.get('hairline', 0.0) + rr.uniform(0, 2.5) + 12 * p.get('recede', 0.12) * max(0.0, 1 - abs(abs(az0) - 45) / 30)
            az1 = 180 - a * (36 + 8 * rr.uniform(-1, 1))
            el1 = (-58 if not hang else -30) + 8 * abs(a) + rr.uniform(-5, 5)   # long at the nape; long hair leaves the skull higher
            mid_az = a * 95 + rr.uniform(-4, 4) * (1 + layer)
            mid_el = 82 - 62 * abs(a) ** 1.3
            d0, dm, d1 = _head_dir(az0, el0), _head_dir(mid_az, mid_el), _head_dir(az1, el1)
            pts, nrm = [], []
            w = w0 * hs * rr.uniform(0.7, 1.3)
            th0 = th_k * hs * rr.uniform(0.8, 1.2)
            wav = rr.uniform(0, 6.28)
            for k in range(rows + 1):
                t = k / rows
                d = d0.slerp(dm, t / 0.45) if t < 0.45 else dm.slerp(d1, (t - 0.45) / 0.55)
                lift = (lift0 * min(1.0, t / 0.12) + 0.004 * math.exp(-((t - 0.22) / 0.14) ** 2) * (1 - 0.6 * abs(a))) * hs
                if layer == 2:                                                 # loose strands spring off the crown
                    lift += 0.012 * hs * math.sin(math.pi * min(1.0, t * 1.1)) * rr.uniform(0.6, 1.0)
                q, nn = _on_skull(ctx, d, lift)
                side = nn.cross(dm.cross(d1)).normalized() if t > 0 else Vector((1, 0, 0))
                q = q + side * math.sin(wav + t * 7) * 0.0012 * hs * (0.5 + layer)   # a slight wave so locks wander
                if t > 0.82 and not hang:                                      # short hair: tips leave the skull at the nape
                    q = q + nn * (0.014 + 0.006 * layer) * hs * ((t - 0.82) / 0.18) ** 2
                pts.append(q); nrm.append(nn)
            if hang:
                # long hair falls from the nape and behind the ears onto the collar: down under gravity,
                # swinging out from the neck so it clears the collar, the locks parting into strings
                q0, n0 = pts[-1], nrm[-1]
                out_d = Vector((q0.x - ctx.head_c.x, q0.y - ctx.head_c.y, 0))
                out_d = out_d.normalized() if out_d.length > 1e-4 else Vector((0, 1, 0))
                r0 = Vector((q0.x - ctx.head_c.x, q0.y - ctx.head_c.y, 0)).length
                L = hang * rr.uniform(0.75, 1.1) * (1.0 if layer < 2 else 0.6)
                nh = max(4, int(rows * 0.8))
                for k in range(1, nh + 1):
                    u = k / nh
                    r = r0 + (p.get('flare', 0.13) * ctx.hs - r0) * min(1.0, u * 1.6) ** 0.7 + rr.uniform(-0.004, 0.004)
                    sway = math.sin(wav + u * 5) * 0.012 * u
                    perp = Vector((-out_d.y, out_d.x, 0))
                    q = Vector((ctx.head_c.x, ctx.head_c.y, q0.z - L * u)) + out_d * r + perp * sway
                    pts.append(q); nrm.append(out_d)
            nt = len(pts)
            prof = []
            for k in range(nt):
                t = k / (nt - 1)
                ww = w * (0.35 + 0.65 * math.sin(math.pi * min(1.0, 0.12 + t * 0.88))) * (1 - 0.85 * max(0.0, t - 0.7) / 0.3)
                th = th0 * min(1.0, 0.2 + t / 0.12) * (1 - 0.7 * max(0.0, t - 0.7) / 0.3)
                prof.append([(-ww / 2, 0), (-ww / 3, th * 0.8), (0, th), (ww / 3, th * 0.8), (ww / 2, 0), (0, -th * 0.3)])
            o = _sweep(pts, prof, m, 'hair', normals=nrm)
            _strand_attr(o, nt, 6, sid); sid += 1
            out.append((o, 'head'))
    return out


def g_goggles(ctx, p):
    hc, hs = ctx.head_c, ctx.hs
    up = p.get('up', True)
    z = 0.085 if up else 0.035
    y = -0.115 if up else -0.1
    out = [(torus(hc + Vector((0, 0.0, z * hs)), 0.12 * hs * p.get('band', 1.0), 0.007, ctx.mat('strap'), scale=(1, 1.08, 1), name='goggle_band'), 'head')]
    for s in (1, -1):
        out.append((cyl(hc + Vector((s * 0.035 * hs, y * hs, z * hs)), 0.026, 0.025, ctx.mat(p.get('mat', 'lens')), rot=(90 - (20 if up else 0), 0, 0), segs=10), 'head'))
    return out



def _optic_frame(ctx):
    """Where a worn optic sits: the eye line (face.eye_centre, so it fits sculpted and MakeHuman heads,
    male and female) and the head harness every head-mounted optic shares."""
    from .face import eye_centre
    hc, hs = ctx.head_c, ctx.hs
    e = eye_centre(ctx.b, hs)
    eye = hc + Vector((0, e.y, e.z - 0.01 * hs))      # centre line between the eyes (optics sit a touch low)
    strap = ctx.mat('strap')
    harness = [(torus(hc + Vector((0, 0.005 * hs, e.z + 0.012 * hs)), 0.112 * hs, 0.008, strap, scale=(0.98, 1.1, 1),
                      rot=(-8, 0, 0), segs=20, ring=5, name='optic_band'), 'head'),
               (torus(hc + Vector((0, 0.01 * hs, 0.02 * hs)), 0.112 * hs, 0.008, strap, scale=(0.92, 1.0, 1.1),
                      rot=(0, 90, 0), segs=20, ring=5, name='optic_crown'), 'head')]
    return eye, abs(e.x), hs, harness


def g_nvg_worn(ctx, p):
    """Night-vision goggles flipped down over the eyes: bridge on the brow, twin tubes forward with
    green-glowing objectives, head harness. Parts sized to the eye line."""
    eye, ex, hs, out = _optic_frame(ctx)
    body, glow = ctx.mat('body'), ctx.mat('glow')
    out.append((box(eye + Vector((0, -0.05 * hs, 0.035 * hs)), (0.07 * hs, 0.045 * hs, 0.035 * hs), body, bevel=0.006, name='nvg_bridge'), 'head'))
    for s in (1, -1):
        c = eye + Vector((s * ex, -0.075 * hs, 0))
        out.append((cyl(c, 0.021, 0.075, body, rot=(90, 0, 0), segs=12, bevel=0.003, name='nvg_tube'), 'head'))
        out.append((cyl(c + Vector((0, -0.042, 0)), 0.0235, 0.016, body, rot=(90, 0, 0), segs=12, bevel=0.002, name='nvg_objective'), 'head'))
        out.append((cyl(c + Vector((0, -0.051, 0)), 0.018, 0.003, glow, rot=(90, 0, 0), segs=12, bevel=0, name='nvg_lens'), 'head'))
    return out


def g_thermal_worn(ctx, p):
    """Thermal goggles down over the eyes: a boxy housing across both eyes with one wide amber-glowing
    objective in the middle, head harness."""
    eye, ex, hs, out = _optic_frame(ctx)
    body, glow = ctx.mat('body'), ctx.mat('glow')
    out.append((box(eye + Vector((0, -0.045 * hs, 0.004 * hs)), (2 * ex + 0.05, 0.05 * hs, 0.05 * hs), body, bevel=0.008, name='thermal_housing'), 'head'))
    c = eye + Vector((0, -0.085 * hs, 0.006 * hs))
    out.append((cyl(c, 0.03, 0.04, body, rot=(90, 0, 0), segs=14, bevel=0.003, name='thermal_objective'), 'head'))
    out.append((cyl(c + Vector((0, -0.021, 0)), 0.025, 0.003, glow, rot=(90, 0, 0), segs=14, bevel=0, name='thermal_lens'), 'head'))
    return out


def g_melee(ctx, p):
    """A melee weapon in the right fist (forge/melee.py, the same build as its ground drop): grip
    across the palm, the weapon pointing forward and a little down from the lowered hand, edge toward
    the fingers. "weather" (forge/loot.weather blocks per material key) grits it like the loot."""
    from .melee import MELEE, place
    if p.get('weather') and not ctx.b.get('_melee_weathered'):
        from .loot import weather
        for k, w in p['weather'].items():
            if k in ctx.M:
                weather(ctx.M[k], **w)
        ctx.b['_melee_weathered'] = True
    J = ctx.J
    h = J['hand.R'] + (J['hand_end.R'] - J['hand.R']) * 0.45
    # held ready: the weapon points ahead and up (p "ready", degrees above level, default 30) so its
    # silhouette reads from the iso camera instead of hanging down the thigh; flat sides face left and
    # right, edge down and forward. Fixed in the rest pose; clips move it with hand.R.
    a = math.radians(p.get('ready', 30))
    g = Vector((0, -math.cos(a), math.sin(a)))
    y = Vector((1, 0, 0))
    x = y.cross(g).normalized()
    M = Matrix((( x.x, y.x, g.x, h.x), (x.y, y.y, g.y, h.y), (x.z, y.z, g.z, h.z), (0, 0, 0, 1)))
    parts = place(MELEE[p['weapon']](ctx), M)                           # real size on every body
    return [(o, 'hand.R') for objs in parts.values() for o in objs]


def g_bounty_sack_worn(ctx, p):
    """The bounty carrier's sack slung on the back: the same sack as the ground drop (forge/loot.py),
    a little smaller, hanging between the shoulder blades from a rope across the chest, so everyone
    can see who carries the head. Bone: chest."""
    from .loot import p_loot_bounty_sack
    from .melee import place
    if not hasattr(ctx, 'seed'):
        ctx.seed = 5
    J = ctx.J
    if p.get('weather') and not ctx.b.get('_sack_weathered'):
        from .loot import weather
        for k, w in p['weather'].items():
            if k in ctx.M:
                weather(ctx.M[k], **w)
        ctx.b['_sack_weathered'] = True
    parts = p_loot_bounty_sack(ctx, {})
    parts['rope'] = parts['rope'][:1]                       # keep the tie, drop the loose ground rope
    back = J['chest'] + Vector((0.03, 0.2 * ctx.k, -0.12 * ctx.k))
    M = Matrix.Translation(back) @ Matrix.Rotation(math.radians(-12), 4, 'X') @ Matrix.Rotation(math.radians(8), 4, 'Y') \
        @ Matrix.Diagonal((0.8, 0.8, 0.8, 1)) @ Matrix.Translation((0, 0, -0.16))
    out = [(o, 'chest') for objs in place(parts, M).values() for o in objs]
    # the sling: a rope from the right shoulder across the chest to the left hip
    sh, hip = J['shoulder.R'] + Vector((0, 0, 0.04)), J['thigh.L'] + Vector((0.04, 0, 0.1))
    from .armour import _rod
    for a_, b_ in ((sh + Vector((0, -0.12 * ctx.k, 0)), hip + Vector((0, -0.12 * ctx.k, 0))),
                   (sh + Vector((0, 0.1 * ctx.k, 0)), back + Vector((0, 0, 0.05)))):
        out.append((_rod(a_, b_, 0.008, ctx.mat('rope'), segs=5, name='sling'), 'chest'))
    return out

def _sling(ctx, a, b, mat, r=0.009):
    from .armour import _rod
    return _rod(a, b, r, ctx.mat(mat), segs=5, name='strap')


def g_satchel(ctx, p):
    """A medic's satchel on the hip (side "L"/"R"): a flapped canvas bag with a red-cross square on
    the flap, slung on a strap from the opposite shoulder. Mats: mat (bag), strap, mark."""
    J = ctx.J
    s = 1 if p.get('side', 'L') == 'L' else -1
    m = ctx.mat(p.get('mat', 'pouch'))
    z = J['hips'].z + 0.02 * ctx.k
    fy, by, hw, cy = ctx.girth(z, x_max=0.3)
    c = Vector((s * (hw + 0.06 * ctx.k), cy - 0.02, z))
    w, d, h = 0.26 * ctx.k, 0.1 * ctx.k, 0.2 * ctx.k
    out = [(box(c, (d, w, h), m, bevel=0.02, rot=(0, 0, 0), name='satchel'), 'hips'),
           (box(c + Vector((s * d * 0.5, 0, h * 0.18)), (0.012, w * 1.02, h * 0.7), m, bevel=0.01, name='satchel_flap'), 'hips')]
    if p.get('mark'):
        mk = ctx.mat(p['mark'])
        q = c + Vector((s * (d * 0.5 + 0.008), 0, h * 0.22))
        out += [(box(q, (0.006, 0.07 * ctx.k, 0.022 * ctx.k), mk, bevel=0.002, name='cross'), 'hips'),
                (box(q, (0.006, 0.022 * ctx.k, 0.07 * ctx.k), mk, bevel=0.002, name='cross'), 'hips')]
    sh = J['shoulder.R' if s > 0 else 'shoulder.L'] + Vector((0, 0, 0.05))
    top = c + Vector((0, 0, h * 0.5))
    out += [(_sling(ctx, sh + Vector((0, -0.13 * ctx.k, 0)), top + Vector((-s * 0.02, -0.05, 0)), p.get('strap', 'strap')), 'chest'),
            (_sling(ctx, sh + Vector((0, 0.12 * ctx.k, 0)), top + Vector((-s * 0.02, 0.05, 0)), p.get('strap', 'strap')), 'chest')]
    return out


def g_syringes(ctx, p):
    """Syringes and a vial clipped in the chest pocket (a field medic's tools): barrel, plunger,
    needle. Mats: glass, metal."""
    J = ctx.J
    g, mt = ctx.mat(p.get('glass', 'glass')), ctx.mat(p.get('metal', 'metal'))
    s = 1 if p.get('side', 'R') == 'L' else -1
    z = J['chest'].z + 0.05 * ctx.k
    q, n = _torso_pt(ctx, z, s * 25, out=0.012)
    out = []
    for i in range(p.get('count', 2)):
        c = q + Vector((s * 0.022 * i, 0, 0.01 * i))
        out += [(cyl(c, 0.008, 0.11 * ctx.k, g, segs=8, name='syringe'), 'chest'),
                (cyl(c + Vector((0, 0, 0.07 * ctx.k)), 0.003, 0.05 * ctx.k, mt, segs=6, name='plunger'), 'chest'),
                (cyl(c + Vector((0, 0, -0.075 * ctx.k)), 0.0015, 0.05 * ctx.k, mt, segs=4, name='needle'), 'chest')]
    out.append((cyl(q + Vector((-s * 0.03, -0.004, -0.01)), 0.012, 0.05 * ctx.k, g, segs=8, name='vial'), 'chest'))
    return out


def g_wares(ctx, p):
    """A trader's wares hung off the back of the pack and the belt on cords: tins, a kettle, a
    lantern, bottles, a coil of rope, a rolled blanket on top. Mats: metal, glass, cloth, rope."""
    import random
    J = ctx.J
    r = random.Random(p.get('seed', 3))
    mt, gl, cl, rp = (ctx.mat(p.get(k, k)) for k in ('metal', 'glass', 'cloth', 'rope'))
    z = J['chest'].z
    fy, by, hw, cy = ctx.girth(z, x_max=0.25)
    back = by + 0.2 * ctx.k * p.get('size', 1.0)          # behind the pack
    out = [(cyl(Vector((0, by + 0.12 * ctx.k, J['neck'].z + 0.04 * ctx.k)), 0.07 * ctx.k, 0.46 * ctx.k, cl,
                rot=(0, 90, 0), segs=12, name='bedroll'), 'chest')]
    hangs = [('tin', -0.14, mt), ('kettle', 0.13, mt), ('bottle', -0.04, gl), ('tin', 0.05, mt), ('lantern', -0.22, mt),
             ('bottle', 0.21, gl)]
    for kind, x, m in hangs:
        top = Vector((x * ctx.k, back, z - 0.1 * ctx.k + r.uniform(-0.03, 0.03)))
        L = r.uniform(0.05, 0.12) * ctx.k
        c = top - Vector((0, 0, L))
        out.append((_sling(ctx, top, c, p.get('rope', 'rope'), r=0.003), 'chest'))
        if kind == 'tin':
            o = cyl(c - Vector((0, 0, 0.04)), 0.035, 0.08, m, segs=10, name='tin')
        elif kind == 'kettle':
            o = sphere(c - Vector((0, 0, 0.05)), 0.055, m, scale=(1, 1, 0.8), segs=10, rings=6, name='kettle')
        elif kind == 'bottle':
            o = cyl(c - Vector((0, 0, 0.07)), 0.025, 0.14, m, segs=8, r2=0.012, name='bottle')
        else:
            o = cyl(c - Vector((0, 0, 0.06)), 0.04, 0.12, m, segs=8, name='lantern')
        out.append((o, 'chest'))
    # a coil of rope and a spare canteen on the belt
    zb = J['hips'].z + 0.06 * ctx.k
    fy2, by2, hw2, cy2 = ctx.girth(zb, x_max=0.3)
    out.append((torus(Vector((-(hw2 + 0.03), cy2 + 0.04, zb - 0.06)), 0.07 * ctx.k, 0.014, rp, rot=(0, 90, 0), segs=14, name='rope_coil'), 'hips'))
    return out


def g_ledger(ctx, p):
    """The bounty keeper's ledger: a thick leather-bound book strapped at the hip, pages edged in
    old paper, and a sheaf of wanted posters rolled and tucked under the belt beside it."""
    J = ctx.J
    s = 1 if p.get('side', 'L') == 'L' else -1
    lm, pm = ctx.mat(p.get('mat', 'strap')), ctx.mat(p.get('paper', 'paper'))
    z = J['hips'].z + 0.0
    fy, by, hw, cy = ctx.girth(z, x_max=0.3)
    c = Vector((s * (hw + 0.035 * ctx.k), cy - 0.04, z - 0.02))
    w, t, h = 0.17 * ctx.k, 0.05 * ctx.k, 0.23 * ctx.k
    out = [(box(c, (t, w, h), lm, bevel=0.008, name='ledger'), 'hips'),
           (box(c + Vector((0, 0.004, 0)), (t * 0.8, w * 1.0 + 0.004, h * 0.94), pm, bevel=0.002, name='ledger_pages'), 'hips'),
           (box(c, (t + 0.01, 0.025, h + 0.01), lm, bevel=0.003, name='ledger_strap'), 'hips')]
    for i in range(p.get('posters', 3)):
        q = Vector((s * (hw + 0.01), cy + 0.07 + 0.03 * i, z + 0.06 * ctx.k))
        out.append((cyl(q, 0.022, 0.3 * ctx.k, pm, rot=(12 * (i - 1), 8 * s, 0), segs=8, name='poster_roll'), 'hips'))
    return out


def g_mask(ctx, p):
    """Lower-face wrap (shemagh / balaclava front). "down": true pulls it under the chin as a loose
    neck wrap so the face reads; "folds" sculpts cloth wrinkles into it (metres)."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'scarf'))
    if p.get('down'):
        J = ctx.J
        c = J['neck'].lerp(J['head'], 0.2) + Vector((0, -0.006, 0))
        o = torus(c, 0.058 * ctx.k, 0.024, m, scale=(1.1, 1.15, 1.0), rot=(-18, 0, 0), segs=24, ring=10, name='mask')
    else:
        o = sphere(hc + Vector((0, -0.03 * hs, -0.05 * hs)), 0.1 * hs, m, scale=(0.95, 1.0, 0.65), name='mask')
    if p.get('folds'):
        from .armour import sculpt
        o = sculpt(o, scale=0.018, strength=p['folds'], levels=1)
    return [(o, 'head' if not p.get('down') else 'neck')]


def g_scarf(ctx, p):
    J = ctx.J
    m = ctx.mat(p.get('mat', 'scarf'))
    c = J['neck'] + Vector((0, 0, 0.0))
    parts = [(torus(c, 0.07 * ctx.k, 0.03, m, scale=(1.15, 1.1, 1), rot=(-12, 0, 0), segs=24, ring=10, name='scarf'), 'neck'),
             (box(c + Vector((0.04, -0.08, -0.08)), (0.07, 0.025, 0.14), m, rot=(10, 0, 8), name='scarf_tail'), 'chest')]
    if p.get('folds'):                              # cloth wrinkles (metres)
        from .armour import sculpt
        parts = [(sculpt(o, scale=0.018, strength=p['folds'], levels=1), b) for o, b in parts]
    return parts

# ── torso ────────────────────────────────────────────────────────────────────


def g_plate_carrier(ctx, p):
    J = ctx.J
    m = ctx.mat(p.get('mat', 'vest'))
    zc = J['chest'].z + 0.02 * ctx.k
    fy, by, hw, cy = ctx.girth(zc, x_max=0.2 * ctx.k * ctx.b['shoulders'] + 0.05)
    fy2, by2, hw2, _ = ctx.girth(J['spine'].z, x_max=0.25)
    w = min(hw, 0.2) * 1.55 * p.get('wide', 1.0)
    h = (J['neck'].z - J['spine'].z) * 0.95
    zm = J['spine'].z + h * 0.5
    pt = p.get('plate_t', 0.045)                  # plate (and pouch line) thickness: heavy carriers stand off the chest
    fy = fy - (pt - 0.045) * 0.5                  # everything worn on the front moves out with the plate face
    out = [
        (box(Vector((0, fy - 0.022, zm)), (w, pt, h), m, bevel=0.012, rot=(-6, 0, 0), taper=(0.9, 1), name='plate_front'), 'chest'),
        (box(Vector((0, by + 0.02 + (pt - 0.045) * 0.5, zm + 0.01)), (w, pt * 0.9, h), m, bevel=0.012, rot=(6, 0, 0), name='plate_back'), 'chest'),
    ]
    fy = fy - (pt - 0.045) * 0.5
    # cummerbund wraps the sides between the plates
    for s in (1, -1):
        out.append((box(Vector((s * (hw2 + 0.012), cy, J['spine'].z + 0.04)), (0.03, (by2 - fy2) * 0.8, 0.15), m, bevel=0.008), 'spine'))
        # shoulder straps
        sh = J['upper_arm.' + ('L' if s > 0 else 'R')]
        top = Vector((s * 0.09 * ctx.k, cy + 0.0, J['neck'].z - 0.005))
        out.append((box(top, (0.06, (by - fy) + 0.05, 0.025), m, bevel=0.006, rot=(0, 0, 0), name='strap'), 'chest'))
    # pouches across the front
    n = p.get('pouches', 3)
    pm = ctx.mat(p.get('pouch_mat', 'pouch'))
    pw = 0.062
    for i in range(n):
        x = (i - (n - 1) / 2) * (pw + 0.008)
        out.append((box(Vector((x, fy - 0.068, J['spine'].z + 0.07)), (pw, 0.04, 0.11), pm, bevel=0.008, name='mag_pouch'), 'chest'))
        out.append((box(Vector((x, fy - 0.07, J['spine'].z + 0.13)), (pw + 0.004, 0.044, 0.015), pm, bevel=0.004, name='flap'), 'chest'))
    if p.get('admin', True):
        out.append((box(Vector((0, fy - 0.06, zm + h * 0.28)), (0.15, 0.03, 0.08), pm, bevel=0.007, name='admin'), 'chest'))
    if p.get('radio', True):
        out.append((box(Vector((hw * 0.85, by - 0.01, zm + 0.05)), (0.06, 0.05, 0.12), ctx.mat('metal'), bevel=0.006, name='radio'), 'chest'))
        out.append((cyl(Vector((hw * 0.85, by + 0.005, zm + 0.22)), 0.004, 0.22, ctx.mat('metal'), segs=5, name='antenna'), 'chest'))
    if p.get('patch'):
        out.append((box(Vector((0, fy - 0.048, zm + h * 0.43)), (0.07, 0.01, 0.035), ctx.mat(p['patch']), bevel=0.003, name='patch'), 'chest'))
    # ── layered kit (all optional): webbing, shoulder pads, frags, tourniquet, comms, hydration ──
    st = ctx.mat(p.get('strap', 'strap'))
    for i in range(p.get('molle', 0)):              # MOLLE rows between the mag pouches and the admin pouch
        z = J['spine'].z + 0.165 + i * 0.042
        out.append((box(Vector((0, fy - 0.047, z)), (w * 0.86, 0.006, 0.016), m, bevel=0.002, segs=1, rot=(-6, 0, 0), name='molle'), 'chest'))
        out.append((box(Vector((0, by + 0.043, z + 0.04)), (w * 0.86, 0.006, 0.016), m, bevel=0.002, segs=1, rot=(6, 0, 0), name='molle'), 'chest'))
    if p.get('shoulder_pads'):
        for s in (1, -1):
            out.append((box(Vector((s * 0.095 * ctx.k, cy, J['neck'].z + 0.012)), (0.075, 0.12, 0.022), pm, bevel=0.009, name='shoulder_pad'), 'chest'))
    for i in range(p.get('frags', 0)):            # frag pouches on the left cummerbund
        y = cy - 0.04 + i * 0.06
        out.append((cyl(Vector((hw2 + 0.05, y, J['spine'].z + 0.05)), 0.026, 0.075, pm, segs=10, name='frag'), 'spine'))
        out.append((cyl(Vector((hw2 + 0.05, y, J['spine'].z + 0.092)), 0.028, 0.014, pm, segs=10, name='frag_lid'), 'spine'))
    if p.get('side_pouch'):                        # utility pouch on the right cummerbund
        out.append((box(Vector((-hw2 - 0.045, cy, J['spine'].z + 0.05)), (0.05, 0.1, 0.11), pm, bevel=0.012, name='util'), 'spine'))
        out.append((box(Vector((-hw2 - 0.047, cy, J['spine'].z + 0.105)), (0.054, 0.104, 0.02), pm, bevel=0.006, name='flap'), 'spine'))
    if p.get('tq'):                                # tourniquet strapped upright on the left of the chest
        tqm = ctx.mat(p['tq'])
        out.append((cyl(Vector((0.1 * ctx.k, fy - 0.06, zm + h * 0.36)), 0.017, 0.1, tqm, segs=8, rot=(0, 0, 0), name='tq'), 'chest'))
        out.append((box(Vector((0.1 * ctx.k, fy - 0.075, zm + h * 0.36)), (0.04, 0.006, 0.014), st, bevel=0.002, segs=1, name='tq_band'), 'chest'))
    if p.get('radio', True) and p.get('ptt'):      # PTT cable from the radio, over the left shoulder, to a PTT on the chest
        xr = hw * 0.85
        pts = [(xr, by + 0.01, zm + 0.12), (xr - 0.02, by + 0.0, J['neck'].z - 0.02), (0.13, by - 0.02, J['neck'].z + 0.03),
               (0.125, cy, J['neck'].z + 0.05), (0.12, fy - 0.03, J['neck'].z + 0.01), (0.115, fy - 0.06, zm + h * 0.24)]
        out.append((_tube(pts, 0.005, ctx.mat('strap'), segs=5, name='ptt_cable'), 'chest'))
        out.append((box(Vector((0.115, fy - 0.07, zm + h * 0.2)), (0.04, 0.022, 0.05), ctx.mat('metal'), bevel=0.006, name='ptt'), 'chest'))
    if p.get('hydration'):                         # bladder on the back plate, hose over the right shoulder, bite valve
        hm = ctx.mat(p['hydration'])
        out.append((box(Vector((0, by + 0.075, zm - 0.02)), (w * 0.8, 0.05, h * 0.78), hm, bevel=0.018, segs=2, name='hydration'), 'chest'))
        pts = [(-0.06, by + 0.09, zm + h * 0.36), (-0.09, by + 0.05, J['neck'].z + 0.04), (-0.105, cy, J['neck'].z + 0.06),
               (-0.105, fy - 0.03, J['neck'].z + 0.01), (-0.1, fy - 0.062, zm + h * 0.2), (-0.085, fy - 0.07, zm + h * 0.05)]
        out.append((_tube(pts, 0.008, ctx.mat('strap'), segs=6, name='hose'), 'chest'))
        out.append((cyl(Vector((-0.085, fy - 0.072, zm + h * 0.0)), 0.011, 0.03, ctx.mat('strap'), segs=8, name='bite_valve'), 'chest'))
    if p.get('sling'):                             # rifle sling: left shoulder, across the kit, down to the right hip
        pts, nrm = [], []
        for i in range(9):
            f = i / 8
            z = J['neck'].z + 0.0 - (J['neck'].z - J['hips'].z + 0.02) * f
            q, n = _torso_pt(ctx, z, 40 - 85 * f)
            over = 0.1 if z > J['spine'].z + 0.02 else 0.04 + 0.06 * max(0, (z - J['hips'].z) / (J['spine'].z + 0.02 - J['hips'].z))
            pts.append(q + n * over); nrm.append(n)
        out.append((_band(pts, nrm, 0.035, 0.005, ctx.mat(p['sling']), name='sling'), 'chest'))
        out.append((box(pts[2] + nrm[2] * 0.006, (0.045, 0.012, 0.03), ctx.mat('metal'), bevel=0.004, rot=(0, 0, 0), name='sling_buckle'), 'chest'))
    if p.get('drag_handle'):
        out.append((torus(Vector((0, by + 0.05, J['neck'].z + 0.0)), 0.035, 0.008, st, rot=(90, 0, 0), scale=(1.2, 1, 0.7), segs=12, ring=5, name='drag'), 'chest'))
    return out


def g_backpack(ctx, p):
    J = ctx.J
    m = ctx.mat(p.get('mat', 'pack'))
    size = p.get('size', 1.0)
    zc = J['chest'].z - 0.04
    fy, by, hw, cy = ctx.girth(zc, x_max=0.22)
    out = [(box(Vector((0, by + 0.075 * size + 0.04, zc)), (0.3 * size, 0.15 * size, 0.38 * size), m, bevel=0.03, segs=3, name='pack'), 'chest'),
           (box(Vector((0, by + 0.075 * size + 0.04, zc + 0.2 * size)), (0.31 * size, 0.16 * size, 0.06), m, bevel=0.02, segs=2, name='pack_lid'), 'chest')]
    if p.get('roll', True):
        out.append((cyl(Vector((0, by + 0.09 * size, zc - 0.22 * size)), 0.05, 0.32 * size, ctx.mat('bedroll'), rot=(0, 90, 0), segs=10), 'chest'))
    if p.get('straps'):                             # shoulder straps lying on the body: over the shoulder, down the chest
        st = ctx.mat(p['straps'])
        for sg in (1, -1):
            J = ctx.J
            path = [(zc + 0.1 * size, 160, 0.05), (zc + 0.2 * size, 150, 0.05), (J['neck'].z - 0.03, 138, 0.04),
                    (J['neck'].z + 0.0, 100, 0.03), (J['neck'].z - 0.04, 50, 0.07), (J['chest'].z, 34, 0.075),
                    (J['spine'].z + 0.06, 30, 0.075)]
            pts, nrm = [], []
            for z, a, lift in path:
                q, n = _torso_pt(ctx, z, sg * a)
                pts.append(q + n * lift); nrm.append(n)
            out.append((_band(pts, nrm, 0.05, 0.012, st, name='pack_strap'), 'chest'))
            out.append((box(pts[-2] + nrm[-2] * 0.012, (0.04, 0.014, 0.03), ctx.mat('metal', 'pack'), bevel=0.003, segs=1, name='strap_buckle'), 'chest'))
    return out


def g_belt(ctx, p):
    J = ctx.J
    m = ctx.mat(p.get('mat', 'strap'))
    z = J['hips'].z + 0.05 * ctx.k
    fy, by, hw, cy = ctx.girth(z, x_max=0.25)
    out = [(torus(Vector((0, cy, z)), 1.0, 0.018, m, scale=(hw + 0.012, (by - fy) / 2 + 0.012, 1), segs=20, name='belt'), 'hips'),
           (box(Vector((0, fy - 0.012, z)), (0.06, 0.015, 0.045), ctx.mat('metal'), bevel=0.004, name='buckle'), 'hips')]
    pm = ctx.mat(p.get('pouch_mat', 'pouch'))
    for i, a in enumerate(p.get('pouches', [40, 140])):
        r = math.radians(a)
        pos = Vector((math.cos(r) * (hw + 0.03), cy - math.sin(r) * ((by - fy) / 2 + 0.03), z - 0.03))
        out.append((box(pos, (0.07, 0.05, 0.09), pm, bevel=0.008, rot=(0, 0, 90 - a), name='belt_pouch'), 'hips'))
    if p.get('dump') is not None:                  # rolled dump pouch hanging off the back
        r = math.radians(p['dump'])
        pos = Vector((math.cos(r) * (hw + 0.035), cy - math.sin(r) * ((by - fy) / 2 + 0.035), z - 0.05))
        out.append((cyl(pos, 0.035, 0.12, pm, rot=(0, 90, 90 - p['dump']), segs=10, name='dump'), 'hips'))
        out.append((box(pos + Vector((0, 0, 0.035)), (0.13, 0.02, 0.02), m, bevel=0.003, rot=(0, 0, 90 - p['dump']), name='dump_strap'), 'hips'))
    if p.get('holster', True):
        r, c = ctx.reach('thigh.R', 'shin.R', 0.25, (-1, 0, 0))
        out.append((box(c + Vector((-r - 0.02, -0.01, 0)), (0.04, 0.1, 0.16), ctx.mat('holster'), bevel=0.01, rot=(0, 0, 0), name='holster'), 'thigh.R'))
    return out

# ── limbs ────────────────────────────────────────────────────────────────────


def g_knee_pads(ctx, p):
    out = []
    for s in 'LR':
        r, c = ctx.reach('thigh.' + s, 'shin.' + s, 0.98, (0, -1, 0))
        out.append((sphere(c + Vector((0, -r - 0.002, 0.0)), 0.05, ctx.mat(p.get('mat', 'pad')), scale=(1, 0.5, 1.2), name='kneepad'), 'shin.' + s))
    return out


def g_elbow_pads(ctx, p):
    out = []
    for s in 'LR':
        r, c, d = ctx.limb('upper_arm.' + s, 'forearm.' + s, 0.97)
        out.append((sphere(c + Vector((0, r + 0.002, 0)), 0.035, ctx.mat(p.get('mat', 'pad')), scale=(1, 0.55, 1.1), name='elbowpad'), 'forearm.' + s))
    return out


def g_cuffs(ctx, p):
    """Rings on limbs: bloused trousers ("trouser"), boot tops ("boot"), sleeve cuffs ("sleeve").
    Give a material key to draw that ring, null/absent to skip it."""
    out = []
    for s in 'LR':
        if p.get('trouser', 'trousers'):
            out.append((_ring_on(ctx, 'shin.' + s, 'foot.' + s, 0.78, ctx.mat(p.get('trouser', 'trousers')), pad=0.02, thick=0.016), 'shin.' + s))
        if p.get('boot', 'boots'):
            out.append((_ring_on(ctx, 'shin.' + s, 'foot.' + s, 0.88, ctx.mat(p.get('boot', 'boots')), pad=0.016, thick=0.012), 'shin.' + s))
        if p.get('sleeve', 'jacket'):
            out.append((_ring_on(ctx, 'forearm.' + s, 'hand.' + s, 0.9, ctx.mat(p.get('sleeve', 'jacket')), pad=0.016, thick=0.011), 'forearm.' + s))
    return out


def g_collar(ctx, p):
    """Stand-up jacket collar around the neck base."""
    J = ctx.J
    c = J['neck'] + Vector((0, 0.005, -0.015))
    r, _, _ = ctx.limb('neck', 'head', 0.15)
    return [(torus(c, r + 0.018, 0.016, ctx.mat(p.get('mat', 'jacket')), scale=(1.1, 1.05, 1.6), rot=(-10, 0, 0), name='collar'), 'neck')]


def g_suit(ctx, p):
    """What makes a jacket a suit: a white shirt front in a deep V, a tie, wide lapels rolled over the chest, a
    folded square in the breast pocket and two buttons at the waist. Put a short "robe" under it for the skirt."""
    J, k = ctx.J, ctx.k
    top, low = J['neck'].z - 0.02 * k, J['hips'].z + 0.16 * k
    m, shirt, tie = ctx.mat(p.get('mat', 'coat')), ctx.mat(p.get('shirt', 'shirt')), ctx.mat(p.get('tie', 'tie'))

    def line(a0, a1, z0, z1, out, n=8, bow=0.0):
        pts, nor = [], []
        for i in range(n + 1):
            t = i / n
            q, u = _torso_pt(ctx, z0 + (z1 - z0) * t, a0 + (a1 - a0) * t + bow * math.sin(math.pi * t), out=out)
            pts.append(q); nor.append(u)
        return pts, nor

    parts = []
    for i in range(-3, 4):                          # the shirt: strips that close to a point at the button
        parts.append(_band(*line(i * 8.0, i * 1.6, top, low + 0.02 * k, 0.012 * k), 0.042 * k, 0.004, shirt, name='shirt', w2=0.012 * k))
    parts.append(_band(*line(0, 0, top - 0.02 * k, low + 0.05 * k, 0.019 * k), 0.034 * k, 0.007, tie, name='tie', w2=0.058 * k))
    q, u = _torso_pt(ctx, top - 0.015 * k, 0, out=0.024 * k)
    parts.append(box(q, (0.045 * k, 0.022 * k, 0.034 * k), tie, bevel=0.006, taper=(1.25, 1.1), name='knot'))
    for s in (-1, 1):
        parts.append(_band(*line(s * 36, s * 5, top + 0.015 * k, low, 0.02 * k, bow=s * 6), 0.046 * k, 0.012, ctx.mat(p.get('lapel', p.get('mat', 'coat'))), name='lapel', w2=0.024 * k))
        parts.append(_band(*line(s * 9, s * 15, top + 0.02 * k, top - 0.025 * k, 0.022 * k, n=3), 0.03 * k, 0.007, shirt, name='shirt_collar', w2=0.012 * k))
    q, u = _torso_pt(ctx, top - 0.13 * k, 40, out=0.012 * k)
    parts.append(box(q, (0.05 * k, 0.014 * k, 0.03 * k), ctx.mat(p.get('square', 'tie')), bevel=0.003, rot=(0, 0, 40), name='square'))
    for i in range(2):
        q, u = _torso_pt(ctx, low - 0.02 * k - i * 0.065 * k, 4, out=0.018 * k)
        parts.append(sphere(q, 0.012 * k, ctx.mat(p.get('button', 'metal')), scale=(1, 0.5, 1), segs=8, rings=6, name='button'))
    return [(o, 'chest') for o in parts]


def g_thigh_pockets(ctx, p):
    """Cargo pockets on the outside of both thighs."""
    out = []
    for s, sg in (('L', 1), ('R', -1)):
        r, c = ctx.reach('thigh.' + s, 'shin.' + s, 0.5, (sg, 0, 0))
        out.append((box(c + Vector((sg * (r + 0.018), -0.005, 0)), (0.025, 0.1, 0.13), ctx.mat(p.get('mat', 'trousers')), bevel=0.008, name='cargo'), 'thigh.' + s))
        out.append((box(c + Vector((sg * (r + 0.022), -0.005, 0.07)), (0.028, 0.104, 0.02), ctx.mat(p.get('mat', 'trousers')), bevel=0.005, name='flap'), 'thigh.' + s))
    return out


def g_armband(ctx, p):
    s = p.get('side', 'L')
    return [(_ring_on(ctx, 'upper_arm.' + s, 'forearm.' + s, 0.35, ctx.mat(p.get('mat', 'team')), pad=0.008, thick=0.016), 'upper_arm.' + s)]


def g_boots(ctx, p):
    """Chunky boot shells over the feet (soles stick out a little: reads well from above).
    Optional: "lugs" (tread blocks and a heel block under the sole), "laces" (material key: tongue,
    criss-cross laces and eyelets up the instep), "toe_cap" and "shaft" (material keys: a scuffed
    rubber toe guard and a padded collar round the ankle)."""
    out = []
    for s in 'LR':
        an, te = ctx.J['foot.' + s], ctx.J['toe_end.' + s]
        mid = an.lerp(te, 0.45)
        ln = (te.y - an.y) * -1.25
        sole = ctx.mat(p.get('sole', 'sole'))
        out.append((box(Vector((mid.x, mid.y, 0.02)), (0.1 * ctx.k, ln, 0.03), sole, bevel=0.012, segs=2, name='sole'), 'foot.' + s))
        if p.get('lugs'):
            heel_y = mid.y + ln * 0.36
            out.append((box(Vector((mid.x, heel_y, 0.012)), (0.094 * ctx.k, ln * 0.26, 0.026), sole, bevel=0.005, segs=1, name='heel'), 'foot.' + s))
            for i in range(5):                     # tread bars across the forefoot, chevroned
                y = mid.y + ln * (-0.42 + 0.085 * i)
                for sx in (1, -1):
                    out.append((box(Vector((mid.x + sx * 0.022 * ctx.k, y, 0.006)), (0.04 * ctx.k, 0.014, 0.012), sole,
                                    bevel=0.003, segs=1, rot=(0, 0, sx * 18), name='lug'), 'foot.' + s))
            out.append((box(Vector((mid.x, mid.y, 0.036)), (0.104 * ctx.k, ln * 1.01, 0.008), sole, bevel=0.003, segs=1, name='welt'), 'foot.' + s))
        if p.get('toe_cap'):
            tc = an.lerp(te, 0.92)
            out.append((sphere(Vector((tc.x, tc.y + 0.005, 0.045)), 0.05 * ctx.k, ctx.mat(p['toe_cap']), scale=(1.0, 0.8, 0.55),
                               cut=-0.1, segs=14, rings=8, name='toe_cap'), 'foot.' + s))
        if p.get('laces'):
            lm = ctx.mat(p['laces'])
            pts, nrm = [], []
            for i in range(6):                     # up the instep from the toe box to the ankle
                f = i / 5
                c = an.lerp(te, 0.62 - 0.62 * f)
                c = Vector((c.x, c.y, max(c.z, 0.05) + 0.02 * f))
                dirn = Vector((0, -0.75 + 0.6 * f, 1)).normalized()
                hit = ctx.surface(c, dirn, 0.3)
                q, n = (hit if hit else (c + dirn * 0.04, dirn))
                pts.append(q + n * 0.021); nrm.append(n)
            out.append((_band(pts, nrm, 0.036, 0.006, ctx.mat(p.get('tongue', 'boots')), name='tongue'), 'foot.' + s))
            for i in range(5):
                q = pts[i].lerp(pts[i + 1], 0.5) + nrm[i] * 0.006
                t = (pts[i + 1] - pts[i]).normalized()
                for sg in (1, -1):
                    o = box(Vector((0, 0, 0)), (0.05 * ctx.k, 0.0045, 0.004), lm, bevel=0.0015, segs=1, name='lace')
                    from mathutils import Matrix
                    x = t.cross(nrm[i]).normalized()
                    R = Matrix((x, t, nrm[i])).transposed() @ Matrix.Rotation(math.radians(sg * 32), 3, 'Z')
                    M = R.to_4x4(); M.translation = q
                    o.data.transform(M)
                    out.append((o, 'foot.' + s))
                for sg in (1, -1):
                    x = t.cross(nrm[i]).normalized()
                    out.append((sphere(pts[i] + x * sg * 0.022 + nrm[i] * 0.003, 0.0045, ctx.mat('metal', 'sole'), segs=6, rings=4, name='eyelet'), 'foot.' + s))
        if p.get('shaft'):
            r, c, d = ctx.limb('shin.' + s, 'foot.' + s, 0.86)
            out.append((cyl(c, r + 0.022, 0.13, ctx.mat(p['shaft']), rot=_rot_to(d), segs=14, r2=r + 0.026, bevel=0.006, name='boot_shaft'), 'shin.' + s))
            r2, c2, d2 = ctx.limb('shin.' + s, 'foot.' + s, 0.78)
            out.append((torus(c2, r2 + 0.026, 0.011, ctx.mat(p['shaft']), rot=_rot_to(d2), segs=14, ring=6, name='boot_collar'), 'shin.' + s))
    return out

# ── the dead ─────────────────────────────────────────────────────────────────


def g_eyes(ctx, p):
    """Two glowing eyes. On a rotted face (body knob `rot`) they are small embers set deep in the
    sockets, so the light comes from inside the skull rather than sitting on its surface."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'eyes'))
    rot = ctx.b.get('rot', 0.0)
    y, z, r = -0.083 + 0.012 * rot, 0.012 - 0.005 * rot, 0.014 - 0.0055 * rot
    r *= p.get('size', 1.0)
    return [(sphere(hc + Vector((s * 0.035 * hs, y * hs, z * hs)), r * hs, m, segs=8, rings=6, name='eye'), 'head') for s in (1, -1)]


def g_teeth(ctx, p):
    """A grin of broken teeth (the dead): small uneven blocks along the mouth line. The lower row
    follows the body's slack jaw (`jaw_open`, `underbite`); on a rotted face (`rot`) the teeth sit in
    receding dark gums (the 'gore' material) and a few are missing."""
    import random
    r = random.Random(p.get('seed', 2))
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'teeth'))
    b = ctx.b
    rot, jo, ub = b.get('rot', 0.0), b.get('jaw_open', 0.0), b.get('underbite', 0.0)
    out = []
    n = p.get('count', 8)
    for row, dz in (('up', -0.048), ('down', -0.066 - 0.01 * p.get('open', 0.5))):
        lo = row == 'down'
        jy, jz = (-0.014 * ub, -0.026 * jo) if lo else (0.0, 0.0)
        w = 1.0 + 0.25 * ub if lo else 1.0
        for i in range(n):
            if rot and r.random() < 0.18 * rot:
                r.random(); continue                     # a gap where a tooth fell out
            a = (i / (n - 1) - 0.5) * 1.6
            pos = hc + Vector((math.sin(a) * 0.033 * hs * w, (-0.088 + jy) * hs + (1 - math.cos(a)) * 0.03 * hs, (dz + jz) * hs))
            h = r.uniform(0.008, 0.016) * hs * p.get('size', 1.0) * (1.35 if lo and ub else 1.0)
            out.append((box(pos, (0.007 * hs, 0.006 * hs, h), m, bevel=0.0015, segs=1, rot=(r.uniform(-15, 15), 0, math.degrees(-a)), name='tooth'), 'head'))
        if rot and 'gore' in ctx.M:
            gz = (dz + jz + (0.011 if not lo else -0.011) * p.get('size', 1.0)) * hs
            out.append((sphere(hc + Vector((0, (-0.08 + jy) * hs, gz)), 0.036 * hs * w, ctx.M['gore'],
                               scale=(1, 0.55, 0.22), segs=10, rings=5, name='gum'), 'head'))
    return out


def g_ribs(ctx, p):
    """Torn chest: a few rib arcs showing through (use with an exposed 'flesh' torso)."""
    J = ctx.J
    out = []
    m = ctx.mat(p.get('mat', 'bone'))
    for i in range(p.get('count', 4)):
        z = J['chest'].z + 0.02 - i * 0.04
        fy, by, hw, cy = ctx.girth(z, x_max=0.2)
        side = p.get('side', 1)
        out.append((torus(Vector((side * 0.06, fy + p.get('sink', 0.028), z)), 0.06, 0.01, m, rot=(0, 0, 0), scale=(1, 0.6, 0.6), segs=10, ring=4, name='rib'), 'chest'))
    return out


def g_spikes(ctx, p):
    """Bone spikes/rebar out of the back and shoulders (Brutes)."""
    import random
    r = random.Random(p.get('seed', 3))
    J = ctx.J
    out = []
    m = ctx.mat(p.get('mat', 'bone'))
    zc = J['chest'].z + 0.05
    fy, by, hw, cy = ctx.girth(zc, x_max=0.45)
    for i in range(p.get('count', 7)):
        x = r.uniform(-hw * 0.6, hw * 0.6)
        z = zc + r.uniform(-0.12, 0.18)
        L = r.uniform(0.14, 0.28) * ctx.k
        back = r.uniform(30, 70)                      # tipped back from vertical
        side = r.uniform(-25, 25)
        a = math.radians(back)
        base = Vector((x, by - 0.04, z))
        c = base + Vector((0, math.sin(a), math.cos(a))) * (L / 2)
        out.append((cyl(c, 0.028 * ctx.k, L, m, r2=0.003, rot=(-back, side, 0), segs=7, name='spike'), 'chest'))
    for s in 'LR':
        sp = J['upper_arm.' + s]
        out.append((cyl(sp + Vector((0, 0.02, 0.09)), 0.03 * ctx.k, 0.2 * ctx.k, m, r2=0.004, rot=(-20, (25 if s == 'L' else -25), 0), segs=7, name='spike'), 'upper_arm.' + s))
    return out


def g_rags(ctx, p):
    """Hanging torn strips from the waist and arms."""
    import random
    r = random.Random(p.get('seed', 5))
    J = ctx.J
    m = ctx.mat(p.get('mat', 'rags'))
    out = []
    z = J['hips'].z - 0.02
    fy, by, hw, cy = ctx.girth(z, x_max=0.3)
    for i in range(p.get('count', 6)):
        a = r.uniform(0, 2 * math.pi)
        pos = Vector((math.cos(a) * (hw + 0.005), cy + math.sin(a) * ((by - fy) / 2 + 0.005), z - 0.08))
        out.append((box(pos, (0.05, 0.008, r.uniform(0.12, 0.22)), m, bevel=0.002, rot=(r.uniform(-10, 10), 0, math.degrees(a) + 90), name='rag', taper=(0.5, 1)), 'hips'))
    return out



def _where(ctx, p, out=0.0):
    """Resolve a placement: {"at": "chest"|"belly"|"neck"|"waist"|<limb bone like "forearm.R">,
    "ang": degrees round (0 front), "dz" (torso height offset) or "t" (0..1 along the limb)}.
    Returns (point, outward normal, bone)."""
    J = ctx.J
    at = p.get('at', 'chest')
    ang = p.get('ang', 0.0)
    if '.' in at:                                   # a limb segment: bone -> its child joint
        child = {'upper_arm': 'forearm', 'forearm': 'hand', 'hand': 'hand_end', 'thigh': 'shin', 'shin': 'foot'}[at.split('.')[0]]
        side = at.split('.')[1]
        q, n, d, r = _limb_pt(ctx, at, child + '.' + side, p.get('t', 0.5), ang, out)
        return q, n, at
    z = {'chest': J['chest'].z + 0.03, 'belly': J['spine'].z - 0.02, 'waist': J['hips'].z + 0.06,
         'neck': J['neck'].z - 0.02}.get(at, J['chest'].z) + p.get('dz', 0.0)
    if at == 'neck':
        q, n, d, r = _limb_pt(ctx, 'neck', 'head', 0.1, ang, out)
        return q, n, 'neck'
    q, n = _torso_pt(ctx, z, ang, out=out)
    return q, n, _bone_of_z(ctx, z)


def g_wound(ctx, p):
    """An open wound that reads at a distance: a wet dark cavity sunk into the body, torn lips of skin
    round it and a few loose chunks. {"at", "ang", "dz"|"t", "size", "mat": gore, "lip": skin}."""
    import random
    rr = random.Random(p.get('seed', 1))
    q, n, bone = _where(ctx, p)
    sz = p.get('size', 0.07) * ctx.k
    g, lip = ctx.mat(p.get('mat', 'gore')), ctx.mat(p.get('lip', 'skin'))
    stretch = p.get('stretch', 1.0)                 # >1: a long gash
    rot = _rot_to(n)
    out = [(sphere(q - n * 0.006, sz, g, scale=(1.0, stretch, 0.28), rot=rot, segs=12, rings=6, name='wound'), bone),
           (torus(q - n * 0.002, sz * 0.95, 0.007 * ctx.k, lip, rot=rot, scale=(1.0, stretch, 0.5), segs=12, ring=4, name='wound_lip'), bone)]
    for i in range(p.get('chunks', 3)):
        a = rr.uniform(0, 2 * math.pi)
        off = Vector((math.cos(a), math.sin(a) * stretch, 0)) * sz * rr.uniform(0.2, 0.6)
        off.rotate(Vector((0, 0, 1)).rotation_difference(n))
        out.append((sphere(q + off + n * 0.004, sz * rr.uniform(0.18, 0.32), g, scale=(1, 0.8, 0.6), rot=rot, segs=6, rings=4, name='chunk'), bone))
    if p.get('drip'):                               # dark run-off streaking down from it
        L = p['drip'] * ctx.k
        pts = [q + n * 0.002 + Vector((0, 0, -L * i / 3)) for i in range(4)]
        out.append((_band(pts, [n] * 4, sz * 0.5, 0.003, g, w2=sz * 0.12, name='drip'), bone))
    return out


def g_gut(ctx, p):
    """A loop of entrails sagging out of a belly wound. {"ang", "dz", "len", "mat": gore}."""
    q, n, bone = _where(ctx, dict(p, at=p.get('at', 'belly')), out=-0.01)
    L = p.get('len', 0.25) * ctx.k
    side = Vector((n.y, -n.x, 0)) * (1 if p.get('ang', 0) >= 0 else -1)
    pts = [q, q + n * 0.04 + Vector((0, 0, -0.03)) + side * 0.02, q + n * 0.06 + Vector((0, 0, -L * 0.55)) + side * 0.05,
           q + n * 0.05 + Vector((0, 0, -L)) + side * 0.01, q + n * 0.06 + Vector((0, 0, -L * 0.8)) - side * 0.05,
           q + n * 0.04 + Vector((0, 0, -L * 0.3)) - side * 0.06, q + n * 0.005 + Vector((0, 0, -0.02)) - side * 0.04]
    m = ctx.mat(p.get('mat', 'gore'))
    return [(_tube(pts, 0.019 * ctx.k, m, segs=6, name='gut'), 'hips' if bone == 'hips' else 'spine')]


def g_bone_out(ctx, p):
    """A broken bone pushed out through a limb: a pale shaft with a split end, gore round its root.
    {"at": "forearm.R", "t0", "t1", "ang"}."""
    at = p.get('at', 'forearm.R')
    side = at.split('.')[1]
    child = {'upper_arm': 'forearm', 'forearm': 'hand', 'thigh': 'shin', 'shin': 'foot'}[at.split('.')[0]] + '.' + side
    ang = p.get('ang', 90 if side == 'L' else -90)
    q0, n0, d, r0 = _limb_pt(ctx, at, child, p.get('t0', 0.3), ang, -0.012)
    q1, n1, _, r1 = _limb_pt(ctx, at, child, p.get('t1', 0.7), ang, 0.03 * ctx.k)
    bm, g = ctx.mat(p.get('mat', 'bone')), ctx.mat(p.get('gore', 'gore'))
    tip = q1 + d * 0.02
    out = [(_tube([q0, q0.lerp(q1, 0.5), q1], 0.012 * ctx.k, bm, segs=7, r2=0.009 * ctx.k, name='bone_shaft'), at),
           (cyl(tip, 0.011 * ctx.k, 0.03, bm, r2=0.002, rot=_rot_to(d), segs=6, bevel=0, name='bone_split'), at)]
    mid = q0.lerp(q1, 0.35)
    out.append((sphere(mid - n0 * 0.004, 0.05 * ctx.k, g, scale=(1.0, 1.0, 0.3), rot=_rot_to(n0), segs=10, rings=5, name='wound'), at))
    return out


def g_wraps(ctx, p):
    """Bandage or cloth wrapped round limbs in overlapping turns, a loose tail hanging off the end.
    {"limbs": [["forearm.L", 0.2, 0.95], ...], "w", "mat": bandage}."""
    import random
    rr = random.Random(p.get('seed', 4))
    m = ctx.mat(p.get('mat', 'bandage'))
    w = p.get('w', 0.03) * ctx.k
    out = []
    for at, t0, t1 in p.get('limbs', [['forearm.L', 0.3, 0.95]]):
        side = at.split('.')[1]
        child = {'upper_arm': 'forearm', 'forearm': 'hand', 'hand': 'hand_end', 'thigh': 'shin', 'shin': 'foot'}[at.split('.')[0]] + '.' + side
        A, B = ctx.J[at], ctx.J[child]
        L = (B - A).length * (t1 - t0)
        turns = max(1.5, L / (w * 0.8))
        steps = int(turns * 8)
        pts, nrm = [], []
        a0 = rr.uniform(0, 360)
        for i in range(steps + 1):
            t = t0 + (t1 - t0) * i / steps
            q, n, d, r = _limb_pt(ctx, at, child, t, a0 + 360 * turns * i / steps, 0.006 + 0.003 * math.sin(i * 1.7))
            pts.append(q); nrm.append(n)
        out.append((_band(pts, nrm, w, 0.004, m, name='wrap'), at))
        if p.get('tail', True):                     # a loose end hanging down from the last turn
            q = pts[-1]
            tl = [q, q + Vector((0.005, -0.005, -0.06)), q + Vector((0.0, -0.01, -0.13 * rr.uniform(0.7, 1.2)))]
            out.append((_band(tl, [nrm[-1]] * 3, w * 0.8, 0.003, m, w2=w * 0.3, name='wrap_tail'), at))
    return out


def g_tatters(ctx, p):
    """Torn, ragged cloth: jagged strips hanging from a hem (round the torso at "at": hem | waist) or
    off the end of sleeves/trouser legs ("at": "sleeve" | "cuff"). {"count", "len", "mat"}."""
    import random
    rr = random.Random(p.get('seed', 6))
    m = ctx.mat(p.get('mat', 'rags'))
    L0 = p.get('len', 0.12) * ctx.k
    J = ctx.J
    out = []
    at = p.get('at', 'hem')
    if at in ('hem', 'waist'):
        z = J['hips'].z + (0.1 if at == 'hem' else 0.0) * ctx.k + p.get('dz', 0.0)
        for i in range(p.get('count', 10)):
            ang = (i + rr.uniform(-0.3, 0.3)) * 360 / p.get('count', 10)
            q, n = _torso_pt(ctx, z, ang, out=0.012)
            L = L0 * rr.uniform(0.5, 1.3)
            pts = [q, q + n * 0.012 + Vector((0, 0, -L * 0.5)), q + n * (0.02 + rr.uniform(0, 0.02)) + Vector((rr.uniform(-0.02, 0.02), 0, -L))]
            out.append((_band(pts, [n] * 3, rr.uniform(0.035, 0.06) * ctx.k, 0.004, m, w2=0.006, name='tatter'), 'hips'))
        return out
    pairs = {'sleeve': ('upper_arm', 'forearm', 0.95), 'cuff': ('shin', 'foot', 0.82), 'elbow': ('forearm', 'hand', 0.2)}[at]
    for side in p.get('sides', 'LR'):
        a, b = pairs[0] + '.' + side, pairs[1] + '.' + side
        for i in range(p.get('count', 5)):
            q, n, d, r = _limb_pt(ctx, a, b, pairs[2], i * 360 / p.get('count', 5) + rr.uniform(-20, 20), 0.012)
            L = L0 * rr.uniform(0.5, 1.2)
            pts = [q, q + d * L * 0.5 + n * 0.008, q + d * L + n * 0.016]
            out.append((_band(pts, [n] * 3, rr.uniform(0.03, 0.05) * ctx.k, 0.004, m, w2=0.005, name='tatter'), b))
    return out


def g_hair_clumps(ctx, p):
    """Patchy, matted hair on a rotting scalp: clumps with bald gaps, a few lank strands hanging."""
    import random
    rr = random.Random(p.get('seed', 8))
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'hair'))
    out = []
    for i in range(p.get('count', 7)):
        th = rr.uniform(-1.9, 1.9)                  # round the skull, front = 0 is skipped (forehead)
        th = th if abs(th) > 0.5 else th * 3
        el = rr.uniform(0.25, 1.1)
        d = Vector((math.sin(th) * math.cos(el), math.cos(th) * math.cos(el) * 0.9 + 0.1, math.sin(el)))
        c, d = _on_skull(ctx, d.normalized(), 0.004 * hs)   # on the real scalp, whatever head it is
        out.append((sphere(c, rr.uniform(0.025, 0.04) * hs, m, scale=(1, 1, 0.4), rot=_rot_to(d), segs=8, rings=5, name='hair'), 'head'))
    for i in range(p.get('strands', 4)):
        th = rr.uniform(1.0, 2.6) * rr.choice((-1, 1))
        c, _n = _on_skull(ctx, Vector((math.sin(th), math.cos(th), 0.4)).normalized(), 0.0)
        L = rr.uniform(0.08, 0.16) * hs
        pts = [c, c + Vector((math.sin(th) * 0.012, math.cos(th) * 0.012, -L * 0.5)), c + Vector((math.sin(th) * 0.018, math.cos(th) * 0.02, -L))]
        out.append((_tube(pts, 0.007, m, segs=4, r2=0.002, name='strand'), 'head'))
    return out


def g_shackles(ctx, p):
    """Iron cuffs on the wrists (and/or ankles) with broken chain hanging off them."""
    m = ctx.mat(p.get('mat', 'iron'))
    out = []
    for at, child, t in (('forearm', 'hand', 0.86), ('shin', 'foot', 0.8)):
        if at not in p.get('on', ['forearm']):
            continue
        for side in 'LR':
            r, c, d = ctx.limb(at + '.' + side, child + '.' + side, t)
            out.append((cyl(c, r + 0.016, 0.055 * ctx.k, m, rot=_rot_to(d), segs=12, bevel=0.005, name='shackle'), at + '.' + side))
            out.append((torus(c - d * 0.03, r + 0.019, 0.006, m, rot=_rot_to(d), segs=12, ring=4, name='shackle_rim'), at + '.' + side))
            # chain: links hang straight down (world -Z) from the bottom of the cuff
            n = p.get('links', 4) + (1 if side == 'L' else -1)
            top = c + Vector((0, 0, -(r + 0.02)))
            for i in range(max(1, n)):
                q = top + Vector((0, 0, -0.03 * i - 0.015))
                out.append((torus(q, 0.016, 0.0055, m, rot=(90, 0, 90 * (i % 2)), scale=(0.7, 1, 1), segs=8, ring=4, name='link'), at + '.' + side))
    return out


def g_boils(ctx, p):
    """Swollen blisters and pustules over the torso (Bloated): domes half sunk into the skin, a few
    split open. {"count", "mat", "open_mat", "size", "seed", "z": [lo, hi] relative to chest}."""
    import random
    J = ctx.J
    rnd = random.Random(p.get('seed', 1))
    m, mo = ctx.mat(p.get('mat', 'pus')), ctx.mat(p.get('open_mat', 'gore'))
    lo, hi = p.get('z', [-0.35, 0.12])
    out, tries = [], 0
    while len(out) < p.get('count', 12) and tries < 200:
        tries += 1
        z = J['chest'].z + rnd.uniform(lo, hi) * ctx.k
        a = rnd.uniform(-120, 120)
        r = p.get('size', 0.03) * ctx.k * rnd.uniform(0.5, 1.2)
        q, n = _torso_pt(ctx, z, a)
        if abs(q.x) > ctx.girth(z)[2] * 1.05:       # the ray found an arm, not the torso
            continue
        burst = rnd.random() < p.get('burst', 0.3)
        out.append((sphere(q - n * r * (0.55 if burst else 0.35), r, mo if burst else m, segs=8, rings=6, name='boil'),
                    _bone_of_z(ctx, z)))
    return out


def g_stitches(ctx, p):
    """A crude surgical scar: a raised dark seam with staples across it, following a path over the
    torso. {"path": [[ang, z_offset_from_chest], ...]}."""
    J = ctx.J
    m, st = ctx.mat(p.get('mat', 'scar')), ctx.mat(p.get('staple', 'iron'))
    pts, nrm = [], []
    path = p.get('path', [[-30, 0.12], [0, 0.0], [0, -0.15], [10, -0.3]])
    for a, dz in path:
        q, n = _torso_pt(ctx, J['chest'].z + dz * ctx.k, a, out=0.002)
        pts.append(q); nrm.append(n)
    dense, dn = [], []
    for i in range(len(pts) - 1):
        for k in range(4):
            dense.append(pts[i].lerp(pts[i + 1], k / 4)); dn.append(nrm[i].lerp(nrm[i + 1], k / 4).normalized())
    dense.append(pts[-1]); dn.append(nrm[-1])
    bone = _bone_of_z(ctx, sum(q.z for q in pts) / len(pts))
    out = [(_band(dense, dn, 0.014 * ctx.k, 0.004, m, name='scar'), bone)]
    for i in range(1, len(dense) - 1):
        t = (dense[i + 1] - dense[i - 1]).normalized()
        side = t.cross(dn[i]).normalized()
        out.append((_band([dense[i] - side * 0.016, dense[i] + side * 0.016], [dn[i]] * 2, 0.005, 0.005, st, name='staple'), _bone_of_z(ctx, dense[i].z)))
    return out


def g_harness(ctx, p):
    """Leather straps crossed over the chest and back (an X), a ring where they cross."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'strap'))
    out = []
    zt, zb = J['neck'].z - 0.04 * ctx.k, J['hips'].z + 0.08 * ctx.k
    for s in (1, -1):
        for back in (False, True):
            pts, nrm = [], []
            for i in range(7):
                f = i / 6
                z = zt + (zb - zt) * f
                ang = (s * (55 - 110 * f)) if not back else (180 - s * (55 - 110 * f))
                q, n = _torso_pt(ctx, z, ang, out=0.006)
                pts.append(q); nrm.append(n)
            out.append((_band(pts, nrm, p.get('w', 0.05) * ctx.k, 0.008, m, name='harness'), 'chest'))
    zc = zt + (zb - zt) * 0.5
    for ang in (0, 180):
        q, n = _torso_pt(ctx, zc, ang, out=0.012)
        out.append((torus(q, 0.03, 0.008, ctx.mat(p.get('ring', 'iron')), rot=_rot_to(n), segs=12, ring=5, name='ring'), _bone_of_z(ctx, zc)))
    return out


def g_knuckles(ctx, p):
    """Glove armour: a hard knuckle guard over the back of each hand and a wrist strap."""
    out = []
    m, st = ctx.mat(p.get('mat', 'knuckle')), ctx.mat(p.get('strap', 'gloves'))
    for side, s in (('L', 1), ('R', -1)):
        wr, he = ctx.J['hand.' + side], ctx.J['hand_end.' + side]
        d = (he - wr).normalized()
        back = -d.cross(Vector((0, -1, 0))).normalized()       # the back of the hand (away from the palm)
        c = wr + d * 0.07 * ctx.hs + back * 0.02 * ctx.hs
        from mathutils import Matrix
        f = Vector((0, -1, 0)); f = (f - d * f.dot(d)).normalized()
        o = box(Vector((0, 0, 0)), (0.075 * ctx.hs, 0.03 * ctx.hs, 0.016), m, bevel=0.006, name='knuckle')
        M = Matrix((f, d, back)).transposed().to_4x4(); M.translation = c
        o.data.transform(M)
        out.append((o, 'hand.' + side))
        out.append((_ring_on(ctx, 'forearm.' + side, 'hand.' + side, 0.93, st, pad=0.01, thick=0.011, name='wrist_strap'), 'forearm.' + side))
    return out


def g_patch(ctx, p):
    """A square patch on the outside of the upper arm (flag, unit, blood type)."""
    side = p.get('side', 'L')
    q, n, d, r = _limb_pt(ctx, 'upper_arm.' + side, 'forearm.' + side, p.get('t', 0.3), 90 if side == 'L' else -90, 0.006)
    o = box(Vector((0, 0, 0)), (p.get('w', 0.07), p.get('h', 0.05), 0.006), ctx.mat(p.get('mat', 'patch')), bevel=0.002, segs=1, name='patch')
    from mathutils import Matrix
    y = -d                                          # patch's local Y along the arm, Z out of the arm
    x = y.cross(n).normalized()
    M = Matrix((x, y, n)).transposed().to_4x4(); M.translation = q
    o.data.transform(M)
    out = [(o, 'upper_arm.' + side)]
    if p.get('pocket'):                             # sleeve pocket under the patch, flap and pen
        q2, n2, _, _ = _limb_pt(ctx, 'upper_arm.' + side, 'forearm.' + side, p.get('t', 0.3) + 0.25, 90 if side == 'L' else -90, 0.008)
        o2 = box(Vector((0, 0, 0)), (0.075, 0.08, 0.016), ctx.mat(p['pocket']), bevel=0.005, name='sleeve_pocket')
        M2 = Matrix((x, y, n2)).transposed().to_4x4(); M2.translation = q2
        o2.data.transform(M2)
        out.append((o2, 'upper_arm.' + side))
    return out


GEAR = {k[2:]: v for k, v in dict(globals()).items() if k.startswith('g_') and callable(v)}

from .armour import PIECES as _ARMOUR  # noqa: E402  (plate, bone-craft: forge/armour.py)
GEAR.update(_ARMOUR)
from .tiers import PIECES as _TIERS  # noqa: E402  (tiered soldier armour: forge/tiers.py)
GEAR.update(_TIERS)
from .cloth import PIECES as _CLOTH  # noqa: E402  (hoods, robes, capes: forge/cloth.py)
GEAR.update(_CLOTH)
from .face import PIECES as _FACE  # noqa: E402  (living eyes: forge/face.py)
GEAR.update(_FACE)
from .tiers import PIECES as _TIERS  # noqa: E402  (tiered soldier armour: forge/tiers.py)
GEAR.update(_TIERS)
