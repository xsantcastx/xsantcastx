"""Bodies from primitives: a skeleton of joints, then metaball "muscles" for the torso and head and
lofted anatomical tubes for the limbs, melted into one skin, remeshed and decimated to a game budget. One function serves soldiers, survivors, zombies and
Brutes: the spec's `body` block only moves numbers (height, bulk, hunch, arm length, head size...).

Blender axes: Z up, the figure faces -Y, its left is +X.
"""
import math
from mathutils import Vector
import bpy
from .util import link, bake_mesh, apply_mod, decimate_to, shade_smooth, look_quat

VISIBLE = 0.575   # metaball surface sits at ~0.575 x radius (threshold 0.6, stiffness 2)
FACE_KEEP = 0.04  # undead: Decimate vertex weight on the face (0.04 ~ 1.7x the face's share of triangles)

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
    'leg_len': 1.0,       # leg length (ankle -> hip); the hips rise, the waist shortens, chest/head stay put
    'waist': 1.0,
    'sex': 0.0,           # 0 male .. 1 female: same skeleton and bone names (every item fits both); moves
                          # proportions (narrower shoulders, wider pelvis, knees in) and soft tissue (breasts,
                          # hips, glutes, softer muscle). Height stays the spec's.         # waist width: < 1 tapers the midriff in between ribcage and pelvis (heroic V)
    'hand': 1.0,          # hand size
    'head': 1.0,          # head size
    'neck': 1.0,
    'hunch': 0.0,         # 0 upright .. 1 badly hunched (zombies, Brutes)
    'head_forward': 0.0,  # head pushed forward of the spine (m)
    'stand': 1.0,         # MakeHuman bodies: 1 = stand tall (chest out, neck up, face level), 0 = MakeHuman's own slouch
    'gaunt': 0.0,         # 0 healthy .. 1 skin on bones (thins limbs, shows ribs)
    'asym': 0.0,          # random lopsidedness (zombies)
    'jaw': 1.0,
    # undead faces (all 0 = the living human head, unchanged)
    'rot': 0.0,           # decay: deep eye sockets, hollow cheeks and temples, sharp cheekbones, torn ear
    'jaw_open': 0.0,      # slack jaw hanging open (0..1)
    'nose_gone': 0.0,     # nose rotted off: a nasal cavity instead
    'lipless': 0.0,       # lips gone: the teeth show in a grin
    'brow': 0.0,          # heavy brow ridge (Brutes)
    'underbite': 0.0,     # lower jaw pushed forward (Brutes)
    'skull_long': 0.0,    # elongated cranium (Ghouls)
    # living faces (forge/face.py; neutral adult male by default)
    'face_gaunt': 0.0,    # hollow cheeks and temples, sharp cheekbones (gaunt also feeds it x0.6)
    'nose': 1.0,          # nose length and projection
    'eyes_deep': 0.0,     # eyes sunk under the brow
    'lips': 1.0,          # lip fullness
    'chin': 1.0,
    'age': 0.0,           # sagging, deeper folds, thinner lips, lines
    'iris': '#3d4a52',    # eye colour
    'hair': None,         # overrides the base hair gear's style: crop | buzz | slick | none
    'seed': 1,
    # where the body comes from: 'makehuman' (MPFB2's CC0 base mesh with targets for every knob; the
    # default for the living when MPFB2 is installed) or 'sculpt' (the metaball/loft sculpt below; still
    # the default for the dead (rot > 0), whose carved faces MakeHuman's targets can't match yet:
    # "source": "makehuman" builds them on the shared topology)
    'source': None,
    'mh_proxy': None,     # game-budget topology (makehuman/proxymeshes, default male1591); '' = full mesh
    'veteran': 1.0,       # makehuman bodies: 1 = the owner's grim, muscled war veteran (older, harder face,
                          # thick neck, broken nose); 0 = a plain young adult
    'mh': None,           # raw MPFB macro overrides for makehuman bodies (forge/makehuman.py)
}


