"""Strand hair for hero renders: thousands of real hair curves (Blender Curves, rendered by Cycles as
round strands with the Principled Hair BSDF), groomed from guides like a hair system.

The game keeps the card/lock hair from gear.g_hair (cheap meshes, baked); key art and reference
comparisons use this. Only the 'slick' style is groomed so far:

  guides   follow the skull from the hairline over the crown to the nape (gear._hairline/_on_skull),
           then fall under gravity past the ears onto the collar (body knob hair_len, metres);
  children each guide sprouts many strands, rooted anywhere along its first half (so the scalp is
           covered from hairline to crown, densest behind), spread across the lock at the root and
           pulled together toward the tip (clumping: stringy wet locks), with a little frizz;
  shading  melanin from the spec's hair colour, darker at the roots, a few stray light strands.

    from forge import hair_strands
    obj = hair_strands.grow(ctx, colour='#d8d2c8', rig=B.rig)     # ctx = the assembled body's gear.Ctx
"""
import math
import random

import bpy
from mathutils import Vector, Matrix

from . import gear


def _rgb_lum(c):
    from .mats import rgb
    r, g, b, _ = rgb(c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def material(colour, name='hair_strands_hero'):
    """Principled Hair (melanin model): pale grey-white from a pale spec colour, darker at the roots,
    a slightly wet coat for the slicked look."""
    lum = _rgb_lum(colour)
    mel = max(0.02, min(0.95, 0.6 * (1 - lum) ** 2))
    m = bpy.data.materials.new(name)
    nt = m.node_tree if m.node_tree else None
    if nt is None:
        m.use_nodes = True
        nt = m.node_tree
    nt.nodes.clear()
    h = nt.nodes.new('ShaderNodeBsdfHairPrincipled')
    h.parametrization = 'MELANIN'
    h.inputs['Melanin Redness'].default_value = 0.08
    h.inputs['Roughness'].default_value = 0.28
    h.inputs['Radial Roughness'].default_value = 0.4
    h.inputs['Coat'].default_value = 0.25
    h.inputs['Random Color'].default_value = 0.15
    h.inputs['Random Roughness'].default_value = 0.2
    info = nt.nodes.new('ShaderNodeHairInfo')
    ramp = nt.nodes.new('ShaderNodeMapRange')            # melanin: dark grey roots -> pale tips
    nt.links.new(info.outputs['Intercept'], ramp.inputs['Value'])
    ramp.inputs['From Min'].default_value = 0.0
    ramp.inputs['From Max'].default_value = 0.12
    ramp.inputs['To Min'].default_value = min(0.95, mel + 0.18)
    ramp.inputs['To Max'].default_value = mel
    nt.links.new(ramp.outputs['Result'], h.inputs['Melanin'])
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(h.outputs[0], out.inputs['Surface'])
    return m


def _guide(ctx, a, rr, hang, rows=16, recede=0.12):
    """One guide path (points, outward normals) for lock position a in -1..1 (0 = centre parting line)."""
    az0 = a * 92
    el0 = gear._hairline(az0) + ctx.b.get('hairline', 0.0) + rr.uniform(0, 2) + 12 * recede * max(0.0, 1 - abs(abs(az0) - 45) / 30)
    az1 = 180 - a * (34 + 8 * rr.uniform(-1, 1))
    el1 = (-58 if not hang else -32) + 8 * abs(a) + rr.uniform(-4, 4)
    mid_az, mid_el = a * 95, 82 - 62 * abs(a) ** 1.3
    d0, dm, d1 = gear._head_dir(az0, el0), gear._head_dir(mid_az, mid_el), gear._head_dir(az1, el1)
    pts, nrm = [], []
    hs = ctx.hs
    for k in range(rows + 1):
        t = k / rows
        d = d0.slerp(dm, t / 0.45) if t < 0.45 else dm.slerp(d1, (t - 0.45) / 0.55)
        lift = (0.0012 + 0.0035 * math.exp(-((t - 0.2) / 0.14) ** 2) * (1 - 0.6 * abs(a))) * hs   # a little volume at the front
        q, nn = gear._on_skull(ctx, d, lift)
        pts.append(q); nrm.append(nn)
    if hang:
        q0 = pts[-1]
        out_d = Vector((q0.x - ctx.head_c.x, q0.y - ctx.head_c.y, 0))
        r0 = out_d.length
        out_d = out_d.normalized() if r0 > 1e-4 else Vector((0, 1, 0))
        L = hang * rr.uniform(0.8, 1.1)
        nh = max(6, rows)
        flare = 0.135 * hs
        for k in range(1, nh + 1):
            u = k / nh
            r = r0 + (flare - r0) * min(1.0, u * 1.8) ** 0.6
            pts.append(Vector((ctx.head_c.x, ctx.head_c.y, q0.z - L * u)) + out_d * r)
            nrm.append(out_d)
    return pts, nrm


def grow(ctx, colour='#d8d2c8', guides=64, per_guide=80, points=28, rig=None, seed=5, root_r=0.00055, tip_r=0.00014):
    """Grow the slicked strand hair on ctx's head (rest pose). With rig, parent it to the head bone so
    it follows the pose. Returns the Curves object."""
    rr = random.Random(seed)
    hs = ctx.hs
    hang = ctx.b.get('hair_len', 0.0)
    cv = bpy.data.hair_curves.new('hair_strands')
    strands = []
    for gi in range(guides):
        a = -1.04 + 2.08 * (gi + 0.5) / guides + rr.uniform(-0.4, 0.4) / guides
        gp, gn = _guide(ctx, a, rr, hang)
        # resample the guide by arc length
        seg = [0.0]
        for p0, p1 in zip(gp, gp[1:]):
            seg.append(seg[-1] + (p1 - p0).length)
        tot = seg[-1]

        def at(s):
            s = max(0.0, min(tot, s))
            for i in range(len(seg) - 1):
                if seg[i + 1] >= s:
                    f = (s - seg[i]) / max(1e-9, seg[i + 1] - seg[i])
                    return gp[i].lerp(gp[i + 1], f), gn[i].lerp(gn[i + 1], f).normalized()
            return gp[-1], gn[-1]
        lock_w = 1.6 * math.pi * 0.1 * hs / guides * rr.uniform(0.7, 1.3)      # spacing between guides, overlapped
        for c in range(per_guide):
            s0 = tot * (0.015 + 0.5 * rr.random() ** 1.3)                    # root: just behind the hairline .. half way (a soft, uneven hairline)
            stray = rr.random() < 0.03
            off_u, off_v = rr.gauss(0, 0.5), rr.random()
            clump = 0.8 + 0.18 * rr.random()
            fr = rr.uniform(0, 6.28)
            pts = []
            for k in range(points):
                t = k / (points - 1)
                s = s0 + (tot - s0) * t
                q, nn = at(s)
                q1, _ = at(s + 0.002)
                tang = (q1 - q).normalized() if (q1 - q).length > 1e-9 else Vector((0, 0, -1))
                side = tang.cross(nn).normalized()
                along = (s / tot)
                w = lock_w * (1 - clump * min(1.0, along * 1.6) ** 0.7)                       # strands gather into the lock toward the tip
                frizz = (0.0006 + (0.004 if stray else 0.0008) * along) * hs
                p = (q + side * (off_u * w)
                     + nn * (off_v * 0.0045 * hs * (1 - 0.6 * along) + 0.0004 * hs)
                     + side * math.sin(fr + 23 * along) * frizz + nn * math.cos(fr * 1.7 + 17 * along) * frizz * 0.5)
                if stray:
                    p = p + nn * 0.006 * hs * math.sin(math.pi * min(1.0, t * 1.2))
                pts.append(p)
            strands.append(pts)
    cv.add_curves([points] * len(strands))
    pos = cv.position_data
    rad = cv.attributes.get('radius') or cv.attributes.new('radius', 'FLOAT', 'POINT')
    i = 0
    for pts in strands:
        for k, p in enumerate(pts):
            t = k / (points - 1)
            pos[i].vector = p
            rad.data[i].value = root_r + (tip_r - root_r) * t
            i += 1
    obj = bpy.data.objects.new('hair_strands', cv)
    bpy.context.collection.objects.link(obj)
    cv.materials.append(material(colour))
    if rig is not None:
        bone = rig.data.bones['head']
        obj.parent = rig; obj.parent_type = 'BONE'; obj.parent_bone = 'head'
        obj.matrix_parent_inverse = (rig.matrix_world @ bone.matrix_local @ Matrix.Translation((0, bone.length, 0))).inverted()
    return obj
