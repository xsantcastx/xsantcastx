"""Bodies from primitives: a skeleton of joints, then metaball "muscles" around it, melted into one
skin, remeshed and decimated to a game budget. One function serves soldiers, survivors, zombies and
Brutes: the spec's `body` block only moves numbers (height, bulk, hunch, arm length, head size...).

Blender axes: Z up, the figure faces -Y, its left is +X.
"""
import math
from mathutils import Vector
import bpy
from .util import link, bake_mesh, apply_mod, decimate_to, shade_smooth, look_quat

VISIBLE = 0.575   # metaball surface sits at ~0.575 x radius (threshold 0.6, stiffness 2)

DEFAULT_BODY = {
    'height': 1.8,        # metres, crown of the head
    'bulk': 1.0,          # overall muscle/fat multiplier
    'shoulders': 1.0,     # shoulder width multiplier
    'chest': 1.0,         # ribcage size
    'belly': 1.0,
    'hips': 1.0,
    'arm_len': 1.0,
    'arm_bulk': 1.0,
    'leg_bulk': 1.0,
    'hand': 1.0,          # hand size
    'head': 1.0,          # head size
    'neck': 1.0,
    'hunch': 0.0,         # 0 upright .. 1 badly hunched (zombies, Brutes)
    'head_forward': 0.0,  # head pushed forward of the spine (m)
    'gaunt': 0.0,         # 0 healthy .. 1 skin on bones (thins limbs, shows ribs)
    'asym': 0.0,          # random lopsidedness (zombies)
    'jaw': 1.0,
    'seed': 1,
}


def joints(b):
    """Rest joints (A-pose, arms 40 degrees down) in metres for a body spec."""
    h = b['height'] / 1.8
    sh = 0.19 * b['shoulders'] * h
    hunch = b['hunch']
    J = {}
    J['root'] = Vector((0, 0, 0))
    J['hips'] = Vector((0, 0, 0.98 * h))
    J['spine'] = Vector((0, 0.0 + 0.02 * hunch, 1.14 * h - 0.04 * hunch))
    J['chest'] = Vector((0, -0.06 * hunch, 1.33 * h - 0.10 * hunch))
    J['neck'] = Vector((0, -0.14 * hunch - b['head_forward'] * 0.5, 1.53 * h - 0.16 * hunch))
    J['head'] = Vector((0, -0.20 * hunch - b['head_forward'], 1.62 * h - 0.18 * hunch))
    J['head_end'] = J['head'] + Vector((0, -0.02, 0.2 * h * b['head']))
    al = b['arm_len'] * h
    for side, s in (('L', 1), ('R', -1)):
        cl = J['chest'] + Vector((s * 0.03, -0.01, 0.15 * h))
        J['shoulder.' + side] = cl
        sp = cl + Vector((s * (sh - 0.03), 0.02, -0.01))
        J['upper_arm.' + side] = sp
        down = Vector((s * math.sin(math.radians(50)), 0, -math.cos(math.radians(50))))
        el = sp + down * 0.29 * al + Vector((0, 0.03, 0))
        J['forearm.' + side] = el
        wr = el + down * 0.26 * al + Vector((0, -0.02, 0))
        J['hand.' + side] = wr
        J['hand_end.' + side] = wr + down * 0.17 * al * b['hand']
        hp = J['hips'] + Vector((s * 0.095 * b['hips'] * h, 0, -0.04 * h))
        J['thigh.' + side] = hp
        kn = Vector((s * 0.105 * h, -0.02 - 0.05 * hunch, 0.53 * h))
        J['shin.' + side] = kn
        an = Vector((s * 0.11 * h, 0.02, 0.09 * h))
        J['foot.' + side] = an
        J['toe.' + side] = Vector((s * 0.115 * h, -0.13 * h, 0.03 * h))
        J['toe_end.' + side] = Vector((s * 0.115 * h, -0.20 * h, 0.03 * h))
    return J