def joints(b):
    """Rest joints (A-pose, arms 40 degrees down) in metres for a body spec."""
    h = b['height'] / 1.8
    f = b['sex']
    sh = 0.19 * b['shoulders'] * h * (1 - 0.1 * f)
    hunch = b['hunch']
    J = {}
    J['root'] = Vector((0, 0, 0))
    # leg_len stretches the legs up from the ankle; the waist (hips -> chest) takes up the difference
    hz = (0.09 + 0.89 * b['leg_len']) * h
    sz = hz + (1.33 * h - hz) * (0.16 / 0.35)
    J['hips'] = Vector((0, 0, hz))
    J['spine'] = Vector((0, 0.0 + 0.02 * hunch, sz - 0.04 * hunch))
    J['chest'] = Vector((0, -0.06 * hunch, 1.33 * h - 0.10 * hunch))
    J['neck'] = Vector((0, -0.14 * hunch - b['head_forward'] * 0.5, 1.53 * h - 0.16 * hunch))
    J['head'] = Vector((0, -0.20 * hunch - b['head_forward'], 1.62 * h - 0.18 * hunch))
    J['head_end'] = J['head'] + Vector((0, -0.02, 0.2 * h * b['head']))
    al = b['arm_len'] * h * (1 - 0.03 * f)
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
        J['hand_end.' + side] = wr + down * 0.185 * al * b['hand']
        hp = J['hips'] + Vector((s * 0.095 * b['hips'] * h * (1 + 0.1 * f), 0, -0.04 * h))
        J['thigh.' + side] = hp
        kn = Vector((s * 0.105 * h * (1 - 0.1 * f), -0.02 - 0.05 * hunch, 0.09 * h + 0.44 * h * b['leg_len']))
        J['shin.' + side] = kn
        an = Vector((s * 0.11 * h * (1 - 0.08 * f), 0.02, 0.09 * h))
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

    def loft(self, path, profile, ref=Vector((0, 1, 0)), ring=20, step=0.012):
        """A hard tube along a polyline of joints with a sculpted cross-section: profile rows are
        (u, side half-width, ref half-depth, shift along ref), u = 0 at path[0], 1 at path[1], ...
        Metaball capsule chains bulge where they meet; a loft keeps the knee, the calf and the wrist
        exactly where the profile puts them. Ends are capped; the voxel remesh unions it with the rest."""
        import bmesh
        path = [Vector(p) for p in path]
        n = len(path) - 1

        def at(u):
            u = max(0.0, min(n, u)); i = min(int(u), n - 1)
            return path[i].lerp(path[i + 1], u - i)

        def prof(u):
            for (u0, *v0), (u1, *v1) in zip(profile, profile[1:]):
                if u0 <= u <= u1:
                    t = (u - u0) / max(u1 - u0, 1e-9)
                    t = t * t * (3 - 2 * t)
                    return [x0 + (x1 - x0) * t for x0, x1 in zip(v0, v1)]
            return list(profile[0][1:] if u < profile[0][0] else profile[-1][1:])

        u0, u1 = profile[0][0], profile[-1][0]
        L = sum((at(u0 + (u1 - u0) * (i + 1) / 64) - at(u0 + (u1 - u0) * i / 64)).length for i in range(64))
        cnt = max(4, int(L / step))
        bm = bmesh.new()
        rings = []
        for i in range(cnt + 1):
            u = u0 + (u1 - u0) * i / cnt
            d = (at(u + 0.06) - at(u - 0.06)).normalized()
            back = (ref - d * ref.dot(d)).normalized()
            side = d.cross(back)
            rs, rf, off, *so = prof(u)
            c = at(u) + back * off + side * (so[0] if so else 0.0)
            rings.append([bm.verts.new(c + side * (rs * math.cos(TAU_ * j / ring)) + back * (rf * math.sin(TAU_ * j / ring)))
                          for j in range(ring)])
        for r0, r1 in zip(rings, rings[1:]):
            for j in range(ring):
                bm.faces.new((r0[j], r0[(j + 1) % ring], r1[(j + 1) % ring], r1[j]))
        for r, rev in ((rings[0], True), (rings[-1], False)):
            cv = bm.verts.new(sum((v.co for v in r), Vector()) / ring)
            for j in range(ring):
                f = (r[j], r[(j + 1) % ring], cv)
                bm.faces.new(f[::-1] if rev else f)
        me = bpy.data.meshes.new('loft'); bm.to_mesh(me); bm.free()
        self.solids.append(link(bpy.data.objects.new('loft', me)))


TAU_ = 2 * math.pi


