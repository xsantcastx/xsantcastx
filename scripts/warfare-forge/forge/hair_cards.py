"""Game hair: the groom (forge/groom.py) turned into the standard real-time set-up AAA games use
(and that free tools such as Daniel Bystedt's curves-to-cards set-up and Blender's own hair card
workflows automate): a scalp shell with a tiling short-hair texture, plus alpha cards laid along the
groom's own guides, textured from an atlas of rendered strand locks.

  textures   rendered here, not painted: strands generated on a flat sheet with the groom's
             colour, grey share and dark roots, drawn by Cycles top-down (orthographic, unlit
             emission = albedo, transparent film = alpha). Two images per colour:
               atlas  COLS columns, each a lock (root at the top, tip at the bottom), from a thick
                      clump to a few loose strands;
               tile   short strands that wrap round both edges, all pointing down the image, for
                      the shells (buzz, fades, stubble, the scalp under long hair);
  shells     the groom's surface (scalp or beard zone) lifted off the skin, polar UVs round the
             crown (u around, v away from the crown) repeating the tile, so every strand points
             away from the crown; its `density` attribute (soft hairline) goes to COLOR_0 alpha;
  cards      one ribbon per guide (resampled to SEGS segments), lying flat on the head (twist from
             the surface normal), widening to cover the gap to its neighbours, UVs on one atlas
             column (root v=1 .. tip v=0);
  material   base colour + alpha from the image, alpha clip 0.5 (glTF MASK: no sorting, cheap),
             double sided, roughness 0.55.

Budget: buzz/stubble ~400-900 tris (shell only), long styles ~2-3k tris, one 512 atlas + 128 tile (spec "game": {"color", "tile"}).
"""
import math
import os
import random

import bpy
import numpy as np
from mathutils import Vector

COLS = 8
SEGS = 7


# ── textures ─────────────────────────────────────────────────────────────────

def _strand_mat(colour, grey, name):
    """Unlit hair albedo: the colour (sRGB hex) per strand, darker at the root, `grey` share white."""
    from .mats import rgb
    r, g, b, _ = rgb(colour)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    info = nt.nodes.new('ShaderNodeHairInfo')
    tone = nt.nodes.new('ShaderNodeMapRange')                # per-strand brightness 0.7 .. 1.25
    nt.links.new(info.outputs['Random'], tone.inputs['Value'])
    tone.inputs['To Min'].default_value = 0.7; tone.inputs['To Max'].default_value = 1.25
    root = nt.nodes.new('ShaderNodeMapRange')               # root 0.35 .. full by 30% of the length
    nt.links.new(info.outputs['Intercept'], root.inputs['Value'])
    root.inputs['From Max'].default_value = 0.3
    root.inputs['To Min'].default_value = 0.35; root.inputs['To Max'].default_value = 1.0
    k = nt.nodes.new('ShaderNodeMath'); k.operation = 'MULTIPLY'
    nt.links.new(tone.outputs['Result'], k.inputs[0]); nt.links.new(root.outputs['Result'], k.inputs[1])
    base = nt.nodes.new('ShaderNodeMix'); base.data_type = 'RGBA'; base.blend_type = 'MULTIPLY'
    base.inputs[0].default_value = 1.0
    base.inputs[6].default_value = (r, g, b, 1.0)
    comb = nt.nodes.new('ShaderNodeCombineColor')
    for i in range(3):
        nt.links.new(k.outputs[0], comb.inputs[i])
    nt.links.new(comb.outputs[0], base.inputs[7])
    gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'    # salt and pepper
    nt.links.new(info.outputs['Random'], gt.inputs[0]); gt.inputs[1].default_value = 1.0 - grey
    wm = nt.nodes.new('ShaderNodeMix'); wm.data_type = 'RGBA'
    nt.links.new(gt.outputs[0], wm.inputs[0])
    nt.links.new(base.outputs[2], wm.inputs[6])
    wcol = nt.nodes.new('ShaderNodeMix'); wcol.data_type = 'RGBA'           # white strands, dark roots too
    wcol.inputs[6].default_value = (0.08, 0.075, 0.07, 1.0); wcol.inputs[7].default_value = (0.62, 0.63, 0.64, 1.0)
    nt.links.new(root.outputs['Result'], wcol.inputs[0])
    nt.links.new(wcol.outputs[2], wm.inputs[7])
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(wm.outputs[2], em.inputs['Color'])
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(em.outputs[0], out.inputs['Surface'])
    return m


