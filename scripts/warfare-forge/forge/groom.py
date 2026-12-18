"""Groom: real strand hair (and beards) grown on the body's own scalp with Blender's CC0 hair node
assets, plus the game version baked from the same strands (forge/hair_cards.py).

Proven parts, imported rather than invented:
  - Blender's "Procedural Hair Nodes" (Essentials library, CC0, ships inside bpy at
    datafiles/assets/nodes/procedural_hair_node_assets.blend): Attach to Surface, Interpolate (children
    from guides), Clump, Frizz, Noise, Shrinkwrap, Set Profile - the same stack an artist builds in
    Blender's hair system;
  - the classic groom workflow: a scalp surface cut from the body (here the MakeHuman head, so the
    hair sits on the real skull), a few hundred guides combed by a flow field, children interpolated
    and clumped from the guides, rendered as round strands with the Principled Hair BSDF (melanin).

Styles (body knob `hair`; a spec's hair gear `style` otherwise) - grim, lived-in war-veteran hair:
  buzz          clipper cut, ~4 mm all over, the scalp showing through
  shaved_sides  high-and-tight: a 2 mm fade on the sides and back, a few cm of messy top swept back
  crop          short soldier's crop, 1-2 cm, pushed forward and to the side
  slick         greasy hair combed straight back to the nape (hair_len makes it hang to the collar)
  long_greasy   lank, unwashed, parted in the middle, falling past the jaw onto the shoulders
Beards (body knob `beard`): stubble (2 mm), full (scraggly 3-6 cm, beard_len), none.
Grey (body knob `grey`, 0..1; defaults from `age`): salt-and-pepper strands mixed through.

    from forge import groom
    objs = groom.grow(B, style='shaved_sides', beard='stubble', colour='#2a2018', rig=B.rig)
"""
import math
import random

import bpy
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

from . import gear

ASSET_FILE = 'procedural_hair_node_assets.blend'
_NG = ('Attach Hair Curves to Surface', 'Interpolate Hair Curves', 'Clump Hair Curves', 'Frizz Hair Curves',
       'Hair Curves Noise', 'Shrinkwrap Hair Curves', 'Set Hair Curve Profile', 'Smooth Hair Curves', 'Trim Hair Curves')


def _asset_path():
    import os
    for rel in ('assets/nodes', 'assets/geometry_nodes'):
        p = os.path.join(bpy.utils.system_resource('DATAFILES'), rel, ASSET_FILE)
        if os.path.exists(p):
            return p
    raise RuntimeError("Blender's procedural hair node assets were not found (Essentials library)")


def node_group(name):
    """One of Blender's CC0 hair node groups, appended into this file once."""
    ng = bpy.data.node_groups.get(name)
    if ng is None:
        with bpy.data.libraries.load(_asset_path(), link=False) as (src, dst):
            dst.node_groups = [n for n in _NG if n not in bpy.data.node_groups]
        ng = bpy.data.node_groups[name]
    return ng


def _mod(obj, group, **inputs):
    """Add a node-group modifier; inputs by socket name (spaces as underscores)."""
    m = obj.modifiers.new(group, 'NODES')
    m.node_group = node_group(group)
    names = {}
    for it in m.node_group.interface.items_tree:     # first socket of a name wins (Surface: the object one)
        if it.item_type == 'SOCKET' and it.in_out == 'INPUT':
            names.setdefault(it.name.replace(' ', '_').lower(), it.identifier)
    ins = m.properties.inputs                       # Blender 5: modifier inputs are RNA, not ID props
    for k, v in inputs.items():
        sock = getattr(ins, names[k.lower()])
        if isinstance(v, str) and hasattr(sock, 'attribute_name'):
            sock.type = 'ATTRIBUTE'
            sock.attribute_name = v
        else:
            sock.value = v
    return m


# ── where hair grows ─────────────────────────────────────────────────────────

def _canon(ctx, co):
    return (Vector(co) - ctx.head_c) / ctx.hs


def _az_el(p):
    az = math.degrees(math.atan2(p.x, -p.y))
    el = math.degrees(math.atan2(p.z, math.hypot(p.x, p.y)))
    return az, el