def sculpt_human(b, J, meta):
    """Lay muscles and masses over the joints. Values are visible radii in metres.
    Torso and head are metaball masses (pecs, abs, lats, blades, clavicles, face planes); arms, legs,
    feet and palms are lofted tubes with anatomical cross-sections (quads, kneecap, calf, shin, elbow,
    forearm, flat wrist); fingers are three-jointed solid capsules in a relaxed curl."""
    k = b['bulk'] * (b['height'] / 1.8)
    g = 1 - 0.45 * b['gaunt']      # gaunt thins the soft tissue
    f = b['sex']
    F = lambda male, female: male + (female - male) * f
    ab = b['arm_bulk'] * k * g * F(1, 0.84)
    lb = b['leg_bulk'] * k * g * F(1, 0.98)
    mus = F(1, 0.45)               # muscle definition (pecs, abs, deltoid heads, erectors)
    m = meta
    ch = J['chest']
    # ── torso: pelvis, waist, ribcage, then the muscle groups that read through cloth and plate
    m.ellipsoid(J['hips'] + Vector((0, 0.01, 0.02)), 0.135 * b['hips'] * k * F(1, 1.17), 0.095 * k * F(1, 1.05), 0.11 * k)
    for s in (1, -1):  # glutes (two rounded masses, high and behind), the hip side over the trochanter
        m.ellipsoid(J['hips'] + Vector((s * F(0.058, 0.066) * k, F(0.07, 0.074) * k, F(-0.045, -0.06))),
                    F(0.062, 0.075) * lb, F(0.05, 0.06) * lb, F(0.072, 0.085) * lb, rot=_euler(0, s * -15, 0))
        m.ellipsoid(J['hips'] + Vector((s * F(0.105, 0.112) * k, 0.012, F(-0.065, -0.08))),
                    F(0.04, 0.052) * lb, F(0.06, 0.068) * lb, F(0.075, 0.09) * lb)
    m.capsule(J['hips'] + Vector((0, 0.115 * k, 0.0)), J['hips'] + Vector((0, 0.1 * k, -0.11)), 0.008 * k,
              stiff=1.0).use_negative = True                                                      # cleft
    w = b['waist'] * F(1, 0.86)
    m.ellipsoid(J['spine'] + Vector((0, -0.01 * b['belly'], 0)), 0.114 * k * g * w, 0.095 * k * b['belly'] * g * (0.5 + 0.5 * w), 0.12 * k)  # waist
    # upper abdomen / lower ribs: bridges the ribcage into the waist so narrow waists never tear apart
    m.ellipsoid(J['spine'].lerp(ch, 0.5), 0.13 * k * g * (0.4 + 0.6 * w), 0.092 * k * g, 0.1 * k, stiff=1.6)
    m.ellipsoid(ch + Vector((0, 0, 0.04)), 0.162 * k * b['chest'] * F(1, 0.94), 0.112 * k * b['chest'] * F(1, 0.94), 0.15 * k * F(1, 0.96))  # ribcage
    for s in (1, -1):
        # pecs: broad, flat plates with a shelf at the bottom edge
        m.ellipsoid(ch + Vector((s * 0.07 * k, -0.078 * k, 0.07)), 0.085 * k * g * F(1, 0.75), 0.045 * k * g * F(1, 0.55),
                    0.062 * k * g, rot=_euler(0, s * 12, 0))
        # side of the chest under the armpit (serratus): fills the pit between pec, lat and arm
        m.ellipsoid(ch + Vector((s * 0.115 * k, -0.025 * k, 0.05 * k)), 0.05 * k, 0.065 * k, 0.08 * k, stiff=1.4)
        if f > 0:   # breasts: low on the chest, turned slightly outward, a soft fold underneath
            bs = f * b.get('bust', 1.0)
            m.ellipsoid(ch + Vector((s * 0.068 * k, -0.088 * k - 0.012 * bs, -0.015 * k)), 0.054 * k * bs ** 0.5,
                        0.05 * k * bs, 0.052 * k * bs ** 0.5, rot=_euler(0, 0, s * 14), stiff=1.6)
        # lats: wedges from the armpit fanning down into the waist (the V), not side balloons
        m.ellipsoid(ch + Vector((s * 0.1 * k * F(1, 0.9), 0.045 * k, -0.05)), 0.052 * k * g * F(1, 0.88), 0.05 * k * g, 0.135 * k,
                    rot=_euler(0, s * 22, 0))
        m.ellipsoid(ch + Vector((s * 0.07 * k, 0.09 * k, 0.07)), 0.055 * k, 0.022 * k, 0.065 * k, stiff=1.6,
                    rot=_euler(0, s * -12, 0))                                                         # shoulder blades
        # erector spinae: two ropes either side of the spine groove, lower back
        m.capsule(J['spine'] + Vector((s * 0.03 * k, 0.07 * k, -0.1)), ch + Vector((s * 0.035 * k, 0.085 * k, -0.02)),
                  0.024 * k * F(1, 0.8), stiff=1.6)
        m.ellipsoid(J['spine'] + Vector((s * 0.094 * k * w, -0.03 * k, 0.0)), 0.04 * k * g * w, 0.06 * k * g, 0.09 * k)  # obliques
        side = 'L' if s > 0 else 'R'
        # trapezius slope neck -> shoulder, and the collarbone ridge in front
        m.capsule(J['neck'] + Vector((s * 0.03, 0.015, -0.01)), J['upper_arm.' + side] + Vector((-s * 0.03, 0.015, 0.025)), 0.044 * k)
        m.capsule(ch + Vector((s * 0.02, -0.095 * k, 0.15 * k)), J['upper_arm.' + side] + Vector((-s * 0.03, -0.035, 0.03)), 0.014 * k)
        # abs: three pairs of shallow blocks
        for i in range(3):
            m.ellipsoid(Vector((s * 0.035 * k, J['spine'][1] - 0.085 * k * g - 0.004 * i, J['spine'][2] + 0.1 * k - i * 0.065 * k)),
                        0.03 * k, 0.014 * k * mus, 0.03 * k, stiff=1.2)
    # grooves: sternum line, under the pecs, the spine
    m.capsule(ch + Vector((0, -0.12 * k, 0.15 * k)), J['spine'] + Vector((0, -0.1 * k, -0.02)), 0.009 * k, stiff=1.0).use_negative = True
    m.capsule(J['spine'] + Vector((0, 0.095 * k, -0.08)), ch + Vector((0, 0.11 * k, 0.12)), 0.007 * k, stiff=1.0).use_negative = True
    if b['gaunt'] > 0.3:  # ribs show through: carve shallow grooves
        for i in range(4):
            z = ch[2] - 0.02 - i * 0.035
            for s in (1, -1):
                m.ellipsoid(Vector((s * 0.09 * k, ch[1] - 0.115 * k, z)), 0.06, 0.012, 0.009, stiff=1.0, neg=True)
    # ── neck and head
    hs = b['head'] * (b['height'] / 1.8)
    hc = J['head'] + Vector((0, 0, 0.1 * hs))
    m.capsule(J['neck'] + Vector((0, 0.01, 0)), J['head'] + Vector((0, 0.015, 0.02)), 0.052 * k * b['neck'])
    for s in (1, -1):  # the two cords from behind the ears to the notch between the collarbones
        m.capsule(hc + Vector((s * 0.05 * hs, 0.01, -0.06 * hs)), ch + Vector((s * 0.015, -0.085 * k, 0.15 * k)),
                  0.012 * k * (1 + 0.3 * b.get('face_gaunt', 0.0)), stiff=2.0 + 0.8 * b.get('face_gaunt', 0.0))
    if not b['rot'] and b.get('face_gaunt', 0.0) > 0.3:   # gaunt necks: hollows beside the cords and over the collarbones
        for s in (1, -1):
            m.ellipsoid(ch + Vector((s * 0.05 * k, -0.06 * k, 0.17 * k)), 0.022 * k, 0.02 * k, 0.03 * k, stiff=1.0, neg=True)
    if not b['rot']:
        return _limbs(b, J, meta, k, ab, lb)   # the living head is sculpted on its own (forge/face.py)
    rot, jo, ng, ll = b['rot'], b['jaw_open'], b['nose_gone'], b['lipless']
    sl, ub = b['skull_long'], b['underbite']
    jd = Vector((0, -0.014 * ub * hs, -0.026 * jo * hs))     # where the lower jaw hangs
    m.ellipsoid(hc + Vector((0, (0.012 + 0.02 * sl) * hs, (0.012 + 0.012 * sl) * hs)), 0.078 * hs * (1 - 0.06 * sl),
                0.096 * hs * (1 + 0.22 * sl), 0.104 * hs * (1 + 0.08 * sl))                        # cranium
    m.ellipsoid(hc + Vector((0, (0.035 + 0.045 * sl) * hs, (-0.015 + 0.02 * sl) * hs)), 0.066 * hs, 0.06 * hs, 0.065 * hs)  # back of the skull
    m.ellipsoid(hc + Vector((0, -0.05 * hs, -0.07 * hs)) + jd, 0.054 * hs * b['jaw'], 0.052 * hs, 0.05 * hs)  # jaw
    m.ellipsoid(hc + Vector((0, -0.08 * hs, -0.105 * hs)) + jd, 0.021 * hs * b['jaw'], 0.016 * hs, 0.017 * hs, stiff=1.3)  # chin
    m.ellipsoid(hc + Vector((0, -0.045 * hs, -0.025 * hs)), 0.054 * hs, 0.046 * hs, 0.058 * hs)            # face block (maxilla)
    if ng < 0.5:
        m.capsule(hc + Vector((0, -0.09 * hs, 0.018 * hs)), hc + Vector((0, -0.112 * hs, -0.032 * hs)), 0.0095 * hs, stiff=1.6)  # nose
        m.ellipsoid(hc + Vector((0, -0.104 * hs, -0.038 * hs)), 0.017 * hs, 0.01 * hs, 0.01 * hs, stiff=1.4)  # nostrils
    m.ellipsoid(hc + Vector((0, -0.088 * hs, 0.034 * hs)), 0.045 * hs, 0.012 * hs, 0.011 * hs, stiff=0.85)  # brow ridge
    if ll < 0.5:
        m.ellipsoid(hc + Vector((0, -0.094 * hs, -0.066 * hs)), 0.02 * hs, 0.01 * hs, 0.008 * hs, stiff=1.0)  # lips
    for s in (1, -1):
        torn = rot > 0 and s < 0
        m.ellipsoid(hc + Vector((s * 0.078 * hs, 0.005, -0.005 - (0.008 * hs if torn else 0))), 0.01 * hs,
                    0.02 * hs * (0.6 if torn else 1), 0.028 * hs * (0.55 if torn else 1))                    # ears
        m.ellipsoid(hc + Vector((s * 0.05 * hs, -0.07 * hs, -0.018 * hs)), 0.018 * hs, 0.014 * hs, 0.012 * hs, stiff=1.0)  # cheekbones
        m.ellipsoid(hc + Vector((s * 0.034 * hs, -0.088 * hs, 0.012 * hs)), 0.02 * hs, 0.014 * hs, 0.012 * hs, stiff=1.2, neg=True)  # eye sockets
    if b['brow']:   # a heavy shelf of brow over the eyes
        m.ellipsoid(hc + Vector((0, -0.09 * hs, 0.036 * hs)), 0.062 * hs, 0.022 * hs * b['brow'], 0.017 * hs, stiff=1.6)
        m.ellipsoid(hc + Vector((0, -0.105 * hs, 0.058 * hs)), 0.04 * hs, 0.02 * hs, 0.012 * hs, stiff=1.0, neg=True)  # sloped forehead above it
    if rot:
        _rot_face(m, hc, hs, b, jd)
    _limbs(b, J, meta, k, ab, lb)


