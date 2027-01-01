"""People for Eclipse Realms in Unreal, finer than the browser's: the dead and the townsfolk.

MakeHuman's CC0 body and skin photographs (through the Warfare Forge's own body, skeleton and clips), sculpted
here (ribs, wounds to the bone), dressed in draped cloth, and baked to one 4K set a figure. The skeleton and the
clip names are the ones the game already uses, so a figure takes the old one's place.

    PY=/tmp/bpyenv/bin/python          # Blender as a module; set up as in scripts/warfare-forge/README.md
    FORGE_MH_ASSETS=/tmp/mhassets/sys SCANS=/tmp/scans $PY scripts/realms-unreal/people.py <who> --look out.png
    ... people.py <who> --out <folder>     # bake and write <who>.glb

SCANS holds Poly Haven's CC0 pictures at 2k as <name>_col.jpg and <name>_rough.jpg (Diffuse and Rough): rough_linen, hessian_230,
brown_leather, caban, rusty_metal_02, fabric_leather_02. FORGE_MH_ASSETS is MakeHuman's system pack; its skins02 pack lies beside it.
"""
import argparse, math, os, random, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'warfare-forge'))
import bpy
from mathutils import Vector, noise
from forge import anim, bake, body as bodymod, cloth, gear, rig as rigmod, stage, util
from forge.character import REGION_OF

SCANS = os.environ.get('SCANS', '/tmp/scans')
MH = os.environ.get('FORGE_MH_ASSETS', '/tmp/mhassets/sys')


# --- materials -------------------------------------------------------------------------------------------------

class Nodes:
    """Just enough shorthand over Blender's shader nodes."""
    def __init__(self, name):
        self.m = bpy.data.materials.new(name); self.m.use_nodes = True
        self.t = self.m.node_tree; self.t.nodes.clear()
        self.bsdf = self.n('BsdfPrincipled'); out = self.n('OutputMaterial')
        self.t.links.new(self.bsdf.outputs[0], out.inputs[0])
        self.obj = self.n('TexCoord').outputs['Object']

    def n(self, kind, **kw):
        x = self.t.nodes.new('ShaderNode' + kind)
        for k, v in kw.items():
            setattr(x, k, v)
        return x

    def put(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, sock)
        elif sock.type == 'RGBA' and len(v) == 3:
            sock.default_value = (*v, 1)
        else:
            sock.default_value = v

    def math(self, op, a, b=0.0, clamp=False):
        x = self.n('Math', operation=op, use_clamp=clamp); self.put(x.inputs[0], a); self.put(x.inputs[1], b)
        return x.outputs[0]

    def mix(self, f, a, b, mode='MIX'):
        x = self.n('Mix', data_type='RGBA', blend_type=mode)
        self.put(x.inputs[0], f); self.put(x.inputs[6], a); self.put(x.inputs[7], b)
        return x.outputs[2]

    def ramp(self, v, lo, hi, a=0.0, b=1.0):
        x = self.n('MapRange', interpolation_type='SMOOTHSTEP')
        for i, k in enumerate((v, lo, hi, a, b)):
            self.put(x.inputs[i], k)
        return x.outputs[0]

    def noise(self, scale, detail=5, rough=0.6, seed=0.0):
        mp = self.n('Mapping'); self.put(mp.inputs[0], self.obj); mp.inputs[1].default_value = (seed, seed * 1.7, seed * 0.3)
        x = self.n('TexNoise'); self.put(x.inputs['Vector'], mp.outputs[0])
        x.inputs['Scale'].default_value = scale; x.inputs['Detail'].default_value = detail; x.inputs['Roughness'].default_value = rough
        return x.outputs[0]

    def image(self, path, raw=False, tile=None, uv=None):
        im = bpy.data.images.load(path, check_existing=True)
        if raw:
            im.colorspace_settings.name = 'Non-Color'
        x = self.n('TexImage', image=im)
        if tile:
            x.projection = 'BOX'; x.projection_blend = 0.25
            mp = self.n('Mapping'); self.put(mp.inputs[0], self.obj); mp.inputs[3].default_value = (1 / tile,) * 3
            self.put(x.inputs[0], mp.outputs[0])
        if uv:
            self.put(x.inputs[0], self.n('UVMap', uv_map=uv).outputs[0])
        return x.outputs[0]

    def attr(self, name):
        return self.n('Attribute', attribute_name=name).outputs['Fac']

    def grey(self, c):
        x = self.n('RGBToBW'); self.put(x.inputs[0], c); return x.outputs[0]

    def bump(self, h, dist, strength=1.0, under=None):
        x = self.n('Bump'); x.inputs['Distance'].default_value = dist; x.inputs['Strength'].default_value = strength
        self.put(x.inputs['Height'], h)
        if under is not None:
            self.put(x.inputs['Normal'], under)
        return x.outputs[0]

    def done(self, col, rough, normal=None, metal=0.0):
        self.put(self.bsdf.inputs['Base Color'], col); self.put(self.bsdf.inputs['Roughness'], rough)
        self.put(self.bsdf.inputs['Metallic'], metal)
        if normal is not None:
            self.put(self.bsdf.inputs['Normal'], normal)
        return self.m


def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def scan(name, tile, tint, k=1.0, dirt=0.7, blood=0.0, metal=0.0, hem=0.35, rough=(0.7, 1.0)):
    """A photographed cloth, leather or metal: its own light and dark, our dye over it, dirt from the ground up."""
    g = Nodes(name)
    f = lambda s: os.path.join(SCANS, f'{name.split(":")[-1]}_{s}.jpg')
    pic = g.grey(g.image(f('col'), tile=tile))
    from PIL import Image
    mean = (np.asarray(Image.open(f('col')).convert('L').resize((64, 64))) / 255.0 ** 1).mean() ** 2.2
    col = g.mix(1.0, rgb(tint), g.math('POWER', g.math('MULTIPLY', pic, k / mean), 1.0 if mean < 0.3 else 1.6), 'MULTIPLY')
    col = g.mix(g.ramp(g.noise(5, seed=3), 0.35, 0.75, 0, 0.45), col, g.mix(1.0, col, (0.55, 0.5, 0.42), 'MULTIPLY'))  # unevenly faded
    sep = g.n('SeparateXYZ'); g.put(sep.inputs[0], g.obj)
    low = g.ramp(g.math('ADD', sep.outputs[2], g.math('MULTIPLY', g.noise(9), 0.5)), hem, hem + 0.5, 1, 0)
    stain = g.math('MULTIPLY', g.math('MAXIMUM', low, g.ramp(g.noise(7, seed=8), 0.55, 0.72)), dirt)
    col = g.mix(stain, col, rgb('#1d150d'))
    if blood:
        b = g.math('MULTIPLY', g.ramp(g.noise(6, 8, 0.7, seed=21), 0.56, 0.62), blood)
        col = g.mix(b, col, rgb('#2c0504'))
    r = g.ramp(g.image(f('rough'), True, tile=tile), 0, 1, *rough)
    nrm = g.bump(pic, 0.0016, 0.7)
    nrm = g.bump(g.noise(38, 4), 0.003, 0.35, nrm)
    return g.done(col, r, nrm, metal)