def _curves(name, strands, radius, mat):
    cv = bpy.data.hair_curves.new(name)
    n = len(strands[0])
    cv.add_curves([n] * len(strands))
    flat = np.array(strands, dtype=np.float32).reshape(-1, 3)
    cv.position_data.foreach_set('vector', flat.ravel())
    rad = cv.attributes.get('radius') or cv.attributes.new('radius', 'FLOAT', 'POINT')
    t = np.tile(np.linspace(0, 1, n), len(strands))
    rad.data.foreach_set('value', (radius * (1 - 0.6 * t)).astype(np.float32))
    o = bpy.data.objects.new(name, cv)
    bpy.context.scene.collection.objects.link(o)
    cv.materials.append(mat)
    return o


def _lock(rr, x0, w, n_strands, clump, pts=24):
    """Strands of one lock on the sheet (x across, y down from the root at y=0 to the tip at y=-1)."""
    out = []
    for _ in range(n_strands):
        u = rr.gauss(0, 0.33)
        L = rr.uniform(0.72, 1.0)
        ph, fr = rr.uniform(0, 6.28), rr.uniform(0.004, 0.012)
        s = []
        for k in range(pts):
            t = k / (pts - 1)
            spread = w * (1 - clump * t ** 0.8)
            x = x0 + u * spread * 0.5 + math.sin(ph + t * 11) * fr * w * 2
            s.append((x, -t * L, 0.0))
        out.append(s)
    return out


def render_textures(colour, grey, out_dir, size=512, tile=128, seed=3):
    """Render the lock atlas and the short-hair tile for one hair colour. Resets the scene.
    Both are rendered at twice their size and filtered down (like every `game` map), so strands thinner
    than a texel average into soft locks instead of aliasing into noise that costs WebP bytes."""
    from . import util
    util.reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'; sc.cycles.samples = 16; sc.cycles.use_denoising = False
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    sc.render.filter_size = 1.0
    mat = _strand_mat(colour, grey, 'hair_albedo')
    rr = random.Random(seed)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'
    cam.rotation_euler = (0, 0, 0)
    os.makedirs(out_dir, exist_ok=True)
    paths = {}
    # atlas: COLS locks, from a dense clump to a few strays, each in its own column, root at the top
    strands = []
    px = 1.0 / size
    for c in range(COLS):
        cx = (c + 0.5) / COLS
        dense = 1 - c / (COLS - 1)
        n = int(60 + 260 * dense)
        w = (0.75 + 0.15 * rr.random()) / COLS
        for s in _lock(rr, cx, w, n, clump=0.35 + 0.4 * dense):
            strands.append([(x, 0.985 + y * 0.97, z) for x, y, z in s])
    o = _curves('atlas', strands, 0.7 * px, mat)
    cam.data.ortho_scale = 1.0
    cam.location = (0.5, 0.5, 1.0)
    sc.render.resolution_x = sc.render.resolution_y = size * 2
    paths['atlas'] = os.path.join(out_dir, 'atlas.png')
    sc.render.filepath = paths['atlas']
    bpy.ops.render.render(write_still=True)
    _shrink(paths['atlas'], size)
    bpy.data.objects.remove(o)
    # tile: short strands pointing down the image, wrapped round both edges so it repeats
    strands = []
    tp = 1.0 / tile
    for _ in range(1400):
        x, y = rr.random(), rr.random()
        L = rr.uniform(0.18, 0.32)
        ang = rr.gauss(0, 0.18)
        s = [(x + math.sin(ang) * L * t, y - math.cos(ang) * L * t, 0.0) for t in np.linspace(0, 1, 6)]
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                strands.append([(a + dx, b + dy, z) for a, b, z in s])
    o = _curves('tile', strands, 0.9 * tp, mat)
    sc.render.resolution_x = sc.render.resolution_y = tile * 2
    paths['tile'] = os.path.join(out_dir, 'tile.png')
    sc.render.filepath = paths['tile']
    bpy.ops.render.render(write_still=True)
    _shrink(paths['tile'], tile)
    return paths


def _shrink(path, size):
    im = bpy.data.images.load(path)
    im.scale(size, size)
    im.filepath_raw = path; im.file_format = 'PNG'; im.save()
    bpy.data.images.remove(im)


# ── geometry ─────────────────────────────────────────────────────────────────

def _resample(pts, n):
    P = np.array([tuple(p) for p in pts])
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    s = np.linspace(0, d[-1], n + 1)
    return [Vector(tuple(np.interp(si, d, P[:, i]) for i in range(3))) for si in s]


