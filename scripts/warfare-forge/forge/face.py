"""The living human head: a sculpted skull and face built on its own, finer than the body, then unioned
onto the body's neck (body.build_body). The undead keep their metaball heads in body.py (knob `rot`).

Built in three passes, all in head units (hs = 1 is a real 24 cm adult male head):
  1. forms: metaball masses for cranium, brow, cheekbones, nose, muzzle, lips, jaw, chin and ears,
     with negative elements carving the eye sockets, the almond eye openings, the lip line, nostrils;
  2. a fine voxel remesh (2.4 mm) so those cuts survive;
  3. code-sculpt brushes that push the remeshed skin along its normals: lid folds, nasolabial folds,
     cheek hollows, temple hollows, age lines.
Eyeballs (wet white with a dark iris) are a separate gear piece, `eyes_human`, sitting in the openings.

Body knobs (body.DEFAULT_BODY, all neutral by default, a plain adult male):
  face_gaunt 0..1  hollow cheeks and temples, sharp cheekbones (also driven by `gaunt` x 0.6)
  brow       0..   heavier brow ridge                 (shared with the undead heads)
  jaw        1.0   jaw width                          (shared)
  nose       1.0   nose length and projection
  eyes_deep  0..1  eyes sunk under the brow
  lips       1.0   lip fullness
  chin       1.0   chin size
  age        0..1  sagging, thinner lips, deeper folds, lines
"""
import math
from mathutils import Vector
import bpy

EYE_R = 0.0118          # eyeball radius (head units)
EYE_X = 0.0315          # eye centre: half the distance between the pupils


def eye_centre(b, hs):
    """Eyeball centre offset from the head centre (metres), shared by the sculpt and the eyes gear."""
    if b.get('eye_at'):       # MakeHuman heads measure their own eye sockets (forge/makehuman.py)
        return Vector(b['eye_at'])
    deep = b.get('eyes_deep', 0.0) + 0.5 * b.get('age', 0.0) * 0.4
    return Vector((EYE_X * hs, (-0.0712 + 0.006 * deep) * hs, 0.012 * hs))


def head_centre(J, b):
    hs = b['head'] * b['height'] / 1.8
    if b.get('head_c'):                   # MakeHuman heads: measured from the eyes (body.build_body)
        return Vector(b['head_c']), hs
    return J['head'] + Vector((0, 0, 0.1 * hs)), hs