def _eye(ctx):
    from .face import eye_centre
    return eye_centre(ctx.b, ctx.hs) / ctx.hs


def zone_scalp(ctx, p, lift=0.0):
    if p.length > 0.17 or p.length < 0.03:
        return False
    az, el = _az_el(p)
    lo = gear._hairline(az) + ctx.b.get('hairline', 0.0) * (1 - min(1.0, abs(az) / 120))
    rec = getattr(ctx, 'groom_recede', None)
    lo += 12 * (ctx.b.get('recede', 0.1) if rec is None else rec) * max(0.0, 1 - abs(abs(az) - 45) / 30)      # temples recede first
    return el > lo + lift


def zone_top(ctx, p):
    """The long part of a high-and-tight: a strip over the crown from the hairline to the crown whorl."""
    if not zone_scalp(ctx, p):
        return False
    az, el = _az_el(p)
    w = 0.052 - 0.012 * max(0.0, p.y / 0.1)          # narrower behind
    return abs(p.x) < w and p.z > 0.035 and p.y < 0.075


def zone_sides(ctx, p):
    return zone_scalp(ctx, p) and not zone_top(ctx, p)


def zone_beard(ctx, p, moustache=True):
    """Jaw, chin, cheeks below the cheekbone and the upper lip (no lips, no nose)."""
    e = _eye(ctx)
    if p.length > 0.17 or p.y > 0.035 or p.z < e.z - 0.205:
        return False
    rz = p.z - e.z                                   # height relative to the eyes
    ax = abs(p.x)
    if ax > 0.088:
        return False
    if p.y > -0.01 and ax < 0.06:                    # under the jaw: only a band under the chin and jawline
        return rz > -0.185 and p.y < 0.02 and rz < -0.12
    mouth = -0.072
    # cheek line: from the sideburn (in front of the ear, at eye height - 3 cm) down to the mouth corner
    cheek = -0.03 - 0.045 * max(0.0, 1 - (ax - 0.025) / 0.055)
    if rz > cheek:
        return False
    lip = (p.x / 0.026) ** 2 + ((rz - mouth) / 0.012) ** 2 < 1.0 and p.y < -0.06
    if lip:
        return False
    if rz > mouth and ax < 0.035:                    # upper lip: under the nose only with a moustache
        return moustache and rz < mouth + 0.026 and p.y < -0.07
    return True


def surface(ctx, src, zone, name='scalp', soft=3):
    """A copy of the body (src: the pristine rest mesh) cut down to the zone, with a UV map the hair
    nodes attach to (an azimuthal projection round the crown: no seam, no overlaps) and a point
    attribute `density` (0..1) that fades over `soft` edge rings, so hairlines are soft and broken
    like real ones instead of a cut edge."""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(src.data)
    mw = src.matrix_world
    for v in bm.verts:
        v.co = mw @ v.co
    bm.verts.ensure_lookup_table()
    nb = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]
    val = [1.0 if zone(ctx, _canon(ctx, v.co)) else 0.0 for v in bm.verts]
    keep = {i for i, x in enumerate(val) if x > 0}
    for _ in range(soft):                            # grow the region outward by `soft` rings ...
        keep |= {j for i in list(keep) for j in nb[i]}
    for _ in range(soft + 1):                        # ... and blur the inside/outside step across it
        val = [(val[i] * 2 + sum(val[j] for j in nb[i])) / (2 + len(nb[i])) if i in keep else 0.0
               for i in range(len(val))]
    dens = bm.verts.layers.float.new('density')
    for v in bm.verts:
        x = max(0.0, min(1.0, val[v.index] * 1.6 - 0.3))
        v[dens] = x * x * (3 - 2 * x)
    kill = [f for f in bm.faces if not all(v.index in keep for v in f.verts)]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    for f in bm.faces:                               # outward, away from the head centre (the hair nodes grow along it)
        f.normal_update()
        if f.normal.dot(f.calc_center_median() - ctx.head_c) < 0:
            f.normal_flip()
    uv = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for lp in f.loops:
            az, el = _az_el(_canon(ctx, lp.vert.co))       # azimuthal projection round the crown: no seam,
            r = (90.0 - el) / 180.0                             # no pole (only straight down, where no hair grows)
            lp[uv].uv = (0.5 + 0.5 * r * math.sin(math.radians(az)), 0.5 + 0.5 * r * math.cos(math.radians(az)))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.hide_render = True
    return o


