"""Tiered soldier armour: the light / medium / heavy pieces the inventory's armour numbers stand for.

How loot shooters make a tier read at a glance (Tarkov's armour classes, The Division's gear sets,
Hunt: Showdown's kits), carried into one rule for our pieces:
  1. Coverage grows with the tier: tier 1 covers the vitals only, tier 2 adds plates and pads,
     tier 3 closes the gaps (visor, nape, collar, groin, shoulders, shins). Silhouette first: at
     isometric zoom the heavy soldier is visibly bulkier.
  2. Material climbs: cloth and polymer, then painted plates, then thick chipped steel and ceramic.
  3. The icon carries 1, 2 or 3 tier ticks (forge/icons.py reads the spec's "tier").
The medium pieces are the existing helmet_combat, plate_carrier; the light torso and legs are the
existing jacket_field and trousers_cargo. Every builder here returns [(object, bone)] like gear.py.
"""
import math

import bmesh
from mathutils import Matrix, Vector

from .shapes import box, cyl, sphere, torus, solidify
from .armour import band
from . import gear as G


def _limb_plate(ctx, a, b, t0, t1, mat, side, arc=(-80, 80), gap=0.012, thick=0.006, ridge=0.0,
                flare=0.06, rim=0.003, nv=4, name='limb_plate'):
    """A curved plate round a limb between t0 and t1 (fractions from joint a to joint b), centred on
    `side` (a direction square to the limb: (0, -1, 0) front, (+-1, 0, 0) outside), `arc` degrees
    either way of it. Radii are ray cast to the real body surface (ctx.reach), front and side, so
    muscular MakeHuman limbs don't leave the plate floating."""
    side = Vector(side)
    r0, c0, d = ctx.limb(a, b, t0)
    r1, c1, _ = ctx.limb(a, b, t1)
    c = c0.lerp(c1, 0.5)
    h = (c1 - c0).length
    f = (side - d * side.dot(d)).normalized()
    s = d.cross(f)
    tm = (t0 + t1) / 2                      # measured mid-segment: near the joints the ray runs into the pelvis or shoulder
    rf = ctx.reach(a, b, tm, f)[0] + gap
    rs = (ctx.reach(a, b, tm, s)[0] + ctx.reach(a, b, tm, -s)[0]) / 2 + gap
    objs, _ = band(c, d, rf, h, mat, arc=arc, front=f, flare=flare, ridge=ridge, thick=thick, rim=rim, nv=nv,
                   ovals=(1.0, min(1.2, max(0.8, rs / rf))), name=name)
    return objs


# ── head ─────────────────────────────────────────────────────────────────────