def skin(name, tone, dead=0.0, grime=0.4, photo='old_caucasian_male/old_lightskinned_male_diffuse.png', char=0.0):
    """MakeHuman's CC0 skin photograph. `dead` drains it: grey-green, bruised, veined, black at the hands and feet.
    The sculpt's masks (`wound`, `bone`, `deep`) open it to flesh and bone."""
    g = Nodes(name)
    pic = g.image(os.path.join(MH, 'skins', photo), uv='mh_uv')
    col = g.mix(1.0, pic, rgb(tone), 'MULTIPLY')
    fine = g.noise(260, 3); mid = g.noise(34, 6)
    rough = g.ramp(mid, 0.3, 0.7, 0.42, 0.62)
    nrm = g.bump(g.grey(pic), 0.004, 0.6)
    nrm = g.bump(fine, 0.0006, 0.5, nrm)
    if dead:
        hsv = g.n('HueSaturation'); hsv.inputs['Saturation'].default_value = 0.42; g.put(hsv.inputs['Color'], col)
        col = g.mix(1.0, hsv.outputs[0], rgb('#8b8d7c'), 'MULTIPLY')
        col = g.mix(g.ramp(g.noise(6, 7, seed=4), 0.48, 0.66, 0, 0.75), col, rgb('#2b1a1f'))        # old bruising
        col = g.mix(g.ramp(g.noise(11, 7, seed=9), 0.52, 0.7, 0, 0.6), col, rgb('#4a4a2c'))         # rot
        mp = g.n('VectorMath', operation='ADD'); g.put(mp.inputs[0], g.obj)
        nc = g.n('TexNoise'); g.put(nc.inputs['Vector'], g.obj); nc.inputs['Scale'].default_value = 9
        sc = g.n('VectorMath', operation='SCALE'); g.put(sc.inputs[0], nc.outputs[1]); sc.inputs[3].default_value = 0.09
        g.put(mp.inputs[1], sc.outputs[0])
        vo = g.n('TexVoronoi', feature='DISTANCE_TO_EDGE'); g.put(vo.inputs['Vector'], mp.outputs[0]); vo.inputs['Scale'].default_value = 13
        vein = g.math('MULTIPLY', g.ramp(vo.outputs[0], 0.0, 0.035, 1, 0), g.ramp(g.noise(5, seed=14), 0.42, 0.6))
        col = g.mix(g.math('MULTIPLY', vein, 0.38), col, rgb('#2a2230'))
        nrm = g.bump(vein, 0.0008, 0.5, nrm)
        col = g.mix(g.math('MULTIPLY', g.attr('ends'), 0.85), col, rgb('#120e0d'))                   # hands and feet gone black
        nrm = g.bump(g.noise(90, 6, 0.7), 0.0016, 0.6, nrm)                                       # dried, papery
    if char:                                                       # burned: split like a log, raw red in the cracks, ash on top
        nc = g.n('TexNoise'); g.put(nc.inputs['Vector'], g.obj); nc.inputs['Scale'].default_value = 7
        sc = g.n('VectorMath', operation='SCALE'); g.put(sc.inputs[0], nc.outputs[1]); sc.inputs[3].default_value = 0.16
        mp = g.n('VectorMath', operation='ADD'); g.put(mp.inputs[0], g.obj); g.put(mp.inputs[1], sc.outputs[0])
        cr = None
        for size_, wide in ((17, 0.05), (48, 0.06)):
            vo = g.n('TexVoronoi', feature='DISTANCE_TO_EDGE'); g.put(vo.inputs['Vector'], mp.outputs[0]); vo.inputs['Scale'].default_value = size_
            c_ = g.ramp(vo.outputs[0], 0.0, wide, 1, 0); cr = g.math('MAXIMUM', cr, g.math('MULTIPLY', c_, 0.6)) if cr else c_
        burnt = g.math('MULTIPLY', g.ramp(g.noise(4, 7, 0.65, seed=44), 0.3, 0.5), char)
        black = g.mix(g.ramp(g.noise(60, 6, 0.7, seed=5), 0.45, 0.75), rgb('#15110f'), rgb('#3a332e'))
        black = g.mix(g.ramp(g.noise(13, 8, 0.7, seed=61), 0.55, 0.7, 0, 0.8), black, rgb('#8d857a'))     # ash
        black = g.mix(g.math('MULTIPLY', cr, g.ramp(g.noise(5, 3, seed=71), 0.4, 0.6)), black, rgb('#6e1a0a'))
        col = g.mix(burnt, col, black); nrm = g.bump(g.math('MULTIPLY', cr, burnt), -0.004, 0.9, nrm); rough = g.mix(burnt, rough, (0.82,) * 3)
    col = g.mix(g.attr('hollow'), col, g.mix(1.0, col, (0.16, 0.11, 0.1), 'MULTIPLY'))
    col = g.mix(g.ramp(g.noise(16, 7, seed=31), 0.5, 0.72, 0, grime), col, rgb('#1a130c'))
    w, b, d = g.attr('wound'), g.attr('bone'), g.attr('deep')
    edge = g.math('ADD', w, g.math('MULTIPLY', g.math('SUBTRACT', g.noise(55, 6, 0.7), 0.5), 0.55))
    open_ = g.ramp(edge, 0.42, 0.52); rim = g.ramp(edge, 0.12, 0.42)
    fib = g.noise(120, 5, 0.7)
    flesh = g.mix(g.ramp(fib, 0.35, 0.65), rgb('#1f0303'), rgb('#611410'))
    flesh = g.mix(g.ramp(d, 0.3, 0.9), flesh, rgb('#070101'))
    ivory = g.mix(g.ramp(g.noise(70, 7, 0.7), 0.35, 0.7), rgb('#a08c66'), rgb('#4d3620'))
    bare = g.ramp(g.math('ADD', b, g.math('MULTIPLY', g.math('SUBTRACT', g.noise(80, 4), 0.5), 0.5)), 0.45, 0.6)
    flesh = g.mix(bare, flesh, ivory)
    col = g.mix(g.math('MULTIPLY', rim, 0.85), col, rgb('#2a0806'))
    col = g.mix(open_, col, flesh)
    rough = g.mix(open_, rough, g.mix(bare, (0.3,) * 3, (0.6,) * 3))
    nrm = g.bump(g.math('MULTIPLY', open_, g.math('ADD', g.math('MULTIPLY', fib, 0.6), -0.8)), 0.004, 0.9, nrm)
    return g.done(col, rough, nrm)


def glow(name, c, k):
    g = Nodes(name); g.put(g.bsdf.inputs['Emission Color'], rgb(c)); g.bsdf.inputs['Emission Strength'].default_value = k; g.m['glow'] = True
    return g.done(rgb(c), 0.3)


# --- the body --------------------------------------------------------------------------------------------------