def sculpt_head(b, J, name='head'):
    """The living head mesh (with a neck stub that sinks into the body's neck)."""
    from .body import Meta
    from .util import bake_mesh, apply_mod
    hc, hs = head_centre(J, b)
    gaunt = min(1.0, b.get('face_gaunt', 0.0) + 0.6 * b.get('gaunt', 0.0))
    age, brow, nose = b.get('age', 0.0), b.get('brow', 0.0), b.get('nose', 1.0)
    jaw, chin, lips = b.get('jaw', 1.0), b.get('chin', 1.0), b.get('lips', 1.0) * (1 - 0.35 * age)
    deep = b.get('eyes_deep', 0.0)
    m = Meta(name, 0.004)
    V = lambda x, y, z: hc + Vector((x * hs, y * hs, z * hs))

    def E(x, y, z, rx, ry, rz, **kw):
        return m.ellipsoid(V(x, y, z), rx * hs, ry * hs, rz * hs, **kw)

    def C(a, b_, r, stiff=2.0):
        return m.capsule(V(*a), V(*b_), r * hs, stiff)

    # cranium, back of the skull, forehead
    E(0, 0.012, 0.016, 0.072, 0.095, 0.103)
    E(0, 0.036, -0.012, 0.06, 0.06, 0.064)
    E(0, -0.052, 0.045, 0.06, 0.04, 0.05, stiff=1.6)
    # neck stub: ends inside the body's neck (body.py), thinner so the union seam hides under the jaw
    C((0, 0.012, -0.06), (0, 0.016, -0.17), 0.047)
    # face block (maxilla), cheek mass, muzzle over the teeth
    E(0, -0.05, -0.03, 0.049 - 0.005 * gaunt, 0.045, 0.055)
    for s in (1, -1):
        E(s * 0.034, -0.05, -0.047, 0.022 * (1 - 0.55 * gaunt), 0.024 * (1 - 0.2 * gaunt), 0.028 * (1 + 0.15 * age), stiff=1.2)  # cheeks
        # zygomatic: cheekbone point under the outer eye, arch running back to the ear
        E(s * 0.05, -0.067, -0.014, 0.019, 0.013, 0.0115, stiff=1.6 + 0.6 * gaunt)
        C((s * 0.055, -0.06, -0.016), (s * 0.072, -0.02, -0.01), 0.006 + 0.003 * gaunt, stiff=1.1 + 0.6 * gaunt)
        # mandible: ramus from under the ear down to the jaw angle, body forward to the chin
        ga = (s * 0.055 * jaw * (1 - 0.1 * gaunt), 0.002, -0.096)
        C((s * 0.058, 0.004, -0.04), ga, 0.012, stiff=1.1)
        C(ga, (s * 0.022, -0.08, -0.115), 0.0115, stiff=1.1)
    E(0, -0.068, -0.062, 0.034, 0.03, 0.03, stiff=1.4)                                    # muzzle
    E(0, -0.083, -0.115, 0.019 * chin, 0.016 * chin, 0.018 * chin, stiff=1.5)              # chin
    E(0, -0.04, -0.088, 0.043 * jaw, 0.042, 0.03, stiff=1.2)                               # under the jaw fill
    for s in (1, -1):   # undercut below the jaw so its edge reads against the neck
        E(s * 0.036, -0.04, -0.122, 0.026, 0.032, 0.011, stiff=1.2, neg=True)
    # brow ridge: two arcs meeting at the glabella, heavier with `brow`
    bb = 1 + 0.6 * brow
    for s in (1, -1):
        E(s * 0.03, -0.087, 0.032, 0.025, 0.011 * bb, 0.0085 * bb, stiff=1.5, rot=_rz(-s * 10))
    E(0, -0.092, 0.027, 0.01, 0.009, 0.009, stiff=1.4)
    # nose: bridge, tip, wings, columella; nostrils carved under the wings
    nl = nose
    tip = (0, -0.114 * (0.93 + 0.07 * nl), -0.032 * nl)
    C((0, -0.091, 0.019), (0, -0.104 - 0.006 * nl, -0.012 * nl), 0.0058, stiff=1.8)        # bridge (nasal bone)
    C((0, -0.104 - 0.006 * nl, -0.012 * nl), tip, 0.0072, stiff=1.8)
    E(*tip, 0.0105, 0.0095, 0.0095, stiff=2.0)                                             # tip
    for s in (1, -1):
        E(s * 0.0125, -0.1 - 0.004 * nl, -0.035 * nl, 0.0085, 0.0085, 0.0075, stiff=1.8)  # alae
        E(s * 0.0072, -0.108 - 0.004 * nl, -0.0425 * nl, 0.0042, 0.0052, 0.0032, stiff=2.0, neg=True)  # nostrils
    # lips: upper with a cupid's bow, fuller lower, a cut along the line between them
    lz = -0.063
    for s in (1, -1):
        E(s * 0.0095, -0.0965, lz + 0.0068, 0.0135, 0.0105 * lips, 0.0082 * lips, stiff=1.5, rot=_ry(s * 8))
        E(s * 0.0205, -0.091, lz + 0.0005, 0.005, 0.005, 0.004, stiff=1.3)                 # mouth corners (modiolus)
    E(0, -0.0955, lz - 0.0075, 0.0175, 0.0125 * lips, 0.0098 * lips, stiff=1.5)            # fuller lower lip
    E(0, -0.1015, lz + 0.0095, 0.0045, 0.0032, 0.0028, stiff=1.6)                           # tubercle of the upper lip
    for s in (1, -1):   # vermilion border: a fine ridge along the upper lip's edge, peaked into the cupid's bow
        C((0, -0.1035, lz + 0.0118), (s * 0.0042, -0.1035, lz + 0.0132), 0.0009, stiff=2.0)
        C((s * 0.0042, -0.1035, lz + 0.0132), (s * 0.016, -0.1, lz + 0.0075), 0.0009, stiff=2.0)
        C((s * 0.016, -0.1, lz + 0.0075), (s * 0.022, -0.093, lz + 0.001), 0.0011, stiff=2.0)
    C((-0.02, -0.1, lz), (0.02, -0.1, lz), 0.0022, stiff=2.0).use_negative = True
    E(0, -0.102, lz + 0.016, 0.0035, 0.004, 0.006, stiff=1.6, neg=True)                    # philtrum
    E(0, -0.095, lz - 0.021, 0.014, 0.006, 0.004, stiff=1.2, neg=True)                     # groove under the lower lip
    # eyes: a broad socket under the brow, an almond opening for the eyeball
    ec = eye_centre(b, hs) / hs
    for s in (1, -1):
        x = s * ec.x
        E(x, -0.088 + 0.004 * deep, ec.z + 0.002, 0.021, 0.014 + 0.004 * deep, 0.0135, stiff=1.1 + 0.4 * deep, neg=True)
        E(x, ec.y - EYE_R * 0.72, ec.z + 0.0088, 0.0135, 0.006, 0.0042, stiff=1.6, rot=_ry(-s * 6))           # upper lid, heavy
        E(x, ec.y - EYE_R * 0.7, ec.z - 0.0098, 0.0115, 0.0048, 0.0028, stiff=1.4)                              # lower lid
    # ears: a tilted shell with the bowl carved out
    for s in (1, -1):
        E(s * 0.08, 0.006, -0.008, 0.009, 0.019, 0.029, stiff=1.8, rot=_rx(-12))
        E(s * 0.087, 0.004, -0.012, 0.0055, 0.0105, 0.016, stiff=1.8, neg=True, rot=_rx(-12))
        E(s * 0.078, -0.006, -0.02, 0.006, 0.006, 0.007, stiff=1.5)                                # tragus
    obj = bake_mesh(m.obj, name)
    obj = apply_mod(obj, 'REMESH', mode='VOXEL', voxel_size=0.0024 * hs)
    obj = apply_mod(obj, 'SMOOTH', factor=0.5, iterations=2)
    _cut(obj, b, hc, hs, lz)
    _brushes(obj, hc, hs, b, gaunt, age)
    obj = apply_mod(obj, 'SMOOTH', factor=0.35, iterations=1)
    _zones(obj, hc, hs, b, lz)
    return obj