# ── guides ───────────────────────────────────────────────────────────────────

def _scatter(obj, n, seed, mask=None):
    """n points spread evenly over a mesh (area-weighted darts with a minimum spacing), weighted by
    the point attribute `mask` when given (guides only where the hair is thick enough to comb)."""
    rr = random.Random(seed)
    me = obj.data
    me.calc_loop_triangles()
    w = [1.0] * len(me.vertices)
    if mask and mask in me.attributes:
        w = [d.value for d in me.attributes[mask].data]
    tris = [(t.vertices, t.area * (sum(w[k] for k in t.vertices) / 3) ** 2) for t in me.loop_triangles]
    tot = sum(a for _v, a in tris)
    if not tris or tot <= 0:
        return []
    cum, acc = [], 0.0
    for _v, a in tris:
        acc += a; cum.append(acc)
    import bisect
    spacing = math.sqrt(tot / n) * 0.75
    pts = []
    tries = 0
    while len(pts) < n and tries < n * 40:
        tries += 1
        i = min(len(tris) - 1, bisect.bisect(cum, rr.random() * tot))
        a, b, c = (me.vertices[k].co for k in tris[i][0])
        u, v = rr.random(), rr.random()
        if u + v > 1:
            u, v = 1 - u, 1 - v
        q = a + (b - a) * u + (c - a) * v
        if all((q - o).length > spacing for o in pts[-400:]):
            pts.append(q)
    return pts


class _Walker:
    """Combs a guide from its root: flow along the scalp, then gravity, never inside the body."""

    def __init__(self, ctx, src, collide=()):
        def tree(objs):
            vs, fs = [], []
            for o in objs:
                mw, n0 = o.matrix_world, len(vs)
                vs += [mw @ v.co for v in o.data.vertices]
                fs += [tuple(n0 + i for i in p.vertices) for p in o.data.polygons]
            return BVHTree.FromPolygons(vs, fs)
        self.skin = tree([src])                      # what the hair hugs: the scalp
        self.bvh = tree([src] + list(collide)) if collide else self.skin   # what it falls over: body + worn gear
        self.ctx = ctx

    def nearest(self, q, hug=False):
        loc, nrm, _i, _d = (self.skin if hug else self.bvh).find_nearest(q)
        if loc is None:
            return q, Vector((0, 0, 1))
        hc = self.ctx.head_c                       # "out" is away from the head, or below it, the spine axis
        ref = hc if q.z > hc.z - 0.08 else Vector((hc.x, hc.y + 0.02, q.z))
        if nrm.dot(q - ref) < 0:
            nrm = -nrm
        return loc, nrm

    def walk(self, root, length, flow, lift, gravity, rr, n=14, wave=0.0):
        """flow(canonical p, normal) -> wanted direction; lift(t) -> height off the skin; gravity(t, p)
        -> 0 (hug the head) .. 1 (hang free)."""
        pts = [root.copy()]
        p = root.copy()
        seg = length / n
        ph = rr.uniform(0, 6.28)
        hc = self.ctx.head_c
        sub = max(1, int(math.ceil(seg / 0.005)))          # fine steps (5 mm): coarse ones jam in the nape crease
        for kk in range(1, n * sub + 1):
            t = kk / (n * sub)
            g = gravity(t, _canon(self.ctx, p))
            loc, nrm = self.nearest(p, hug=g < 0.5)
            want = flow(_canon(self.ctx, p), nrm)
            tang = (want - nrm * want.dot(nrm))
            tang = tang.normalized() if tang.length > 1e-6 else Vector((0, 0, -1))
            fall = Vector((0, 0, -1))
            if g > 0:                                    # hanging hair spreads out over the collar and shoulders
                o = Vector((p.x - hc.x, p.y - hc.y, 0))
                if o.length > 1e-4:
                    fall = (fall + o.normalized() * 0.35).normalized()
            d = tang.lerp(fall, g)
            if wave:
                side = d.cross(nrm).normalized()
                d = d + side * wave * math.sin(ph + t * 9)
            d.normalize()
            q = p + d * (seg / sub)
            loc, nrm = self.nearest(q, hug=g < 0.5)
            h = (q - loc).dot(nrm)
            want_h = lift(t)
            if g < 0.5 or h < want_h:                    # hug the head at the hair's own height / collide
                q = loc + nrm * (want_h if g < 0.5 else max(h, want_h))
            if kk % sub == 0:
                pts.append(q)
            p = q
        return pts