class Figure:
    def __init__(self, knobs):
        util.reset()
        self.body, self.J, self.b = bodymod.build_body({'source': 'makehuman', 'mh_proxy': '', **knobs}, tris=90000, name='figure')
        self.rig = rigmod.build_armature(self.J, 'figure_rig'); rigmod.skin(self.body, self.rig)
        self.names = [g.name for g in self.body.vertex_groups]
        self.ref = util.link(bpy.data.objects.new('bare', self.body.data.copy())); self.ref.hide_render = True
        for n in self.names:
            self.ref.vertex_groups.new(name=n)
        self.M = {}; self.hidden = set()
        self.ctx = gear.Ctx(self.J, self.M, self.body, self.b)
        self.ctx.ref, self.ctx.vreg = self.ref, [self.region(v) for v in self.body.data.vertices]
        self.parts = []

    def bone(self, v):
        g = max(v.groups, key=lambda g: g.weight, default=None)
        return self.names[g.group] if g else 'chest'

    def region(self, v):
        return REGION_OF.get(self.bone(v).split('.')[0], 'torso')

    def finer(self, levels=1):
        self.body.modifiers.clear(); self.body.parent = None
        self.body = util.apply_mod(self.body, 'SUBSURF', levels=levels, render_levels=levels)
        for n in self.names[len(self.body.vertex_groups):]:
            self.body.vertex_groups.new(name=n)
        util.shade_smooth(self.body)

    def add(self, kind, **p):
        """A piece of the Forge's gear: rigid ones ride a bone, cloth takes the body's own weights."""
        cloth = p.pop('soft', False)
        for o, bone in gear.GEAR[kind](self.ctx, p):
            if cloth:
                self.follow(o)
            else:
                util.set_group(o, bone)
            self.parts.append(o)

    def follow(self, o, smooth=6):
        """Weights from the nearest skin, evened out so a skirt swings as one cloth and not as two legs."""
        o.vertex_groups.clear()
        for n in self.names:
            o.vertex_groups.new(name=n)
        from mathutils.bvhtree import BVHTree
        me = self.ref.data; V = [v.co for v in me.vertices]
        tree = BVHTree.FromPolygons(V, [tuple(p.vertices) for p in me.polygons])
        W = np.zeros((len(o.data.vertices), len(self.names)))
        for i, v in enumerate(o.data.vertices):
            at, _, f, _ = tree.find_nearest(v.co)
            for j in me.polygons[f].vertices:
                k = 1 / ((V[j] - at).length + 1e-4)
                for g in me.vertices[j].groups:
                    W[i, g.group] += g.weight * k
        W /= W.sum(1, keepdims=True) + 1e-9
        e = np.array([x.vertices[:] for x in o.data.edges])
        n = np.zeros(len(W)); np.add.at(n, e[:, 0], 1); np.add.at(n, e[:, 1], 1)
        for _ in range(smooth):
            s = np.zeros_like(W); np.add.at(s, e[:, 0], W[e[:, 1]]); np.add.at(s, e[:, 1], W[e[:, 0]])
            W = 0.5 * W + 0.5 * s / np.maximum(n, 1)[:, None]
        for j in range(W.shape[1]):
            for i in np.nonzero(W[:, j] > 0.01)[0]:
                o.vertex_groups[j].add([int(i)], float(W[i, j]), 'REPLACE')


    def collider(self, push):
        me = self.ref.data.copy(); o = util.link(bpy.data.objects.new('collider', me)); o.hide_render = True
        for v in me.vertices:
            v.co += v.normal * push
        o.modifiers.new('collision', 'COLLISION'); o.collision.thickness_outer = 0.004; o.collision.cloth_friction = 12
        return o

    def drape(self, o, pinned, frames=45, bending=4.0, push=0.004):
        g = o.vertex_groups.new(name='pin')
        for i, w in pinned:
            g.add([i], w, 'REPLACE')
        cloth._collider = lambda ctx, _push: self.collider(push)
        return cloth._drape(o, self.ctx, frames=frames, bending=bending, mass=0.5)

    def cinch(self, o, z, band=0.05, lift=0.009):
        """Gathered under the belt: the cloth comes in to the waist at height z and is free below it."""
        for v in o.data.vertices:
            w = 1 - min(1, max(0, z - v.co.z) / band) if v.co.z < z else 1
            if w > 0:
                at, n, _, _ = self.ctx._bvh.find_nearest(v.co)
                v.co = v.co.lerp(at + n * lift + Vector((0, 0, v.co.z - at.z)), w)

    def garment(self, mat, out=0.02, sleeve=0.9, hem=-0.02, legs=None, neck=0.0, frames=45, even=4, thick=0.004, sim=True):
        """A shirt (or, with `legs`, hose) cut a size too big for the body and let fall on it."""
        J = self.J; o = self.ref.copy(); o.data = self.ref.data.copy(); util.link(o); o.hide_render = False; me = o.data
        def along(v, a, b):
            d = J[b] - J[a]; return (v.co - J[a]).dot(d) / d.length_squared
        keep = []
        for v in me.vertices:
            b = self.bone(v); r = b.split('.')[0]; sd = b[-2:]
            if legs is None:
                ok = r in ('chest', 'spine', 'shoulder', 'upper_arm') or (r in ('hips', 'thigh') and v.co.z > J['hips'].z + hem) \
                    or (r == 'forearm' and along(v, 'forearm' + sd, 'hand' + sd) < sleeve) or (r == 'neck' and v.co.z < J['neck'].z + neck)
            else:
                ok = (r in ('thigh', 'hips', 'spine') and v.co.z < J['hips'].z + 0.03) or (r == 'shin' and along(v, 'shin' + sd, 'foot' + sd) < legs)
            keep.append(ok)
        self.hidden |= {i for i, k in enumerate(keep) if k}
        import bmesh
        bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep[v.index]], context='VERTS')
        from forge.modular import _relax_edges
        _relax_edges(bm, 20); bm.normal_update()
        for v in bm.verts:
            v.co += v.normal * out
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bm.to_mesh(me); bm.free(); o.vertex_groups.clear()
        # an even weave instead of the body's own mesh (dense at the nipples and navel, where cloth would pucker)
        o = util.apply_mod(o, 'REMESH', mode='VOXEL', voxel_size=0.0125); o = util.apply_mod(o, 'SMOOTH', factor=0.5, iterations=even); me = o.data
        bm = bmesh.new(); bm.from_mesh(me)
        def under(f):
            at, n, _, _ = self.ctx._bvh.find_nearest(f.calc_center_median()); return (f.calc_center_median() - at).dot(n) < out * 0.45
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if under(f)], context='FACES')       # the lids on neck, cuffs and hem
        seen, best = set(), []
        for v in bm.verts:                                          # only the garment itself, no crumbs
            if v in seen:
                continue
            todo, part = [v], []; seen.add(v)
            while todo:
                q = todo.pop(); part.append(q)
                for e in q.link_edges:
                    w = e.other_vert(q)
                    if w not in seen:
                        seen.add(w); todo.append(w)
            best.append(part)
        most = max(len(p) for p in best); bmesh.ops.delete(bm, geom=[v for p in best if len(p) < most * 0.3 for v in p], context='VERTS')
        _relax_edges(bm, 12); bm.to_mesh(me); edge = [v.index for v in bm.verts if v.is_boundary]; bm.free()
        me.materials.clear(); me.materials.append(self.M[mat])
        for p in me.polygons:
            p.material_index = 0
        if sim:
            o = self.drape(o, [(i, 1.0) for i in edge], frames)
            o = util.apply_mod(o, 'SUBSURF', levels=1, render_levels=1)
        self.clear(o, 0.005)
        o = util.apply_mod(o, 'SOLIDIFY', thickness=thick, offset=1); util.shade_smooth(o)
        self.follow(o, 2); self.parts.append(o); return o

    def clear(self, o, gap):
        """No skin through the cloth: every point at least `gap` off the body."""
        for v in o.data.vertices:
            at, n, _, d = self.ctx._bvh.find_nearest(v.co)
            if (v.co - at).dot(n) < gap:
                v.co = at + n * gap

    def over(self, origin, d, reach=0.29):
        """The outermost thing worn (or skin) going in from `reach` away towards origin: where a belt or an apron lies."""
        if getattr(self, '_worn', None) != len(self.parts):
            from mathutils.bvhtree import BVHTree
            V, P = [v.co.copy() for v in self.ref.data.vertices], [tuple(p.vertices) for p in self.ref.data.polygons]
            for o in self.parts:
                n = len(V); V += [v.co.copy() for v in o.data.vertices]; P += [tuple(n + i for i in p.vertices) for p in o.data.polygons]
            self._tree, self._worn = BVHTree.FromPolygons(V, P), len(self.parts)
        hit = self._tree.ray_cast(origin + d * reach, -d, reach)
        return hit[0] if hit[0] else origin + d * 0.1

    def sheet(self, grid, mat, thick, closed=False, name='sheet', bone=None, smooth_=6):
        """A grid of points as a strip of cloth or leather."""
        n, m = len(grid), len(grid[0]); me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(p) for r in grid for p in r], [], [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j)
                                                                 for i in range(n - 1) for j in range(m if closed else m - 1)])
        me.materials.append(self.M[mat]); o = util.link(bpy.data.objects.new(name, me))
        o = util.apply_mod(o, 'SOLIDIFY', thickness=thick, offset=0); util.shade_smooth(o, 0.9)
        util.set_group(o, bone) if bone else self.follow(o, smooth_)
        self.parts.append(o)

    def belt(self, mat='leather', w=0.042, dz=0.05, tail=0.28):
        """A strap drawn round the waist over the clothes, its long end hanging, as they wore them."""
        z = self.J['hips'].z + dz * self.ctx.k; c = Vector((0, self.ctx.girth(z)[3], 0)); rows = []; m = 72
        r = [max((self.over(Vector((0, c.y, z + q)), Vector((math.sin(a), -math.cos(a), 0))) - c - Vector((0, 0, z + q))).length for q in (-w / 2, 0, w / 2))
             for a in (j / m * 2 * math.pi for j in range(m))]
        for _ in range(8):
            r = [max(r[j] * 0.9, (r[j - 1] + 2 * r[j] + r[(j + 1) % m]) / 4) for j in range(m)]
        ring = lambda a, rr, zz: c + Vector((math.sin(a) * rr, -math.cos(a) * rr, zz))
        self.sheet([[ring(j / m * 2 * math.pi, r[j] + 0.004 + (0.002 if abs(q) < 0.4 else 0), z + q * w) for j in range(m)] for q in (-0.5, -0.3, 0, 0.3, 0.5)], mat, 0.005, True, 'belt')
        a0 = 0.22; rows = []
        for i in range(14):
            t = i / 13; zz = z + w * 0.3 - t * tail; a = a0 + 0.05 * math.sin(t * 3)
            rr = (self.over(Vector((0, c.y, zz)), Vector((math.sin(a), -math.cos(a), 0))) - c - Vector((0, 0, zz))).length + 0.012
            rows.append([ring(a + q * w * 0.4 / rr, rr, zz) for q in (-1, 0, 1)])
        if tail:
            self.sheet(rows, mat, 0.004, name='belt_end')

    def apron(self, mat, length, wide=1.0, dz=0.05, seed=2):
        z0 = self.J['hips'].z + dz * self.ctx.k + 0.012; c = Vector((0, self.ctx.girth(z0)[3], 0)); rows = []; n, m = 46, 36
        for i in range(n):
            t = i / (n - 1); row = []
            for j in range(m):
                u = j / (m - 1) * 2 - 1; a = u * wide * (0.8 + 0.12 * t); z = z0 - t * (length + 0.012 * math.sin(u * 5 + seed))
                d = Vector((math.sin(a), -math.cos(a), 0)); p = self.over(Vector((0, c.y, z)), d)
                row.append((p - c - Vector((0, 0, z))).length)
            rows.append(row)
        R = np.array(rows)
        for _ in range(3):
            P = np.pad(R, 1, 'edge'); R = np.maximum.reduce([R, P[1:-1, :-2], P[1:-1, 2:]])
        for _ in range(5):                                          # it bridges the folds beneath and makes its own
            P = np.pad(R, 1, 'edge'); R = np.maximum(R * 0.97, (P[:-2, 1:-1] + P[2:, 1:-1] + P[1:-1, :-2] + P[1:-1, 2:]) / 4)
        grid = []
        for i in range(n):
            t = i / (n - 1); row = []
            for j in range(m):
                u = j / (m - 1) * 2 - 1; a = u * wide * (0.8 + 0.12 * t); z = z0 - t * (length + 0.012 * math.sin(u * 5 + seed))
                r = R[i, j] + 0.011 + 0.006 * t * (1 + math.sin(u * 9 + seed + t * 1.5)) + 0.0025 * (1 - t) ** 2 * math.sin(u * 40)
                row.append(c + Vector((math.sin(a) * r, -math.cos(a) * r, z)))
            grid.append(row)
        self.sheet(grid, mat, 0.003, name='apron', smooth_=14)

    def shoes(self, mat, top=0.72, out=0.007):
        """Soft leather turnshoes to the ankle, or higher with a smaller `top` (how far down the shin they begin)."""
        import bmesh
        J = self.J; o = self.ref.copy(); o.data = self.ref.data.copy(); util.link(o); o.hide_render = False; me = o.data
        def on(v):
            b = self.bone(v); r = b.split('.')[0]
            if r in ('foot', 'toe'):
                return True
            d = J['foot' + b[-2:]] - J[b] if r == 'shin' else None
            return r == 'shin' and (v.co - J[b]).dot(d) / d.length_squared > top
        keep = [on(v) for v in me.vertices]; self.hidden |= {i for i, k in enumerate(keep) if k}
        bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep[v.index]], context='VERTS')
        bm.normal_update()
        for v in bm.verts:
            v.co += v.normal * 0.011
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bm.to_mesh(me); bm.free(); me.materials.clear(); me.materials.append(self.M[mat]); o.vertex_groups.clear()
        o = util.apply_mod(o, 'REMESH', mode='VOXEL', voxel_size=0.006)      # a cobbler's last: the toes become one
        o = util.apply_mod(o, 'SMOOTH', factor=0.5, iterations=14); me = o.data
        for p in me.polygons:
            p.material_index = 0
        if not me.materials:
            me.materials.append(self.M[mat])
        rim = max(v.co.z for v in me.vertices)
        for v in me.vertices:
            leg = 1 - min(1, abs(v.co.z - 0.1 * self.ctx.k) / 0.06); n = v.normal.copy()
            v.co += n * 0.003 * leg * math.sin(v.co.z * 420 + 3 * math.sin(v.co.x * 60))           # creased at the ankle
            if v.co.z < 0.014:
                v.co.z = 0.0; v.co += Vector((n.x, n.y, 0)) * 0.004                                # a flat sole, a little proud
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z > 0.6 and f.calc_center_median().z > rim - 0.02], context='FACES')
        bm.to_mesh(me); bm.free()
        o = util.apply_mod(o, 'SOLIDIFY', thickness=0.004, offset=1); util.shade_smooth(o); self.follow(o, 2); self.parts.append(o)

    def tree(self, parts):
        from mathutils.bvhtree import BVHTree
        V, P = [], []
        for o in parts:
            n = len(V); V += [v.co.copy() for v in o.data.vertices]; P += [tuple(n + i for i in p.vertices) for p in o.data.polygons]
        return BVHTree.FromPolygons(V, P)

    def tuck(self, o, over, gap=0.004, radial=False):
        """Pull a layer in under whatever is worn over it, measured out from the skin (or, for skirts, from the body's middle)."""
        t = self.tree(over); cy = self.ctx.girth(self.J['hips'].z)[3]
        for v in o.data.vertices:
            if radial:
                at = Vector((0, cy, v.co.z)); n = v.co - at; far = n.length; n.normalize()
            else:
                at, n, _, _ = self.ctx._bvh.find_nearest(v.co); far = max(0.0, (v.co - at).dot(n))
            hit = t.ray_cast(at + n * (0.06 if radial else 0.0), n, far + gap)
            if hit[0]:
                d = (hit[0] - at).length - gap
                if d < far:
                    v.co -= n * (far - max(d, 0.002))

    def lift(self, o, under, gap=0.006):
        """Push a layer out until it lies over the others: a cape over plate and mail."""
        t = self.tree(under); cy = self.ctx.girth(self.J['chest'].z)[3]; move = {}
        for v in o.data.vertices:
            at = Vector((0, cy, v.co.z)); n = v.co - at; r = n.length; n.normalize(); hit = t.ray_cast(at + n * 0.6, -n, 0.6)
            move[v.index] = (n, max(0.0, (hit[0] - at).length + gap - r) if hit[0] else 0.0)
        near = {v.index: [] for v in o.data.vertices}
        for e in o.data.edges:
            a, b = e.vertices; near[a].append(b); near[b].append(a)
        k = {i: m[1] for i, m in move.items()}
        for _ in range(10):                                         # the cloth round it comes along
            k = {i: max(move[i][1], 0.5 * k[i] + 0.5 * sum(k[j] for j in near[i]) / max(1, len(near[i]))) for i in k}
        for v in o.data.vertices:
            v.co += move[v.index][0] * k[v.index]

    def gloves(self, mat):
        """Leather to the middle of the forearm: the hand itself, a little thicker, in another material."""
        me = self.body.data; me.materials.append(self.M[mat]); k = len(me.materials) - 1; J = self.J; on = set()
        N = [v.normal.copy() for v in me.vertices]
        for v in me.vertices:
            b = self.bone(v); r = b.split('.')[0]
            d = J['hand' + b[-2:]] - J[b] if r == 'forearm' else None
            if r in ('hand', 'finger', 'thumb', 'fingers') or (d and (v.co - J[b]).dot(d) / d.length_squared > 0.55):
                on.add(v.index); v.co += N[v.index] * 0.003
        for p in me.polygons:
            if all(i in on for i in p.vertices):
                p.material_index = k

    def crumple(self, o, amp=0.007):
        """Long soft folds in a hood or a cape, running down the cloth, and small ones across them."""
        if len(o.data.vertices) < 20000:
            g = [x.name for x in o.vertex_groups]; o2 = util.apply_mod(o, 'SUBSURF', levels=1, render_levels=1)
            for n in g[len(o2.vertex_groups):]:
                o2.vertex_groups.new(name=n)
            self.parts[self.parts.index(o)] = o2; o = o2
        N = [v.normal.copy() for v in o.data.vertices]
        for v, n in zip(o.data.vertices, N):
            p = v.co; q = Vector((p.x * 13, p.y * 13, p.z * 4)); w = noise.noise(p * 7) * 1.2
            a = 1 - abs(noise.noise(q + Vector((w, w, 0)))) * 2.4; b = noise.noise(Vector((p.x * 20, p.y * 20, p.z * 34)))
            side = 1 if (p - self.ctx.head_c).dot(n) > 0 else -1              # inside and outside move together
            v.co = p + n * side * amp * (max(a, -0.6) + 0.35 * b - 0.3)
        util.shade_smooth(o)

    def strip(self):
        """Skin nobody can see goes: it could only poke through the clothes when they move."""
        import bmesh
        me = self.body.data; seen = {i for e in me.edges for i in e.vertices if not (e.vertices[0] in self.hidden and e.vertices[1] in self.hidden)}
        bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
        ring = set(seen)
        for _ in range(2):
            ring |= {e.other_vert(bm.verts[i]).index for i in list(ring) for e in bm.verts[i].link_edges}
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in ring], context='VERTS'); bm.to_mesh(me); bm.free()

    def skirt(self, mat, length, z=None, hem=1.5, gap=2, folds=17, rag=0.0, seed=4, **kw):
        n = len(self.parts)
        self.add('robe', mat=mat, length=length, hem=hem, gap=gap, folds=folds, rag=rag, sim=True, nu=130, nv=44, seed=seed, soft=True, **kw)
        for o in self.parts[n:]:
            self.cinch(o, self.J['hips'].z + 0.05 * self.ctx.k, 0.07, 0.012)

    def cap(self, mat, out=0.006, brow=0.045, nape=-0.07, sag=0.0):
        """A linen coif or a kerchief: cloth close over the skull, from the brow down to the nape and over the ears."""
        import bmesh
        me = self.ref.data.copy(); o = util.link(bpy.data.objects.new('cap', me)); c = self.ctx.head_c; hs = self.ctx.hs
        bm = bmesh.new(); bm.from_mesh(me)
        def inside(v):
            q = (v.co - c) / hs; f = min(1, max(0, (q.y + 0.085) / 0.11))
            return q.z > brow * (1 - f) + nape * f and v.co.z > self.J['neck'].z
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not inside(v)], context='VERTS')
        from forge.modular import _relax_edges
        _relax_edges(bm, 25)
        for _ in range(25):                                         # over the ears, not round them
            bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if not v.is_boundary], factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm.normal_update()
        for v in bm.verts:
            q = (v.co - c) / hs
            v.co += v.normal * (out + 0.006 + 0.0035 * noise.noise(v.co * 45)) + Vector((0, sag * max(0, q.y) * 4, -sag * max(0, q.y) * 2))
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True, smooth=0.5)
        bm.to_mesh(me); bm.free(); me.materials.clear(); me.materials.append(self.M[mat]); o.vertex_groups.clear(); self.clear(o, 0.006)
        o = util.apply_mod(o, 'SOLIDIFY', thickness=0.004, offset=1); util.shade_smooth(o); util.set_group(o, 'head'); self.parts.append(o)


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def sculpt_dead(F, wounds, ribs=0.0045, seed=1):
    """Starved flesh: ribs, breastbone and backbone under the skin, and holes that go down to them."""
    me = F.body.data; n = len(me.vertices); J = F.J
    P = np.empty(n * 3); me.vertices.foreach_get('co', P); P = P.reshape(-1, 3)
    N = np.empty(n * 3); me.vertex_normals.foreach_get('vector', N); N = N.reshape(-1, 3)
    bones = np.array([F.bone(v) for v in me.vertices])
    rough = lambda s, k: np.array([noise.noise(Vector(p) * s + Vector((k, k * 2, k * 3))) for p in P])
    nz = rough(22, seed); nz2 = rough(60, seed + 5)
    a, b = np.array(J['spine']), np.array(J['neck'])
    L = np.linalg.norm(b - a); ax = (b - a) / L
    side = np.array([1.0, 0, 0]); front = np.cross(ax, side); front *= -np.sign(front[1]) or 1
    rel = P - a; t = rel @ ax; x = rel @ side; f = rel @ front
    torso = np.isin(bones, ['spine', 'chest', 'shoulder.L', 'shoulder.R', 'hips', 'neck', 'upper_arm.L', 'upper_arm.R']) & (np.abs(x) < 0.2)
    ang = np.arctan2(np.abs(x), f - np.median(f[torso & (t > 0) & (t < L)]))           # 0 in front, pi behind
    s = 1 - ang / math.pi
    drop = 0.085 * np.sin(np.minimum(s, 0.72) / 0.72 * math.pi / 2) - 0.06 * np.maximum(0, s - 0.72) / 0.28
    gap = 0.031 * F.ctx.k
    ridge = np.cos((t + drop) / gap * 2 * math.pi)
    cage = torso * smooth(t + drop, 0.10, 0.16) * (1 - smooth(t, L * 0.80, L * 0.95)) * (1 - 0.8 * smooth(np.abs(x), 0.15, 0.19))
    disp = ribs * ridge * cage * (0.45 + 0.55 * smooth(ang, 0.25, 0.9)) * (1 - 0.5 * smooth(ang, 2.1, 2.7))
    disp += 0.005 * np.exp(-(x / 0.011) ** 2) * (ang < 0.5) * cage                                       # breastbone
    knob = np.cos(t / (0.034 * F.ctx.k) * 2 * math.pi)
    disp += (0.004 + 0.0045 * knob) * np.exp(-(x / 0.012) ** 2) * (ang > 2.4) * torso * smooth(t, -0.12, -0.02)  # backbone
    belly = torso * np.exp(-((t - 0.05) / 0.085) ** 2) * (ang < 1.5) * np.cos(np.minimum(ang, 1.5))
    disp -= 0.02 * belly                                                                                # sunk belly
    hollow = np.clip(cage * np.clip(-ridge, 0, 1) * 0.8 + belly * 0.5, 0, 1)
    wound = np.zeros(n); bone = np.zeros(n); deep = np.zeros(n)
    for w in wounds:
        if w['at'] == 'chest':
            sx = np.sign(x) * ang * 0.15
            d = np.hypot(sx - w['x'], (t - w['t'] * L) * w.get('tall', 0.8)) / w['r']
            m = 1 - smooth(d + nz * 0.45, 0.75, 1.1); m *= torso
            core = smooth(m, 0.35, 0.8)
            disp = disp * (1 - core) + core * (-0.017 + 0.013 * np.clip(ridge * 1.6, -1, 1))
            bone = np.maximum(bone, core * smooth(ridge, 0.15, 0.6)); deep = np.maximum(deep, core * smooth(-ridge, 0.0, 0.7))
        else:                                                                         # a limb, eaten to the bone
            base, sd = w['at'].split('.')
            A = np.array(J[w['at']]); B = np.array(J[{'upper_arm': 'forearm', 'forearm': 'hand', 'thigh': 'shin', 'shin': 'foot'}[base] + '.' + sd])
            d_ = (B - A) / np.linalg.norm(B - A); v = P - A; tt = v @ d_; rad = v - tt[:, None] * d_; r = np.linalg.norm(rad, axis=1)
            near = (np.array([q.endswith('.' + sd) for q in bones])) & (r < 0.14)
            fwd = np.array(w.get('to', (0, -1, 0)), float); fwd -= d_ * (fwd @ d_); fwd /= np.linalg.norm(fwd)
            c = (rad @ fwd) / np.maximum(r, 1e-5)
            d = np.hypot((tt - w['t'] * np.linalg.norm(B - A)) / w['len'], (1 - c) * w.get('narrow', 1.3))
            m = (1 - smooth(d + nz * 0.35, 0.7, 1.1)) * near
            core = smooth(m, 0.3, 0.85); br = w.get('bone', 0.012)
            inward = np.minimum(r - br * 1.15, w.get('depth', 0.02)) * core
            disp = disp * (1 - core) - np.maximum(inward, 0)
            bone = np.maximum(bone, core * smooth(w.get('depth', 0.02) - (r - br * 1.15), -0.004, 0.003)); deep = np.maximum(deep, core * 0.35)
        disp += 0.004 * np.exp(-((m - 0.22) / 0.13) ** 2) * (m > 0.02) * (0.6 + nz2)          # the torn lip
        wound = np.maximum(wound, m)
    # the face: sunk sockets, the nose rotted off, and lips and a cheek gone from clenched teeth
    hc = np.array(F.ctx.head_c); ex, ey, ez = F.b['eye_at']; k = F.ctx.hs
    q = (P - hc) / k; head = np.isin(bones, ['head', 'neck']) & (q[:, 1] < 0.0)
    eye = np.hypot(np.abs(q[:, 0]) - ex / k, (q[:, 2] - ez / k) * 1.25)
    sock = np.exp(-(eye / 0.021) ** 2) * head; disp -= 0.007 * sock
    nose = head * np.exp(-(q[:, 0] / 0.0105) ** 2) * smooth(q[:, 2] - ez / k, -0.047, -0.038) * (1 - smooth(q[:, 2] - ez / k, -0.022, -0.008))
    nose = smooth(nose + nz2 * 0.15, 0.3, 0.7); disp -= 0.017 * nose
    mz = q[:, 2] - ez / k + 0.071; turn = np.arctan2(q[:, 0], -(q[:, 1] + 0.01))
    gum = np.hypot(mz / (0.017 + 0.012 * smooth(turn, 0.15, 0.8)), np.maximum(np.abs(turn - 0.12) - 0.42, 0) / 0.2)
    gum = (1 - smooth(gum + nz * 0.35, 0.7, 1.05)) * head
    tooth = np.abs(np.sin(turn / 0.115 * math.pi)) ** 0.5; bite = 1 - np.exp(-(mz / 0.0016) ** 2)
    row = (1 - smooth(np.abs(mz), 0.0095, 0.0125)) * bite * smooth(tooth, 0.35, 0.75)
    core = smooth(gum, 0.3, 0.8); disp = disp * (1 - core) + core * (-0.005 + 0.0035 * row)
    wound = np.maximum.reduce([wound, gum, nose]); bone = np.maximum(bone * (1 - core), core * row); deep = np.maximum.reduce([deep * (1 - core), core * (1 - row) * 0.9, nose])
    hollow = np.maximum(hollow, np.clip(sock * 1.5, 0, 1))
    disp += 0.0012 * nz2
    P += N * disp[:, None]
    me.vertices.foreach_set('co', P.ravel()); me.update()
    z = P[:, 2]
    limb = np.isin(bones, ['hand.L', 'hand.R', 'foot.L', 'foot.R', 'toe.L', 'toe.R']).astype(float)
    for sd in 'LR':
        for p, q in (('forearm', 'hand'), ('shin', 'foot')):
            A, B = np.array(J[f'{p}.{sd}']), np.array(J[f'{q}.{sd}']); d_ = (B - A); tt = ((P - A) @ d_) / (d_ @ d_)
            limb = np.maximum(limb, (bones == f'{p}.{sd}') * smooth(tt + nz * 0.25, 0.45, 1.05))
    for k, v in (('wound', wound), ('bone', bone), ('deep', deep), ('hollow', hollow), ('ends', limb)):
        at = me.attributes.get(k) or me.attributes.new(k, 'FLOAT', 'POINT'); at.data.foreach_set('value', v.astype(np.float32))