def _polar_uv(ctx, co, repeat):
    from .groom import _canon, _az_el
    az, el = _az_el(_canon(ctx, co))
    r = (90.0 - el) / 180.0
    return ((az / 360.0 + 0.5) * repeat[0], -r * repeat[1])


def _only(me, uv, col):
    """Strip what the body copy carried (its own UVs, face zones, skin weights): one UV map and one
    colour (glTF TEXCOORD_0 and COLOR_0), so the shell and the cards join cleanly."""
    for a in [a.name for a in me.uv_layers if a.name != uv]:
        me.uv_layers.remove(me.uv_layers[a])
    for a in [a.name for a in me.color_attributes if a.name != col]:
        me.color_attributes.remove(me.color_attributes[a])
    keep = {uv, col, 'position', 'material_index', 'sharp_face'}
    for a in [a.name for a in me.attributes if a.name not in keep and not a.name.startswith('.')]:
        me.attributes.remove(me.attributes[a])
    me.uv_layers[uv].active = me.uv_layers[uv].active_render = True
    me.color_attributes.active_color = me.color_attributes[col]
    me.color_attributes.render_color_index = me.color_attributes.active_color_index


def shell(ctx, surf, lift, repeat=(24, 18), cover=1.0):
    """The groom surface lifted `lift` metres off the skin, polar UVs repeating the tile, density in
    the colour alpha. Returns a mesh object."""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(surf.data)
    for lay in list(bm.verts.layers.deform.values()):     # the body's skin weights: the shell rides the head
        bm.verts.layers.deform.remove(lay)
    dens = bm.verts.layers.float.get('density')
    for v in bm.verts:
        v.co = v.co + v.normal * lift
    uv = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    col = bm.loops.layers.color.new('Col')
    for f in bm.faces:
        us = [_polar_uv(ctx, lp.vert.co, repeat) for lp in f.loops]
        u0 = us[0][0]                                   # keep a face on one side of the seam at the back
        for lp, (u, v) in zip(f.loops, us):
            if u - u0 > repeat[0] / 2:
                u -= repeat[0]
            elif u0 - u > repeat[0] / 2:
                u += repeat[0]
            lp[uv].uv = (u, v)
            a = lp.vert[dens] if dens else 1.0
            lp[col] = (1.0, 1.0, 1.0, a * cover)
    me = bpy.data.meshes.new('hair_shell'); bm.to_mesh(me); bm.free()
    _only(me, uv='UVMap', col='Col')
    o = bpy.data.objects.new('hair_shell', me)
    bpy.context.scene.collection.objects.link(o)
    return o


def _out(ctx, p):
    """Outward from the head centre, or from the neck axis below it: the smooth normal hair cards
    are shaded with (flat card normals light every ribbon differently and read as sheets of plastic)."""
    hc = ctx.head_c
    ref = hc if p.z > hc.z - 0.06 else Vector((hc.x, hc.y + 0.02, p.z))
    d = p - ref
    return d.normalized() if d.length > 1e-6 else Vector((0, 1, 0))


def smooth_normals(obj, ctx):
    """Custom split normals = _out() at every vertex (exported as the glTF normals)."""
    me = obj.data
    me.normals_split_custom_set_from_vertices([tuple(_out(ctx, v.co)) for v in me.vertices])


def cards(ctx, guides, normal_at, width, n_max=110, seed=1):
    """Ribbons along guides (lists of points). normal_at(point) -> surface normal. Returns a mesh."""
    import bmesh
    rr = random.Random(seed)
    if len(guides) > n_max:
        guides = rr.sample(guides, n_max)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    col = bm.loops.layers.color.new('Col')
    for gi, g in enumerate(guides):
        pts = _resample(g, SEGS)
        c = rr.randrange(COLS)
        w0 = width * rr.uniform(0.8, 1.25)
        rows = []
        for k, p in enumerate(pts):
            t = k / SEGS
            tang = (pts[min(k + 1, SEGS)] - pts[max(k - 1, 0)]).normalized()
            n = _out(ctx, p) if t > 0.35 else normal_at(p)     # hanging hair: face away from the head
            side = tang.cross(n).normalized()
            w = w0 * (1.0 - 0.45 * t)
            rows.append((bm.verts.new(p - side * w * 0.5), bm.verts.new(p + side * w * 0.5), t))
        for (a0, a1, t0), (b0, b1, t1) in zip(rows, rows[1:]):
            f = bm.faces.new((a0, a1, b1, b0))
            for lp, (u, v) in zip(f.loops, ((0, t0), (1, t0), (1, t1), (0, t1))):
                lp[uv].uv = ((c + 0.04 + 0.92 * u) / COLS, 1.0 - 0.015 - 0.97 * v)
                lp[col] = (1.0, 1.0, 1.0, 1.0)
    me = bpy.data.meshes.new('hair_cards'); bm.to_mesh(me); bm.free()
    _only(me, uv='UVMap', col='Col')
    o = bpy.data.objects.new('hair_cards', me)
    bpy.context.scene.collection.objects.link(o)
    return o