def g_helmet_bump(ctx, p):
    """Tier 1 head: a polymer bump helmet. A shallow shell cut high above the ears, vent slots on the
    crown, side rails and a shroud plate at the front; no ballistic rim."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'helmet'))
    dark = ctx.mat(p.get('trim', 'trim'), 'helmet')
    shell_o = sphere(hc + Vector((0, 0.006, 0.034 * hs)), 0.122 * hs, m, scale=(1.0, 1.1, 0.95), cut=-0.12, segs=20, rings=10, name='bump')
    out = [(solidify(shell_o, 0.008), 'head')]
    for i in range(4):                               # vent slots front to back along the crown
        y = (-0.05 + i * 0.035) * hs
        for s in (1, -1):
            out.append((box(hc + Vector((s * 0.035 * hs, y, 0.135 * hs - abs(y) * 0.25)), (0.012, 0.024, 0.006), dark,
                            bevel=0.002, segs=1, rot=(-y * 120 / hs, 0, 0), name='vent'), 'head'))
    for s in (1, -1):                               # accessory rails
        out.append((box(hc + Vector((s * 0.12 * hs, 0.005, 0.04 * hs)), (0.012, 0.08, 0.018), dark, bevel=0.003, rot=(0, s * 14, 0), name='rail'), 'head'))
    out.append((box(hc + Vector((0, -0.128 * hs, 0.085 * hs)), (0.045, 0.012, 0.03), dark, bevel=0.003, rot=(-28, 0, 0), name='shroud'), 'head'))
    G._brow_fit(ctx, out)
    return out


def _visor(ctx, m, hc, hs, up):
    """A curved face visor: the front sector of a sphere in front of the face, hinged at the temples.
    up: 0 = down over the face, 1 = flipped up onto the brow."""
    v = sphere(hc + Vector((0, 0.0, -0.005 * hs)), 0.152 * hs, m, scale=(1.0, 1.06, 1.12), segs=24, rings=14, name='visor')
    bm = bmesh.new(); bm.from_mesh(v.data)
    c = hc
    dead = [q for q in bm.verts if q.co.y > c.y - 0.075 * hs or q.co.z > c.z + 0.07 * hs or q.co.z < c.z - 0.13 * hs]
    bmesh.ops.delete(bm, geom=dead, context='VERTS'); bm.to_mesh(v.data); bm.free()
    v = solidify(v, 0.005)
    if up:
        piv = hc + Vector((0, 0, 0.04 * hs))
        M = Matrix.Translation(piv) @ Matrix.Rotation(math.radians(-62 * up), 4, 'X') @ Matrix.Translation(-piv)
        v.data.transform(M)
    return v


def g_helmet_heavy(ctx, p):
    """Tier 3 head: a thick steel helmet cut low over the ears and the nape, with a nape guard, ear
    plates, a hinged face visor (p.visor: 'up' (default) or 'down') and an NVG shroud."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'helmet'))
    metal = ctx.mat('metal', 'helmet')
    out = []
    shell_o = sphere(hc + Vector((0, 0.01, 0.024 * hs)), 0.136 * hs, m, scale=(1.05, 1.12, 0.98), cut=-0.36, segs=22, rings=14, name='helmet_heavy')
    out.append((solidify(shell_o, 0.016), 'head'))
    out.append((torus(hc + Vector((0, 0.01, -0.025 * hs)), 0.137 * hs, 0.011, m, scale=(1.05, 1.12, 1.0), segs=24, name='heavy_rim'), 'head'))
    # nape guard: a flared band hanging from the back of the rim
    objs, _ = band(hc + Vector((0, 0.012, -0.075 * hs)), Vector((0, 0, -1)), 0.138 * hs, 0.07 * hs, m, arc=(115, 245),
                   front=(0, -1, 0), flare=0.28, thick=0.008, rim=0.004, ovals=(1.12, 1.05), name='nape')
    out += [(o, 'head') for o in objs]
    for s in (1, -1):                               # ear plates and visor hinge bolts
        out.append((cyl(hc + Vector((s * 0.142 * hs, 0.012 * hs, -0.045 * hs)), 0.045 * hs, 0.014, m, rot=(0, 90, 0), segs=16, bevel=0.004, name='ear_plate'), 'head'))
        out.append((cyl(hc + Vector((s * 0.152 * hs, -0.02 * hs, 0.03 * hs)), 0.014, 0.012, metal, rot=(0, 90, 0), segs=10, bevel=0.002, name='hinge'), 'head'))
    vis = p.get('visor', 'up')
    if vis:
        out.append((_visor(ctx, ctx.mat(p.get('visor_mat', 'visor'), 'helmet'), hc, hs, 1.0 if vis == 'up' else 0.0), 'head'))
    out.append((box(hc + Vector((0, -0.142 * hs, 0.095 * hs)), (0.055, 0.016, 0.04), metal, bevel=0.004, rot=(-30, 0, 0), name='shroud'), 'head'))
    G._brow_fit(ctx, out)
    return out


# ── vest ─────────────────────────────────────────────────────────────────────