# (bone name, child joint) — head of each bone is J[name], tail is J[child]
BONES = [
    ('hips', 'spine', None), ('spine', 'chest', 'hips'), ('chest', 'neck', 'spine'),
    ('neck', 'head', 'chest'), ('head', 'head_end', 'neck'),
]
for _s in 'LR':
    BONES += [
        ('shoulder.' + _s, 'upper_arm.' + _s, 'chest'),
        ('upper_arm.' + _s, 'forearm.' + _s, 'shoulder.' + _s),
        ('forearm.' + _s, 'hand.' + _s, 'upper_arm.' + _s),
        ('hand.' + _s, 'hand_end.' + _s, 'forearm.' + _s),
        ('thigh.' + _s, 'shin.' + _s, 'hips'),
        ('shin.' + _s, 'foot.' + _s, 'thigh.' + _s),
        ('foot.' + _s, 'toe.' + _s, 'shin.' + _s),
        ('toe.' + _s, 'toe_end.' + _s, 'foot.' + _s),
    ]


class Meta:
    """A metaball object we add elements to, in visible-surface units."""

    def __init__(self, name, resolution=0.012):
        self.mb = bpy.data.metaballs.new(name)
        self.mb.resolution = resolution
        self.mb.render_resolution = resolution
        self.mb.threshold = 0.6
        self.obj = link(bpy.data.objects.new(name, self.mb))
        self.solids = []

    def ball(self, at, r, stiff=2.0, neg=False):
        e = self.mb.elements.new(type='BALL')
        e.co = at; e.radius = r / VISIBLE; e.stiffness = stiff; e.use_negative = neg
        return e

    def ellipsoid(self, at, rx, ry, rz, rot=None, stiff=2.0, neg=False):
        e = self.mb.elements.new(type='ELLIPSOID')
        R = max(rx, ry, rz)
        e.co = at; e.radius = R / VISIBLE
        e.size_x, e.size_y, e.size_z = rx / R, ry / R, rz / R
        if rot is not None:
            e.rotation = rot
        e.stiffness = stiff; e.use_negative = neg
        return e

    def capsule(self, a, b, r, stiff=2.0):
        a, b = Vector(a), Vector(b)
        e = self.mb.elements.new(type='CAPSULE')
        e.co = (a + b) / 2
        e.radius = r / VISIBLE
        e.size_x = (b - a).length / 2          # absolute half-length (probed: not scaled by radius)
        e.rotation = look_quat(b - a)
        e.stiffness = stiff
        return e

    def solid_capsule(self, a, b, r):
        """A hard capsule (mesh, not metaball): unioned by the voxel remesh without blobbing into
        its neighbours. Used for fingers, claws, teeth."""
        import bmesh
        a, b = Vector(a), Vector(b)
        bm = bmesh.new()
        L = (b - a).length
        bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=r, radius2=r, depth=L)
        for c in (Vector((0, 0, -L / 2)), Vector((0, 0, L / 2))):
            res = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=r)
            bmesh.ops.translate(bm, vec=c, verts=res['verts'])
        q = Vector((0, 0, 1)).rotation_difference(b - a)
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=q.to_matrix(), verts=bm.verts)
        bmesh.ops.translate(bm, vec=(a + b) / 2, verts=bm.verts)
        me = bpy.data.meshes.new('solid'); bm.to_mesh(me); bm.free()
        self.solids.append(link(bpy.data.objects.new('solid', me)))

    def limb(self, a, b, r0, r1, steps=3, stiff=2.0):
        """Tapered limb: a chain of short capsules from radius r0 at a to r1 at b."""
        a, b = Vector(a), Vector(b)
        for i in range(steps):
            t0, t1 = i / steps, (i + 1) / steps
            self.capsule(a.lerp(b, t0), a.lerp(b, t1), r0 + (r1 - r0) * (t0 + t1) / 2, stiff)