SCARS = (((0.05, 0.068), (0.016, -0.05), 0.0065),     # down through the left brow and lid to the cheek
         ((-0.07, -0.01), (-0.026, -0.052), 0.0055),    # across the right cheek
         ((0.013, -0.044), (-0.005, -0.114), 0.005),    # through the lips to the chin
         ((-0.052, 0.078), (-0.012, 0.046), 0.0045))    # a nick over the right brow


def mh_targets(b):
    """The Forge's face knobs as MakeHuman CC0 face targets {target name: weight 0..1}, for living heads
    built on MakeHuman (forge/makehuman.py). Neutral knobs give nothing. Knobs: face_gaunt (and gaunt x0.6),
    eyes_deep, brow, nose (1 neutral), lips (1), chin (1), jaw (1), age, frown, face_long."""
    g = min(1.0, b.get('face_gaunt', 0.0) + 0.6 * b.get('gaunt', 0.0))
    deep, brow, age = b.get('eyes_deep', 0.0), b.get('brow', 0.0), b.get('age', 0.0)
    nose, lips, chin, jaw = b.get('nose', 1.0), b.get('lips', 1.0), b.get('chin', 1.0), b.get('jaw', 1.0)
    frown, long_ = b.get('frown', 0.0), b.get('face_long', 0.0)
    t = {}

    def add(name, w):
        if w > 0:
            t[name] = t.get(name, 0.0) + w
    for s in ('l', 'r'):
        add(s + '-cheek-volume-decr', g)                     # hollow cheeks
        add(s + '-cheek-bones-incr', 0.7 * g)                # sharp cheekbones
        add(s + '-cheek-inner-decr', 0.5 * g)
        add(s + '-eye-push1-in', deep)                       # eyes sunk under the brow
        add(s + '-eye-push2-in', 0.8 * deep)
        add(s + '-eye-bag-incr', 0.5 * age)
        add(s + '-eye-height2-incr', 0.7)                      # open the eyes (the base squints)
        add(s + '-eye-height1-incr', 0.4)
        add(s + '-eye-eyefold-down', 0.15 * deep + 0.15 * age)  # a heavier upper lid
    add('forehead-temple-decr', 0.8 * g)                     # hollow temples
    add('head-fat-decr', 0.6 * g)
    add('head-oval', 0.5 * g + long_)
    add('head-scale-vert-incr', 0.4 * long_)
    add('head-age-incr', age)
    add('eyebrows-trans-forward', 0.5 * brow + 0.4 * deep)   # brow ridge over the eyes
    add('eyebrows-angle-up', 0.6 * frown)                    # outer brows up, inner down: a frown
    add('nose-scale-vert-incr', 3 * (nose - 1)); add('nose-scale-vert-decr', 3 * (1 - nose))
    add('nose-hump-incr', 2 * (nose - 1))
    add('nose-point-width-decr', 0.5 * g); add('nose-width1-decr', 0.4 * g)   # a thinner, sharper nose
    add('mouth-upperlip-volume-incr', 2 * (lips - 1)); add('mouth-upperlip-volume-decr', 2 * (1 - lips))
    add('mouth-lowerlip-volume-incr', 2 * (lips - 1)); add('mouth-lowerlip-volume-decr', 1.5 * (1 - lips))
    add('mouth-cupidsbow-incr', 0.5)                         # a shaped upper lip
    add('mouth-angles-down', 0.25 * age + 0.2 * frown)
    add('mouth-laugh-lines-in', 0.5 * age + 0.3 * g)         # nasolabial folds
    add('chin-prominent-incr', 3 * (chin - 1)); add('chin-prominent-decr', 3 * (1 - chin))
    add('chin-height-incr', 2 * (chin - 1) + 0.5 * long_)
    add('chin-width-decr', 3 * (1 - jaw) + 0.4 * g); add('chin-width-incr', 3 * (jaw - 1))
    add('chin-bones-decr', 3 * (1 - jaw) + 0.3 * g)
    add('neck-scale-horiz-decr', 0.5 * g)
    # grim set of the face from MakeHuman's CC0 expression units: brows lowered, lips pressed thin,
    # mouth corners pulled down, neck cords standing out; the eyes kept open
    ex = 'expression/units/caucasian/'
    for side in ('left', 'right'):
        add(ex + 'eyebrows-%s-down' % side, 0.7 * frown)
        add(ex + 'eye-%s-opened-up' % side, 0.45 * frown)            # a wide, hard stare
    add(ex + 'mouth-compression', 0.7 * frown)
    add(ex + 'mouth-depression', 0.35 * frown)
    add(ex + 'neck-platysma', 0.6 * g * frown)
    return t