def _curves(name, strands, surf):
    cv = bpy.data.hair_curves.new(name)
    npts = len(strands[0])
    cv.add_curves([npts] * len(strands))
    pos = cv.position_data
    i = 0
    for s in strands:
        for q in s:
            pos[i].vector = q; i += 1
    obj = bpy.data.objects.new(name, cv)
    bpy.context.collection.objects.link(obj)
    cv.surface = surf
    cv.surface_uv_map = 'UVMap'
    return obj


# ── look ─────────────────────────────────────────────────────────────────────

def material(colour, grey=0.0, name='groom', wet=0.0, root_dark=0.25):
    """Principled Hair (melanin model): the spec colour's darkness as melanin, `grey` of the strands
    white (salt and pepper), roots a touch darker, `wet` adds an oily coat."""
    from .mats import rgb
    r, g_, b, _ = rgb(colour)
    lum = 0.2126 * r + 0.7152 * g_ + 0.0722 * b
    mel = max(0.05, min(1.0, 1.0 - lum ** 0.6))
    red = max(0.0, min(1.0, (r - b) / max(1e-3, r + 1e-3) * 0.6))
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    h = nt.nodes.new('ShaderNodeBsdfHairPrincipled')
    h.parametrization = 'MELANIN'
    h.inputs['Melanin Redness'].default_value = red * min(1.0, mel / 0.4) ** 2
    # pale melanin reads straw-yellow under a fire; a cool tint keeps grey and white hair silver
    cool = max(0.0, 1.0 - mel / 0.5)
    h.inputs['Tint'].default_value = (1.0 - 0.3 * cool, 1.0 - 0.14 * cool, 1.0, 1.0)
    h.inputs['Roughness'].default_value = 0.36 - 0.14 * wet
    h.inputs['Radial Roughness'].default_value = 0.5 - 0.15 * wet
    h.inputs['Coat'].default_value = 0.05 + 0.35 * wet
    h.inputs['Random Color'].default_value = 0.12
    h.inputs['Random Roughness'].default_value = 0.25
    info = nt.nodes.new('ShaderNodeHairInfo')
    # roots darker: melanin rises toward the root
    root = nt.nodes.new('ShaderNodeMapRange')
    nt.links.new(info.outputs['Intercept'], root.inputs['Value'])
    root.inputs['From Max'].default_value = 0.35
    root.inputs['To Min'].default_value = min(1.0, mel + (root_dark + 0.3 * max(0.0, 0.5 - mel)) * (1 - mel))
    root.inputs['To Max'].default_value = mel
    # salt and pepper: a share of the strands (by their random value) loses its melanin
    gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'
    nt.links.new(info.outputs['Random'], gt.inputs[0]); gt.inputs[1].default_value = 1.0 - grey
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'FLOAT'
    nt.links.new(gt.outputs[0], mix.inputs['Factor'])
    nt.links.new(root.outputs['Result'], mix.inputs['A'])
    mix.inputs['B'].default_value = 0.06
    nt.links.new(mix.outputs['Result'], h.inputs['Melanin'])
    if mel < 0.45:
        # white and silver: even a little melanin reads straw-blond, so pale hair is coloured
        # directly (a cool grey with dark roots) instead of by the melanin model
        h.parametrization = 'COLOR'
        grey_c = (0.56, 0.58, 0.6, 1.0)
        dark = (0.06, 0.055, 0.05, 1.0)
        cr = nt.nodes.new('ShaderNodeMix'); cr.data_type = 'RGBA'
        rt = nt.nodes.new('ShaderNodeMapRange')
        nt.links.new(info.outputs['Intercept'], rt.inputs['Value'])
        rt.inputs['From Max'].default_value = 0.24                         # dark roots fading to silver
        rt.inputs['To Min'].default_value = 0.0; rt.inputs['To Max'].default_value = 1.0
        nt.links.new(rt.outputs['Result'], cr.inputs[0])
        cr.inputs[6].default_value = dark   # A (root) .. B (length: a per-strand grey, silver .. iron)
        sv = nt.nodes.new('ShaderNodeMix'); sv.data_type = 'RGBA'
        nt.links.new(info.outputs['Random'], sv.inputs[0])
        sv.inputs[6].default_value = (0.16, 0.165, 0.17, 1.0); sv.inputs[7].default_value = grey_c
        pw = nt.nodes.new('ShaderNodeMath'); pw.operation = 'POWER'           # mostly silver, some iron-grey strands
        nt.links.new(info.outputs['Random'], pw.inputs[0]); pw.inputs[1].default_value = 0.6
        nt.links.new(pw.outputs[0], sv.inputs[0])
        nt.links.new(sv.outputs[2], cr.inputs[7])
        # comb lanes: brightness varies across the head (x) but hardly along the strands, so each
        # combed lock reads as its own silver band with darker gaps, not one smooth pale cap
        tc = nt.nodes.new('ShaderNodeTexCoord')
        mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (140.0, 9.0, 9.0)
        nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
        nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1.0
        nz.inputs['Detail'].default_value = 1.5
        nt.links.new(mp.outputs['Vector'], nz.inputs['Vector'])
        ln = nt.nodes.new('ShaderNodeMapRange'); ln.clamp = True
        ln.inputs['From Min'].default_value = 0.3; ln.inputs['From Max'].default_value = 0.7
        ln.inputs['To Min'].default_value = 0.3; ln.inputs['To Max'].default_value = 1.1
        nt.links.new(nz.outputs['Fac'], ln.inputs['Value'])
        lm = nt.nodes.new('ShaderNodeMix'); lm.data_type = 'RGBA'; lm.blend_type = 'MULTIPLY'
        lm.inputs[0].default_value = 1.0
        nt.links.new(cr.outputs[2], lm.inputs[6])
        nt.links.new(ln.outputs['Result'], lm.inputs[7])
        nt.links.new(lm.outputs[2], h.inputs['Color'])
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(h.outputs[0], out.inputs['Surface'])
    return m