def _limbs(b, J, meta, k, ab, lb):
    m = meta
    f = b['sex']
    F = lambda male, female: male + (female - male) * f
    tf = F(1, 1.09)               # women carry the upper thigh fuller
    # ── limbs
    for side, s in (('L', 1), ('R', -1)):
        sp, el, wr, he = J['upper_arm.' + side], J['forearm.' + side], J['hand.' + side], J['hand_end.' + side]
        # deltoid: a cap over the shoulder, front and back heads
        m.ellipsoid(sp + Vector((s * 0.012, 0.004, -0.035)), 0.058 * ab, 0.064 * ab, 0.085 * ab, rot=_euler(0, s * 40, 0))
        m.ellipsoid(sp + Vector((s * 0.012, -0.03, -0.035)), 0.04 * ab, 0.034 * ab, 0.056 * ab, rot=_euler(0, s * 40, 0))
        m.ellipsoid(sp + Vector((s * 0.01, 0.032, -0.035)), 0.04 * ab, 0.032 * ab, 0.055 * ab, rot=_euler(0, s * 40, 0))
        # arm: shoulder -> elbow -> wrist -> knuckles, one tube (biceps in front, elbow point behind,
        # forearm meat near the elbow, flat wrist, palm)
        kn = wr.lerp(he, 0.55)
        hw = b['hand'] * k * F(1, 0.9)
        meta.loft([sp, el, wr, kn], [
            (0.05, 0.058 * ab, 0.06 * ab, 0.0),
            (0.38, 0.056 * ab, 0.064 * ab, -0.006 * ab),    # biceps in front, triceps behind
            (0.62, 0.05 * ab, 0.058 * ab, -0.008 * ab),
            (0.88, 0.044 * ab, 0.046 * ab, 0.002 * ab),
            (1.0, 0.043 * ab, 0.045 * ab, 0.008 * ab),      # elbow point
            (1.18, 0.052 * ab, 0.05 * ab, 0.0),             # forearm muscle (brachioradialis)
            (1.5, 0.041 * ab, 0.04 * ab, 0.0),
            (1.92, 0.022 * ab, 0.031 * ab, 0.0),           # wrist: flat, wide front to back
            (2.0, 0.02 * hw, 0.03 * hw, 0.0),
            (2.45, 0.019 * hw, 0.046 * hw, 0.0),            # palm
            (2.85, 0.015 * hw, 0.044 * hw, 0.0),            # knuckles
            (3.0, 0.012 * hw, 0.032 * hw, 0.0),
        ])
        hand(m, wr, he, s, hw, b.get('claws', 0.0), b.get('finger_len', 1.0))
        hp, kq, an, te = J['thigh.' + side], J['shin.' + side], J['foot.' + side], J['toe_end.' + side]
        top = hp + Vector((-s * 0.02, 0.0, 0.07))
        # leg: hip -> knee -> ankle (quads in front, kneecap, calf behind, slim ankle)
        meta.loft([top, hp, kq, an], [
            # (u, half-width, half-depth, shift back, shift out): u 1 = hip joint, 2 = knee, 3 = ankle
            (0.0, 0.07 * lb, 0.08 * lb, 0.0, 0.0),
            (0.6, 0.082 * lb * tf, 0.094 * lb * tf, 0.0, -0.006 * s),
            (1.0, 0.088 * lb * tf, 0.097 * lb * tf, -0.004, -0.004 * s),
            (1.3, 0.086 * lb * tf, 0.094 * lb, -0.014 * lb, 0.002 * s),   # quads: full in front and outside
            (1.6, 0.077 * lb, 0.082 * lb, -0.016 * lb, 0.002 * s),
            (1.84, 0.063 * lb, 0.064 * lb, -0.008 * lb, -0.007 * s),  # vastus medialis teardrop, inside, above the knee
            (2.0, 0.051 * lb, 0.056 * lb, -0.006 * lb, -0.002 * s),  # knee: narrower than the thigh, kneecap in front
            (2.12, 0.049 * lb, 0.053 * lb, 0.006, 0.0),
            (2.33, 0.06 * lb, 0.07 * lb, 0.026 * lb, -0.004 * s),   # calf: behind the shin, inner head lower/fuller
            (2.52, 0.051 * lb, 0.06 * lb, 0.02 * lb, -0.003 * s),
            (2.78, 0.035 * lb, 0.04 * lb, 0.008, 0.0),
            (3.0, 0.03 * k, 0.036 * k, 0.006, 0.0),               # ankle, Achilles behind
        ])
        # foot: heel -> instep -> ball -> toes (flat sole, arch)
        heel = Vector((an.x, an.y + 0.062 * k, 0.038 * k))
        tip = Vector((te.x - s * 0.006, te.y + 0.004, 0.026 * k))
        meta.loft([heel, tip], [
            (0.0, 0.022 * k, 0.024 * k, 0.0),
            (0.06, 0.03 * k, 0.034 * k, 0.002 * k),       # round heel, behind the ankle
            (0.2, 0.033 * k, 0.046 * k, 0.014 * k),
            (0.34, 0.035 * k, 0.05 * k, 0.022 * k),       # instep rising into the ankle
            (0.55, 0.042 * k, 0.034 * k, 0.006 * k),
            (0.74, 0.048 * k, 0.024 * k, -0.004 * k),     # ball of the foot
            (0.88, 0.046 * k, 0.02 * k, -0.006 * k),      # toes
            (0.96, 0.038 * k, 0.017 * k, -0.007 * k),
            (1.0, 0.026 * k, 0.012 * k, -0.008 * k),
        ], ref=Vector((0, 0, 1)), ring=16)
        m.ellipsoid(Vector((an.x, an.y + 0.032 * k, 0.065 * k)), 0.026 * k, 0.03 * k, 0.04 * k, stiff=1.4)   # heel into the Achilles
        # ankle bones: the inner one higher, the outer one lower and further back
        m.ellipsoid(an + Vector((-s * 0.02 * k, 0.004, 0.004)), 0.014 * k, 0.016 * k, 0.017 * k, stiff=1.6)
        m.ellipsoid(an + Vector((s * 0.022 * k, 0.01, -0.01)), 0.014 * k, 0.016 * k, 0.017 * k, stiff=1.6)