def zone_head(obj, J, b):
    """Paint the face colour zones (`face` attribute, see _zones) onto a MakeHuman head: its landmarks
    (eye centres, the nose tip, the chin) are measured and mapped onto the sculpted head's, so one set of
    zone shapes serves both."""
    hc, hs = head_centre(J, b)
    eye = Vector(b['eye_at'])
    vs = [v.co for v in obj.data.vertices]
    near = [c for c in vs if abs(c.x - hc.x) < 0.006 and hc.z + eye.z - 0.09 * hs < c.z < hc.z + eye.z and c.y < hc.y]
    tip = min(near, key=lambda c: c.y) if near else hc + Vector((0, -0.114 * hs, -0.032 * hs))
    low = [c for c in vs if abs(c.x - hc.x) < 0.01 and c.y < hc.y + eye.y and c.z < tip.z]
    chin = min(low, key=lambda c: c.z) if low else hc + Vector((0, -0.083 * hs, -0.13 * hs))
    # canonical sculpt landmarks (head units): eye (EYE_X, -0.0712, 0.012), nose tip (-0.114, -0.032), chin -0.124
    ec = Vector((EYE_X, -0.0712, 0.012))
    sx = (eye.x / hs) / EYE_X
    ez, nz, cz = eye.z / hs, (tip.z - hc.z) / hs, (chin.z - hc.z) / hs
    ty = (tip.y - hc.y) / hs

    def to_canon(co):
        p = (co - hc) / hs
        z = p.z
        if z >= nz:      # eye..nose span
            zc = ec.z + (z - ez) * (ec.z + 0.032) / max(1e-4, ez - nz)
        else:            # nose..chin span
            zc = -0.032 + (z - nz) * (0.124 - 0.032) / max(1e-4, nz - cz)
        return Vector((p.x / sx, p.y - ty - 0.114, zc))
    _zones(obj, hc, hs, b, -0.063, to_canon=to_canon, eye_c=ec)