# --- who -------------------------------------------------------------------------------------------------------

def bone_walker():
    F = Figure({'height': 1.78, 'bulk': 0.8, 'gaunt': 1.0, 'hunch': 0.5, 'head_forward': 0.04, 'asym': 0.6, 'arm_len': 1.06, 'rot': 1.0,
                'jaw_open': 0.5, 'nose_gone': 1.0, 'lipless': 1.0, 'veteran': 0.0, 'seed': 7, 'mh': {'muscle': 0.3, 'weight': 0.0, 'age': 0.85}})
    F.M.update(skin=skin('skin', '#d8cfc0', dead=1.0, grime=0.7),
               rag=scan('rag:rough_linen', 0.35, '#2b241c', dirt=0.9, blood=0.8, hem=0.55),
               wrap=scan('wrap:hessian_230', 0.3, '#57493a', dirt=0.8, blood=0.6),
               leather=scan('strap:brown_leather', 0.4, '#2e1d12', dirt=0.6, rough=(0.45, 0.8)),
               rust=scan('rust:rusty_metal_02', 0.5, '#5a3a28', dirt=0.5, metal=0.6, rough=(0.5, 0.9)),
               eyes=glow('eyes', '#9fb4c4', 0.8), teeth=scan('teeth:fabric_leather_02', 0.3, '#8c7b58', dirt=0.5, rough=(0.3, 0.5)))
    F.body.data.materials.clear(); F.body.data.materials.append(F.M['skin'])
    F.skirt('rag', 0.52, hem=1.25, gap=10, folds=15, rag=1.0, seed=5)
    F.belt(tail=0.22)
    F.add('wraps', mat='wrap', limbs=[['forearm.R', 0.25, 0.9], ['shin.L', 0.3, 0.9]], w=0.045, seed=3)
    F.add('shackles', mat='rust')
    F.add('eyes', mat='eyes')
    tousle(F, '#241d16')
    F.finer(1)
    sculpt_dead(F, [{'at': 'chest', 'x': 0.085, 't': 0.52, 'r': 0.095}, {'at': 'chest', 'x': -0.33, 't': 0.62, 'r': 0.075},
                    {'at': 'forearm.L', 't': 0.5, 'len': 0.085, 'to': (0.4, -1, 0), 'bone': 0.011, 'depth': 0.03},
                    {'at': 'thigh.R', 't': 0.72, 'len': 0.085, 'to': (-0.3, -1, 0), 'bone': 0.018, 'depth': 0.035},
                    {'at': 'shin.R', 't': 0.4, 'len': 0.11, 'to': (0, -1, 0), 'bone': 0.016, 'depth': 0.02},
                    {'at': 'upper_arm.R', 't': 0.25, 'len': 0.07, 'to': (-1, 0, 0.2), 'bone': 0.015, 'depth': 0.03}])
    return F, anim.zombie_clips(1.0), False