def sculpt_human(b, J, meta):
    """Lay muscles and masses over the joints. Values are visible radii in metres."""
    k = b['bulk'] * (b['height'] / 1.8)
    g = 1 - 0.45 * b['gaunt']      # gaunt thins the soft tissue
    ab = b['arm_bulk'] * k * g
    lb = b['leg_bulk'] * k * g
    m = meta
    # torso
    m.ellipsoid(J['hips'] + Vector((0, 0.01, 0.02)), 0.15 * b['hips'] * k, 0.105 * k, 0.11 * k)
    for s in (1, -1):  # glutes
        m.ellipsoid(J['hips'] + Vector((s * 0.07 * k, 0.07 * k, -0.04)), 0.075 * lb, 0.06 * lb, 0.08 * lb)
    m.ellipsoid(J['spine'] + Vector((0, -0.01 * b['belly'], 0)), 0.135 * k * g, 0.1 * k * b['belly'] * g, 0.12 * k)
    m.ellipsoid(J['chest'] + Vector((0, 0, 0.04)), 0.165 * k * b['chest'], 0.115 * k * b['chest'], 0.15 * k)
    for s in (1, -1):
        # pecs and lats
        m.ellipsoid(J['chest'] + Vector((s * 0.075 * k, -0.06 * k, 0.07)), 0.085 * k * g, 0.045 * k * g, 0.065 * k * g)
        m.ellipsoid(J['chest'] + Vector((s * 0.11 * k, 0.03, 0.0)), 0.07 * k * g, 0.07 * k * g, 0.12 * k)
        # trapezius slope neck -> shoulder
        m.capsule(J['neck'] + Vector((s * 0.03, 0.01, -0.02)), J['upper_arm.' + ('L' if s > 0 else 'R')] + Vector((-s * 0.04, 0.01, 0.02)), 0.045 * k)
    if b['gaunt'] > 0.3:  # ribs show through: carve shallow grooves
        for i in range(4):
            z = J['chest'][2] - 0.02 - i * 0.035
            for s in (1, -1):
                m.ellipsoid(Vector((s * 0.09 * k, J['chest'][1] - 0.115 * k, z)), 0.06, 0.012, 0.009, stiff=1.0, neg=True)
    # neck and head
    m.capsule(J['neck'], J['head'] + Vector((0, 0.01, 0.02)), 0.052 * k * b['neck'])
    hs = b['head'] * (b['height'] / 1.8)
    hc = J['head'] + Vector((0, 0, 0.1 * hs))
    m.ellipsoid(hc, 0.083 * hs, 0.1 * hs, 0.11 * hs)                                  # skull
    m.ellipsoid(hc + Vector((0, -0.045 * hs, -0.07 * hs)), 0.06 * hs * b['jaw'], 0.06 * hs, 0.05 * hs)  # jaw
    m.ellipsoid(hc + Vector((0, -0.095 * hs, 0.0)), 0.015 * hs, 0.02 * hs, 0.03 * hs)  # nose
    m.ellipsoid(hc + Vector((0, -0.085 * hs, 0.035 * hs)), 0.07 * hs, 0.025 * hs, 0.018 * hs)  # brow
    for s in (1, -1):
        m.ellipsoid(hc + Vector((s * 0.083 * hs, 0.0, 0.0)), 0.012 * hs, 0.025 * hs, 0.032 * hs)  # ears
        m.ellipsoid(hc + Vector((s * 0.035 * hs, -0.088 * hs, 0.012 * hs)), 0.022 * hs, 0.015 * hs, 0.014 * hs, stiff=1.2, neg=True)  # eye sockets
    # limbs
    for side, s in (('L', 1), ('R', -1)):
        sp, el, wr, he = J['upper_arm.' + side], J['forearm.' + side], J['hand.' + side], J['hand_end.' + side]
        m.ball(sp + Vector((s * 0.01, 0, 0.0)), 0.068 * ab)                      # deltoid
        m.limb(sp, el, 0.052 * ab, 0.04 * ab, 4)
        m.ellipsoid(sp.lerp(el, 0.5) + Vector((0, -0.015, 0)), 0.042 * ab, 0.045 * ab, 0.07 * ab, rot=look_quat(el - sp) @ _xz())  # biceps
        m.limb(el, wr, 0.045 * ab, 0.03 * ab, 4)
        m.ellipsoid(el.lerp(wr, 0.3), 0.048 * ab, 0.045 * ab, 0.06 * ab, rot=look_quat(wr - el) @ _xz())  # forearm meat
        hand(m, wr, he, s, b['hand'] * k, b.get('claws', 0.0), b.get('finger_len', 1.0))
        hp, kn, an, to, te = J['thigh.' + side], J['shin.' + side], J['foot.' + side], J['toe.' + side], J['toe_end.' + side]
        m.limb(hp, kn, 0.085 * lb, 0.055 * lb, 5)
        m.ellipsoid(hp.lerp(kn, 0.4) + Vector((0, -0.02, 0)), 0.075 * lb, 0.07 * lb, 0.14 * lb, rot=look_quat(kn - hp) @ _xz())  # quads
        m.ball(kn, 0.052 * lb)
        m.limb(kn, an, 0.05 * lb, 0.036 * lb, 5)
        m.ellipsoid(kn.lerp(an, 0.3) + Vector((0, 0.03, 0)), 0.05 * lb, 0.05 * lb, 0.1 * lb, rot=look_quat(an - kn) @ _xz())  # calf
        m.ball(an, 0.034 * k)                                                                    # ankle (never starves away)
        m.ellipsoid(an.lerp(te, 0.45) + Vector((0, 0, -0.02)), 0.045 * k, 0.12 * k, 0.04 * k)   # foot