def _zones(obj, hc, hs, b, lz, to_canon=None, eye_c=None):
    """Paint the face's colour zones into a point attribute `face` (RGBA) that the skin shader reads
    (mats.py, kind skin), the way a texture artist zones a face: R blood under thin skin (nose, cheeks,
    ears, lids, knuckle-pink), G the lips, B the eyebrows, A cool shadow (eye sockets, a shaved jaw's
    stubble). The body around it has none, so it stays 0 there."""
    me = obj.data
    a = me.color_attributes.get('face') or me.color_attributes.new('face', 'FLOAT_COLOR', 'POINT')
    sa = me.attributes.get('scar') or me.attributes.new('scar', 'FLOAT', 'POINT')
    # battle scars (body knob scars: how many of these, in order): (start, end, width) on the face seen
    # from the front, head units, +x = the figure's left
    scars = SCARS[:int(b.get('scars', 0))]
    ec = eye_c if eye_c is not None else eye_centre(b, hs) / hs

    def blob(p, c, r):
        d = (p - Vector(c)).length / r
        return max(0.0, 1 - d * d) ** 1.5

    def seg(p, a_, b_, r):
        a_, b_ = Vector(a_), Vector(b_)
        ab = b_ - a_
        t = max(0.0, min(1.0, (p - a_).dot(ab) / ab.length_squared))
        d = (p - a_.lerp(b_, t)).length / r
        return max(0.0, 1 - d * d) ** 1.5

    age = b.get('age', 0.0)
    for v in me.vertices:
        p = to_canon(v.co) if to_canon else (v.co - hc) / hs
        if p.length > 0.3:
            a.data[v.index].color = (0, 0, 0, 0)
            sa.data[v.index].value = 0.0
            continue
        sc = 0.0
        if p.y < -0.02:
            pf0 = Vector((p.x, 0, p.z))
            for (x0, z0), (x1, z1), w in scars:
                ab = Vector((x1 - x0, 0, z1 - z0)); t = max(0.0, min(1.0, (pf0 - Vector((x0, 0, z0))).dot(ab) / ab.length_squared))
                d = (pf0 - Vector((x0, 0, z0)) - ab * t).length
                ww = w * (0.35 + 0.65 * math.sin(math.pi * t))            # tapered ends
                sc = max(sc, max(0.0, 1 - (d / ww) ** 2))
        sa.data[v.index].value = sc
        front = p.y < -0.03
        red = shade = lip = brow = 0.0
        if front:
            red = max(blob(p, (0, -0.112, -0.03), 0.026),                                  # nose tip and wings
                      0.55 * blob(p, (0.042, -0.08, -0.03), 0.032), 0.55 * blob(p, (-0.042, -0.08, -0.03), 0.032),
                      0.5 * blob(p, (ec.x, -0.083, ec.z + 0.004), 0.017), 0.5 * blob(p, (-ec.x, -0.083, ec.z + 0.004), 0.017),
                      0.35 * blob(p, (0, -0.088, -0.112), 0.02))                            # chin
            # lips: an ellipse on the mouth, sharper at the vermilion border
            q = Vector((p.x / 0.0225, (p.y + 0.096) / 0.03, (p.z - lz) / (0.0125 if p.z > lz else 0.0135)))
            lip = max(0.0, min(1.0, (1 - q.length) * 3.2)) if p.y < -0.08 else 0.0
            # brows: an arc above each eye, thick at the head, thinning to the tail
            pf = Vector((p.x, 0, p.z))        # brows by their outline seen from the front (depth doesn't matter)
            for s in (1, -1):
                brow = max(brow, seg(pf, (s * 0.011, 0, ec.z + 0.021), (s * 0.034, 0, ec.z + 0.027), 0.0068),
                           0.8 * seg(pf, (s * 0.034, 0, ec.z + 0.027), (s * 0.056, 0, ec.z + 0.017), 0.005))
                shade = max(shade, blob(p, (s * ec.x, -0.084, ec.z + 0.002), 0.03),
                            0.9 * seg(pf, (s * (ec.x - 0.012), 0, ec.z + 0.013), (s * (ec.x + 0.014), 0, ec.z + 0.012), 0.006),  # under the brow
                            seg(pf, (s * (ec.x - 0.013), 0, ec.z + 0.006), (s * (ec.x + 0.013), 0, ec.z + 0.006), 0.0045))  # upper lid shadow
                lip = max(lip, 0.55 * seg(pf, (s * (ec.x - 0.011), 0, ec.z - 0.0058), (s * (ec.x + 0.011), 0, ec.z - 0.0052), 0.0016)
                          * (1.0 if p.y < -0.076 else 0.0))   # wet pink line on the lower lid margin
            # stubble shadow on the jaw, upper lip and chin (none on the lips themselves)
            jaw = max(0.0, min(1.0, (-0.045 - p.z) / 0.03)) * max(0.0, min(1.0, (-0.035 - p.y) / 0.02))
            stub = {'none': 0.0, 'stubble': 0.3, 'full': 0.5}.get(b.get('beard', 'stubble'), 0.45)
            shade = max(shade, stub * (1 - 0.6 * age) * jaw * (1 - lip))
        if abs(p.x) > 0.07 and abs(p.y) < 0.035 and -0.05 < p.z < 0.03:                    # ears
            red = max(red, 0.7)
        a.data[v.index].color = (min(1.0, red), min(1.0, lip), min(1.0, brow), min(1.0, shade))


