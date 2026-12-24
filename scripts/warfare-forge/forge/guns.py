"""Guns from a short JSON spec: parametric hard-surface parts (receiver, handguard + rail, barrel,
muzzle device, stock, grip, trigger group, magazine, sights, extras) joined into ONE mesh, baked to
one 512 px texture set, exported as GLB with socket empties for attachments and hands.

Axes (same for every gun and attachment): metres, Blender Z up, origin = the pistol-grip point where
the right hand holds, barrel to -Y, sights to +Z. The gun's right side (ejection port, bolt handle) is
-X, its left side +X.

Run:  python -m forge.guns specs/guns/ridgeback.json [more specs...] [--out DIR] [--attachments]
  (from scripts/warfare-forge, with the bpy python). Writes <out>/<id>.glb and attachments/<name>.glb.

Spec layout: see specs/guns/*.json. Every block is optional except id + receiver; numbers are metres,
angles degrees. Styles:
  receiver.style   ar | boxy | shotgun | bolt | lmg | pistol
  handguard.style  rail | slim | pump | lmg | forend | none
  muzzle.style     flash | brake | comp | bead | thread | none
  stock.style      collapsible | fixed | sporter | skeleton | wire | none
  grip.style       pistol (default) | wrist (no pistol grip: a sporter stock's wrist is the grip)
  magazine.style   curved | box | tube | ammo_box | pistol | none
  extras           bipod, side_saddle, carry_handle, bolt_handle, hand_stop, cocking_tube
"""
import json
import math
import os
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector

from . import mats as M
from .shapes import box as _box, cyl as _cyl, sphere, _obj
from .util import reset, apply_mod, join, tri_count, shade_smooth

SOCKETS = ('socket_optic', 'socket_muzzle', 'socket_under', 'socket_side', 'socket_mag', 'socket_offhand')
# socket_side is turned so its local -Z points out of the gun's right side (-X): side attachments (torch, laser)
# are built hanging down -Z like under-rail ones and the socket turns them onto the side rail. Pistols mount them
# under the dust cover, so their socket_side is not turned.
SIDE_ROT = (0.0, math.radians(90), 0.0)
HERE = os.path.dirname(os.path.abspath(__file__))
SPEC_DIR = os.path.join(os.path.dirname(HERE), 'specs', 'guns')
DEFAULT_OUT = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'src', 'assets', 'warfare', 'models', 'guns'))
BUDGET = {'pistol': 1200, 'attachment': 600}


# ----------------------------------------------------------------------------------------- geometry
def box(at, size, mat=None, segs=1, **kw):
    """shapes.box with one bevel segment by default (crisp chamfer, a third of the triangles)."""
    return _box(at, size, mat, segs=segs, **kw)


def cyl(at, r, depth, mat=None, rot=(0, 0, 0), segs=None, r2=None, bevel=None, name='cyl'):
    """Budget cylinder: sides scale with radius, cap-only chamfer on the larger ones (never the sides)."""
    if segs is None:
        segs = 6 if r < 0.005 else 8 if r < 0.0095 else 10 if r < 0.016 else 12
    if bevel is None:
        bevel = 0.0015 if r >= 0.009 else 0
    o = _cyl(at, r, depth, mat, rot=rot, segs=segs, r2=r2, bevel=0, name=name)
    if bevel:
        o = apply_mod(o, 'BEVEL', width=bevel, segments=1, limit_method='ANGLE', angle_limit=math.radians(60))
    return o


def extrude(profile, a0, a1, mat, axis='x', bevel=0.003, segs=1, name='prism', rot=0.0, at=(0.0, 0.0)):
    """Extrude a 2D outline. axis 'x': profile is (y, z) side view, extruded across x in [a0, a1].
    axis 'y': profile is (x, z) cross-section, extruded along y in [a0, a1]. rot (deg) turns an
    axis-'x' profile about X (positive = bottom swings to +Y / rearward), at = (y, z) offset."""
    bm = bmesh.new()
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    pts = [(u * c - v * s + at[0], u * s + v * c + at[1]) for u, v in profile]
    if axis == 'x':
        vs = [bm.verts.new((a0, u, v)) for u, v in pts]
        d = (a1 - a0, 0, 0)
    else:
        vs = [bm.verts.new((u, a0, v)) for u, v in pts]
        d = (0, a1 - a0, 0)
    f = bm.faces.new(vs)
    res = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=d, verts=[e for e in res['geom'] if isinstance(e, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = _obj(bm, name, mat)
    if bevel:
        o = apply_mod(o, 'BEVEL', width=bevel, segments=segs, limit_method='ANGLE')
    return o


def side(profile, w, mat, x=0.0, **kw):
    """Side-view outline extruded to width w centred on x."""
    return extrude(profile, x - w / 2, x + w / 2, mat, 'x', **kw)


def blocks(items, mat, taper=None, name='blocks', cull=None):
    """Many small unbevelled boxes in one mesh: items = [((x, y, z), (sx, sy, sz)), ...].
    taper = (fx, fy) scales each box's top face (rail teeth dovetails)."""
    bm = bmesh.new()
    for at, size in items:
        r = bmesh.ops.create_cube(bm, size=1.0)
        vs = r['verts']
        for v in vs:
            if taper and v.co.z > 0:
                v.co.x *= taper[0]; v.co.y *= taper[1]
            v.co = Vector((v.co.x * size[0] + at[0], v.co.y * size[1] + at[1], v.co.z * size[2] + at[2]))
    if cull is not None:   # drop the faces that sit against the part they are glued to
        bm.normal_update()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.dot(Vector(cull)) > 0.9], context='FACES_ONLY')
    return _obj(bm, name, mat)