def ash_ghoul():
    """Burned in the crypt and up again: small, bent double, long arms, all but naked, split black skin under ash."""
    F = Figure({'height': 1.68, 'bulk': 0.72, 'gaunt': 1.0, 'hunch': 1.0, 'head_forward': 0.07, 'asym': 0.7, 'arm_len': 1.16, 'rot': 1.0,
                'jaw_open': 0.9, 'nose_gone': 1.0, 'lipless': 1.0, 'veteran': 0.0, 'seed': 19, 'mh': {'muscle': 0.45, 'weight': 0.0, 'age': 0.7}})
    F.M.update(skin=skin('skin', '#c9b39c', dead=1.0, grime=0.5, char=1.0),
               rag=scan('rag:hessian_230', 0.35, '#1d1815', dirt=0.9, blood=0.5, hem=0.7),
               leather=scan('strap:brown_leather', 0.4, '#1c130e', dirt=0.7, rough=(0.5, 0.85)),
               rust=scan('rust:rusty_metal_02', 0.5, '#4a3226', dirt=0.5, metal=0.6, rough=(0.5, 0.9)),
               eyes=glow('eyes', '#ff7a2a', 1.6))
    F.body.data.materials.clear(); F.body.data.materials.append(F.M['skin'])
    F.skirt('rag', 0.44, hem=1.08, gap=24, folds=11, rag=1.0, seed=12)
    F.belt(tail=0.16, dz=0.015, w=0.03)
    F.add('shackles', mat='rust')
    F.add('eyes', mat='eyes')
    F.finer(1)
    sculpt_dead(F, [{'at': 'chest', 'x': -0.07, 't': 0.42, 'r': 0.11}, {'at': 'chest', 'x': 0.3, 't': 0.7, 'r': 0.09},
                    {'at': 'forearm.R', 't': 0.55, 'len': 0.11, 'to': (-0.4, -1, 0), 'bone': 0.011, 'depth': 0.03},
                    {'at': 'shin.L', 't': 0.45, 'len': 0.12, 'to': (0, -1, 0), 'bone': 0.016, 'depth': 0.022},
                    {'at': 'upper_arm.L', 't': 0.4, 'len': 0.08, 'to': (1, -0.4, 0.2), 'bone': 0.015, 'depth': 0.03}], ribs=0.0055, seed=8)
    return F, anim.runner_clips(), False