def g_soft_vest(ctx, p):
    """Tier 1 vest trim (the vest itself is a garment on the torso): wide shoulder straps, side
    closure straps with buckles, a velcro ID panel on the chest. The soft panels have no plates."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'vest'))
    st = ctx.mat(p.get('strap', 'strap'), 'vest')
    zc = J['chest'].z
    fy, by, hw, cy = ctx.girth(zc, x_max=0.2 * ctx.k * ctx.b['shoulders'] + 0.05)
    fy2, by2, hw2, cy2 = ctx.girth(J['spine'].z, x_max=0.25)
    out = []
    for s in (1, -1):
        out.append((box(Vector((s * 0.085 * ctx.k, cy, J['neck'].z - 0.01)), (0.07, (by - fy) + 0.04, 0.02), m, bevel=0.007, name='shoulder_strap'), 'chest'))
        for k in range(2):
            z = J['spine'].z + 0.02 + k * 0.07
            out.append((box(Vector((s * (hw2 + 0.022), cy2, z)), (0.016, (by2 - fy2) * 0.5, 0.03), st, bevel=0.004, name='side_strap'), 'spine'))
            out.append((box(Vector((s * (hw2 + 0.03), cy2 - (by2 - fy2) * 0.2, z)), (0.01, 0.03, 0.036), ctx.mat('metal', 'vest'), bevel=0.003, segs=1, name='buckle'), 'spine'))
    out.append((box(Vector((0, fy - 0.03, zc + 0.05)), (0.13, 0.008, 0.06), ctx.mat(p.get('panel', 'pouch'), 'vest'), bevel=0.003, name='id_panel'), 'chest'))
    if p.get('patch'):
        out.append((box(Vector((0, fy - 0.035, zc + 0.05)), (0.07, 0.006, 0.035), ctx.mat(p['patch']), bevel=0.002, segs=1, name='patch'), 'chest'))
    return out


def g_heavy_guards(ctx, p):
    """Tier 3 vest add-ons over a plate carrier: a high armoured collar, a groin flap hanging from the
    front, side plates, and layered shoulder guards on the upper arms."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'plate'))
    pad = ctx.mat(p.get('pad', 'vest'))
    out = []
    # collar: a thick padded ring round the base of the neck, higher at the back
    r, _, _ = ctx.limb('neck', 'head', 0.15)
    out.append((torus(J['neck'] + Vector((0, 0.008, -0.004)), r + 0.04, 0.026, pad, scale=(1.18, 1.12, 1.9), rot=(-12, 0, 0), segs=20, ring=8, name='collar'), 'chest'))
    # groin flap: from under the front plate down over the crotch, slightly cupped
    zh = J['hips'].z
    fyh, byh, hwh, cyh = ctx.girth(zh, x_max=0.2)
    out.append((box(Vector((0, fyh - 0.03, zh - 0.03)), (0.17 * ctx.k, 0.022, 0.17 * ctx.k), pad, bevel=0.01, rot=(4, 0, 0), taper=(0.7, 1), name='groin'), 'hips'))
    out.append((box(Vector((0, fyh - 0.044, zh + 0.03)), (0.15 * ctx.k, 0.012, 0.035), m, bevel=0.004, rot=(4, 0, 0), name='groin_plate'), 'hips'))
    # side plates on the cummerbund
    fy2, by2, hw2, cy2 = ctx.girth(J['spine'].z, x_max=0.25)
    # side plates: big, standing off the cummerbund and turned a little to the front, so the iso
    # camera sees them past the front plate (the heavy silhouette widens at the ribs)
    sw = p.get('side', 1.0)
    for s in (1, -1):
        out.append((box(Vector((s * (hw2 + 0.045), cy2 - 0.012, J['spine'].z + 0.06)), (0.03, (by2 - fy2) * 0.75 * sw, 0.2 * sw), m,
                        bevel=0.01, rot=(0, 0, s * 18), name='side_plate'), 'spine'))
    # shoulder guards: `lames` overlapping steel lames from the top of the shoulder down the upper arm,
    # each wider than the one below, with a padded liner showing at the hem
    n = p.get('lames', 3)
    for side, sg in (('L', 1), ('R', -1)):
        ua, fa = 'upper_arm.' + side, 'forearm.' + side
        for k in range(n):
            t0 = -0.06 + k * 0.2
            out += [(o, ua) for o in _limb_plate(ctx, ua, fa, t0, t0 + 0.3, m, (sg, -0.1, 0.35 - 0.1 * k), arc=(-100, 100),
                                                 gap=0.034 - 0.006 * k, thick=0.008, flare=0.22, ridge=0.006, rim=0.0045, name='shoulder_guard')]
        out += [(o, ua) for o in _limb_plate(ctx, ua, fa, 0.0, 0.56, pad, (sg, -0.1, 0.2), arc=(-80, 80), gap=0.012,
                                             thick=0.01, flare=0.1, rim=0.0, name='shoulder_liner')]
    return out


# ── torso and arms ───────────────────────────────────────────────────────────