def hand(m, wr, he, s, hs, claws=0.0, flen=1.0):
    """Four three-jointed fingers fanned from a knuckle arc in a relaxed curl toward the palm (which
    faces the thigh), and an opposed thumb. The palm itself is the end of the arm loft.
    claws > 0 lengthens and sharpens the fingers (ghouls)."""
    d = (he - wr).normalized()
    fwd = Vector((0, -1, 0))
    fwd = (fwd - d * fwd.dot(d)).normalized()
    n = d.cross(fwd).normalized()                  # palm normal: toward the body
    if n.x * s > 0:
        n = -n
    hl = (he - wr).length / 0.17                   # hand length scale vs a 17 cm hand
    curl = (16, 32, 24) if not claws else (10, 22, 30)
    for i, (off, ln, dz) in enumerate(((0.027, 0.95, -0.004), (0.009, 1.0, 0.0), (-0.009, 0.95, -0.003), (-0.026, 0.78, -0.012))):
        base = wr + d * (0.1 + dz) * hl + fwd * off * hs + n * 0.002
        segs = [0.042, 0.027, 0.021]
        r = 0.0092 * hs * (1 - 0.2 * claws)
        a = 0.0
        p = base
        spread = fwd * off * 1.6
        for j, L in enumerate(segs):
            L = L * ln * hl * flen * (1 + 0.6 * claws)
            a += curl[j]
            dirn = (d * math.cos(math.radians(a)) + n * math.sin(math.radians(a)) + spread).normalized()
            q = p + dirn * L
            m.solid_capsule(p, q, r * (1, 0.9, 0.82 - 0.35 * claws)[j])
            p = q
    # thumb: from the heel of the palm, angled forward and across toward the fingers
    tb = wr + d * 0.03 * hl + fwd * 0.022 * hs + n * 0.008
    t1 = tb + (d * 0.6 + fwd * 0.6 + n * 0.3).normalized() * 0.046 * hl
    t2 = t1 + (d * 0.8 + fwd * 0.25 + n * 0.45).normalized() * 0.034 * hl
    t3 = t2 + (d * 0.75 + n * 0.6).normalized() * 0.026 * hl
    m.solid_capsule(tb, t1, 0.0135 * hs)
    m.solid_capsule(t1, t2, 0.0105 * hs)
    m.solid_capsule(t2, t3, 0.0092 * hs)