def _cut(obj, b, hc, hs, lz):
    """Boolean the openings metaballs can't carve against the skull's strong field: the almond eye
    openings (the eyeballs fill them) and the slit between the lips."""
    from .shapes import sphere
    ec = eye_centre(b, hs)
    cutters = []
    for s in (1, -1):
        c = hc + Vector((s * ec.x, ec.y - EYE_R * 0.55 * hs, ec.z + 0.0008 * hs))
        cutters.append(sphere(c + Vector((0, 0, -0.0008 * hs)), 0.0136 * hs, scale=(1, 0.75, 0.33), rot=(0, -s * 7, 0), segs=20, rings=10, name='cut'))
    cutters.append(sphere(hc + Vector((0, -0.094 * hs, (lz - 0.0005) * hs)), 0.019 * hs, scale=(1, 0.42, 0.045),
                          segs=20, rings=8, name='cut'))
    for c in cutters:
        mod = obj.modifiers.new('cut', 'BOOLEAN')
        mod.operation = 'DIFFERENCE'; mod.solver = 'MANIFOLD'; mod.object = c
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(c)


def _brushes(obj, hc, hs, b, gaunt, age):
    """Code-sculpt: push the skin along its normal by smooth falloff brushes (dabs and strokes)."""
    me = obj.data
    me.update()
    vs = [(v.co.copy(), v.normal.copy()) for v in me.vertices]
    V = lambda x, y, z: hc + Vector((x * hs, y * hs, z * hs))
    dabs = []   # (centre, radius, depth  (+ out / - in), only-front)

    def stroke(pts, r, d):
        pts = [V(*p) for p in pts]
        for a, c in zip(pts, pts[1:]):
            n = max(2, int((c - a).length / (r * hs * 0.5)))
            for i in range(n):
                dabs.append((a.lerp(c, i / n), r * hs, d * hs / 1.0))
    ec = eye_centre(b, hs) / hs
    lz_ = -0.063
    for s in (1, -1):
        x = s * ec.x
        k_s = 1.0 if s > 0 else 0.78          # the face is not a mirror: one side's folds and hollows run deeper
        # upper lid fold: a crease just under the brow, following the lid
        stroke([(x - s * 0.012, -0.084, ec.z + 0.016), (x, -0.086, ec.z + 0.019), (x + s * 0.013, -0.08, ec.z + 0.014)], 0.004, -0.0028 - 0.001 * age)
        # under-eye: tear trough and a soft bag (age)
        stroke([(s * 0.018, -0.088, ec.z - 0.012), (x + s * 0.004, -0.085, ec.z - 0.016), (x + s * 0.016, -0.078, ec.z - 0.01)], 0.004, -0.0012 - 0.0018 * age)
        # nasolabial fold: from the nose wing down past the mouth corner
        stroke([(s * 0.02, -0.094, -0.038), (s * 0.028, -0.09, -0.055), (s * 0.031, -0.083, -0.075)], 0.0055, (-0.0018 - 0.002 * age - 0.001 * gaunt) * k_s)
        # eyebrows: a low ridge of hair over the brow bone (coloured by the skin shader's brow zone)
        stroke([(s * 0.012, -0.095, ec.z + 0.022), (s * 0.034, -0.092, ec.z + 0.027), (s * 0.056, -0.078, ec.z + 0.018)], 0.005, 0.0007)
        # hollow under the cheekbone, temple hollow
        dabs.append((V(s * 0.054, -0.05, -0.052), 0.022 * hs, -0.009 * gaunt * k_s * hs))
        dabs.append((V(s * 0.068, -0.045, 0.03), 0.022 * hs, -0.011 * gaunt * hs))
        # a hard shadow line under the cheekbone, from the zygoma toward the mouth corner
        stroke([(s * 0.062, -0.058, -0.03), (s * 0.048, -0.072, -0.046), (s * 0.036, -0.082, -0.058)], 0.0045, -0.0022 * gaunt * k_s)
        # philtrum: two ridges from the nose to the cupid's bow with the groove between
        stroke([(s * 0.0042, -0.104, -0.043), (s * 0.0052, -0.103, -0.054)], 0.0022, 0.0008)
        # frown: the inner brow pulled down and in, two short vertical creases between the brows
        dabs.append((V(s * 0.014, -0.094, ec.z + 0.03), 0.011 * hs, 0.0012 * hs))
        stroke([(s * 0.0055, -0.095, ec.z + 0.036), (s * 0.0045, -0.096, ec.z + 0.02)], 0.0018, -0.0011)
        # mouth corners turned down a touch
        dabs.append((V(s * 0.024, -0.088, lz_ - 0.006), 0.006 * hs, -0.0012 * hs))
        # jowl sag and crow's feet with age
        if age:
            dabs.append((V(s * 0.045, -0.06, -0.09), 0.015 * hs, 0.002 * age * hs))
            for k in range(3):
                stroke([(x + s * 0.016, -0.072, ec.z + 0.006 - k * 0.006), (x + s * 0.026, -0.064, ec.z + 0.009 - k * 0.008)], 0.0018, -0.0007 * age)
    if age:   # forehead lines
        for k in range(3):
            z = 0.05 + k * 0.011
            stroke([(-0.035, -0.086 + k * 0.002, z), (0, -0.089 + k * 0.002, z + 0.002), (0.035, -0.086 + k * 0.002, z)], 0.0022, -0.0008 * age)
    for i, (co, n) in enumerate(vs):
        if co.y > hc.y + 0.02 * hs:
            continue
        off = 0.0
        for c, r, d in dabs:
            dd = (co - c).length
            if dd < r:
                t = 1 - dd / r
                w = t * t * (3 - 2 * t)
                off = min(off, d * w) if d < 0 else max(off, d * w)
        if off:
            co = co + n * off
        # lopsided like a lived-in face: the nose bent a hair to one side, one mouth corner and that
        # side of the jaw a touch lower
        p = (co - hc) / hs
        if p.y < -0.06 and -0.06 < p.z < 0.0:
            co = co + Vector((0.0011 * hs * max(0.0, 1 - abs(p.x) / 0.03), 0, 0))
        if p.x > 0 and p.z < -0.04:
            co = co + Vector((0, 0, -0.0012 * hs * min(1.0, p.x / 0.03)))
        me.vertices[i].co = co
    me.update()