def g_arm_guards(ctx, p):
    """Ballistic arm guards: a bicep guard on the outside of each upper arm and a forearm guard down
    the outside of each forearm (polymer shells, strapped). p: upper (True), fore (True), mat, strap."""
    m = ctx.mat(p.get('mat', 'guard'))
    st = ctx.mat(p.get('strap', 'strap'), 'guard')
    out = []
    for side, sg in (('L', 1), ('R', -1)):
        ua, fa, hd = 'upper_arm.' + side, 'forearm.' + side, 'hand.' + side
        if p.get('upper', True):
            out += [(o, ua) for o in _limb_plate(ctx, ua, fa, p.get('upper_t0', 0.3), 0.78, m, (sg, -0.2, 0), arc=(-80, 80),
                                                 gap=p.get('gap', 0.016), thick=0.006, ridge=0.004, name='bicep_guard')]
            for t in (0.4, 0.68):
                out.append((G._ring_on(ctx, ua, fa, t, st, pad=0.012, thick=0.008, name='guard_strap'), ua))
        if p.get('fore', True):
            out += [(o, fa) for o in _limb_plate(ctx, fa, hd, 0.15, 0.8, m, (sg, 0.3, 0), arc=(-75, 75),
                                                 gap=p.get('gap', 0.016), thick=0.006, ridge=0.004, name='forearm_guard')]
    return out


def g_soft_pads(ctx, p):
    """Padded smock inserts: quilted shoulder pads over the deltoids and a padded chest panel."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'pad'))
    out = []
    for side, sg in (('L', 1), ('R', -1)):
        ua, fa = 'upper_arm.' + side, 'forearm.' + side
        out += [(o, ua) for o in _limb_plate(ctx, ua, fa, 0.0, 0.32, m, (sg, 0, 0.4), arc=(-90, 90), gap=0.02,
                                             thick=0.012, flare=0.12, rim=0.0, name='shoulder_pad')]
    zc = J['chest'].z
    fy, by, hw, cy = ctx.girth(zc, x_max=0.16)
    for s in (1, -1):                               # two quilted chest panels either side of the zip
        out.append((box(Vector((s * 0.06 * ctx.k, fy - 0.012, zc - 0.01)), (0.085 * ctx.k, 0.018, 0.13 * ctx.k), m, bevel=0.008, segs=3, rot=(-6, 0, 0), name='chest_pad'), 'chest'))
    return out


# ── legs ─────────────────────────────────────────────────────────────────────


def g_thigh_armour(ctx, p):
    """Leg armour on the thighs (soft panels, tier 2) or rigid plates (tier 3), plus optional shin
    guards and knee cops. p: rigid (False), shins (False), knees (True), mat, knee_mat."""
    m = ctx.mat(p.get('mat', 'plate'))
    rigid = p.get('rigid', False)
    out = []
    for side, sg in (('L', 1), ('R', -1)):
        th, sh, ft = 'thigh.' + side, 'shin.' + side, 'foot.' + side
        out += [(o, th) for o in _limb_plate(ctx, th, sh, 0.24, 0.8, m, (sg * 0.35, -1, 0), arc=(-58, 52) if sg > 0 else (-52, 58),
                                             gap=0.012 if rigid else 0.01, thick=0.007 if rigid else 0.011,
                                             ridge=0.006 if rigid else 0.0, flare=0.05, rim=0.0035 if rigid else 0.0, name='thigh_armour')]
        if p.get('shins'):
            out += [(o, sh) for o in _limb_plate(ctx, sh, ft, 0.12, 0.7, m, (0, -1, 0), arc=(-62, 62), gap=0.014,
                                                 thick=0.007, ridge=0.006, flare=0.08, rim=0.0035, name='shin_guard')]
        if p.get('knees', True):
            r, c = ctx.reach(th, sh, 0.98, (0, -1, 0))
            km = ctx.mat(p.get('knee_mat', 'pad'), 'plate')
            if rigid:                                  # steel knee cop, rimmed, to match the shoulder steel
                from .armour import cop
                out += [(o, sh) for o in cop(c + Vector((0, -r - 0.006, 0.004)), (0, -1, 0.15), 0.058 * ctx.k, km, depth=0.8,
                                             fan=0.6, fan_dir=(sg, -0.2, 0), ridge=0.006, name='knee_cop')]
            else:
                out.append((sphere(c + Vector((0, -r - 0.004, 0.0)), 0.05, km, scale=(1, 0.55, 1.2), name='knee_cop'), sh))
    return out


PIECES = {k[2:]: v for k, v in dict(globals()).items() if k.startswith('g_') and callable(v)}