def bone_priest():
    """Buried in his vestments: tall, a torn hooded robe to the ground, a stole, wrapped hands. He raises the others."""
    F = Figure({'height': 1.92, 'bulk': 0.84, 'gaunt': 1.0, 'hunch': 0.35, 'head_forward': 0.03, 'asym': 0.5, 'arm_len': 1.08, 'rot': 1.0,
                'jaw_open': 0.3, 'nose_gone': 1.0, 'lipless': 1.0, 'veteran': 0.0, 'seed': 41, 'mh': {'muscle': 0.25, 'weight': 0.05, 'age': 0.95}})
    F.M.update(skin=skin('skin', '#cfc8ba', dead=1.0, grime=0.6),
               robe=scan('robe:rough_linen', 0.35, '#3f1416', dirt=0.95, blood=0.5, hem=0.6),
               hood=scan('hood:hessian_230', 0.35, '#1f181a', dirt=0.8, hem=0.9),
               stole=scan('stole:rough_linen', 0.3, '#8b7a55', dirt=0.8, blood=0.7, hem=0.6),
               wrap=scan('wrap:hessian_230', 0.3, '#57493a', dirt=0.8, blood=0.6),
               leather=scan('strap:brown_leather', 0.4, '#2e1d12', dirt=0.6, rough=(0.45, 0.8)),
               eyes=glow('eyes', '#8fd0ff', 1.6))
    F.body.data.materials.clear(); F.body.data.materials.append(F.M['skin'])
    F.skirt('robe', 1.0, hem=1.9, gap=3, folds=23, rag=0.9, seed=15)
    F.garment('robe', 0.026, sleeve=0.7)
    F.apron('stole', 0.78, wide=0.42, seed=7); F.belt(tail=0.35)
    F.add('hood', mat='hood', sim=True, skirt=1.5, skirt_y=1.2, hem=-84, rag=0.9, push=0.03, mantle=True, scale=0.84, depth=0.05, droop=0.015, peak=1.0, creases=2.0)
    F.crumple(F.parts[-1]); F.crumple(F.parts[-2])
    F.add('wraps', mat='wrap', limbs=[['forearm.R', 0.55, 0.98], ['forearm.L', 0.55, 0.98]], w=0.04, seed=6)
    F.add('eyes', mat='eyes')
    F.finer(1)
    sculpt_dead(F, [{'at': 'forearm.L', 't': 0.8, 'len': 0.05, 'to': (0.4, -1, 0), 'bone': 0.011, 'depth': 0.02}], seed=4)
    return F, anim.zombie_clips(1.25), False


LIVING = {'veteran': 0.25, 'asym': 0.5}
JARTUR = '../../skins02/skins/jartur69_old_slavic_male_with_genitals_and_beard/Jartur_old_Slavic_Male_with_Genitals_and_beard_lsdif.png'


def folk(knobs, tone, photo, **dyes):
    F = Figure({**LIVING, **knobs})
    F.M.update(skin=skin('skin', tone, grime=0.35, photo=photo), linen=scan('linen:rough_linen', 0.3, '#8d8069', dirt=0.5),
               leather=scan('strap:brown_leather', 0.4, '#3a2415', dirt=0.5, rough=(0.45, 0.8)), sole=scan('sole:fabric_leather_02', 0.3, '#1c140d', dirt=0.6),
               )
    for k, (cloth_, dye) in dyes.items():
        F.M[k] = scan(f'{k}:{cloth_}', 0.35, dye, dirt=0.55, hem=0.25)
    F.body.data.materials.clear(); F.body.data.materials.append(F.M['skin'])
    for k, c in (('eyeball', '#9c9183'), ('iris', '#46555a'), ('limbal', '#6f6a62'), ('pupil', '#050505')):
        g = Nodes(k); F.M[k] = g.done(rgb(c), 0.35)
    for k in ('wound', 'bone', 'deep', 'hollow', 'ends'):
        F.body.data.attributes.new(k, 'FLOAT', 'POINT')
    return F


def finish(F):
    F.add('eyes_human'); F.strip(); F.finer(1)
    return F, anim.npc_clips(), False


def keeper():
    """A stallholder: wool tunic to the knee, linen apron, coif, a grey beard."""
    F = folk({'height': 1.76, 'bulk': 1.05, 'age': 0.55, 'seed': 11, 'mh': {'muscle': 0.5, 'weight': 0.65}}, '#f0dccb', JARTUR,
             tunic=('caban', '#4a3a26'), hose=('rough_linen', '#2c2a26'), apron=('rough_linen', '#7d705a'))
    F.garment('hose', 0.014, legs=0.97, frames=30)
    F.skirt('tunic', 0.5, hem=1.4, seed=4)
    F.garment('tunic', 0.026, sleeve=0.86)
    F.apron('apron', 0.56); F.belt(); F.cap('linen'); F.shoes('leather')
    return finish(F)


def hooded():
    """A poor man on the road: a patched tunic under a hood and short cape."""
    F = folk({'height': 1.72, 'bulk': 0.95, 'gaunt': 0.35, 'age': 0.35, 'seed': 23, 'mh': {'muscle': 0.45, 'weight': 0.4}}, '#e6cdb8',
             'middleage_caucasian_male/middleage_lightskinned_male_diffuse.png', tunic=('hessian_230', '#4d452f'), hose=('caban', '#33261c'), hood=('caban', '#3b2a22'))
    F.garment('hose', 0.014, legs=0.97, frames=30)
    F.skirt('tunic', 0.46, hem=1.35, seed=9, rag=0.3)
    F.garment('tunic', 0.024, sleeve=0.9)
    F.add('hood', mat='hood', sim=True, skirt=1.5, skirt_y=1.2, hem=-82, rag=0.5, push=0.03, mantle=True, scale=0.82, depth=0.03, droop=0.01, peak=0.9, creases=2.0)
    F.crumple(F.parts[-1]); F.crumple(F.parts[-2])
    F.belt(tail=0.2); F.shoes('leather', top=0.45)
    return finish(F)


def woman():
    """A townswoman: a long kirtle, a linen shift at the wrists, an apron and a kerchief."""
    F = folk({'height': 1.66, 'sex': 1.0, 'bulk': 0.95, 'age': 0.2, 'veteran': 0.0, 'seed': 31, 'mh': {'muscle': 0.4, 'weight': 0.5}}, '#f2dccd',
             'middleage_caucasian_female/middleage_lightskinned_female_diffuse.png', gown=('caban', '#4b2420'), apron=('rough_linen', '#857860'))
    F.skirt('gown', 0.93, hem=2.0, folds=21, seed=6)
    F.garment('gown', 0.018, sleeve=0.8, neck=-0.02)
    F.apron('apron', 0.7, wide=0.85); F.belt(tail=0); F.cap('linen', sag=0.03); F.shoes('leather')
    return finish(F)


def steel(name, tone='#8d8f92', wear=0.5, dirt=0.6):
    """Plate that has been rained on and scoured with sand: fine scratches, grey bloom, brown in the pits."""
    g = Nodes(name); base = rgb(tone)
    sc = g.n('VectorMath', operation='MULTIPLY'); g.put(sc.inputs[0], g.obj); sc.inputs[1].default_value = (26, 26, 240)
    st = g.n('TexNoise'); g.put(st.inputs['Vector'], sc.outputs[0]); st.inputs['Scale'].default_value = 1.6; st.inputs['Detail'].default_value = 6
    blot = g.noise(9, 7, 0.65, seed=12); fine = g.noise(150, 4, 0.7, seed=2)
    col = g.mix(g.ramp(st.outputs[0], 0.4, 0.66, 0, 0.5), base, tuple(c * 0.5 for c in base))
    col = g.mix(g.ramp(blot, 0.46, 0.68, 0, wear), col, rgb('#4b4743'))
    rust = g.math('MULTIPLY', g.ramp(g.noise(14, 8, 0.72, seed=33), 0.56, 0.68), dirt)
    col = g.mix(rust, col, rgb('#3d2415')); col = g.mix(g.ramp(g.noise(5, 5, seed=51), 0.52, 0.72, 0, dirt * 0.8), col, rgb('#211a14'))
    rough = g.math('ADD', g.ramp(blot, 0.35, 0.7, 0.3, 0.5), g.math('MULTIPLY', rust, 0.35))
    nrm = g.bump(g.noise(24, 3, seed=7), 0.0016, 0.5); nrm = g.bump(g.math('SUBTRACT', g.math('MULTIPLY', fine, 0.4), rust), 0.0006, 0.6, nrm)
    return g.done(col, rough, nrm, 0.9)