def _rot_face(m, hc, hs, b, jd):
    """The dead: carve what rot takes away. Every cut is a centimetre or more so it survives the voxel
    remesh and the game budget: sockets sunk deep under the brow, hollows under the cheekbones and at
    the temples, a sharp zygomatic arch, a nasal cavity, a mouth hole between the jaws, a bitten ear."""
    rot = b['rot']
    V = lambda x, y, z: hc + Vector((x * hs, y * hs, z * hs))

    def E(c, rx, ry, rz, **kw):
        return m.ellipsoid(c, rx * hs, ry * hs, rz * hs, **kw)
    for s in (1, -1):
        E(V(s * 0.035, -0.083, 0.007), 0.024 * rot, 0.024, 0.021, stiff=1.7, neg=True)        # deep sockets
        E(V(s * 0.08, -0.045, 0.02), 0.01, 0.022, 0.018, stiff=1.0, neg=True)                   # temple hollows
        E(V(s * 0.064, -0.066, -0.055), 0.013 * rot, 0.016, 0.028, stiff=1.0, neg=True)        # sunken cheeks
        m.capsule(V(s * 0.04, -0.084, -0.022), V(s * 0.074, -0.03, -0.012), 0.012 * hs, stiff=2.0)         # zygomatic arch
        m.capsule(V(s * 0.052, -0.04, -0.105) + jd, V(s * 0.062, -0.0, -0.06), 0.009 * hs, stiff=1.6)     # jaw hinge line
    if b['nose_gone']:
        E(V(0, -0.098, -0.03), 0.013, 0.022, 0.019, stiff=1.6, neg=True)                         # nasal cavity
        E(V(0, -0.093, -0.002), 0.006, 0.012, 0.012, stiff=1.2)                                    # nasal bone stub
    mo = 0.008 + 0.016 * b['jaw_open'] + 0.004 * b['lipless']
    E(V(0, -0.096, -0.058) + jd * 0.5, 0.034 + 0.01 * b['lipless'], 0.03, mo, stiff=1.8, neg=True)  # mouth hole
    E(V(-0.081, 0.004, 0.012), 0.016, 0.014, 0.012, stiff=1.4, neg=True)                         # bitten ear
    E(V(0, -0.035, -0.13) + jd, 0.05, 0.045, 0.014, stiff=1.2, neg=True)                         # under the jaw: frees it from the neck