def _rx(a):
    from mathutils import Euler
    return Euler((math.radians(a), 0, 0)).to_quaternion()


def _ry(a):
    from mathutils import Euler
    return Euler((0, math.radians(a), 0)).to_quaternion()


def _rz(a):
    from mathutils import Euler
    return Euler((0, 0, math.radians(a))).to_quaternion()


def union_head(body_obj, head_obj):
    """Boolean-union the head onto the body (both closed). Returns the body object."""
    from .util import apply_mod
    mod = body_obj.modifiers.new('head', 'BOOLEAN')
    mod.operation = 'UNION'; mod.solver = 'MANIFOLD'; mod.object = head_obj
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(head_obj)
    return body_obj


# ── eyes ────────────────────────────────────────────────────────────────────

def _dull(m):
    """Eyes take only a soft sheen. Glossy eyeballs mirrored the stage's big soft key and fill lights
    as discs that covered the whole eye opening, so the eyes looked like two lamps."""
    bs = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bs.inputs['Roughness'].default_value = 0.6
    bs.inputs['Specular IOR Level'].default_value = 0.12
    return m


def _eye_mats(ctx):
    from . import mats
    if 'eyeball' not in ctx.M:
        # a real sclera sits well below white, and it is the cornea over the iris that is glassy: a glossy
        # white ball mirrored the stage's big soft lights and read as two glowing lamps
        ctx.M['eyeball'] = _dull(mats.make('eye', 'eyeball', color='#5c554d', wear=0, dirt=0))
    if 'iris' not in ctx.M:
        ctx.M['iris'] = _dull(mats.make('eye', 'iris', color=ctx.b.get('iris', '#3d4a52'), wear=0, dirt=0))
    return ctx.M['eyeball'], ctx.M['iris']