# ── styles ───────────────────────────────────────────────────────────────────
# Each layer: zone, guides, length (m), flow, lift, gravity, children density (strands per m^2 of
# scalp), clump, frizz, radius at the root (m). Flows return a world direction for canonical p.

def _back(p, n):            # combed straight back, falling down the back of the head
    return Vector((0.15 * p.x, 1.0, -0.35))


def _back_spread(p, n):     # combed back but each lock stays on its own side, so long hair hangs as a sheet, not a tail
    return Vector((0.9 * p.x / 0.1, 1.0, -0.45))


def _down_back(p, n):       # clipper direction: down and back, the way short hair lies
    return Vector((0.4 * p.x / max(0.03, abs(p.x)) * min(1.0, abs(p.x) / 0.06), 0.6, -1.0))


def _forward(p, n):         # a crop pushed forward and a little to one side
    return Vector((0.35, -1.0, -0.1)) if p.z > 0.04 else Vector((0.3 * (1 if p.x > 0 else -1), 0.2, -1.0))


def _part(p, n):            # a middle parting: away from the midline, then down
    s = 1 if p.x >= 0 else -1
    if p.z < 0.05:                                   # below the crown: down and back, behind the ears
        return Vector((s * 0.35, 0.9, -1.0))
    return Vector((s * 1.0, 0.45, -0.25))


def _beard_flow(p, n):      # beard hair grows down, out from the chin
    return Vector((0.15 * (1 if p.x > 0 else -1), -0.25, -1.0))


def _const(x):
    return lambda *_a: x