def _euler(x, y, z):
    from mathutils import Euler
    return Euler((math.radians(x), math.radians(y), math.radians(z))).to_quaternion()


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
    src = b.get('source') or ('sculpt' if b['rot'] else 'makehuman')
    if src == 'makehuman':
        from . import makehuman
        if makehuman.available():
            # game budgets get MakeHuman's CC0 low-poly proxy (one topology for the whole cast); hero
            # renders (large budgets) keep the full base mesh
            px = b['mh_proxy'] if b['mh_proxy'] is not None else ('male1591' if tris <= 9000 else None)
            obj, J, b['eye_at'] = makehuman.build(b, name, proxy=px)
            from . import face
            # the head centre every head piece (hair, eyes, hoods, the face zones) is placed from, put
            # where the sculpt has it relative to the eyes: MakeHuman's head joint sits lower in the skull
            hs = b['head'] * b['height'] / 1.8
            eye = J['head'] + Vector((0, 0, 0.1 * hs)) + Vector(b['eye_at'])
            hc = Vector((0, eye.y + 0.0712 * hs, eye.z - 0.012 * hs))
            b['head_c'] = tuple(hc)
            b['eye_at'] = tuple(eye - hc)
            b.setdefault('hairline', 9.0)      # degrees: MakeHuman foreheads are taller than the sculpt's
            face.zone_head(obj, J, b)          # the skin shader's face colour zones, fitted to this head
            # MakeHuman's UVs, kept under their own name for the CC0 skin texture (mats.py, skin); the
            # bake makes its own atlas in a fresh active 'UVMap'
            if obj.data.uv_layers:
                obj.data.uv_layers[0].name = 'mh_uv'
                obj.data.uv_layers.new(name='UVMap')
                obj.data.uv_layers.active = obj.data.uv_layers['UVMap']
                at = obj.data.attributes.new('mh_skin', 'FLOAT', 'POINT')
                for d in at.data:
                    d.value = 1.0
            obj = decimate_to(obj, tris)
            shade_smooth(obj)
            return obj, J, b
        print('forge: MPFB2 not installed, sculpting the body instead (README: MakeHuman bodies)')
    J = joints(b)
    meta = Meta(name, resolution)
    if b.get('plan') == 'brute':
        sculpt_brute(b, J, meta)
    else:
        sculpt_human(b, J, meta)
    if b['asym']:
        import random
        r = random.Random(b['seed'])
        hc = J['head'] + Vector((0, 0, 0.1 * b['head'] * b['height'] / 1.8))
        for e in meta.mb.elements:
            # the face keeps a little lopsidedness, but not so much that the jitter melts its features
            f = 0.25 if b['rot'] and (Vector(e.co) - hc).length < 0.14 else 1.0
            e.co = Vector(e.co) + Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))) * 0.012 * b['asym'] * f
            e.radius *= 1 + r.uniform(-0.12, 0.12) * b['asym'] * f
    obj = bake_mesh(meta.obj, name)
    if meta.solids:
        from .util import join
        obj = join([obj] + meta.solids, name)
    obj = apply_mod(obj, 'REMESH', mode='VOXEL', voxel_size=0.0055)
    obj = apply_mod(obj, 'SMOOTH', factor=0.5, iterations=3)
    if not b['rot']:
        # the living head gets its own share of the triangles (22%) before it joins the body: a plain
        # collapse over the union took the face down to ~10% and its planes read as a faceted mask
        # (a low budget can leave the decimated head non-manifold, which the union refuses: then it
        # falls back to the old way, union first and one collapse over both)
        import bmesh
        from . import face
        head = face.sculpt_head(b, J, name + '_head')
        low = head.copy(); low.data = head.data.copy(); bpy.context.collection.objects.link(low)
        low = decimate_to(low, int(tris * 0.22))
        bm = bmesh.new(); bm.from_mesh(low.data)
        ok = all(e.is_manifold for e in bm.edges); bm.free()
        if ok:
            bpy.data.objects.remove(head)
            obj = face.union_head(decimate_to(obj, int(tris * 0.8)), low)
        else:
            bpy.data.objects.remove(low)
            obj = face.union_head(obj, head)
    if b['rot']:
        # undead faces carry most of the detail: the collapse spares the face (weighted group, inverted
        # so weight 1 = keep) and takes the triangles from the body instead. Living heads are sculpted
        # finer (face.py) and keep a fair share through the plain collapse; weighting them broke heat skinning.
        hs = b['head'] * b['height'] / 1.8
        hc = J['head'] + Vector((0, 0, 0.1 * hs))
        vg = obj.vertex_groups.new(name='_face')
        for v in obj.data.vertices:
            d = v.co - hc
            if d.length < 0.15 * hs:
                vg.add([v.index], FACE_KEEP if d.y < 0.02 * hs else FACE_KEEP * 0.5, 'REPLACE')
        from .util import tri_count
        n = tri_count(obj)
        if n > tris:
            obj = apply_mod(obj, 'DECIMATE', ratio=tris / n, use_collapse_triangulate=True,
                            vertex_group='_face', invert_vertex_group=True, vertex_group_factor=1.0)
        obj.vertex_groups.remove(obj.vertex_groups['_face'])
    obj = decimate_to(obj, tris)
    shade_smooth(obj)
    return obj, J, b