def sword_clips():
    """Sword in the right hand, shield on the left arm. The blow and the falls are real motion."""
    A, S = anim, math.sin
    guard = {'upper_arm.L': {'rot': (-22, 34, 0)}, 'forearm.L': {'rot': (-62, 0, 22)}, 'upper_arm.R': {'rot': (10, -36, 0)}, 'forearm.R': {'rot': (-38, 0, 0)},
             'hips': {'rot': (0, 0, -14)}, 'spine': {'rot': (5, 0, 4)}, 'chest': {'rot': (3, 0, 6)}, 'neck': {'rot': (0, 0, 2)}, 'head': {'rot': (2, 0, 4)},
             'thigh.L': {'rot': (-12, 0, 5)}, 'shin.L': {'rot': (14, 0, 0)}, 'thigh.R': {'rot': (6, 0, -6)}, 'shin.R': {'rot': (10, 0, 0)}}
    def idle(t):
        a = math.tau * t
        return A.mix(guard, A.breathe(2 * t, 1.6), {'hips': {'rot': (0, 1.5 * S(a), 0), 'loc': (0.008 * S(a), 0, -0.012)}, 'head': {'rot': (0, 0, 9 * S(a))},
                                                    'forearm.R': {'rot': (3 * S(2 * a), 0, 0)}, 'forearm.L': {'rot': (2 * S(2 * a + 1), 0, 0)}})
    def stride(stride_, knee, bob, lift, lean, arm):
        def at(t):
            a = math.tau * t; sw = S(a + math.pi / 2)
            return A.mix(A.legs_cycle(t, stride_, knee, bob, lift), {
                'upper_arm.L': {'rot': (-20 + arm * 0.35 * sw, 32, 0)}, 'forearm.L': {'rot': (-64, 0, 20)},
                'upper_arm.R': {'rot': (6 - arm * sw, -34, 0)}, 'forearm.R': {'rot': (-40 - arm * 0.5 * max(0, sw), 0, 0)},
                'spine': {'rot': (lean, 0, 0)}, 'chest': {'rot': (lean * 0.4, 0, 5 * sw)}, 'neck': {'rot': (-lean * 0.5, 0, 0)}, 'head': {'rot': (-lean * 0.5, 0, 0)}})
        return at
    def hit(t):
        k = S(math.pi * t) * (1 - t) * 1.6
        return A.mix(guard, {'chest': {'rot': (-16 * k, 0, 9 * k)}, 'head': {'rot': (-14 * k, 0, -6 * k)}, 'hips': {'loc': (0, 0.05 * k, -0.02 * k)}, 'upper_arm.L': {'rot': (-14 * k, 0, 0)}})
    swing = [c for c in A.stance_clips() if c[0] == 'swing']
    return [('idle', 90, True, idle), ('walk', 32, True, stride(27, 40, 0.022, 0.9, 5, 20)), ('run', 20, True, stride(44, 78, 0.05, 1.0, 14, 34)), ('hit', 12, False, hit)] \
        + swing + [c for c in A.undead_falls() if c[0] in ('die', 'die_front')]


def gravewarden():
    """The player: mail to the elbow and knee under scoured plate, a dark red coat, hood and torn cape of the same cloth."""
    F = folk({'height': 1.84, 'bulk': 1.12, 'age': 0.4, 'veteran': 0.6, 'seed': 5, 'fist': 1.0, 'mh': {'muscle': 0.75, 'weight': 0.5}}, '#dcc0aa', JARTUR,
             hose=('hessian_230', '#2a2520'))
    M = F.M; M['iron'] = steel('iron', '#85868a', 0.6, 0.85); M['edge'] = steel('edge', '#b4b3ae', 0.3, 0.3); M['rivet'] = steel('rivet', '#6a5a45', 0.6, 0.6); M['plate2'] = steel('plate2', '#67696d', 0.7, 0.8)
    M['mail'] = scan('mail:mail', 0.2, '#56575a', dirt=0.6, metal=0.75, hem=0.3, rough=(0.3, 0.75)); M['strap'] = M['leather']
    M['coat'] = scan('coat:rough_linen', 0.35, '#45110f', dirt=0.9, blood=0.3, hem=0.45); M['cape'] = scan('cape:hessian_230', 0.35, '#43110f', dirt=0.9, hem=0.5)
    M['hood'] = scan('hood:hessian_230', 0.35, '#3b100f', dirt=0.7, hem=0.8)
    n = lambda: len(F.parts)
    F.garment('hose', 0.014, legs=0.97, frames=25)
    F.skirt('mail', 0.46, hem=1.2, gap=0, folds=15, seed=4); mail = F.parts[1:n()]
    F.garment('mail', 0.012, sleeve=0.55, frames=20); shirt = F.parts[-1]
    i = n(); F.skirt('coat', 0.68, hem=1.55, gap=40, folds=17, rag=0.45, seed=9); coat = F.parts[i:]
    F.shoes('leather', top=0.74)
    i = n()
    F.add('cuirass', mat='iron', rivet='rivet', strap='leather')
    F.add('pauldron', sides=['R'], size=1.14, lames=4, flat=0.6, tilt=38, flare=0.22, rim='edge', fringe=0)
    F.add('pauldron', sides=['L'], size=0.96, lames=3, flat=0.6, tilt=36, flare=0.2, rim='edge', fringe=0)
    F.add('arm_lames', rere=4, vamb=5, mat='iron', rivet='rivet'); plate = F.parts[i:]
    F.tuck(shirt, plate)
    i = n(); F.add('fauld', rows=2, mat='iron', rivet='rivet'); low = F.parts[i:]
    for o in low:                                                    # stand off the coat a little, as they hang from the belt
        for v in o.data.vertices:
            v.co.x *= 1.07; v.co.y *= 1.07
    for o in coat:
        F.tuck(o, low, 0.005, True)
    for o in mail:
        F.tuck(o, coat, 0.006, True); F.tuck(o, low, 0.01, True)
    F.add('greave', mat='iron', rivet='rivet', knee='cop', knee_r=0.062); F.add('sabaton', mat='plate2')
    F.belt(w=0.05, tail=0.3)
    i = n(); under = list(F.parts)
    F.add('robe', top='shoulders', mat='cape', length=1.3, gap=205, hem=1.6, folds=11, rag=0.45, seed=3, thick=0.008, sim=True, bending=45, weight=1.6, girth_x=0.24, nu=120, nv=54, soft=True)
    for o in F.parts[i:]:
        F.lift(o, under)
    F.add('hood', mat='hood', sim=True, skirt=1.6, skirt_y=1.2, hem=-82, rag=0.5, push=0.05, mantle=True, scale=0.82, depth=0.02, droop=0.0, peak=0.9, creases=2.0)
    F.crumple(F.parts[-1]); F.crumple(F.parts[-2])
    F.gloves('leather')
    F.add('eyes_human'); F.strip(); F.finer(1)
    return F, sword_clips(), False


WHO = {'gravewarden': gravewarden, 'bone_walker': bone_walker, 'ash_ghoul': ash_ghoul, 'bone_priest': bone_priest, 'keeper': keeper, 'hooded': hooded, 'woman': woman}


def tousle(F, colour, count=26, length=(0.05, 0.16), seed=3):
    """Lank tufts left on a rotting scalp: thin flat locks that fall with the skull."""
    rr = random.Random(seed); m = F.M['hair'] = scan('hair:hessian_230', 0.05, colour, dirt=0.3, hem=0, rough=(0.35, 0.6))
    c = F.ctx.head_c; hs = F.ctx.hs
    for i in range(count):
        az = rr.uniform(0.9, 2 * math.pi - 0.9); el = rr.uniform(0.15, 1.1)
        if noise.noise(Vector((math.sin(az) * 2, math.cos(az) * 2, el * 2 + seed))) < -0.12:
            continue
        d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
        at = c + d * 0.3
        hit = F.ctx._bvh.ray_cast(at, -d)
        if hit[0] is None:
            continue
        out = Vector((d.x, d.y, 0)).normalized(); pts = []; L = rr.uniform(*length) * hs; q = hit[0] + d * 0.002
        drift = Vector((rr.uniform(-.3, .3), rr.uniform(-.3, .3), 0))
        for j in range(8):
            pts.append(q.copy()); q = q + (out * (0.5 * (1 - j / 7) ** 2) + Vector((0, 0, -1)) + drift * 0.4).normalized() * L / 7
            near = F.ctx._bvh.find_nearest(q)
            if (q - near[0]).dot(near[1]) < 0.003:
                q = near[0] + near[1] * 0.003
        for _ in range(4):
            w = rr.uniform(0.002, 0.005); o_ = Vector((rr.uniform(-1, 1), rr.uniform(-1, 1), rr.uniform(-.5, .5))) * 0.008
            side = out.cross(Vector((0, 0, 1))); me = bpy.data.meshes.new('lock'); vs = []; fs = []
            for j, p in enumerate(pts):
                t = j / 7; h = p + o_ * (0.3 + t); ww = w * (1 - t ** 2 * 0.9)
                vs += [h - side * ww, h + out * ww * 0.5, h + side * ww]
            for j in range(7):
                for e in (0, 1):
                    fs.append((j * 3 + e, j * 3 + e + 1, j * 3 + e + 4, j * 3 + e + 3))
            me.from_pydata(vs, [], fs); me.materials.append(m); o = util.link(bpy.data.objects.new('lock', me)); util.shade_smooth(o); util.set_group(o, 'head'); F.parts.append(o)