STYLES = {
    'buzz': [dict(zone='scalp', guides=260, length=0.006, flow=_down_back, lift=0.0004, lift_tip=0.0022, gravity=0.0,
                  density=4.0e6, clump=0.0, frizz=0.0007, radius=0.00005, n=4)],
    'shaved_sides': [dict(zone='sides', guides=240, length=0.003, flow=_down_back, lift=0.0003, lift_tip=0.0012, gravity=0.0,
                          density=3.0e6, clump=0.0, frizz=0.0004, radius=0.00004, n=3),
                     dict(zone='top', guides=140, length=0.05, flow=_back, lift=0.004, gravity=0.0,
                          density=1.6e6, clump=0.55, frizz=0.0035, radius=0.00006, wave=0.25, lift_tip=0.011)],
    'crop': [dict(zone='scalp', guides=300, length=0.022, flow=_forward, lift=0.003, gravity=0.0,
                  density=2.4e6, clump=0.45, frizz=0.003, radius=0.00006, wave=0.3, lift_tip=0.007)],
    'slick': [dict(zone='scalp', guides=300, length=0.2, flow=_back_spread, lift=0.003, gravity='nape', volume=0.012,
                   density=0.75e6, clump=0.95, clump_size=0.022, frizz=0.0008, radius=0.00013, wet=0.8, wave=0.1,
                   noise=0.008)],
    'long_greasy': [dict(zone='scalp', guides=320, length=0.34, flow=_part, lift=0.003, gravity='ears',
                         density=2.4e6, recede=0.0, clump=0.82, frizz=0.004, radius=0.000065, wet=0.6, wave=0.12)],
}
BEARDS = {
    'stubble': dict(zone='beard', guides=420, length=0.0022, flow=_beard_flow, lift=0.0003, lift_tip=0.0013, gravity=0.0,
                    density=2.2e6, clump=0.0, frizz=0.0005, radius=0.00004, n=3),
    'full': dict(zone='beard', guides=260, length=0.06, flow=_beard_flow, lift=0.003, gravity='beard',
                 density=1.6e6, clump=0.7, frizz=0.006, radius=0.00006, wave=0.25),
}
ZONES = {'scalp': zone_scalp, 'top': zone_top, 'sides': zone_sides, 'beard': zone_beard}


def _gravity(kind, ctx):
    e = _eye(ctx)
    if kind == 'nape':          # hugs the skull; hangs free once it is below the occipital bone or the ears
        # (past the widest point at the back the comb direction turns back up the skull's underside)
        return lambda t, p: 0.0 if p.z > 0.02 or (p.y < 0.0 and abs(p.x) < 0.06) else min(1.0, (0.02 - p.z) / 0.04)
    if kind == 'ears':          # hangs free once below the temples
        return lambda t, p: 0.0 if p.z > 0.02 else min(1.0, (0.02 - p.z) / 0.03)
    if kind == 'beard':         # beard hair hangs once off the jaw
        return lambda t, p: min(0.9, t * 1.3)
    return _const(float(kind or 0.0))


