"""Cloth for the Forge: hoods, mantles, robes, capes and tabards (soft pieces with folds and torn
hems). Hard plate and bone live in armour.py; both register into gear.GEAR.
"""
import math
import random
import bmesh
import bpy
from mathutils import Vector
from .util import link, apply_mod
from .armour import shell, sculpt


def g_hood(ctx, p):
    """A deep cowl over the head falling onto the shoulders (cloth shell, slightly peaked)."""
    hc, hs = ctx.head_c, ctx.hs
    m = ctx.mat(p.get('mat', 'cloak'))
    out = []
    o = shell(hc + Vector((0, 0.0, 0.0)), (0.16 * hs, 0.19 * hs, 0.18 * hs), (-62, 242), (-55, 90), m, nu=34, nv=12, thick=0.008, bevel=0.003, name='hood')
    # peak: pull the top back and up a little
    for v in o.data.vertices:
        t = max(0.0, (v.co.z - hc.z) / (0.16 * hs))
        v.co.y += 0.03 * t * t
        v.co.z += 0.015 * t * t
    out.append((sculpt(o, 0.035, 0.012), 'head'))
    # mantle on the shoulders
    nz = ctx.J['neck'].z - 0.02
    out.append((shell(Vector((0, ctx.J['neck'].y + 0.01, nz)), (0.2 * ctx.k, 0.15 * ctx.k, 0.11 * ctx.k), (0, 360), (-35, 40), m, nu=36, nv=6, flare=0.35, thick=0.007, scallop=-8, name='mantle'), 'chest'))
    out[-1] = (sculpt(out[-1][0], 0.04, 0.012), 'chest')
    return out


def g_robe(ctx, p):
    """A long split robe from the belt to the ankles: folds that deepen toward a torn hem, open at
    the front (gap in degrees), riding the hips. The biggest silhouette piece a caster has."""
    J = ctx.J
    m = ctx.mat(p.get('mat', 'cloak'))
    rg = random.Random(p.get('seed', 7))
    cape = p.get('top') == 'shoulders'
    z0 = (J['neck'].z - 0.06 * ctx.k) if cape else (J['hips'].z + 0.05 * ctx.k)
    fy, by, hw, cy = ctx.girth(z0, x_max=0.3 if not cape else 0.45)
    rx0, ry0 = hw + (0.05 if cape else 0.03), (by - fy) / 2 + (0.06 if cape else 0.035)
    L = p.get('length', 0.9) * ctx.k
    hem = p.get('hem', 1.9)                # hem width over waist width
    gap = math.radians(p.get('gap', 50))
    nu, nv = 64, 28
    folds = p.get('folds', 13)
    bm = bmesh.new()
    rows = []
    for i in range(nv + 1):
        v = i / nv
        z = z0 - L * v
        k = 1 + (hem - 1) * v ** 1.3
        row = []
        for j in range(nu + 1):
            a = (-math.pi / 2 if not cape else -math.pi / 2) + gap / 2 + (2 * math.pi - gap) * j / nu
            fold = 1 + (0.03 + 0.1 * v) * math.sin(a * folds + rg.random() * 0.2) + 0.04 * v * math.sin(a * folds * 2.3 + 1.3)
            x = math.cos(a) * rx0 * k * fold
            y = cy + math.sin(a) * ry0 * k * fold
            if v > 0.85:
                z -= 0
            row.append(bm.verts.new((x, y, z)))
        rows.append(row)
    cut = [rg.random() for _ in range(nu)]
    for i in range(nv):
        for j in range(nu):
            if i >= nv - 4 and cut[j] * 4 < (i - (nv - 4)) + 0.6 * math.sin(j * 1.7):
                continue
            bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    me = bpy.data.meshes.new('robe'); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new('robe', me)); me.materials.append(m)
    o = apply_mod(o, 'SOLIDIFY', thickness=0.004, offset=0)
    return [(sculpt(o, 0.05, 0.028, levels=1), 'chest' if cape else 'hips')]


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