def hand(m, wr, he, s, hs, claws=0.0, flen=1.0):
    """Palm, four fingers (slightly curled, spread front to back) and a thumb pointing forward.
    claws > 0 lengthens and sharpens the fingers (ghouls)."""
    d = (he - wr).normalized()
    fwd = Vector((0, -1, 0))
    side = d.cross(fwd).normalized()               # palm normal-ish (points away from / into the body)
    palm_c = wr + d * 0.045 * hs
    m.ellipsoid(palm_c, 0.017 * hs, 0.04 * hs, 0.05 * hs, rot=look_quat(d) @ _xz())
    curl = side * (0.012 * hs)
    for i, off in enumerate((-0.025, -0.0085, 0.0085, 0.024)):
        base = wr + d * 0.075 * hs + fwd * off * hs
        L = (0.062 if i in (1, 2) else 0.052) * hs * flen * (1 + 0.6 * claws)
        fan = fwd * off * 0.35 * hs                     # fingers spread a little toward the tips
        mid = base + d * L * 0.5 + curl * 0.3 + fan * 0.5
        tip = base + d * L + curl * (0.9 + claws) + fan
        r = 0.0085 * hs * (1 - 0.2 * claws)
        m.solid_capsule(base, mid, r)
        m.solid_capsule(mid, tip, r * (0.88 - 0.4 * claws))
    tb = wr + d * 0.035 * hs + fwd * 0.03 * hs
    m.solid_capsule(tb, tb + d * 0.04 * hs + fwd * 0.025 * hs - curl * 0.4, 0.0105 * hs)


def _xz():
    """Rotate an ellipsoid so its local Z (long axis in our calls) lines up with a capsule's X."""
    from mathutils import Euler
    return Euler((0, math.radians(90), 0)).to_quaternion()


def sculpt_brute(b, J, meta):
    """Brutes: the human layout, then a slab of extra mass on the back, shoulders and forearms."""
    sculpt_human(b, J, meta)
    k = b['bulk'] * b['height'] / 1.8
    m = meta
    m.ellipsoid(J['chest'] + Vector((0, 0.11 * k, 0.06)), 0.15 * k, 0.09 * k, 0.12 * k)    # hump, behind the head
    for side, s in (('L', 1), ('R', -1)):
        sp = J['upper_arm.' + side]
        m.ball(sp + Vector((s * 0.015, 0.01, 0.02)), 0.075 * k)                               # boulder shoulders
        m.ellipsoid(J['chest'] + Vector((s * 0.07 * k, -0.075 * k, 0.05)), 0.075 * k, 0.04 * k, 0.06 * k)  # slab pecs
        el, wr, he = J['forearm.' + side], J['hand.' + side], J['hand_end.' + side]
        m.ellipsoid(el.lerp(wr, 0.45), 0.055 * k, 0.055 * k, 0.1 * k, rot=look_quat(wr - el) @ _xz())  # club forearms
        m.ellipsoid(wr.lerp(he, 0.5), 0.05 * k, 0.06 * k, 0.065 * k)                          # fists


def build_body(b, tris=6000, resolution=0.008, name='body'):
    b = {**DEFAULT_BODY, **b}
    J = joints(b)
    meta = Meta(name, resolution)
    if b.get('plan') == 'brute':
        sculpt_brute(b, J, meta)
    else:
        sculpt_human(b, J, meta)
    if b['asym']:
        import random
        r = random.Random(b['seed'])
        for e in meta.mb.elements:
            e.co = Vector(e.co) + Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))) * 0.012 * b['asym']
            e.radius *= 1 + r.uniform(-0.12, 0.12) * b['asym']
    obj = bake_mesh(meta.obj, name)
    if meta.solids:
        from .util import join
        obj = join([obj] + meta.solids, name)
    obj = apply_mod(obj, 'REMESH', mode='VOXEL', voxel_size=0.0055)
    obj = apply_mod(obj, 'SMOOTH', factor=0.5, iterations=3)
    obj = decimate_to(obj, tris)
    shade_smooth(obj)
    return obj, J, b