def g_eyes_human(ctx, p):
    """Living eyes: a wet off-white eyeball with a dark iris and pupil, set in the head's eye openings
    (face.py). On an undead head (`rot`) it gives nothing: those use `eyes` (glowing embers)."""
    from .shapes import sphere
    if ctx.b.get('rot', 0):
        return []
    white, iris = _eye_mats(ctx)
    extra = [(bpy.data.objects[n], 'head') for n in ctx.b.get('mh_proxies', []) if n in bpy.data.objects]
    hs = ctx.hs
    out = []
    for s in (1, -1):
        e = eye_centre(ctx.b, hs)
        c = ctx.head_c + Vector((s * e.x, e.y, e.z))
        out.append((sphere(c, EYE_R * hs, white, segs=12, rings=8, name='eyeball'), 'head'))
        # iris: a slightly domed disc on the front of the ball, looking a touch inward and down
        d = Vector((-s * 0.06, -1, -0.05)).normalized()
        ic = c + d * (EYE_R * hs * 0.86)
        # limbal ring (a darker rim round the iris) and the pupil, so pale irises still read as eyes
        if 'limbal' not in ctx.M:
            from . import mats
            ctx.M['limbal'] = _dull(mats.make('eye', 'limbal', color='#26323a', wear=0, dirt=0))
            ctx.M['pupil'] = _dull(mats.make('eye', 'pupil', color='#050505', wear=0, dirt=0))
        out.append((sphere(c + d * (EYE_R * hs * 0.84), EYE_R * hs * 0.64, ctx.M['limbal'], scale=(1, 0.3, 1), rot=_dir_rot(d), segs=12, rings=5, name='iris'), 'head'))
        out.append((sphere(c + d * (EYE_R * hs * 1.08), EYE_R * hs * 0.2, ctx.M['pupil'], scale=(1, 0.3, 1), rot=_dir_rot(d), segs=8, rings=4, name='iris'), 'head'))
        out.append((sphere(ic, EYE_R * hs * 0.52, iris, scale=(1, 0.35, 1), rot=_dir_rot(d), segs=10, rings=5, name='iris'), 'head'))
    return out + extra


def _dir_rot(d):
    """Euler degrees turning -Y onto d (for discs facing forward)."""
    q = Vector((0, -1, 0)).rotation_difference(d)
    return tuple(math.degrees(a) for a in q.to_euler())


PIECES = {'eyes_human': g_eyes_human}