def material(name, image_path, rough=0.55):
    """glTF-friendly alpha-clipped hair material (exports as alphaMode MASK, doubleSided)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    img = bpy.data.images.load(image_path, check_existing=True)
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img
    vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    a = nt.nodes.new('ShaderNodeMath'); a.operation = 'MULTIPLY'
    nt.links.new(tex.outputs['Alpha'], a.inputs[0]); nt.links.new(vc.outputs['Alpha'], a.inputs[1])
    clip = nt.nodes.new('ShaderNodeMath'); clip.operation = 'ROUND'     # glTF exporter: ROUND = alpha clip 0.5
    nt.links.new(a.outputs[0], clip.inputs[0])
    bs = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(tex.outputs['Color'], bs.inputs['Base Color'])
    nt.links.new(clip.outputs[0], bs.inputs['Alpha'])
    bs.inputs['Roughness'].default_value = rough
    bs.inputs['Specular IOR Level'].default_value = 0.35
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(bs.outputs[0], out.inputs['Surface'])
    m.use_backface_culling = False
    m.surface_render_method = 'DITHERED'
    return m


TUCK_Z = -0.12   # canonical head height (below the head centre) where tucked hair stops: the collar line


def build(B, objs, textures, name='hair', tuck=False):
    """Game meshes for the groom objects `objs` (groom.grow's output) on base B: shells for short
    layers and under long ones, cards for anything longer than 1.5 cm. tuck: long hair stops at the
    collar line (TUCK_Z), the version the game shows under a cape or a high collar, so the cards can
    never poke through them. Returns one mesh object on the head bone (vertex group 'head'), parented
    to B.rig."""
    from .util import join
    from .groom import _Walker
    ctx = B.ctx
    parts = []
    m_tile = material(name + '_shell', textures['tile'])
    m_atlas = material(name + '_cards', textures['atlas'])
    walker = _Walker(ctx, B.ref)
    for o in objs:
        surf = o.data.surface
        g = o.data
        n_pts = len(g.curves[0].points) if len(g.curves) else 0
        P = np.empty(len(g.position_data) * 3, dtype=np.float32)
        g.position_data.foreach_get('vector', P)
        P = P.reshape(len(g.curves), n_pts, 3)
        length = float(np.mean(np.linalg.norm(np.diff(P, axis=1), axis=2).sum(1))) if n_pts else 0.0
        long_ = length > 0.015
        # short hair: the tile scaled to the strand length (one tile = ~4 strand lengths); stubble
        # sparser (alpha below 1 clips the thinner strands away)
        rep = 24 * max(0.5, min(3.0, 0.006 / max(length, 0.002))) if not long_ else 24
        sh = shell(ctx, surf, 0.0008 if long_ else 0.0012, repeat=(round(rep), round(rep * 0.75)),
                   cover=0.62 if length < 0.0035 else 1.0)
        sh.data.materials.append(m_tile)
        parts.append(sh)
        if long_:
            guides = [[Vector(tuple(q)) for q in row] for row in P]
            if tuck:
                hz = ctx.head_c.z + TUCK_Z * ctx.hs
                guides = [g[:max(3, next((i for i, q in enumerate(g) if q.z < hz), len(g)))] for g in guides]
            area = sum(p.area for p in surf.data.polygons)
            n_max = 140 if length > 0.08 else 80
            spacing = math.sqrt(area / min(len(guides), n_max))
            cd = cards(ctx, guides, lambda q: walker.nearest(q, hug=True)[1], spacing * 2.1, n_max=n_max)
            cd.data.materials.append(m_atlas)
            parts.append(cd)
    mesh = join(parts, name) if len(parts) > 1 else parts[0]
    smooth_normals(mesh, ctx)
    mesh.vertex_groups.clear()
    vg = mesh.vertex_groups.new(name='head')
    vg.add(list(range(len(mesh.data.vertices))), 1.0, 'REPLACE')
    mesh.parent = B.rig
    mod = mesh.modifiers.new('rig', 'ARMATURE'); mod.object = B.rig
    return mesh