def _layer(B, L, colour, grey, name, seed, quality, rig, src, collide=()):
    ctx = B.ctx
    zone = ZONES[L['zone']]
    ctx.groom_recede = L.get('recede')
    surf = surface(ctx, B.ref, zone, name + '_surface')
    rr = random.Random(seed)
    roots = _scatter(surf, int(L['guides'] * (0.6 + 0.4 * quality)), seed, 'density')
    walker = _Walker(ctx, B.ref, collide if L['gravity'] in ('nape', 'ears') else ())
    grav = _gravity(L['gravity'], ctx)
    lift0, lift_tip, vol = L['lift'], L.get('lift_tip', L['lift']), L.get('volume', 0.0)
    strands = []
    for q in roots:
        ln = L['length'] * rr.uniform(0.75, 1.15)
        hv = rr.uniform(0.7, 1.3)
        strands.append(walker.walk(q, ln, L['flow'],
                                   lambda t, hv=hv: (lift0 + (lift_tip - lift0) * t
                                                     + vol * math.sin(math.pi * min(1.0, t / 0.55))) * hv,
                                   grav, rr, n=L.get('n', 14), wave=L.get('wave', 0.0)))
    obj = _curves(name, strands, surf)
    _mod(obj, 'Attach Hair Curves to Surface', surface_object=surf, surface_uv_map='UVMap', snap_to_surface=True)
    _mod(obj, 'Interpolate Hair Curves', resting_surface=False, follow_surface_normal=False,
         part_by_mesh_islands=False, interpolation_guides=5, density=L['density'] * quality, density_mask='density', seed=seed)
    if L['clump']:
        # the children carry no guides of their own, so Clump picks clump centres among them
        # (Existing Guide Map off) every clump_size metres: stringy, greasy locks
        _mod(obj, 'Clump Hair Curves', factor=L['clump'], shape=0.6, tip_spread=0.0006, seed=seed,
             existing_guide_map=False, guide_distance=L.get('clump_size', 0.005))
    if L['frizz']:
        _mod(obj, 'Frizz Hair Curves', factor=1.0, distance=L['frizz'], shape=0.7, seed=seed)
    _mod(obj, 'Hair Curves Noise', factor=1.0, distance=L['length'] * L.get('noise', 0.03),   # combed styles: little
         scale=60.0, shape=0.6, seed=seed)
    # collide: nothing that frizz or noise pushed under the skin stays there
    _mod(obj, 'Shrinkwrap Hair Curves', surface=src, offset_distance=L.get('lift', 0.0005) * 0.6, above_surface=0.0, lock_roots=True)
    _mod(obj, 'Set Hair Curve Profile', radius=L['radius'], shape=0.6)
    obj.data.materials.append(material(colour, grey, name + '_mat', wet=L.get('wet', 0.0)))
    if rig is not None:
        _to_head(obj, rig); _to_head(surf, rig)
    return obj


def _to_head(obj, rig):
    """Ride the head bone from the rest pose. The hair, its scalp surface and the collision copy all
    ride it together: the hair nodes read the surfaces relative to the hair object, so they must move
    as one when the hero is posed."""
    bone = rig.data.bones['head']
    obj.parent = rig; obj.parent_type = 'BONE'; obj.parent_bone = 'head'
    obj.matrix_parent_inverse = (rig.matrix_world @ bone.matrix_local @ Matrix.Translation((0, bone.length, 0))).inverted()


def grow(B, style=None, beard=None, colour='#2a2018', rig=None, quality=1.0, seed=7, grey=None, collide=()):
    """Grow strand hair (and beard) on base B (modular.Base). collide: worn meshes (rest pose) that long
    hair must fall over, never through (a cape, a high collar). Returns the Curves objects."""
    b = B.ctx.b
    style = style or b.get('hair') or 'crop'
    beard = beard or b.get('beard', 'stubble')
    grey = b.get('grey', 0.15 + 0.6 * b.get('age', 0.0)) if grey is None else grey
    # a frozen rest-pose copy of the body: B.ref is skinned, and a posed hero would drag the
    # node stack's collision surface away from the rest-pose guides
    src = bpy.data.objects.new('groom_rest', B.ref.data.copy())
    bpy.context.collection.objects.link(src)
    src.matrix_world = B.ref.matrix_world.copy()
    src.hide_render = True; src.hide_viewport = False
    if rig is not None:
        _to_head(src, rig)
    out = []
    for i, L in enumerate(STYLES.get(style, [])):
        if L['gravity'] in ('nape', 'ears') and b.get('hair_len') is not None:
            L = dict(L, length=0.14 + b['hair_len'])
        out.append(_layer(B, L, colour, grey, 'hair_%s_%d' % (style, i), seed + i, quality, rig, src, collide))
    if beard in BEARDS:
        L = dict(BEARDS[beard])
        if beard == 'full' and b.get('beard_len'):
            L['length'] = b['beard_len']
        out.append(_layer(B, L, colour, min(1.0, grey * 1.1), 'beard_' + beard, seed + 11, quality, rig, src))
    return out


def count(obj):
    """Strands after the node stack (children included)."""
    dg = bpy.context.evaluated_depsgraph_get()
    return len(obj.evaluated_get(dg).data.curves)