def look(F, out, clips, armed, size=(1500, 900), samples=24, clip='idle'):
    """Front, back and face in one picture, by a warm key and a cold rim."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = True
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.06, 0.08, 1)
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = 0.3
    everything = [F.body, *F.parts]
    from PIL import Image
    shots = []
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); util.link(cam); sc.camera = cam
    def lamp(at, aim, power, size_, c):
        L = bpy.data.lights.new('l', 'AREA'); L.energy = power; L.size = size_; L.color = c
        o = util.link(bpy.data.objects.new('l', L)); o.location = at; o.rotation_euler = (Vector(aim) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); return o
    h = F.b['height']
    for name, yaw, aim, dist, res in (('front', 20, h * 0.5, 4.3, (600, 900)), ('back', 200, h * 0.5, 4.3, (600, 900)), ('face', 25, h * 0.84, 1.5, (600, 900))):
        r = math.radians(yaw); d = Vector((math.sin(r), -math.cos(r), 0.16))
        at = Vector((0, -0.05, aim)); cam.location = at + d * dist; cam.data.lens = 62
        cam.rotation_euler = (at - cam.location).to_track_quat('-Z', 'Y').to_euler()
        rt = Vector((math.cos(r), math.sin(r), 0))
        ls = [lamp(at + d * 2 + rt * -1.8 + Vector((0, 0, 1.3)), at, 130, 0.8, (1, 0.72, 0.46)), lamp(at - d * 2 + rt * 1.5 + Vector((0, 0, 1.2)), at, 150, 0.8, (0.55, 0.7, 1)),
              lamp(at + d * 3 + rt * 2, at, 30, 2, (0.8, 0.85, 1))]
        sc.render.resolution_x, sc.render.resolution_y = res; sc.render.filepath = f'{out}.{name}.png'
        bpy.ops.render.render(write_still=True); shots.append(f'{out}.{name}.png')
        for l in ls:
            bpy.data.objects.remove(l)
    im = Image.new('RGB', (1800, 900))
    for i, s in enumerate(shots):
        im.paste(Image.open(s).convert('RGB'), (i * 600, 0)); os.remove(s)
    im.save(out)


def lay(o, how, size=4096):
    """Skin keeps MakeHuman's own map; clothes get one of their own, evenly spread."""
    if how is None:
        uv = o.data.uv_layers['mh_uv'].uv; a = np.empty(len(uv) * 2, np.float32); uv.foreach_get('vector', a)
        o.data.uv_layers.active = o.data.uv_layers['UVMap']; o.data.uv_layers['UVMap'].uv.foreach_set('vector', a); return
    for n in [u.name for u in o.data.uv_layers]:
        o.data.uv_layers.remove(o.data.uv_layers[n])
    o.data.uv_layers.new(name='UVMap')
    for q in bpy.context.view_layer.objects:
        q.select_set(q is o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.5, island_margin=0.0, area_weight=0.0, scale_to_bounds=False); bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin_method='FRACTION', margin=1.5 / size, rotate=True, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')


def write(F, who, folder, clips, armed, size=4096, body_tris=34000, worn_tris=42000):
    """One mesh, one skeleton, one set of pictures (colour, normal, occlusion+roughness+metal) and the clips, as <who>.glb.
    The body keeps its sculpt in the normal map; clothes bake onto themselves."""
    from PIL import Image, ImageFilter
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.use_denoising = False
    high = F.body; high.name = 'high'
    body = high.copy(); body.data = high.data.copy(); util.link(body); names = [g.name for g in high.vertex_groups]
    def thin(o, tris):
        names = [g.name for g in o.vertex_groups]; o = util.decimate_to(o, tris)
        for n in names[len(o.vertex_groups):]:
            o.vertex_groups.new(name=n)
        return o
    body = thin(body, body_tris); worn = thin(util.join(F.parts, 'worn'), worn_tris)
    lay(body, None); lay(worn, 'all', size); pieces = [(body, 'skin'), (worn, 'worn')]
    maps = {'skin': {}, 'worn': {}}
    def run(kind, tag, raw, **kw):
        for o, part in pieces:
            z = size if part == 'worn' else min(size, 2048)
            im = bpy.data.images.new(f'{who}_{part}_{tag}', z, z, alpha=True, is_data=raw); im.generated_color = (0, 0, 0, 0); maps[part][tag] = im
            other = [q for q, _ in pieces if q is not o][0]; src = high if part == 'skin' and kind != 'AO' else None
            other.hide_render = kind != 'AO'; high.hide_render = src is None; o.hide_render = False
            for m in {m for m in [*o.data.materials, *high.data.materials] if m}:
                t = m.node_tree; n = t.nodes.get('bake') or t.nodes.new('ShaderNodeTexImage'); n.name = 'bake'; n.image = im; t.nodes.active = n
            for q in bpy.context.view_layer.objects:
                q.select_set(False)
            if src:
                src.hide_set(False); src.select_set(True)
            o.select_set(True); bpy.context.view_layer.objects.active = o
            bpy.ops.object.bake(type=kind, margin=8, use_clear=False, use_selected_to_active=bool(src), cage_extrusion=0.006, max_ray_distance=0.02, **kw)
    mats = {m for o in (high, *[q for q, _ in pieces]) for m in o.data.materials if m}
    metal = {}
    for m in mats:                                                 # metal bakes its colour black unless it is put aside
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and not n.inputs['Metallic'].is_linked:
                metal[m.name] = n.inputs['Metallic'].default_value; n.inputs['Metallic'].default_value = 0
    run('DIFFUSE', 'colour', False, pass_filter={'COLOR'}); run('ROUGHNESS', 'rough', True); run('NORMAL', 'normal', True)
    sc.cycles.samples = 12; run("AO", 'ao', True); sc.cycles.samples = 1
    for m in mats:
        t = m.node_tree; out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'); e = t.nodes.new('ShaderNodeEmission')
        v = metal.get(m.name, 0.0); e.inputs[0].default_value = (v, float(bool(m.get('glow'))), 0, 1); t.links.new(e.outputs[0], out.inputs[0])
    run('EMIT', 'kind', True)
    flat = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    os.makedirs(folder, exist_ok=True); files = []; made = {}
    for part, ims in maps.items():
        px = {}
        for k, im in ims.items():
            z = im.size[0]; a = np.empty(z * z * 4, np.float32); im.pixels.foreach_get(a); px[k] = a.reshape(z, z, 4)[::-1]
        orm = np.stack([px['ao'][..., 0], px['rough'][..., 0], px['kind'][..., 0]], -1); bare = px['colour'][..., 3] < 0.5
        m = bpy.data.materials.new(f'{who}_{part}'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; made[part] = m; out = {}
        for k, a, pad in (('colour', px['colour'][..., :3], (0.2, 0.15, 0.12)), ('normal', px['normal'][..., :3], (0.5, 0.5, 1)), ('orm', orm, (1, 0.8, 0))):
            a = a.copy(); a[bare] = pad; f = os.path.join(folder, f'{who}_{part}_{k}.jpg'); Image.fromarray(flat(a)).save(f, quality=88, subsampling=0); files.append(f)
            im = bpy.data.images.load(f); n = t.nodes.new('ShaderNodeTexImage'); n.image = im; out[k] = n.outputs[0]
            if k != 'colour':
                im.colorspace_settings.name = 'Non-Color'
        t.links.new(out['colour'], b.inputs['Base Color']); nm = t.nodes.new('ShaderNodeNormalMap'); t.links.new(out['normal'], nm.inputs[1]); t.links.new(nm.outputs[0], b.inputs['Normal'])
        sp = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(out['orm'], sp.inputs[0]); t.links.new(sp.outputs[1], b.inputs['Roughness']); t.links.new(sp.outputs[2], b.inputs['Metallic'])
        ng = bpy.data.node_groups.get('glTF Material Output') or bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        if not len(ng.interface.items_tree):
            ng.interface.new_socket('Occlusion', socket_type='NodeSocketFloat')
        gn = t.nodes.new('ShaderNodeGroup'); gn.node_tree = ng; t.links.new(sp.outputs[0], gn.inputs[0])
    glow_ = [m for m in worn.data.materials if m and m.get('glow')]
    eyes = None
    if glow_:
        eyes = bpy.data.materials.new('eyes'); eyes.use_nodes = True; e = eyes.node_tree.nodes['Principled BSDF']
        src = next(n for n in glow_[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        for k in ('Base Color', 'Emission Color', 'Emission Strength'):
            e.inputs[k].default_value = src.inputs[k].default_value
    for o, part in pieces:
        was = [bool(x and x.get('glow')) for x in o.data.materials]; idx = [int(was[p.material_index]) for p in o.data.polygons]
        o.data.materials.clear(); o.data.materials.append(made[part])
        if any(was):
            o.data.materials.append(eyes)
        o.data.polygons.foreach_set('material_index', idx)
        for n in [u.name for u in o.data.uv_layers if u.name != 'UVMap']:
            o.data.uv_layers.remove(o.data.uv_layers[n])
        for n in [q.name for q in o.data.attributes if q.name in ('wound', 'bone', 'deep', 'hollow', 'ends', 'mh_skin')]:
            o.data.attributes.remove(o.data.attributes[n])
    both = util.join([body, worn], who); both.hide_render = False; util.shade_smooth(both)
    both.parent = F.rig; md = both.modifiers.new('rig', 'ARMATURE'); md.object = F.rig
    anim.bake_clips(F.rig, clips, armed)
    for q in bpy.context.view_layer.objects:
        q.select_set(q in (both, F.rig))
    bpy.context.view_layer.objects.active = F.rig
    path = os.path.join(folder, f'{who}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_image_format='AUTO', export_animations=True,
                              export_animation_mode='ACTIONS', export_force_sampling=True, export_def_bones=False, export_skins=True, export_morph=False)
    for f in files:
        os.remove(f)
    print(who, util.tri_count(both), 'triangles,', os.path.getsize(path) // 2 ** 20, 'MB ->', path)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('who'); ap.add_argument('--look'); ap.add_argument('--out'); ap.add_argument('--samples', type=int, default=24); ap.add_argument('--size', type=int, default=2048); ap.add_argument('--worn', type=int, default=42000)
    a = ap.parse_args()
    F, clips, armed = WHO[a.who]()
    print(a.who, sum(util.tri_count(o) for o in [F.body, *F.parts]), 'triangles')
    if a.look:
        look(F, a.look, clips, armed, samples=a.samples)
    if a.out:
        write(F, a.who, a.out, clips, armed, a.size, worn_tris=a.worn)