def sweep(stations, mat, bevel=0.0025, name='sweep'):
    """Rectangular section swept down a curve in the YZ plane (magazines).
    stations: (y, z, a, hx, hd): centre, tangent angle a (0 = straight down, + = bottom swings to -Y),
    half-thickness in X, half-depth across the curve."""
    bm = bmesh.new()
    rings = []
    for y, z, a, hx, hd in stations:
        ny, nz = -math.cos(a), math.sin(a)
        rings.append([bm.verts.new((sx * hx, y + sd * hd * ny, z + sd * hd * nz))
                      for sx, sd in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    for i in range(len(rings) - 1):
        for j in range(4):
            bm.faces.new((rings[i][j], rings[i][(j + 1) % 4], rings[i + 1][(j + 1) % 4], rings[i + 1][j]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = _obj(bm, name, mat)
    if bevel:
        o = apply_mod(o, 'BEVEL', width=bevel, segments=1, limit_method='ANGLE')
    return o


def curve_stations(y, z, length, curve_deg, hx, hd, n=6, taper=0.0):
    """Stations for a magazine hanging from (y, z), bending forward by curve_deg over its length."""
    out, py, pz = [], y, z
    ds = length / n
    for k in range(n + 1):
        a = math.radians(curve_deg) * k / n
        out.append((py, pz, a, hx, hd * (1 - taper * k / n)))
        a2 = math.radians(curve_deg) * (k + 0.5) / n
        py -= math.sin(a2) * ds; pz -= math.cos(a2) * ds
    return out


def rrect(w, h, c, cz=0.0):
    """Chamfered rectangle (x, z) cross-section, centred on (0, cz)."""
    x, z = w / 2, h / 2
    return [(-x + c, cz - z), (x - c, cz - z), (x, cz - z + c), (x, cz + z - c),
            (x - c, cz + z), (-x + c, cz + z), (-x, cz + z - c), (-x, cz - z + c)]


def ycyl(y0, y1, r, mat, x=0.0, z=0.0, segs=None, r2=None, bevel=None, name='ycyl'):
    """Cylinder along Y from y0 to y1 (r at y0 end... r2 at y1 end)."""
    o = cyl((x, (y0 + y1) / 2, z), r, abs(y1 - y0), mat, rot=(90, 0, 0), segs=segs,
            r2=r2, bevel=bevel, name=name)
    if r2 is not None and y1 > y0:      # rot (90,0,0) puts the cone's r end at +Y; flip when needed
        o.data.transform(Matrix.Translation((0, (y0 + y1) / 2, z)) @ Matrix.Scale(-1, 4, (0, 1, 0)) @ Matrix.Translation((0, -(y0 + y1) / 2, -z)))
        o.data.flip_normals()
    return o


def xcyl(x, y, z, r, depth, mat, segs=6, name="pin"):
    return cyl((x, y, z), r, depth, mat, rot=(0, 90, 0), segs=segs, bevel=0, name=name)


def rail(P, y0, y1, z, w=0.021, down=False, x=0.0, step=0.012):
    """Picatinny-style rail: a base strip plus repeated dovetail teeth (down=True hangs under)."""
    s = -1 if down else 1
    lo, hi = min(y0, y1), max(y0, y1)
    P.add(box((x, (lo + hi) / 2, z + s * 0.002), (w * 0.8, hi - lo, 0.004), P.m['metal'], bevel=0.001, segs=1, name='railbase'))
    n = max(1, int((hi - lo - 0.004) / step))
    off = lo + (hi - lo - (n - 1) * step) / 2
    items = [((x, off + i * step, z + s * 0.0062), (w, 0.0065, 0.0045)) for i in range(n)]
    t = blocks(items, P.m['metal'], name='teeth', cull=(0, 0, -1))
    if down:
        t.data.transform(Matrix.Translation((0, 0, 2 * z)) @ Matrix.Scale(-1, 4, (0, 0, 1)))
        t.data.flip_normals()
    P.add(t)
    return z + s * 0.0085


# ----------------------------------------------------------------------------------------- materials
def materials(spec):
    f = spec.get('finish', {})
    wear, dirt = f.get('wear', 0.35), f.get('dirt', 0.2)
    sc = f.get('grain', 3.0)
    blood = f.get('blood', 0.0)
    # finish.metal: 'park' (parkerized, the military default) or 'blued' (pistols, sporting guns); polymer
    # furniture gets the scuffed, oily gun polymer; wooden furniture runs its grain down the gun and takes dents
    mk = {'blued': 'gun_blued', 'park': 'gun_park'}[f.get('metal', 'park')]
    fk = f.get('furniture', 'polymer')
    fk = 'gun_polymer' if fk == 'polymer' else fk
    return {
        'metal': M.make(mk, 'metal', f.get('metal_color', 'gunmetal'), wear=wear, dirt=dirt, blood=blood, scale=sc),
        'furn': M.make(fk, 'furn', f.get('furniture_color', 'polymer'), wear=wear * 0.8, dirt=dirt, blood=blood, seed=3, scale=sc,
                       grain=(1.0, 0.07, 1.0) if fk == 'wood' else None),
        'dark': M.make('gun_polymer', 'dark', '#0b0b0c', wear=0.15, dirt=dirt * 0.6),
        'rubber': M.make('rubber', 'rubber', '#151516', wear=0.1, dirt=dirt),
        'brass': M.make('gunmetal', 'brass', 'brass', wear=0.2, dirt=0.3),
        'shell': M.make('polymer', 'shell', '#5c1a15', wear=0.3, dirt=0.3, seed=5),
        'steel': M.make('gun_blued', 'steel', 'steel', wear=0.4, dirt=0.4),
        'lens': M.make('eyes_glow', 'lens', '#d01e10', wear=0, dirt=0, emit=4.0),
        'glass': M.make('gunmetal', 'glass', '#0e2228', wear=0, dirt=0),
    }


class Parts:
    def __init__(self, m):
        self.m, self.objs, self.sockets, self.rot = m, [], {}, {}

    def add(self, o):
        self.objs.append(o)
        return o


# ----------------------------------------------------------------------------------------- receivers
def rec_ar(P, s, bz):
    """Two-piece rifle receiver: upper (flat top + rail, port, forward assist), lower (mag well, pins)."""
    r = s['receiver']; m = P.m
    rf, rb, w = r.get('front', -0.165), r.get('back', 0.07), r.get('width', 0.032)
    ub = bz - 0.016; ut = ub + r.get('upper_h', 0.046); lb = ub - r.get('lower_h', 0.036)
    mg = s.get('magazine', {}); my = mg.get('y', -0.118); md = mg.get('depth', 0.062)
    mwf, mwb, mwz = my - md / 2 - 0.007, my + md / 2 + 0.007, lb - r.get('well_drop', 0.02)
    lf = rf + 0.006
    P.add(side([(rb, ub), (rb, lb + 0.014), (rb - 0.03, lb), (mwb, lb), (mwb, mwz), (mwf, mwz),
                (mwf - 0.006, lb + 0.004), (lf, lb + 0.012), (lf, ub)], w, m['furn' if r.get('lower_furn') else 'metal'], name='lower'))
    P.add(side([(rf, ub), (rb, ub), (rb, ut - 0.008), (rb - 0.008, ut), (rf, ut)], w + 0.003, m['metal'], name='upper'))
    # ejection port (right side), shell deflector, forward assist
    P.add(blocks([((-(w / 2 + 0.0012), -0.03, bz + 0.002), (0.003, 0.058, 0.018))], m['dark'], name='port'))
    P.add(blocks([((-(w / 2 + 0.0025), -0.03, bz + 0.0125), (0.004, 0.058, 0.003))], m['steel'], name='portlip'))
    P.add(box((-(w / 2 + 0.004), 0.012, bz + 0.012), (0.008, 0.014, 0.016), m['metal'], bevel=0.002, name='deflector'))
    P.add(cyl((-(w / 2 + 0.006), 0.04, bz + 0.012), 0.0065, 0.022, m['metal'], rot=(90, 0, 0), name='fa'))
    # pins, selector, bolt catch, mag release
    P.add(xcyl(0, lf + 0.012, lb + 0.016, 0.0038, w + 0.004, m['steel']))
    P.add(xcyl(0, rb - 0.02, lb + 0.02, 0.0038, w + 0.004, m['steel']))
    P.add(box((w / 2 + 0.003, 0.016, ub - 0.009), (0.004, 0.02, 0.007), m['steel'], bevel=0.0015, name='selector'))
    P.add(box((w / 2 + 0.002, mwb + 0.008, ub - 0.012), (0.004, 0.012, 0.014), m['metal'], bevel=0.0015, name='catch'))
    P.add(box((-(w / 2 + 0.002), mwb + 0.006, lb + 0.012), (0.004, 0.009, 0.009), m['dark'], bevel=0.0015, name='magrel'))
    # charging handle wings at the rear of the top rail
    P.add(box((0, rb + 0.006, ut - 0.012), (0.048, 0.012, 0.009), m['metal'], bevel=0.002, name='charge'))
    rz = rail(P, rf + 0.002, rb - 0.004, ut, x=0) if r.get('rail', True) else ut
    return dict(rf=rf, rb=rb, ub=ub, ut=ut, lb=lb, mwz=mwz, mwf=mwf, mwb=mwb, my=my, w=w, rail_top=rz, stock_z=bz + 0.004)


def rec_boxy(P, s, bz):
    """Compact SMG: one chunky receiver that runs forward into the handguard, angled nose, full rail."""
    r = s['receiver']; m = P.m
    rf, rb, w = r.get('front', -0.21), r.get('back', 0.06), r.get('width', 0.04)
    ut, lb = bz + r.get('top', 0.034), bz - r.get('bottom', 0.05)
    mg = s.get('magazine', {}); my = mg.get('y', -0.08); md = mg.get('depth', 0.04)
    mwf, mwb, mwz = my - md / 2 - 0.007, my + md / 2 + 0.007, lb - 0.024
    nose = rf - 0.0
    P.add(side([(rb, ut - 0.006), (rb, lb + 0.022), (rb - 0.02, lb), (mwb, lb), (mwb, mwz), (mwf, mwz),
                (mwf - 0.008, lb), (nose + 0.05, lb), (nose, lb + 0.03), (nose, ut - 0.012), (nose + 0.012, ut),
                (rb - 0.006, ut)], w, m['furn'], name='body'))
    # upper metal shell band with port
    P.add(side([(rf + 0.03, bz - 0.012), (rb - 0.004, bz - 0.012), (rb - 0.004, ut + 0.003), (rf + 0.03, ut + 0.003)], w + 0.004, m['metal'], name='shell'))
    P.add(blocks([((-(w / 2 + 0.0025), -0.03, bz + 0.004), (0.003, 0.05, 0.016))], m['dark'], name='port'))
    # vent slots in the nose
    P.add(blocks([((sx * (w / 2 + 0.0006), rf + 0.04 + i * 0.022, bz - 0.022), (0.0018, 0.012, 0.016))
                  for i in range(3) for sx in (-1, 1)], m['dark'], name='vents'))
    P.add(xcyl(0, rb - 0.025, lb + 0.014, 0.0036, w + 0.004, m['steel']))
    P.add(xcyl(0, mwf - 0.02, lb + 0.012, 0.0036, w + 0.004, m['steel']))
    P.add(box((w / 2 + 0.003, 0.012, bz - 0.022), (0.004, 0.02, 0.008), m['steel'], bevel=0.0015, name='selector'))
    rz = rail(P, rf + 0.016, rb - 0.006, ut + 0.003)
    return dict(rf=rf, rb=rb, ub=bz - 0.012, ut=ut, lb=lb, mwz=mwz, mwf=mwf, mwb=mwb, my=my, w=w, rail_top=rz, stock_z=bz)


def rec_shotgun(P, s, bz):
    """Pump/semi shotgun: tall receiver with a humped top, loading port, ejection port, side saddle."""
    r = s['receiver']; m = P.m
    rf, rb, w = r.get('front', -0.17), r.get('back', 0.06), r.get('width', 0.036)
    ut, lb = bz + r.get('top', 0.024), bz - r.get('bottom', 0.052)
    P.add(side([(rb, ut - 0.012), (rb, lb + 0.022), (rb - 0.025, lb + 0.006), (rf + 0.02, lb), (rf, lb + 0.012),
                (rf, ut - 0.01), (rf + 0.012, ut), (rb - 0.03, ut)], w, m['metal'], name='receiver'))
    P.add(blocks([((-(w / 2 + 0.0012), -0.07, bz + 0.0), (0.003, 0.07, 0.022))], m['dark'], name='port'))
    P.add(blocks([((0, -0.08, lb - 0.0008), (w * 0.62, 0.08, 0.003))], m['dark'], name='loadport'))
    P.add(xcyl(0, 0.0, lb + 0.012, 0.0036, w + 0.004, m['steel']))
    P.add(xcyl(0, -0.13, lb + 0.012, 0.0036, w + 0.004, m['steel']))
    # ghost-ring rear sight
    P.add(box((0, rb - 0.04, ut + 0.004), (0.026, 0.03, 0.008), m['metal'], bevel=0.002, name='rsbase'))
    for sx in (-1, 1):
        P.add(box((sx * 0.01, rb - 0.04, ut + 0.014), (0.005, 0.012, 0.016), m['metal'], bevel=0.0015, name='ear'))
    P.add(cyl((0, rb - 0.04, ut + 0.016), 0.0055, 0.004, m['steel'], rot=(90, 0, 0), name='ring'))
    rz = rail(P, -0.07, rb - 0.06, ut, w=0.02) if r.get('rail', True) else ut
    return dict(rf=rf, rb=rb, ub=bz - 0.02, ut=ut, lb=lb, mwz=lb, mwf=-0.12, mwb=-0.04, my=-0.08, w=w, rail_top=rz, stock_z=bz - 0.006)


def rec_bolt(P, s, bz):
    """Bolt-action: round action on a chassis with a short box-mag well, rail, bolt and shroud."""
    r = s['receiver']; m = P.m
    rf, rb, w = r.get('front', -0.18), r.get('back', 0.075), r.get('width', 0.04)
    ra = r.get('action_r', 0.019)
    lb = bz - r.get('bottom', 0.05)
    mg = s.get('magazine', {}); my = mg.get('y', -0.1); md = mg.get('depth', 0.075)
    mwf, mwb, mwz = my - md / 2 - 0.006, my + md / 2 + 0.006, lb - 0.018
    # chassis
    P.add(side([(rb + 0.01, bz + 0.004), (rb + 0.01, lb + 0.014), (rb - 0.02, lb), (mwb, lb), (mwb, mwz), (mwf, mwz),
                (mwf - 0.008, lb), (rf + 0.02, lb + 0.004), (rf, lb + 0.016), (rf, bz - 0.002)], w, m['furn'], name='chassis'))
    P.add(ycyl(rf + 0.01, rb, ra, m['metal'], z=bz + 0.004, segs=12, name='action'))
    P.add(ycyl(rb, rb + 0.035, ra * 0.85, m['metal'], z=bz + 0.004, r2=ra * 0.7, name='shroud'))
    P.add(blocks([((-(ra * 0.9), -0.02, bz + 0.006), (0.006, 0.06, 0.016))], m['dark'], name='port'))
    # mount base + long rail over the action (continues over the handguard)
    rt = bz + ra + 0.006
    P.add(box((0, (rf + rb) / 2, bz + ra + 0.001), (0.024, rb - rf, 0.008), m['metal'], bevel=0.0015, name='base'))
    rz = rail(P, rf - 0.002, rb - 0.006, rt)
    P.add(xcyl(0, mwb + 0.02, lb + 0.012, 0.0036, w + 0.004, m['steel']))
    P.add(box((w / 2 + 0.003, mwb + 0.012, lb + 0.006), (0.004, 0.016, 0.008), m['steel'], bevel=0.0015, name='magrel'))
    return dict(rf=rf, rb=rb, ub=bz - 0.01, ut=rt, lb=lb, mwz=mwz, mwf=mwf, mwb=mwb, my=my, w=w, rail_top=rz, stock_z=bz - 0.004, ra=ra)


def rec_lmg(P, s, bz):
    """Light machine gun: long heavy receiver, hinged feed cover with rail, feed tray, cocking handle."""
    r = s['receiver']; m = P.m
    rf, rb, w = r.get('front', -0.2), r.get('back', 0.09), r.get('width', 0.05)
    ut, lb = bz + r.get('top', 0.028), bz - r.get('bottom', 0.05)
    P.add(side([(rb, ut), (rb, lb + 0.02), (rb - 0.02, lb), (rf + 0.02, lb), (rf, lb + 0.016), (rf, ut)], w, m['metal'], name='receiver'))
    # feed cover: wider lid, hinge at front, latch at back
    ct = ut + 0.024
    P.add(side([(rf + 0.03, ut - 0.004), (rb - 0.04, ut - 0.004), (rb - 0.04, ct - 0.008), (rb - 0.05, ct), (rf + 0.05, ct),
                (rf + 0.03, ct - 0.012)], w + 0.008, m['metal'], name='cover'))
    P.add(xcyl(0, rf + 0.034, ut + 0.002, 0.0055, w + 0.014, m['steel']))
    P.add(box((0, rb - 0.04, ut + 0.012), (w + 0.012, 0.012, 0.012), m['steel'], bevel=0.002, name='latch'))
    rz = rail(P, rf + 0.055, rb - 0.06, ct)
    # feed tray window on the left (+X), ejection port right (-X)
    P.add(blocks([((w / 2 + 0.0012, -0.04, bz + 0.006), (0.003, 0.05, 0.024))], m['dark'], name='feedwin'))
    P.add(blocks([((-(w / 2 + 0.0012), -0.02, bz - 0.012), (0.003, 0.07, 0.016))], m['dark'], name='port'))
    P.add(cyl((-(w / 2 + 0.012), -0.1, bz - 0.006), 0.006, 0.026, m['steel'], rot=(0, 90, 0), name='cock'))
    P.add(box((-(w / 2 + 0.025), -0.1, bz - 0.006), (0.012, 0.018, 0.018), m['metal'], bevel=0.003, name='cockknob'))
    for yy in (rf + 0.03, rb - 0.03, -0.06):
        P.add(xcyl(0, yy, lb + 0.014, 0.004, w + 0.004, m['steel']))
    gfr = r.get('guard_front', -0.075)
    # rivets along the side plates
    P.add(blocks([((sx * (w / 2 + 0.0008), rf + 0.06 + i * 0.045, lb + 0.008), (0.002, 0.005, 0.005))
                  for i in range(5) for sx in (-1, 1)], m['steel'], name='rivets'))
    return dict(rf=rf, rb=rb, ub=bz - 0.014, ut=ut, lb=lb, mwz=lb, mwf=gfr - 0.05, mwb=gfr, my=gfr - 0.04, w=w, rail_top=rz, stock_z=bz)


def rec_pistol(P, s, bz):
    """Pistol: slide with serrations, sights and port; frame with dust-cover rail, guard and grip."""
    r = s['receiver']; m = P.m
    sf, sb, sw = r.get('front', -0.15), r.get('back', 0.045), r.get('width', 0.027)
    st = bz + r.get('top', 0.017); sbz = bz - 0.012
    P.add(side([(sb, sbz), (sb, st - 0.006), (sb - 0.006, st), (sf + 0.018, st), (sf, st - 0.012), (sf, sbz)], sw, m['metal'], name='slide'))
    # top flats on the slide make it read as a slide, not a tube
    P.add(blocks([((sx * (sw / 2 + 0.0008), sb - 0.012 - i * 0.0065, bz + 0.002), (0.002, 0.0028, 0.022))
                  for i in range(5) for sx in (-1, 1)], m['dark'], name='serr', cull=None))
    P.add(blocks([((sx * (sw / 2 + 0.0008), sf + 0.016 + i * 0.0065, bz + 0.002), (0.002, 0.0028, 0.018))
                  for i in range(2) for sx in (-1, 1)], m['dark'], name='fserr'))
    P.add(blocks([((-0.004, -0.035, st + 0.0004), (0.016, 0.045, 0.0016))], m['dark'], name='port'))
    P.add(box((-0.004, -0.035, st - 0.002), (0.012, 0.03, 0.006), m['steel'], bevel=0.001, name='hood'))
    # muzzle: barrel crown + recoil guide
    P.add(ycyl(sf - 0.004, sf + 0.01, 0.0075, m['steel'], z=bz + 0.003, name='crown'))
    P.add(ycyl(sf - 0.0045, sf - 0.003, 0.0042, m['dark'], z=bz + 0.003, name='bore'))
    P.add(ycyl(sf - 0.002, sf + 0.01, 0.004, m['steel'], z=sbz - 0.006, name='guide'))
    # sights
    P.add(box((0, sf + 0.012, st + 0.004), (0.005, 0.01, 0.008), m['metal'], bevel=0.0012, name='fsight'))
    P.add(box((0, sb - 0.012, st + 0.0045), (0.022, 0.012, 0.009), m['metal'], bevel=0.0015, name='rsight', taper=(0.85, 0.7)))
    P.add(blocks([((0, sb - 0.012, st + 0.009), (0.004, 0.013, 0.004))], m['dark'], name='notch'))
    # frame: dust cover + rail, trigger guard, grip
    ft = sbz; fb = bz - r.get('frame_h', 0.032)
    ff = sf + 0.012
    g = s.get('grip', {}); ga = g.get('angle', 17); gl = g.get('length', 0.07); gd = g.get('depth', 0.048)
    P.add(side([(sb - 0.004, ft), (sb - 0.004, ft - 0.01), (0.03, fb - 0.004), (-0.03, fb), (ff + 0.004, fb), (ff, fb + 0.006),
                (ff, ft)], sw - 0.002, m['furn'], name='frame'))
    rz = rail(P, ff + 0.004, -0.06, fb + 0.001, w=0.018, down=True)
    # trigger guard (square front)
    gz = fb - 0.026
    P.add(side([(-0.07, fb + 0.002), (-0.064, fb + 0.002), (-0.064, gz + 0.006), (-0.012, gz + 0.006), (-0.006, gz + 0.003),
                (-0.006, gz), (-0.072, gz), (-0.072, gz + 0.004)], 0.012, m['furn'], bevel=0.0015, name='guard'))
    P.add(side([(-0.04, fb), (-0.031, fb), (-0.033, fb - 0.012), (-0.037, fb - 0.02), (-0.042, fb - 0.014)], 0.006, m['steel'], bevel=0.001, name='trigger'))
    top = fb + 0.008
    gp = [(-gd / 2, top), (gd / 2 + 0.012, top + 0.004), (gd / 2 + 0.01, top - 0.008), (gd / 2, top - 0.022), (gd / 2 + 0.002, -gl),
          (-gd / 2 + 0.004, -gl), (-gd / 2, -gl + 0.008), (-gd / 2 - 0.002, -0.02), (-gd / 2, top - 0.02)]
    P.add(side(gp, 0.03, m['furn'], rot=ga, at=(0.002, 0.0), name='grip'))
    # grip texture panels on both sides
    tp = [(-gd / 2 + 0.008, top - 0.022), (gd / 2 - 0.004, top - 0.022), (gd / 2 - 0.003, -gl + 0.012), (-gd / 2 + 0.008, -gl + 0.012)]
    for sx in (-1, 1):
        P.add(extrude(tp, sx * 0.0148, sx * 0.0162, m['dark'], 'x', bevel=0, rot=ga, at=(0.002, 0.0), name='stipple'))
    # magazine baseplate under the grip
    c, sn = math.cos(math.radians(ga)), math.sin(math.radians(ga))
    by, bzp = 0.002 + gl * sn, -gl * c
    P.add(box((0, by, bzp - 0.004), (0.032, gd + 0.006, 0.008), m['metal'], bevel=0.002, rot=(ga, 0, 0), name='baseplate'))
    # slide stop + takedown on the left
    P.add(box((sw / 2 + 0.002, -0.03, sbz - 0.006), (0.004, 0.026, 0.005), m['metal'], bevel=0.0012, name='stop'))
    P.add(xcyl(0, -0.065, fb + 0.012, 0.003, sw + 0.002, m['steel']))
    P.sockets.update({
        'socket_optic': (0, sb - 0.035, st),
        'socket_muzzle': (0, sf - 0.0045, bz + 0.003),
        'socket_under': (0, (ff + 0.004 - 0.06) / 2, rz),
        'socket_side': (0, (ff + 0.004 - 0.06) / 2, rz),
        'socket_mag': (0, by, bzp),
        'socket_offhand': (0.022, -0.008, -0.02),
    })
    return dict(rf=sf, rb=sb, ut=st, lb=fb, rail_top=st, pistol=True)


RECEIVERS = {'ar': rec_ar, 'boxy': rec_boxy, 'shotgun': rec_shotgun, 'bolt': rec_bolt, 'lmg': rec_lmg, 'pistol': rec_pistol}


# ----------------------------------------------------------------------------------------- front end
def handguard(P, s, bz, R):
    h = s.get('handguard', {}); st = h.get('style', 'rail'); m = P.m
    if st == 'none':
        return dict(front=R['rf'], bottom=R['lb'], under_y=R['rf'] + 0.035, offhand_y=R['rf'] + 0.04,
                    side=(-(R['w'] / 2 + 0.002), R['rf'] + 0.045, s.get('bore_z', 0.08) - 0.012))
    L = h.get('length', 0.29); y0, y1 = R['rf'], R['rf'] - L
    W, H = h.get('width', 0.05), h.get('height', 0.05)
    if st in ('rail', 'lmg'):
        top = R['ut']
        cz = top - H / 2
        P.add(extrude(rrect(W, H, h.get('chamfer', 0.012), cz), y1, y0 + 0.004, m['furn' if h.get('furn') else 'metal'], 'y', bevel=0.003, name='hg'))
        n = h.get('slots', 5); sl = (L - 0.06) / n
        P.add(blocks([((sx * (W / 2 + 0.0006), y1 + 0.035 + (i + 0.5) * sl, cz - 0.002), (0.0016, sl * 0.62, H * (0.36 if st == 'rail' else 0.5)))
                      for i in range(n) for sx in (-1, 1)], m['dark'], name='slots'))
        rail(P, y1 + 0.004, y0 - 0.002, top)
        bot = cz - H / 2
        uy0, uy1 = y1 + 0.012, y1 + min(0.12, L * 0.45)
        if h.get('under_rail', True):
            ub = rail(P, uy1, uy0, bot, down=True, w=0.019)
        else:
            ub = bot
        # barrel nut ring at the back
        P.add(ycyl(y0 - 0.004, y0 + 0.002, min(W, H) / 2 + 0.002, m['metal'], z=cz, name='nut'))
        return dict(front=y1, bottom=bot, under_y=(uy0 + uy1) / 2, under_z=ub, cz=cz, offhand_y=(uy0 + uy1) / 2 + 0.05,
                    side=(-(W / 2 + 0.001), y1 + 0.045, cz))
    if st == 'slim':
        r = h.get('r', 0.023); cz = R['rail_top'] - 0.0085 - r - 0.002 if h.get('flush') else bz
        P.add(extrude(rrect(2 * r, 2 * r, r * 0.55, cz), y1, y0 + 0.004, m['furn' if h.get('furn') else 'metal'], 'y', bevel=0.0025, name='hg'))
        n = h.get('slots', 4); sl = (L - 0.05) / n
        P.add(blocks([((sx * (r + 0.0006), y1 + 0.03 + (i + 0.5) * sl, cz), (0.0016, sl * 0.55, r * 0.55))
                      for i in range(n) for sx in (-1, 1)], m['dark'], name='slots'))
        if h.get('top_rail', True):
            P.add(box((0, (y0 + y1) / 2, cz + r + 0.0005), (0.018, L, 0.006), m['metal'], bevel=0.0012, name='rbase'))
            rail(P, y1 + 0.004, y0, cz + r + 0.003)
        bot = cz - r
        uy0, uy1 = y1 + 0.012, y1 + min(0.11, L * 0.45)
        ub = rail(P, uy1, uy0, bot, down=True, w=0.019) if h.get('under_rail', True) else bot
        return dict(front=y1, bottom=bot, under_y=(uy0 + uy1) / 2, under_z=ub, cz=cz, offhand_y=(uy0 + uy1) / 2 + 0.06,
                    side=(-(r + 0.001), y1 + 0.04, cz))
    if st == 'pump':
        # forend wraps the tube magazine under the barrel; ribs for grip
        tz = bz - s.get('magazine', {}).get('drop', 0.03)
        fz0, fz1 = tz - 0.022, bz - 0.002
        fy0, fy1 = R['rf'] - h.get('gap', 0.03), R['rf'] - h.get('gap', 0.03) - L
        P.add(extrude(rrect(W, fz1 - fz0, 0.012, (fz0 + fz1) / 2), fy1, fy0, m['furn'], 'y', bevel=0.003, name='forend'))
        n = h.get('ribs', 6)
        P.add(blocks([((0, fy1 + 0.02 + i * (L - 0.04) / (n - 1), (fz0 + fz1) / 2), (W + 0.005, 0.006, fz1 - fz0 - 0.006))
                      for i in range(n)], m['furn'], name='ribs'))
        # action bars back into the receiver
        for sx in (-1, 1):
            P.add(box((sx * (W / 2 - 0.006), (fy0 + R['rf']) / 2 + 0.006, tz + 0.006), (0.004, fy0 - R['rf'] + 0.012, 0.006), m['steel'], bevel=0.001, name='bar'))
        return dict(front=fy1, bottom=fz0, under_y=(fy0 + fy1) / 2, under_z=fz0, cz=(fz0 + fz1) / 2, offhand_y=(fy0 + fy1) / 2,
                    side=(-(W / 2 + 0.006), fy1 + 0.03, (fz0 + fz1) / 2))
    if st == 'forend':
        # one-piece wooden forend under a free-floated barrel (sporter rifles): tapered, rounded belly,
        # a dark schnabel tip and a sling stud; no rails, so under/side mounts clamp onto the forend itself
        y0, y1 = R['rf'] + 0.02, R['rf'] - L
        tz = bz - h.get('top_drop', 0.004); d0, d1 = h.get('depth', 0.05), h.get('tip_depth', 0.034)
        W1 = h.get('tip_width', W * 0.8)
        fo = side([(y0, tz), (y1 + 0.02, tz), (y1, tz - 0.006), (y1, tz - d1 + 0.006), (y1 + 0.01, tz - d1),
                   (y1 + L * 0.5, tz - (d0 + d1) / 2 - 0.002), (y0, tz - d0)], W, m['furn'], bevel=0.005, segs=2, name='forend')
        for v in fo.data.vertices:          # taper the width towards the tip
            f = max(0.0, min(1.0, (y0 - v.co.y) / max(L, 1e-6)))
            v.co.x *= 1 - (1 - W1 / W) * f
        P.add(fo)
        P.add(side([(y1 + 0.022, tz + 0.001), (y1 - 0.002, tz + 0.001), (y1 - 0.002, tz - d1 + 0.003), (y1 + 0.022, tz - d1 + 0.001)],
                   W1 + 0.002, m['dark'], bevel=0.003, name='tip'))
        sf = 0.04 / (L * 0.5 - 0.01)
        P.add(cyl((0, y1 + 0.05, tz - d1 - sf * ((d0 - d1) / 2 + 0.002) - 0.003), 0.004, 0.01, m['steel'], name='stud'))
        bot = tz - (d0 + d1) / 2
        return dict(front=y1, bottom=bot, under_y=y1 + 0.08, under_z=bot, cz=tz - d1 / 2, offhand_y=y1 + 0.14,
                    side=(-(W1 / 2 + 0.001), y1 + 0.07, tz - d1 / 2))
    raise ValueError('handguard style ' + st)


def barrel_and_muzzle(P, s, bz, R, HG):
    b = s.get('barrel', {}); mz = s.get('muzzle', {}); m = P.m
    r = b.get('r', 0.0095)
    y0 = R['rf'] + 0.006
    y1 = HG['front'] - b.get('length', 0.12)
    P.add(ycyl(y1, y0, r, m['metal'], z=bz, segs=10, name='barrel'))
    if b.get('gas_block'):
        P.add(box((0, HG['front'] - 0.02, bz - 0.004), (r * 2.6, 0.024, r * 3.0), m['metal'], bevel=0.0025, name='gasblock'))
    if b.get('gas_tube'):
        P.add(ycyl(HG['front'] - b['gas_tube'], HG['front'] + 0.01, 0.0065, m['metal'], z=bz - r - 0.009, name='gastube'))
        P.add(box((0, HG['front'] - b['gas_tube'] + 0.012, bz - r / 2 - 0.004), (0.016, 0.02, r + 0.022), m['metal'], bevel=0.003, name='gasblock'))
    if b.get('front_post'):
        fz = bz + b.get('front_post')
        P.add(box((0, y1 + 0.015, bz + r + 0.004), (0.01, 0.01, 0.012), m['metal'], bevel=0.0015, name='fpbase'))
        P.add(box((0, y1 + 0.015, fz), (0.004, 0.006, 0.01), m['metal'], bevel=0.001, name='bead'))
    st = mz.get('style', 'flash'); L = mz.get('length', 0.055); mr = mz.get('r', 0.0125)
    end = y1
    if st == 'flash':
        P.add(ycyl(y1 - L, y1 + 0.002, mr, m['metal'], z=bz, name='flash'))
        P.add(blocks([((math.cos(a) * mr, y1 - L * 0.55, bz + math.sin(a) * mr), (0.004, L * 0.7, 0.004))
                      for a in [math.radians(45 + 90 * i) for i in range(4)]], m['dark'], name='prongs'))
        end = y1 - L
    elif st == 'brake':
        bw, bh = mz.get('w', 0.032), mz.get('h', 0.028)
        P.add(box((0, y1 - L / 2, bz), (bw, L, bh), m['metal'], bevel=0.004, segs=2, name='brake'))
        n = mz.get('ports', 3)
        P.add(blocks([((sx * (bw / 2 + 0.0008), y1 - L * (i + 0.6) / (n + 0.4), bz), (0.002, L * 0.5 / n, bh * 0.62))
                      for i in range(n) for sx in (-1, 1)], m['dark'], name='ports'))
        end = y1 - L
    elif st == 'comp':
        P.add(ycyl(y1 - L, y1 + 0.002, mr, m['metal'], z=bz, name='comp'))
        P.add(blocks([((0, y1 - L * (i + 0.7) / 3.4, bz + mr - 0.001), (mr * 0.9, 0.006, 0.004)) for i in range(3)], m['dark'], name='ports'))
        end = y1 - L
    elif st == 'thread':
        P.add(ycyl(y1 - L, y1 + 0.002, mr, m['metal'], z=bz, name='cap'))
        end = y1 - L
    elif st == 'bead':
        P.add(sphere((0, y1 + 0.012, bz + r + 0.002), 0.0035, m['brass'], segs=8, rings=5, name='bead'))
    P.add(ycyl(end - 0.0006, end + 0.004, min(r, mr) * 0.62, m['dark'], z=bz, bevel=0, name='bore'))
    return dict(muzzle=end)


def sights(P, s, bz, R, HG):
    sg = s.get('sights', {}); m = P.m
    rt = R['rail_top']
    if sg.get('rear') == 'folding':
        y = R['rb'] - sg.get('rear_back', 0.03)
        P.add(box((0, y, rt + 0.003), (0.024, 0.02, 0.006), m['metal'], bevel=0.0015, name='rsb'))
        P.add(box((0, y + 0.002, rt + 0.0115), (0.018, 0.008, 0.013), m['metal'], bevel=0.0015, taper=(0.8, 1), name='rst'))
        P.add(blocks([((0, y + 0.002, rt + 0.0145), (0.006, 0.0085, 0.004))], m['dark'], name='ap'))
    if sg.get('front') == 'folding':
        y = HG['front'] + 0.016
        P.add(box((0, y, rt + 0.003), (0.024, 0.02, 0.006), m['metal'], bevel=0.0015, name='fsb'))
        for sx in (-1, 1):
            P.add(box((sx * 0.008, y, rt + 0.013), (0.004, 0.012, 0.016), m['metal'], bevel=0.0012, name='ear'))
        P.add(box((0, y, rt + 0.012), (0.0035, 0.004, 0.014), m['metal'], bevel=0.0008, name='post'))


# ----------------------------------------------------------------------------------------- rear end
def stock(P, s, bz, R):
    k = s.get('stock', {}); st = k.get('style', 'collapsible'); m = P.m
    rb = R['rb']; z = R['stock_z']
    if st == 'none':
        return
    if st == 'collapsible':
        tl = k.get('tube_len', 0.2); L = k.get('length', 0.15); hgt = k.get('height', 0.115)
        P.add(ycyl(rb - 0.004, rb + tl, k.get('tube_r', 0.0155), m['metal'], z=z, name='tube'))
        P.add(ycyl(rb - 0.002, rb + 0.01, 0.019, m['metal'], z=z, name='castle'))
        s0, s1 = rb + tl - L, rb + tl
        top, bot = z + 0.026, z + 0.026 - hgt
        P.add(side([(s0, top - 0.01), (s0 + 0.025, top), (s1 - 0.01, top + 0.004), (s1, top - 0.004), (s1, bot), (s1 - 0.022, bot),
                    (s1 - 0.045, bot + 0.03), (s0 + 0.05, z - 0.032), (s0 + 0.01, z - 0.024), (s0, z - 0.016)], 0.044, m['furn'], bevel=0.004, name='stock'))
        P.add(blocks([((sx * 0.0225, s1 - 0.03, bot + 0.022), (0.002, 0.014, 0.02)) for sx in (-1, 1)], m['dark'], name='slingslot'))
        P.add(side([(s1, top + 0.004), (s1 + 0.013, top + 0.004), (s1 + 0.013, bot), (s1, bot)], 0.046, m['rubber'], bevel=0.003, name='pad'))
        P.add(box((0, s0 + 0.03, z - 0.028), (0.012, 0.03, 0.008), m['dark'], bevel=0.0015, name='lever'))
        P.add(blocks([((sx * 0.0225, s0 + 0.07, z - 0.004), (0.002, 0.06, 0.016)) for sx in (-1, 1)], m['dark'], name='inset'))
        R['butt'] = s1 + 0.013
    elif st == 'fixed':
        L = k.get('length', 0.26); hgt = k.get('height', 0.13); s1 = rb + L
        top = z + k.get('comb', 0.018); bot = top - hgt
        drop = k.get('grip_drop', 0.05)
        # straight-comb stock with a thumbhole-style wrist and an adjustable cheek riser
        P.add(side([(rb - 0.01, z + 0.012), (rb + 0.02, top), (s1, top), (s1, bot), (s1 - 0.05, bot + 0.002),
                    (rb + L * 0.45, z - drop - 0.02), (rb + 0.06, z - drop), (rb + 0.03, z - 0.02), (rb - 0.01, z - 0.02)],
                   k.get('width', 0.042), m['furn'], bevel=0.004, segs=2, name='stock'))
        if k.get('cheek', True):
            P.add(box((0, s1 - L * 0.4, top + 0.012), (0.034, L * 0.48, 0.016), m['furn'], bevel=0.004, segs=2, name='cheek'))
            for yy in (s1 - L * 0.55, s1 - L * 0.25):
                P.add(cyl((0, yy, top + 0.003), 0.004, 0.012, m['steel'], name='post'))
        if k.get('monopod'):
            P.add(cyl((0, s1 - 0.04, bot - 0.02), 0.007, 0.04, m['metal'], name='mono'))
            P.add(cyl((0, s1 - 0.04, bot - 0.042), 0.011, 0.006, m['rubber'], name='monofoot'))
        P.add(side([(s1, top), (s1 + 0.016, top), (s1 + 0.016, bot), (s1, bot)], k.get('width', 0.042) + 0.002, m['rubber'], bevel=0.003, name='pad'))
        if k.get('sling'):
            P.add(xcyl(0, s1 - 0.05, bot + 0.012, 0.004, k.get('width', 0.042) + 0.008, m['steel']))
        R['butt'] = s1 + 0.016
    elif st == 'sporter':
        # classic one-piece hunting stock: the wrist is the grip (grip.style 'wrist'), raised comb, dark grip cap,
        # straight butt with a rubber pad and a sling stud on the belly
        L = k.get('length', 0.3); hgt = k.get('height', 0.135); s1 = rb + L; comb = k.get('comb', 0.016)
        wd = k.get('wrist_drop', 0.085); w = k.get('width', 0.04)
        top = z + comb
        P.add(side([(rb - 0.02, z + 0.006), (rb + 0.03, z - 0.008), (rb + 0.075, z - 0.004), (rb + 0.12, top), (s1, top + 0.006), (s1, top + 0.006 - hgt),
                    (rb + 0.15, z - wd + 0.03), (rb + 0.105, z - wd + 0.006), (rb + 0.085, z - wd), (rb + 0.05, z - wd + 0.006),
                    (rb + 0.03, z - wd * 0.55), (rb + 0.005, R['lb'] + 0.004), (rb - 0.02, R['lb'] + 0.01)],
                   w, m['furn'], bevel=0.005, segs=2, name='stock'))
        P.add(side([(rb + 0.05, z - wd + 0.007), (rb + 0.085, z - wd + 0.001), (rb + 0.088, z - wd - 0.004), (rb + 0.05, z - wd + 0.002)],
                   w * 0.8, m['dark'], bevel=0.002, name='gripcap'))
        if k.get('checkering', True):
            P.add(blocks([((sx * (w / 2 + 0.0006), rb + 0.05, z - wd * 0.5), (0.0016, 0.026, 0.024)) for sx in (-1, 1)], m['dark'], name='checker'))
        P.add(side([(s1, top + 0.006), (s1 + 0.018, top + 0.006), (s1 + 0.018, top + 0.006 - hgt), (s1, top + 0.006 - hgt)], w + 0.002,
                   m['rubber'], bevel=0.003, name='pad'))
        P.add(cyl((0, s1 - 0.06, top + 0.006 - hgt * 0.86 - 0.004), 0.004, 0.01, m['steel'], name='stud'))
        R['butt'] = s1 + 0.018
    elif st in ('skeleton', 'wire'):
        L = k.get('length', 0.22); hgt = k.get('height', 0.11); t = 0.012 if st == 'skeleton' else 0.007
        s1 = rb + L
        top, bot = z + 0.02, z + 0.02 - hgt
        mat = m['furn'] if st == 'skeleton' else m['metal']
        P.add(box((0, rb + L / 2, top - t / 2), (0.03 if st == 'skeleton' else 0.008, L, t), mat, bevel=0.002, name='topbar'))
        if st == 'wire':
            P.add(box((0.016, rb + L / 2, top - t / 2), (0.008, L, t), mat, bevel=0.002, name='topbar2'))
            P.add(box((-0.016, rb + L / 2, top - t / 2), (0.008, L, t), mat, bevel=0.002, name='topbar3'))
        else:
            dy, dz = L - 0.03, (bot + t) - (z - 0.03)
            ang = math.degrees(math.atan2(dz, dy))
            P.add(box((0, rb + 0.015 + dy / 2, (z - 0.03 + bot + t) / 2), (0.026, math.hypot(dy, dz), t), mat, bevel=0.002, rot=(ang, 0, 0), name='strut'))
            P.add(box((0, rb + 0.012, z - 0.006), (0.03, 0.024, 0.05), mat, bevel=0.003, name='hinge'))
        P.add(box((0, s1, (top + bot) / 2), (0.04, 0.014, hgt), mat, bevel=0.003, name='butt'))
        P.add(box((0, s1 + 0.009, (top + bot) / 2), (0.042, 0.006, hgt), m['rubber'], bevel=0.002, name='pad'))
        R['butt'] = s1 + 0.012
    else:
        raise ValueError('stock style ' + st)


def grip_and_trigger(P, s, bz, R):
    g = s.get('grip', {}); m = P.m
    ga = g.get('angle', 20); gl = g.get('length', 0.078); gd = g.get('depth', 0.036); gw = g.get('width', 0.03)
    top = (R['lb'] + 0.006) / math.cos(math.radians(ga))
    pr = [(-gd / 2, top), (gd / 2 + 0.006, top), (gd / 2 + 0.004, top - 0.012), (gd / 2, top - 0.02), (gd / 2 + 0.002, -gl + 0.006),
          (gd / 2 - 0.006, -gl), (-gd / 2 + 0.004, -gl), (-gd / 2 - 0.002, -gl + 0.008), (-gd / 2 - 0.004, -0.03),
          (-gd / 2, -0.016), (-gd / 2 - 0.003, -0.002), (-gd / 2, 0.012)]
    if g.get('style', 'pistol') != 'wrist':
        P.add(side(pr, gw, m['furn'], rot=ga, bevel=0.0035, name='grip'))
        tp = [(-gd / 2 + 0.006, -0.004), (gd / 2 - 0.004, -0.004), (gd / 2 - 0.004, -gl + 0.012), (-gd / 2 + 0.008, -gl + 0.012)]
        for sx in (-1, 1):
            P.add(extrude(tp, sx * (gw / 2 - 0.0005), sx * (gw / 2 + 0.0008), m['dark'], 'x', bevel=0, rot=ga, name='texture'))
    # trigger guard: from the mag-well back face to the grip front
    lb = R['lb']; gz = lb - g.get('guard_drop', 0.032)
    gf = R.get('mwb', -0.085) - 0.002
    gb = -gd / 2 - gz * math.tan(math.radians(ga)) + 0.004
    P.add(side([(gf, lb + 0.002), (gf + 0.006, lb + 0.002), (gf + 0.006, gz + 0.006), (gb, gz + 0.006), (gb, gz), (gf + 0.004, gz), (gf, gz + 0.004)],
               0.014, m['furn' if g.get('guard_furn') else 'metal'], bevel=0.0015, name='guard'))
    ty = g.get('trigger_y', (gf + gb) / 2 + 0.006)
    P.add(side([(ty - 0.004, lb), (ty + 0.004, lb), (ty + 0.002, lb - 0.012), (ty - 0.002, lb - 0.022), (ty - 0.007, lb - 0.016)], 0.006,
               m['steel'], bevel=0.001, name='trigger'))


def magazine(P, s, bz, R, HG):
    mg = s.get('magazine', {}); st = mg.get('style', 'curved'); m = P.m
    if st in ('none', 'pistol'):
        return
    if st in ('curved', 'box'):
        y, z = R['my'], R['mwz']
        L = mg.get('length', 0.19); d = mg.get('depth', 0.062); t = mg.get('thick', 0.024)
        curve = mg.get('curve', 24 if st == 'curved' else 0)
        n = 6 if curve else 1
        P.add(sweep(curve_stations(y, z + 0.02, L + 0.02, curve, t / 2, d / 2, n=n), m[mg.get('mat', 'metal')], name='mag'))
        st2 = curve_stations(y, z + 0.02, L + 0.02, curve, t / 2 + 0.0018, d / 4, n=n)
        P.add(sweep(st2[1:-1] if n > 2 else st2, m[mg.get('mat', 'metal')], bevel=0.0012, name='rib'))
        last = curve_stations(y, z + 0.02, L + 0.02, curve, t / 2, d / 2, n=n)[-1]
        ey, ez, a = last[0], last[1], last[2]
        # base plate: short thicker section continuing the curve
        P.add(sweep([(ey + math.sin(a) * 0.004, ez + math.cos(a) * 0.004, a, t / 2 + 0.003, d / 2 + 0.004),
                     (ey - math.sin(a) * 0.008, ez - math.cos(a) * 0.008, a, t / 2 + 0.003, d / 2 + 0.006)], m['furn'], name='base'))
        P.sockets['socket_mag'] = (0, y, z)
    elif st == 'tube':
        tz = bz - mg.get('drop', 0.03); r = mg.get('r', 0.013)
        front = HG['front'] - mg.get('beyond', -0.01)
        P.add(ycyl(front, R['rf'] + 0.004, r, m['metal'], z=tz, name='tube'))
        P.add(ycyl(front - 0.012, front + 0.002, r + 0.002, m['metal'], z=tz, name='cap'))
        P.add(box((0, front + 0.004, (tz + bz) / 2), (0.012, 0.01, bz - tz), m['metal'], bevel=0.002, name='clamp'))
        P.sockets['socket_mag'] = (0, R['rf'] + 0.04, R['lb'])
    elif st == 'ammo_box':
        bx, by, bzz = mg.get('x', 0.012), mg.get('y', -0.075), R['lb'] - 0.005
        w, l, h = mg.get('w', 0.07), mg.get('l', 0.13), mg.get('h', 0.1)
        cz = bzz - h / 2
        P.add(box((bx, by, cz), (w, l, h), m['furn'], bevel=0.004, segs=2, name='box'))
        P.add(box((bx, by, bzz - 0.004), (w + 0.006, l + 0.006, 0.01), m['furn'], bevel=0.003, name='lid'))
        P.add(blocks([((bx + sx * (w / 2 + 0.0008), by + i * 0.035, cz), (0.002, 0.008, h * 0.75)) for i in (-1, 0, 1) for sx in (-1, 1)],
                     m['furn'], name='ribs'))
        P.add(box((bx, by, bzz - h - 0.002), (w * 0.4, 0.05, 0.006), m['steel'], bevel=0.0015, name='latch'))
        # belt: rounds climbing from the box mouth into the feed tray on the left
        n = mg.get('rounds', 6)
        for i in range(n):
            f = i / (n - 1)
            px = bx + w / 2 - 0.008 + f * (R['w'] / 2 + 0.004 - (bx + w / 2 - 0.008))
            pz = bzz + 0.004 + f * (bz + 0.006 - bzz)
            P.add(ycyl(by - 0.026, by + 0.022, 0.0058, m['brass'], x=px, z=pz, bevel=0, name='round'))
            P.add(box((px + 0.002, by + 0.026, pz), (0.012, 0.01, 0.012), m['dark'], bevel=0, name='link'))
        P.sockets['socket_mag'] = (bx, by, bzz)


def extras(P, s, bz, R, HG):
    m = P.m
    for e in s.get('extras', []):
        name = e if isinstance(e, str) else e['type']
        o = {} if isinstance(e, str) else e
        if name == 'bipod':
            y = HG['front'] + o.get('back', 0.03); z = bz + o['z'] if 'z' in o else HG['bottom']
            P.add(box((0, y, z - 0.008), (0.034, 0.03, 0.016), m['metal'], bevel=0.003, name='bpclamp'))
            L = o.get('length', 0.2); spread = math.radians(o.get('spread', 16)); fwd = math.radians(o.get('rake', 18))
            for sx in (-1, 1):
                d = Vector((sx * math.sin(spread), -math.sin(fwd), -math.cos(spread) * math.cos(fwd))).normalized()
                p0 = Vector((sx * 0.012, y, z - 0.012))
                for (a, b, r) in ((0, 0.55, 0.0065), (0.5, 1.0, 0.0048)):
                    c = p0 + d * L * (a + b) / 2
                    q = Vector((0, 0, 1)).rotation_difference(d).to_euler()
                    P.add(cyl(tuple(c), r, L * (b - a), m['metal'], rot=tuple(math.degrees(v) for v in q), name='leg'))
                f = p0 + d * L
                P.add(box((f.x, f.y, f.z - 0.004), (0.016, 0.026, 0.008), m['rubber'], bevel=0.002, name='foot'))
        elif name == 'side_saddle':
            y0, n = o.get('y', -0.075), o.get('shells', 5)
            x = R['w'] / 2 + 0.004
            P.add(box((x, y0, bz - 0.012), (0.006, 0.016 * n + 0.01, 0.04), m['dark'], bevel=0.002, name='saddle'))
            for i in range(n):
                yy = y0 - (n - 1) * 0.008 + i * 0.016
                P.add(cyl((x + 0.01, yy, bz - 0.014), 0.0095, 0.05, m['shell'], bevel=0.0008, name='shell'))
                P.add(cyl((x + 0.01, yy, bz + 0.0145), 0.0098, 0.008, m['brass'], bevel=0.0008, name='head'))
        elif name == 'carry_handle':
            y = o.get('y', HG['front'] + 0.06); z = R['ut'] + o.get('z', 0.0)
            P.add(box((0, y, z + 0.004), (0.02, 0.02, 0.012), m['metal'], bevel=0.002, name='chbase'))
            P.add(box((0, y - 0.01, z + 0.036), (0.018, 0.11, 0.014), m['furn'], bevel=0.004, segs=2, name='handle'))
            P.add(box((0, y + 0.004, z + 0.018), (0.012, 0.024, 0.026), m['metal'], bevel=0.002, rot=(-20, 0, 0), name='chpost'))
        elif name == 'bolt_handle':
            y = R['rb'] - o.get('back', 0.02); z = bz + 0.004
            ra = R.get('ra', 0.018)
            P.add(cyl((-(ra + 0.022), y, z - 0.012), 0.0045, 0.055, m['steel'], rot=(0, 90 - 30, 0), name='bolt'))
            P.add(sphere((-(ra + 0.046), y, z - 0.026), 0.012, m['dark'], segs=10, rings=6, name='knob'))
        elif name == 'hand_stop':
            y = HG['front'] + o.get('back', 0.025); z = R['lb']
            P.add(side([(y - 0.012, z + 0.002), (y + 0.02, z + 0.002), (y + 0.004, z - 0.04), (y - 0.014, z - 0.042)], 0.034, m['furn'], bevel=0.004, segs=2, name='stop'))
        elif name == 'cocking_tube':
            y0, y1 = R['rf'] + 0.01, R['rf'] + 0.09
            P.add(ycyl(y0, y1, 0.007, m['metal'], x=R['w'] / 2 + 0.002, z=bz + 0.012, name='ctube'))
            P.add(box((R['w'] / 2 + 0.012, y0 + 0.008, bz + 0.012), (0.014, 0.012, 0.012), m['steel'], bevel=0.002, name='cknob'))
        else:
            raise ValueError('extra ' + name)


# ----------------------------------------------------------------------------------------- assembly
def _empty(name, loc, parent, rot=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = 'ARROWS'; e.empty_display_size = 0.03
    bpy.context.scene.collection.objects.link(e)
    e.location = loc
    if rot:
        e.rotation_euler = rot
    e.parent = parent
    return e


def finish(parts, name, sockets, size=512, do_bake=True, rots=None):
    """Join parts, crisp normals, bake one texture set, add socket empties. -> (mesh, [empties])."""
    obj = join(parts, name)
    shade_smooth(obj, angle=math.radians(38))
    if do_bake:
        _demetal(obj)
        bpy.context.view_layer.update()
        from .bake import bake
        bake(obj, size=size)
    empties = [_empty(k, sockets[k], obj, (rots or {}).get(k)) for k in SOCKETS if k in sockets]
    return obj, empties


def ground_pose(obj):
    """Empty 'pose_ground' for a gun dropped on the ground, lying on its left side (+X down) so the right side
    with the ejection port, bolt and side rail faces the sky. It marks the contact point on the gun with its local
    +Z pointing up out of the ground. To lay the gun down in the game: gun.matrix = groundSpot * inverse(pose.matrix)
    (Three.js: gun.matrix.copy(spot).multiply(pose.matrix.clone().invert()))."""
    vs = [v.co for v in obj.data.vertices]
    xm = max(v.x for v in vs)
    y0, y1 = min(v.y for v in vs), max(v.y for v in vs)
    z0, z1 = min(v.z for v in vs), max(v.z for v in vs)
    return _empty('pose_ground', (xm, (y0 + y1) / 2, (z0 + z1) / 2), obj, (0.0, math.radians(-90), 0.0))


def _demetal(obj):
    """bake.py bakes the DIFFUSE colour pass, which Cycles scales by (1 - metallic): metals would bake
    near-black. Zero Metallic before baking; bake.py still restores metal via forge_metal + roughness."""
    for m in obj.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                n.inputs['Metallic'].default_value = 0.0


def build_gun(spec, do_bake=True):
    """spec dict -> (mesh_obj, [socket empties])."""
    P = Parts(materials(spec))
    bz = spec.get('bore_z', 0.082)
    R = RECEIVERS[spec['receiver']['style']](P, spec, bz)
    if not R.get('pistol'):
        HG = handguard(P, spec, bz, R)
        BM = barrel_and_muzzle(P, spec, bz, R, HG)
        sights(P, spec, bz, R, HG)
        stock(P, spec, bz, R)
        grip_and_trigger(P, spec, bz, R)
        magazine(P, spec, bz, R, HG)
        extras(P, spec, bz, R, HG)
        oy = spec.get('optic_y', min(-0.02, R['rb'] - 0.09))
        P.sockets.setdefault('socket_optic', (0, oy, R['rail_top']))
        P.sockets['socket_muzzle'] = (0, BM['muzzle'], bz)
        P.sockets['socket_under'] = (0, HG['under_y'], HG.get('under_z', HG['bottom']))
        P.sockets.setdefault('socket_mag', (0, R['my'], R['mwz']))
        P.sockets['socket_offhand'] = (0, HG['offhand_y'], HG['bottom'])
        P.sockets['socket_side'] = HG['side']; P.rot['socket_side'] = SIDE_ROT
    for k, v in spec.get('sockets', {}).items():
        P.sockets[k] = tuple(v)
    obj, empties = finish(P.objs, spec['id'], P.sockets, do_bake=do_bake, rots=P.rot)
    return obj, empties + [ground_pose(obj)]


# ----------------------------------------------------------------------------------------- attachments
def _attach_mats():
    return materials({'finish': {'wear': 0.4, 'dirt': 0.35, 'furniture': 'polymer', 'furniture_color': 'polymer'}})


def build_attachment(name, do_bake=True):
    """Attachment mesh with its origin at its mount point (same axes as the guns). -> (mesh, [])."""
    m = _attach_mats(); P = Parts(m)
    if name == 'red_dot':
        # clamp on the rail, squat housing, tinted lens with a glowing dot, brightness knob
        P.add(box((0, 0, 0.004), (0.026, 0.036, 0.008), m['metal'], bevel=0.002, name='clamp'))
        P.add(box((0.016, 0, 0.004), (0.006, 0.02, 0.008), m['steel'], bevel=0.0015, name='screw'))
        P.add(side([(0.022, 0.008), (-0.022, 0.008), (-0.024, 0.026), (-0.016, 0.044), (0.018, 0.044), (0.022, 0.03)], 0.03, m['metal'], bevel=0.003, segs=2, name='hood'))
        P.add(extrude(rrect(0.022, 0.024, 0.006, 0.03), -0.0225, -0.019, m['glass'], 'y', bevel=0, name='lens'))
        P.add(extrude(rrect(0.022, 0.024, 0.006, 0.03), 0.018, 0.0225, m['glass'], 'y', bevel=0, name='lens2'))
        P.add(sphere((0, 0.016, 0.03), 0.0022, m['lens'], segs=8, rings=4, name='dot'))
        P.add(cyl((-0.017, 0.004, 0.026), 0.006, 0.008, m['dark'], rot=(0, 90, 0), name='knob'))
    elif name == 'scope_4x':
        r = 0.0135
        P.add(ycyl(-0.1, 0.1, r, m['metal'], z=0.04, segs=12, bevel=0, name='tube'))
        P.add(ycyl(-0.165, -0.1, 0.022, m['metal'], z=0.04, segs=12, r2=r, name='bell'))
        P.add(ycyl(0.1, 0.13, r, m['metal'], z=0.04, segs=12, r2=0.019, bevel=0, name='eyebell'))
        P.add(ycyl(0.13, 0.155, 0.019, m['rubber'], z=0.04, segs=12, name='eyecup'))
        P.add(ycyl(-0.1665, -0.164, 0.0195, m['glass'], z=0.04, segs=12, bevel=0, name='objlens'))
        P.add(cyl((0, -0.005, 0.04 + r + 0.006), 0.009, 0.014, m['metal'], bevel=0, name='turret'))
        P.add(cyl((-(r + 0.006), -0.005, 0.04), 0.009, 0.014, m['metal'], rot=(0, 90, 0), bevel=0, name='turret2'))
        P.add(box((0, -0.005, 0.04), (0.03, 0.03, 0.026), m['metal'], bevel=0.004, name='saddle'))
        for y in (-0.06, 0.06):
            P.add(box((0, y, 0.0045), (0.026, 0.02, 0.009), m['metal'], bevel=0, name='ringbase'))
            P.add(box((0, y, 0.016), (0.012, 0.018, 0.016), m['metal'], bevel=0, name='ringpost'))
            P.add(ycyl(y - 0.009, y + 0.009, r + 0.004, m['metal'], z=0.04, segs=12, bevel=0, name='ring'))
    elif name == 'suppressor':
        L, r = 0.17, 0.02
        P.add(ycyl(-0.03, 0.0, 0.014, m['metal'], r2=None, name='mount'))
        P.add(ycyl(-L, -0.022, r, m['metal'], segs=12, name='can'))
        P.add(ycyl(-0.03, -0.018, r, m['metal'], r2=0.015, name='rearcone'))
        P.add(ycyl(-L - 0.006, -L + 0.002, r - 0.003, m['metal'], name='endcap'))
        P.add(ycyl(-L - 0.0066, -L - 0.004, 0.006, m['dark'], bevel=0, name='bore'))
        P.add(blocks([((math.cos(a) * (r + 0.0006), -0.045, math.sin(a) * (r + 0.0006)), (0.003, 0.012, 0.003))
                      for a in [math.radians(30 * i) for i in range(12)]], m['steel'], name='wrench'))
    elif name == 'foregrip':
        P.add(box((0, 0, -0.004), (0.024, 0.034, 0.008), m['metal'], bevel=0.002, name='clamp'))
        P.add(side([(-0.017, -0.006), (0.017, -0.006), (0.014, -0.1), (0.004, -0.108), (-0.012, -0.106), (-0.016, -0.1)], 0.028,
                   m['furn'], bevel=0.004, segs=2, rot=-6, name='grip'))
        P.add(blocks([((0, 0.0 + 0.002 * i, -0.03 - i * 0.018), (0.0295, 0.036, 0.004)) for i in range(4)], m['dark'], name='rings'))
    elif name == 'ext_mag_rifle':
        mg = json.load(open(os.path.join(SPEC_DIR, 'ridgeback.json'))).get('magazine', {})
        L = mg.get('length', 0.19) * 1.5; d = mg.get('depth', 0.062); t = mg.get('thick', 0.024); curve = mg.get('curve', 24) * 1.35
        # same curve start as the rifle's own mag, a hair bigger, so it fully covers it when mounted
        st = curve_stations(0, 0.02, L + 0.02, curve, t / 2 + 0.0012, d / 2 + 0.0012, n=8)
        # below the rifle mag's own base plate the body steps out so the plate stays hidden inside it
        cut = (mg.get('length', 0.19) + 0.02) / (L + 0.02) * 8
        st = [(y, z, a, hx + (0.0045 if k > cut - 0.6 else 0), hd + (0.0075 if k > cut - 0.6 else 0)) for k, (y, z, a, hx, hd) in enumerate(st)]
        P.add(sweep(st, m['furn'], name='mag'))
        stt = curve_stations(0, 0.02, L + 0.02, curve, t / 2 + 0.003, d / 4, n=8)
        P.add(sweep(stt[1:-1], m['furn'], bevel=0.0012, name='rib'))
        ey, ez, a = stt[-1][:3]
        P.add(sweep([(ey + math.sin(a) * 0.004, ez + math.cos(a) * 0.004, a, t / 2 + 0.004, d / 2 + 0.005),
                     (ey - math.sin(a) * 0.01, ez - math.cos(a) * 0.01, a, t / 2 + 0.004, d / 2 + 0.007)], m['metal'], name='base'))
        P.add(blocks([((-(t / 2 + 0.0015), ey * 0.3, -0.06 - 0.03 * i), (0.002, 0.02, 0.004)) for i in range(3)], m['dark'], name='window'))
    elif name == 'torch':
        P.add(box((0, 0, -0.004), (0.024, 0.03, 0.008), m['metal'], bevel=0.002, name='clamp'))
        P.add(box((0, 0, -0.012), (0.014, 0.02, 0.01), m['metal'], bevel=0.002, name='arm'))
        P.add(ycyl(-0.04, 0.055, 0.0125, m['metal'], z=-0.028, name='body'))
        P.add(ycyl(-0.075, -0.04, 0.019, m['metal'], z=-0.028, r2=0.0125, name='head'))
        P.add(ycyl(-0.0765, -0.074, 0.016, m['lens'], z=-0.028, bevel=0, name='lens'))
        P.add(ycyl(0.055, 0.065, 0.01, m['rubber'], z=-0.028, name='tailcap'))
        P.add(blocks([((0, -0.01 + 0.012 * i, -0.028), (0.0262, 0.004, 0.0262)) for i in range(4)], m['dark'], name='knurl'))
    elif name == 'holo':
        # holographic sight: low box body with the battery bay behind, a big square window in a hood, red ring
        P.add(box((0, 0, 0.004), (0.028, 0.05, 0.008), m['metal'], bevel=0.002, name='clamp'))
        P.add(box((0.016, 0.01, 0.004), (0.006, 0.016, 0.008), m['steel'], bevel=0.0015, name='lever'))
        P.add(box((0, 0.002, 0.015), (0.034, 0.058, 0.014), m['metal'], bevel=0.003, name='body'))
        P.add(box((0, 0.024, 0.026), (0.026, 0.016, 0.012), m['metal'], bevel=0.003, name='battery'))
        for sx in (-1, 1):
            P.add(box((sx * 0.0155, -0.012, 0.037), (0.004, 0.026, 0.032), m['metal'], bevel=0.0012, name='post'))
        P.add(box((0, -0.012, 0.0545), (0.035, 0.026, 0.005), m['metal'], bevel=0.0015, name='hood'))
        P.add(box((0, -0.02, 0.037), (0.027, 0.0016, 0.03), m['glass'], bevel=0, name='window'))
        P.add(blocks([((0, -0.019, 0.037), (0.008, 0.001, 0.0016)), ((0, -0.019, 0.037), (0.0016, 0.001, 0.008))], m['lens'], name='ring'))
        P.add(blocks([((sx * 0.006, 0.033, 0.027), (0.006, 0.002, 0.004)) for sx in (-1, 1)], m['rubber'], name='buttons'))
    elif name == 'scope_8x':
        # long-range scope: long tube, big objective bell with a sunshade, tall turrets, parallax knob, high rings
        r, cz = 0.015, 0.048
        P.add(ycyl(-0.14, 0.12, r, m['metal'], z=cz, segs=10, bevel=0, name='tube'))
        P.add(ycyl(-0.215, -0.14, 0.028, m['metal'], z=cz, segs=10, r2=r, name='bell'))
        P.add(ycyl(-0.275, -0.215, 0.0285, m['metal'], z=cz, segs=10, bevel=0, name='shade'))
        P.add(ycyl(-0.2765, -0.273, 0.026, m['glass'], z=cz, segs=10, bevel=0, name='objlens'))
        P.add(ycyl(0.12, 0.15, r, m['metal'], z=cz, segs=10, r2=0.021, bevel=0, name='eyebell'))
        P.add(ycyl(0.15, 0.18, 0.021, m['rubber'], z=cz, segs=10, name='eyecup'))
        P.add(box((0, -0.01, cz), (0.034, 0.04, 0.03), m['metal'], bevel=0.004, name='saddle'))
        P.add(cyl((0, -0.01, cz + 0.026), 0.011, 0.022, m['metal'], bevel=0, name='turret'))
        P.add(cyl((-0.026, -0.01, cz), 0.011, 0.022, m['metal'], rot=(0, 90, 0), bevel=0, name='turret2'))
        P.add(cyl((0.026, -0.01, cz), 0.013, 0.016, m['metal'], rot=(0, 90, 0), segs=10, bevel=0, name='parallax'))
        P.add(ycyl(0.085, 0.105, r + 0.003, m['rubber'], z=cz, segs=10, bevel=0, name='power'))
        for y in (-0.085, 0.06):
            P.add(box((0, y, 0.0045), (0.028, 0.022, 0.009), m['metal'], bevel=0, name='ringbase'))
            P.add(box((0, y, 0.02), (0.014, 0.02, 0.024), m['metal'], bevel=0, name='ringpost'))
            P.add(ycyl(y - 0.01, y + 0.01, r + 0.004, m['metal'], z=cz, segs=10, bevel=0, name='ring'))
    elif name == 'pistol_suppressor':
        L, r = 0.13, 0.0155
        P.add(ycyl(-0.02, 0.0, 0.009, m['metal'], name='mount'))
        P.add(ycyl(-L, -0.016, r, m['metal'], segs=10, name='can'))
        P.add(ycyl(-0.022, -0.012, r, m['metal'], r2=0.01, segs=10, name='rearcone'))
        P.add(ycyl(-L - 0.005, -L + 0.002, r - 0.0025, m['metal'], segs=10, name='endcap'))
        P.add(ycyl(-L - 0.0056, -L - 0.004, 0.005, m['dark'], bevel=0, name='bore'))
        P.add(blocks([((0, -0.04 - 0.022 * i, r + 0.0004), (0.006, 0.012, 0.002)) for i in range(4)], m['dark'], name='flats'))
    elif name == 'compensator':
        L, r = 0.05, 0.0135
        P.add(ycyl(-L, 0.002, r, m['metal'], name='comp'))
        P.add(blocks([((0, -L * (i + 0.7) / 3.4, r - 0.001), (r * 0.9, 0.006, 0.004)) for i in range(3)], m['dark'], name='ports'))
        P.add(blocks([((sx * (r - 0.001), -L * 0.7, 0), (0.004, 0.012, r * 0.9)) for sx in (-1, 1)], m['dark'], name='sideports'))
        P.add(ycyl(-L - 0.0006, -L + 0.004, 0.006, m['dark'], bevel=0, name='bore'))
    elif name == 'muzzle_brake':
        L, bw, bh = 0.062, 0.032, 0.026
        P.add(ycyl(-0.01, 0.002, 0.011, m['metal'], name='collar'))
        P.add(box((0, -0.01 - L / 2, 0), (bw, L, bh), m['metal'], bevel=0.004, segs=2, name='brake'))
        P.add(blocks([((sx * (bw / 2 + 0.0008), -0.01 - L * (i + 0.6) / 3.4, 0), (0.002, L * 0.16, bh * 0.62)) for i in range(3) for sx in (-1, 1)],
                     m['dark'], name='ports'))
        P.add(ycyl(-0.0106 - L, -0.006 - L, 0.006, m['dark'], bevel=0, name='bore'))
    elif name == 'angled_grip':
        # angled foregrip: a wedge that ramps down to the front, thumb shelf at the back
        P.add(box((0, 0, -0.004), (0.024, 0.06, 0.008), m['metal'], bevel=0.002, name='clamp'))
        P.add(side([(-0.036, -0.006), (0.032, -0.006), (0.032, -0.013), (-0.018, -0.044), (-0.032, -0.045), (-0.038, -0.036)], 0.026,
                   m['furn'], bevel=0.004, segs=2, name='wedge'))
        P.add(blocks([((sx * 0.0135, -0.012 - 0.012 * i, -0.022 - 0.006 * i), (0.0016, 0.006, 0.01)) for i in range(3) for sx in (-1, 1)],
                     m['dark'], name='ribs'))
    elif name == 'bipod':
        # folded bipod: clamp and pivot block, two two-piece legs folded forward under the barrel, rubber feet
        P.add(box((0, 0, -0.005), (0.034, 0.03, 0.01), m['metal'], bevel=0.002, name='clamp'))
        P.add(box((0, -0.004, -0.017), (0.04, 0.024, 0.014), m['metal'], bevel=0.003, name='pivot'))
        P.add(box((0.022, 0.004, -0.008), (0.006, 0.012, 0.008), m['steel'], bevel=0.0015, name='lever'))
        for sx in (-1, 1):
            P.add(ycyl(-0.12, -0.004, 0.0062, m['metal'], x=sx * 0.013, z=-0.024, segs=8, name='leg'))
            P.add(ycyl(-0.175, -0.11, 0.0046, m['steel'], x=sx * 0.013, z=-0.024, segs=6, name='leg2'))
            P.add(box((sx * 0.013, -0.182, -0.024), (0.014, 0.018, 0.014), m['rubber'], bevel=0.002, name='foot'))
        P.add(ycyl(-0.06, -0.01, 0.003, m['steel'], z=-0.031, segs=6, bevel=0, name='spring'))
    elif name == 'laser':
        # laser module: clamp, body with twin apertures (visible red laser, IR emitter), pressure pad at the back
        P.add(box((0, 0, -0.004), (0.024, 0.03, 0.008), m['metal'], bevel=0.002, name='clamp'))
        P.add(box((0, 0, -0.011), (0.014, 0.02, 0.008), m['metal'], bevel=0.002, name='arm'))
        P.add(box((0, -0.006, -0.027), (0.028, 0.064, 0.024), m['metal'], bevel=0.004, segs=2, name='body'))
        P.add(ycyl(-0.041, -0.037, 0.0055, m['lens'], x=-0.006, z=-0.027, bevel=0, name='laser'))
        P.add(ycyl(-0.041, -0.037, 0.0055, m['glass'], x=0.006, z=-0.027, bevel=0, name='ir'))
        P.add(box((0, 0.028, -0.027), (0.02, 0.006, 0.016), m['rubber'], bevel=0.002, name='pad'))
        P.add(blocks([((sx * 0.0146, -0.012, -0.027), (0.002, 0.006, 0.006)) for sx in (-1, 1)], m['steel'], name='knobs'))
    elif name == 'heartbeat_sensor':
        # heartbeat sensor: a rugged scanner box on an arm, its glowing green screen faces the shooter (+Y) and is
        # tilted towards the sky once the side socket turns it onto the rail; a ribbed sensor head points forward
        m2 = dict(m); m2['screen'] = M.make('eyes_glow', 'screen', '#2bd96a', wear=0, dirt=0, emit=3.0)
        parts = []
        parts.append(box((0, 0, -0.004), (0.024, 0.03, 0.008), m['metal'], bevel=0.002, name='clamp'))
        parts.append(box((0, 0.004, -0.016), (0.014, 0.022, 0.018), m['metal'], bevel=0.002, name='arm'))
        parts.append(box((0, 0.004, -0.05), (0.05, 0.036, 0.054), m['furn'], bevel=0.005, segs=2, name='body'))
        parts.append(box((0, 0.0225, -0.05), (0.04, 0.003, 0.042), m['dark'], bevel=0, name='bezel'))
        parts.append(box((0, 0.0237, -0.05), (0.034, 0.0016, 0.036), m2['screen'], bevel=0, name='screen'))
        parts.append(blocks([((0, 0.0247, -0.05 + dz), (0.03, 0.0008, 0.0012)) for dz in (-0.009, 0.0, 0.009)] +
                            [((0, 0.0247, -0.05), (0.0012, 0.0008, 0.03))], m['dark'], name='grid'))
        parts.append(ycyl(-0.03, -0.014, 0.015, m['rubber'], z=-0.05, segs=10, name='head'))
        parts.append(blocks([((0, -0.022 - 0.004 * i, -0.05), (0.033, 0.0016, 0.033)) for i in range(2)], m['dark'], name='headribs'))
        for x, z in ((0.018, -0.022), (-0.018, -0.022)):
            parts.append(box((x, 0.004, z), (0.008, 0.03, 0.006), m['rubber'], bevel=0.0015, name='bumper'))
        tilt = Matrix.Translation((0, 0, -0.02)) @ Matrix.Rotation(math.radians(45), 4, 'Z') @ Matrix.Translation((0, 0, 0.02))
        for o in parts[1:]:
            o.data.transform(tilt)
        for o in parts:
            P.add(o)
    elif name == 'drum_rifle':
        # drum magazine: a straight feed neck that fits the rifle well, then a fat drum with a winding key
        # the neck follows the Ridgeback mag's curve a hair bigger and the drum swallows the rest of it, so the
        # gun's own mag never shows through when this is fitted
        mg = json.load(open(os.path.join(SPEC_DIR, 'ridgeback.json'))).get('magazine', {})
        t, d = mg.get('thick', 0.024), mg.get('depth', 0.062)
        L = mg.get('length', 0.19) + 0.02
        P.add(sweep(curve_stations(0, 0.02, L, mg.get('curve', 24), t / 2 + 0.0012, d / 2 + 0.0012, n=8)[:5], m['furn'], name='neck'))
        cy, cz, R = -0.04, -0.13, 0.072
        P.add(cyl((0, cy, cz), R, 0.056, m['furn'], rot=(0, 90, 0), segs=16, bevel=0.003, name='drum'))
        for sx in (-1, 1):
            P.add(cyl((sx * 0.029, cy, cz), R - 0.008, 0.004, m['dark'], rot=(0, 90, 0), segs=16, bevel=0, name='cover'))
        P.add(cyl((0.034, cy, cz), 0.014, 0.01, m['metal'], rot=(0, 90, 0), name='hub'))
        P.add(box((0.041, cy, cz), (0.006, 0.034, 0.008), m['steel'], bevel=0.0015, name='key'))
        P.add(blocks([((0, cy + math.sin(a) * (R + 0.001), cz + math.cos(a) * (R + 0.001)), (0.05, 0.004, 0.004))
                      for a in [math.radians(40 + 35 * i) for i in range(8)]], m['dark'], name='ribs'))
    elif name == 'ext_mag_pistol':
        # extended pistol mag: a sleeve that carries on down the grip line, with its own baseplate
        ga = json.load(open(os.path.join(SPEC_DIR, 'warden.json'))).get('grip', {}).get('angle', 17)   # follows the sidearm's grip rake
        c, sn = math.cos(math.radians(ga)), math.sin(math.radians(ga))
        P.add(side([(-0.022, 0.004), (0.022, 0.004), (0.02, -0.048), (-0.02, -0.048)], 0.027, m['furn'], bevel=0.003, rot=ga, name='sleeve'))
        P.add(blocks([((sx * 0.0137, 0.0, -0.02), (0.0014, 0.02, 0.03)) for sx in (-1, 1)], m['dark'], name='grip'))
        P.add(box((0.054 * sn, 0, -0.054 * c), (0.03, 0.05, 0.009), m['metal'], bevel=0.002, rot=(ga, 0, 0), name='baseplate'))
    elif name == 'ext_mag_sniper':
        # extended bolt-rifle box mag: straight, steel body, polymer base pad, witness holes
        t, d, L = 0.038, 0.09, 0.12
        P.add(sweep(curve_stations(0, 0.02, L, 0, t / 2, d / 2, n=1), m['dark'], name='mag'))
        P.add(sweep([(0, 0.02 - L + 0.004, 0, t / 2 + 0.003, d / 2 + 0.004), (0, 0.02 - L - 0.012, 0, t / 2 + 0.003, d / 2 + 0.006)],
                    m['furn'], name='base'))
        P.add(blocks([((-(t / 2 + 0.0008), 0.01, -0.02 - 0.018 * i), (0.002, 0.006, 0.006)) for i in range(4)], m['steel'], name='holes'))
    elif name in ('barrel_long', 'barrel_short', 'barrel_heavy'):
        # origin: the handguard's front face on the bore. Every barrel is made 0.2 m long with nothing on it that a stretch
        # would spoil: the game sets its length from the gun's own barrel (client/gun-parts.ts).
        L = 0.2
        r = {'barrel_long': 0.0092, 'barrel_short': 0.0105, 'barrel_heavy': 0.0155}[name]
        P.add(ycyl(-L, 0.03, r, m['metal'], segs=12, name='barrel'))
        P.add(ycyl(-0.05, 0.004, r + 0.0035, m['metal'], segs=12, name='shoulder'))
        P.add(ycyl(-L - 0.001, -L + 0.03, r + 0.002, m['steel'], segs=12, name='crown'))
        P.add(ycyl(-L - 0.0016, -L + 0.004, 0.006, m['dark'], bevel=0, name='bore'))
        if name == 'barrel_long':
            P.add(box((0, -0.1, 0), (r * 2.7, 0.022, r * 3.1), m['metal'], bevel=0.0025, name='gasblock'))
        elif name == 'barrel_short':
            # a vented heat shield over most of it
            P.add(ycyl(-L * 0.78, -0.03, r + 0.0065, m['dark'], segs=12, name='shield'))
            P.add(blocks([((math.cos(a) * (r + 0.006), -0.055 - i * 0.03, math.sin(a) * (r + 0.006)), (0.005, 0.016, 0.005))
                          for i in range(4) for a in [math.radians(k * 45) for k in range(8)]], m['metal'], name='vents'))
        else:
            P.add(blocks([((math.cos(a) * r, -0.115, math.sin(a) * r), (0.004, 0.1, 0.004)) for a in [math.radians(30 + 60 * k) for k in range(6)]],
                         m['dark'], name='flutes'))
    elif name in ('stock_light', 'stock_heavy', 'stock_tactical'):
        # origin: the receiver's back face on the stock's line
        if name == 'stock_light':
            stock(P, {'stock': {'style': 'skeleton', 'length': 0.21, 'height': 0.112}}, 0, {'rb': 0.0, 'stock_z': 0.0, 'lb': -0.05})
        elif name == 'stock_heavy':
            stock(P, {'stock': {'style': 'fixed', 'length': 0.27, 'height': 0.132, 'comb': 0.018, 'grip_drop': 0.05, 'cheek': True, 'monopod': True, 'sling': True}},
                  0, {'rb': 0.0, 'stock_z': 0.0, 'lb': -0.05})
        else:
            z, s1 = 0.0, 0.235
            P.add(ycyl(-0.004, 0.17, 0.0155, m['metal'], z=z, name='tube'))
            P.add(ycyl(-0.002, 0.011, 0.02, m['metal'], z=z, name='castle'))
            P.add(side([(0.07, z + 0.02), (0.09, z + 0.03), (s1, z + 0.03), (s1, z + 0.004), (0.12, z - 0.022), (0.07, z - 0.02)], 0.046, m['furn'], bevel=0.004, segs=2, name='comb'))
            P.add(side([(s1 - 0.03, z + 0.012), (s1, z + 0.012), (s1, z - 0.1), (s1 - 0.026, z - 0.1)], 0.036, m['furn'], bevel=0.004, segs=2, name='post'))
            P.add(side([(0.11, z - 0.02), (0.128, z - 0.02), (s1 - 0.02, z - 0.082), (s1 - 0.02, z - 0.1)], 0.026, m['furn'], bevel=0.003, name='strut'))
            P.add(blocks([((sx * 0.0236, 0.15, z + 0.012), (0.002, 0.07, 0.012)) for sx in (-1, 1)], m['dark'], name='inset'))
            P.add(side([(s1, z + 0.032), (s1 + 0.016, z + 0.032), (s1 + 0.018, z - 0.03), (s1 + 0.012, z - 0.102), (s1, z - 0.102)], 0.046, m['rubber'], bevel=0.003, name='pad'))
    elif name in ('grip_rubber', 'grip_quick'):
        # origin: the receiver's underside straight above the palm (the gun's own origin, lifted to its lower face)
        rub = name == 'grip_rubber'
        ga, gl, gd, gw = (20, 0.118, 0.04, 0.034) if rub else (10, 0.1, 0.034, 0.028)
        pr = [(-gd / 2, 0.006), (gd / 2 + 0.008, 0.006), (gd / 2 + 0.004, -0.012), (gd / 2 + 0.003, -gl + 0.006), (gd / 2 - 0.006, -gl),
              (-gd / 2 + 0.002, -gl), (-gd / 2 - 0.004, -gl + 0.01), (-gd / 2 - 0.001, -gl * 0.72), (-gd / 2 - 0.006, -gl * 0.58), (-gd / 2 - 0.001, -gl * 0.45),
              (-gd / 2 - 0.006, -gl * 0.31), (-gd / 2, -gl * 0.18)]
        P.add(side(pr, gw, m['rubber' if rub else 'furn'], rot=ga, bevel=0.004, segs=2, name='grip'))
        n = 5 if rub else 3
        for sx in (-1, 1):
            for i in range(n):
                zz = -gl * 0.24 - i * gl * 0.13 * (1 if rub else 1.5)
                P.add(extrude([(-gd / 2 + 0.006, zz), (gd / 2 - 0.003, zz + 0.004), (gd / 2 - 0.003, zz - 0.002), (-gd / 2 + 0.006, zz - 0.006)],
                              sx * (gw / 2 - 0.0005), sx * (gw / 2 + 0.0012), m['dark'], 'x', bevel=0, rot=ga, name='rib'))
        if not rub:
            P.add(side([(-gd / 2 - 0.002, -gl + 0.002), (gd / 2 + 0.004, -gl + 0.002), (gd / 2 + 0.004, -gl - 0.008), (-gd / 2 - 0.008, -gl - 0.008)], gw + 0.004, m['metal'], rot=ga, bevel=0.002, name='plate'))
    else:
        raise ValueError('attachment ' + name)
    obj, _ = finish(P.objs, name, {}, size=256, do_bake=do_bake)
    if ATTACHMENT_INV[name]['mount'] in ('muzzle', 'barrel'):
        # the flash and smoke move to the end of a can, brake or comp: chain VFX to this instead of the gun's socket
        return obj, [_empty('socket_muzzle', (0.0, min(v.co.y for v in obj.data.vertices), 0.0), obj)]
    return obj, []


from .gun_inv import ATTACHMENTS, ATTACHMENT_INV  # noqa: E402  (pure data, no bpy: the library and gates read it too)


# ----------------------------------------------------------------------------------------- CLI
def export(obj, empties, path):
    from .export import glb
    os.makedirs(os.path.dirname(path), exist_ok=True)
    glb(path, [obj] + empties, animations=False)
    print('[guns] %s  tris=%d  %.0f KB  sockets=%s' % (os.path.basename(path), tri_count(obj), os.path.getsize(path) / 1024,
                                                     ','.join(e.name for e in empties)))


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    out = DEFAULT_OUT
    if '--out' in argv:
        i = argv.index('--out'); out = argv[i + 1]; del argv[i:i + 2]
    do_att = '--attachments' in argv
    argv = [a for a in argv if a != '--attachments']
    for path in argv:
        spec = json.load(open(path))
        reset()
        obj, emp = build_gun(spec)
        export(obj, emp, os.path.join(out, spec['id'] + '.glb'))
    if do_att:
        for name in ATTACHMENTS:
            reset()
            obj, emp = build_attachment(name)
            export(obj, emp, os.path.join(out, 'attachments', name + '.glb'))


if __name__ == '__main__':
    main()
