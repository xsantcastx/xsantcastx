"""The Forge's bake pipeline: a clean low-poly game mesh, a high-poly detail mesh, a cage, and one
texture set baked high to low, wearing one master material.

    low   the mesh the game draws (the built model, decimated to game.tris when the spec asks)
    high  the full built mesh, subdivided and displaced with procedural detail (HIGH[item id], the
          spec's "highpoly" block): cloth and leather wrinkles, dents in metal and polymer, engraved
          grooves on the material slots it names. The shader bump of every material rides along.
    cage  the low mesh pushed out along its normals; bake rays start on it and look inward, so
          layered parts and dents deeper than the low surface still bake without gaps.

Passes: colour, tangent normal, roughness (+ metal mask), AO and curvature (one emission pass off the
high mesh), specular level, emission, and a material ID map. AO goes into R of the metallicRoughness
image (glTF ORM packing: R occlusion, G roughness, B metal; export.py points occlusionTexture at it,
zero extra bytes). Curvature and the ID map are authoring maps: they never ship, they drive skins.

Master material + instances: every model wears the one `forge_master` graph (colour, ORM, normal,
specular, emission). A skin is an instance of it: per material slot `color`, `wear` and `dirt` params.
After a bake, INSTANCE_DATA[name] keeps the colour, ID, AO and curvature pixels, so `instance()` makes
a skin's colour map in numpy (no rebuild, no rebake, the exact same mesh and normal/ORM maps).

Game budget (spec "game": {"tris", "color", "normal", "rough"}): map sizes in pixels; with a game
block every map is baked at twice its size and filtered down. "tris": decimate the game mesh and bake
the full mesh onto it (do not use on plate armour: collapse shreds thin lames).

Specular: each material's Specular IOR Level (mats.SPEC) is baked into a small `_spec` image
(alpha = glTF specularFactor); export.py writes it as KHR_materials_specular."""
import bpy
import os

# item id -> its spec's "game" block (filled by forge.py)
GAME = {}
# item id -> its spec's "highpoly" block (filled by forge.py)
HIGH = {}
# baked name -> pixels a skin instance is made from (see instance())
INSTANCE_DATA = {}
# baked name -> fn({slot: linear rgb}) -> {slot: material}: the same materials with other base
# colours (modular.py sets it for items with skins); one extra colour pass makes skins exact
PROBE = {}


def unwrap(obj, size=1024, margin_px=2.5, islands=None):
    """Smart-project, then even out texel density and repack tightly. Smart project's own packing
    (a fixed 0.004 margin per island, thousands of islands on armour) used only ~7% of the map, so
    engraving and bump detail were averaged away in the bake; this packs to ~30%, about 4x the texel
    density. The gap is a fixed number of pixels at the bake size. islands(obj): may rescale the UV
    islands before they are packed (machines.py gives faces the camera never sees less of the map)."""
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if not obj.data.uv_layers:
        obj.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.001, area_weight=0.6, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    if islands:
        islands(obj)
    bpy.ops.uv.pack_islands(margin_method='FRACTION', margin=margin_px / size, rotate=True, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')


def _img(name, size, non_color=False, alpha=False):
    im = bpy.data.images.new(name, size, size, alpha=alpha)
    if non_color:
        im.colorspace_settings.name = 'Non-Color'
    return im


def _target(obj, img):
    for m in obj.data.materials:
        nt = m.node_tree
        for n in nt.nodes:
            n.select = False
        t = nt.nodes.get('__bake') or nt.nodes.new('ShaderNodeTexImage')
        t.name = '__bake'; t.image = img; t.select = True
        nt.nodes.active = t


_HL = {}     # high-to-low bake settings for the current bake, empty when baking a mesh onto itself


def _bake(kind, **kw):
    bpy.ops.object.bake(type=kind, margin=4, use_clear=True, **_HL, **kw)


def _tris(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def _high_low(obj, tris):
    """Keep a full-detail copy of obj as the bake source and, when `tris` is set, decimate obj itself
    (same object, so callers keep their reference) to it. Returns the high copy."""
    high = obj.copy(); high.data = obj.data.copy(); high.name = obj.name + '_high'
    bpy.context.scene.collection.objects.link(high)
    if not tris:
        return high
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    m = obj.modifiers.new('game_tris', 'DECIMATE')
    m.ratio = tris / _tris(obj); m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=m.name)
    return high


def _spec_pass(obj, size):
    """Bake each material's Specular IOR Level (x2 = glTF specularFactor) into a grey image, by
    routing it through emission for one EMIT pass. Returns the image, or None when every material
    uses the default 0.5."""
    vals, saved = [], []
    for m in obj.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                vals.append(n.inputs['Specular IOR Level'])
    if all(not i.is_linked and abs(i.default_value - 0.5) < 1e-3 for i in vals):
        return None
    for m in obj.data.materials:
        nt = m.node_tree
        for n in nt.nodes:
            if n.type != 'BSDF_PRINCIPLED':
                continue
            ec, es, sp = n.inputs['Emission Color'], n.inputs['Emission Strength'], n.inputs['Specular IOR Level']
            saved.append((nt, n, [l.from_socket for l in ec.links], [l.from_socket for l in es.links],
                          tuple(ec.default_value), es.default_value))
            for l in list(ec.links) + list(es.links):
                nt.links.remove(l)
            es.default_value = 1.0
            if sp.is_linked:                       # x2 is folded in below for linked values too
                nt.links.new(sp.links[0].from_socket, ec)
            else:
                v = sp.default_value
                ec.default_value = (v, v, v, 1.0)
    img = _img(obj.name + '_spec', size, non_color=True)
    _target(obj, img)
    _bake('EMIT')
    for nt, n, ecl, esl, ecv, esv in saved:
        ec, es = n.inputs['Emission Color'], n.inputs['Emission Strength']
        for l in list(ec.links):
            nt.links.remove(l)
        ec.default_value = ecv; es.default_value = esv
        for s_ in ecl:
            nt.links.new(s_, ec)
        for s_ in esl:
            nt.links.new(s_, es)
    return img


# ------------------------------------------------------------------------------------ high-poly detail
# Which surface detail each material kind gets, as a share of the spec's amplitude (metres, below).
WRINKLE_KINDS = {'fabric': 1.0, 'camo': 1.0, 'cloth_torn': 1.0, 'leather': 0.55, 'zombie_skin': 0.35,
                 'flesh': 0.35, 'skin': 0.2}
DENT_KINDS = {'metal_painted': 1.0, 'gunmetal': 0.6, 'iron': 1.0, 'polymer': 0.45, 'bone': 0.4}
HIGH_DEFAULTS = {'wrinkles': 0.0035, 'dents': 0.0025, 'engrave': [], 'engrave_depth': 0.0012,
                 'tris': 250000, 'cage': 0.008}


def _subdivide(high, target):
    """Subdivide the high mesh until it reaches about `target` triangles. Catmull-Clark rounds the
    low mesh's facets into the smooth surface its shading already shows (simple subdivision keeps the
    flat facets, and they bake into the normal map as visible panels); edges the low mesh shades sharp
    and open borders get full crease, so hard edges, hems and plate rims keep their shape."""
    import math
    import bmesh
    n = max(_tris(high), 1)
    levels = min(3, max(0, math.ceil(math.log(target / n, 4)))) if target > n else 0
    for m in list(high.modifiers):              # rest pose: the armature is identity, drop it
        high.modifiers.remove(m)
    if levels:
        bm = bmesh.new(); bm.from_mesh(high.data)
        cr = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
        for e in bm.edges:
            flat = not all(f.smooth for f in e.link_faces)
            if not e.smooth or flat or len(e.link_faces) != 2:
                e[cr] = 1.0
        bm.to_mesh(high.data); bm.free()
        m = high.modifiers.new('hp_subd', 'SUBSURF')
        m.subdivision_type = 'CATMULL_CLARK'; m.levels = m.render_levels = levels
        m.use_creases = True; m.boundary_smooth = 'PRESERVE_CORNERS'; m.use_limit_surface = False
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(high.evaluated_get(dg))
        old = high.data
        high.modifiers.remove(m)
        high.data = me
        bpy.data.meshes.remove(old)
        for p in me.polygons:
            p.use_smooth = True
    return levels


def _detail(high, hp):
    """Displace the high mesh along its normals: ridged wrinkles stretched along the body on cloth and
    leather, sparse round dents on metal, polymer and bone, and engraved grooves (Voronoi cell edges
    plus a wavy scroll line) on the slots named in hp["engrave"]. Deterministic (fixed noise), so
    every rebuild and every skin gets the same high mesh."""
    import numpy as np
    from mathutils import Vector, noise
    me = high.data
    nv = len(me.vertices)
    wr = np.zeros(nv, np.float32); dn = np.zeros(nv, np.float32); en = np.zeros(nv, np.float32)
    engrave = set(hp.get('engrave') or [])
    per = []
    for m in me.materials:
        k = m.get('forge_kind', '') if m else ''
        key = m.name.split(':')[-1] if m else ''
        per.append((WRINKLE_KINDS.get(k, 0.0), DENT_KINDS.get(k, 0.0), 1.0 if (key in engrave or k in engrave) else 0.0))
    for p in me.polygons:
        w, d, e = per[p.material_index] if p.material_index < len(per) else (0, 0, 0)
        if not (w or d or e):
            continue
        for vi in p.vertices:
            wr[vi] = max(wr[vi], w); dn[vi] = max(dn[vi], d); en[vi] = max(en[vi], e)
    co = np.empty(nv * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    me.calc_normals_split() if hasattr(me, 'calc_normals_split') else None
    nr = np.empty(nv * 3, np.float32); me.vertices.foreach_get('normal', nr); nr = nr.reshape(-1, 3)
    aw, ad, ae = hp['wrinkles'], hp['dents'], hp['engrave_depth']
    off = np.zeros(nv, np.float32)
    for i in np.nonzero((wr > 0) | (dn > 0) | (en > 0))[0]:
        x, y, z = co[i]
        o = 0.0
        if wr[i]:
            # stretched along Z (folds hang and compress along limbs), domain-warped, ridged
            q = Vector((x * 22.0, y * 22.0, z * 7.0))
            q += noise.noise_vector(Vector((x, y, z)) * 5.0) * 0.8
            r = 1.0 - abs(noise.noise(q))
            o += aw * wr[i] * (r ** 4 - 0.25)
        if dn[i]:
            dist, pts = noise.voronoi(Vector((x, y, z)) * 28.0)
            if noise.noise(Vector(pts[0]) * 3.1 + Vector((7.0, 1.0, 3.0))) > 0.15:   # ~1 cell in 3 is dented
                t = max(0.0, 1.0 - dist[0] / 0.55)
                o -= ad * dn[i] * t * t
        if en[i]:
            dist, _ = noise.voronoi(Vector((x, y, z)) * 14.0)
            edge = dist[1] - dist[0]
            g = max(0.0, 1.0 - edge / 0.06)
            s = abs(np.sin(z * 90.0 + 2.5 * noise.noise(Vector((x, y, z)) * 6.0)))
            g = max(g, max(0.0, 1.0 - s / 0.12) * 0.8)
            o -= ae * en[i] * g
        off[i] = o
    co += nr * off[:, None]
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    return float(np.abs(off).max()) if nv else 0.0


def _outward(obj):
    """Point every shell's faces outward. Gear is often built from parts with flipped faces (the GLB
    is double-sided, so it never showed); a cage built off them would sit inside the part and its
    rays would bake the back face: black, inverted normals."""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(obj.data)
    before = [f.normal.copy() for f in bm.faces]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    flipped = sum(1 for f, n in zip(bm.faces, before) if f.normal.dot(n) < 0)
    bm.to_mesh(obj.data); bm.free()
    obj.data.update()
    return flipped


def _cage(low, dist):
    """The low mesh pushed out by `dist` along its vertex normals (same topology, as Blender needs)."""
    import numpy as np
    cage = low.copy(); cage.data = low.data.copy(); cage.name = low.name + '_cage'
    for m in list(cage.modifiers):
        cage.modifiers.remove(m)
    bpy.context.scene.collection.objects.link(cage)
    me = cage.data
    n = len(me.vertices)
    co = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', co)
    nr = np.empty(n * 3, np.float32); me.vertices.foreach_get('normal', nr)
    me.vertices.foreach_set('co', co + nr * dist)
    me.update()
    cage.hide_render = True
    return cage


def _remove(obj):
    if obj is None:
        return
    me = obj.data
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(me)


# ------------------------------------------------------------------------------------ helper passes
def _emit_mat(name, build):
    """A throwaway material whose surface is pure emission of build(node_tree) -> colour socket."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(build(nt), em.inputs['Color'])
    nt.links.new(em.outputs[0], out.inputs['Surface'])
    return m


def _swap(obj, mats):
    saved = list(obj.data.materials)
    for i in range(len(saved)):
        obj.data.materials[i] = mats[i] if isinstance(mats, list) else mats
    return saved


def _restore(obj, saved):
    for i, m in enumerate(saved):
        obj.data.materials[i] = m


def _ao_curv(nt, ao_dist):
    """R = ambient occlusion (only this object, so the body and other parts never shadow it),
    G = curvature from Cycles pointiness (0.5 flat, up convex, down concave)."""
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
    ao.only_local = True; ao.samples = 16
    ao.inputs['Distance'].default_value = ao_dist
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = 0.4; mr.inputs['From Max'].default_value = 0.6
    nt.links.new(geo.outputs['Pointiness'], mr.inputs['Value'])
    cc = nt.nodes.new('ShaderNodeCombineColor')
    nt.links.new(ao.outputs['AO'], cc.inputs['Red'])
    nt.links.new(mr.outputs['Result'], cc.inputs['Green'])
    return cc.outputs['Color']


def _id_color(i):
    """Material slot i -> a flat, far-apart colour (decoded back by nearest match)."""
    return ((i % 4) / 3.0, ((i // 4) % 4) / 3.0, ((i // 16) % 4) / 3.0, 1.0)


def _pixels(img):
    import numpy as np
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)


def _resize(a, n):
    """Square 2D array to n x n: box filter when shrinking by a whole factor, else nearest."""
    import numpy as np
    m = a.shape[0]
    if m == n:
        return a
    if m % n == 0:
        f = m // n
        return a.reshape(n, f, n, f).mean(axis=(1, 3))
    idx = (np.arange(n) * m // n)
    return a[idx][:, idx]


def _blur(a, r):
    """Separable box blur of radius r (pixels), twice (close to a Gaussian)."""
    import numpy as np
    for _ in range(2):
        for ax in (0, 1):
            p = np.pad(a, [(r, r) if i == ax else (0, 0) for i in range(2)], mode='edge')
            c = np.cumsum(p, axis=ax, dtype=np.float64)
            c = np.concatenate([np.zeros_like(np.take(c, [0], axis=ax)), c], axis=ax)
            n = a.shape[ax]
            a = ((np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis=ax) - np.take(c, range(0, n), axis=ax))
                 / (2 * r + 1)).astype(np.float32)
    return a


def register(spec):
    """Read a spec's "game" and "highpoly" blocks (forge.py and preview.py call this)."""
    if spec.get('game'):
        GAME[spec['id']] = spec['game']
    if spec.get('highpoly'):
        HIGH[spec['id']] = spec['highpoly']


def _decode_ids(px, n):
    import numpy as np
    pal = np.array([_id_color(i)[:3] for i in range(n)], np.float32)
    d = ((px[..., None, :3] - pal[None, None]) ** 2).sum(-1)
    return d.argmin(-1).astype(np.int16)


# ------------------------------------------------------------------------------------ master material
MASTER = 'forge_master'


def master(name, col, orm, nrm, em=None, spec=None, instance=None):
    """The one master material every Forge model wears: base colour map, ORM map (R occlusion,
    G roughness, B metal), tangent normal map, optional emission and specular maps. Its instance
    params (per slot colour / wear / dirt) are kept on the material as `forge_instance` and ship as
    glTF material extras with `forge_master`, so the game and tools can tell which skin it is."""
    import json
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = col
    nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nrm
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = orm
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tr.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    if em is not None:
        te = nt.nodes.new('ShaderNodeTexImage'); te.image = em
        nt.links.new(te.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = 1.0
    if spec is not None:
        m['forge_specular'] = spec.name            # exported as material extras; export.py embeds it
    m['forge_master'] = MASTER
    m['forge_orm'] = 1.0                           # occlusion strength; export.py adds occlusionTexture
    m['forge_instance'] = json.dumps(instance or {}, separators=(',', ':'))
    return m


INSTANCE_KEYS = {'color', 'wear', 'dirt'}


def instance_ok(base_defs, overrides):
    """True when a skin only changes instance params (colour, wear, dirt) of existing slots, so it
    can be made from the baked maps instead of a rebuild. Anything else (kind, camo colours, blood,
    scale) changes the surface itself and needs a full bake."""
    return all(k in base_defs and set(d) <= INSTANCE_KEYS for k, d in overrides.items())


def instance(name, new_name, overrides, base_defs):
    """A skin as an instance of the master: a new colour image for `new_name`, made from the colour,
    ID, AO and curvature pixels the bake of `name` kept. Per overridden slot:
      color  exact for the Forge's materials: each texel is an affine function of its slot's base
             colour (tints, mixes and grime are), so the bake keeps a second colour pass made with
             probe base colours (PROBE) and solves the new texel from the two. Paint fades, bare
             metal under worn paint, rust and blood all land where a full rebake puts them.
      wear   +/- delta: lighten convex edges (curvature) like rubbed paint and leather.
      dirt   +/- delta: darken cavities (AO) toward grime brown.
    Returns the new Blender image (packed)."""
    import numpy as np
    from . import mats
    D = INSTANCE_DATA[name]
    px = D['color'].copy()
    srgb = px[..., :3]                             # byte image pixels are sRGB-encoded: tint in linear
    to_lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    px[..., :3] = to_lin(srgb)
    if 'probe' in D:
        D = dict(D, probe=to_lin(D['probe'][..., :3]))
    ids = D['ids']
    for key, d in overrides.items():
        if key not in D['slots']:
            continue
        sel = ids == D['slots'].index(key)
        if not sel.any():
            continue
        old = base_defs.get(key, {})
        rgb = px[..., :3]
        if 'color' in d:
            n = np.array(mats.rgb(d['color'])[:3], np.float32)
            o = np.array(mats.rgb(old.get('color', 'olive'))[:3], np.float32)
            if 'probe' in D and key in D['probe_cols']:
                # exact: every texel is affine in its slot's base colour (C = c + K * base), and two
                # bakes (real base, probe base) give K per texel and channel
                p = np.array(D['probe_cols'][key], np.float32)
                K = (D['probe'][sel] - rgb[sel]) / (p - o)
                rgb[sel] = np.clip(rgb[sel] + K * (n - o), 0.0, 1.0)
            else:                                  # no probe bake: plain tint by new/old
                rgb[sel] = np.clip(rgb[sel] * (n / np.maximum(o, 0.004)), 0.0, 1.0)
        if 'wear' in d:
            dw = d['wear'] - old.get('wear', 0.3)
            edge = np.clip((D['curv'][sel] - 0.55) / 0.2, 0, 1)[:, None]
            rgb[sel] = np.clip(rgb[sel] + dw * edge * (rgb[sel] * 0.9 + 0.06), 0.0, 1.0)
        if 'dirt' in d:
            dd = d['dirt'] - old.get('dirt', 0.5)
            cav = np.clip(1.0 - D['ao'][sel], 0, 1)[:, None] * 0.7 + 0.15
            grime = np.array((0.035, 0.028, 0.02), np.float32)
            rgb[sel] = np.clip(rgb[sel] + dd * cav * (grime - rgb[sel]), 0.0, 1.0)
    lin = np.clip(px[..., :3], 0.0, 1.0)
    px[..., :3] = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)
    h, w = px.shape[:2]
    img = _img(new_name + '_color', w)
    img.pixels.foreach_set(px.ravel())
    img.update(); img.pack()
    return img


def apply_instance(obj, name, new_name, overrides, base_defs):
    """Re-skin a baked object in place: a new master instance (own colour map, same normal/ORM/spec
    images) renamed to `new_name`. The previous material is kept for the caller's earlier exports."""
    import json
    old = obj.data.materials[0]
    m = old.copy(); m.name = new_name
    col = instance(name, new_name, overrides, base_defs)
    for n in m.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image is not None and n.image.name.endswith('_color'):
            n.image = col
    params = json.loads(old.get('forge_instance', '{}'))
    for k, d in overrides.items():
        params.setdefault(k, {}).update(d)
    m['forge_instance'] = json.dumps(params, separators=(',', ':'))
    obj.data.materials[0] = m
    obj.name = new_name
    return m


# ------------------------------------------------------------------------------------ the bake
def _drop_alpha_cards(obj):
    """Alpha cards (MakeHuman CC0 eyebrows and eyelashes, mats prop forge_alpha) can't live in the one
    opaque baked atlas: they'd export as solid slabs. The game keeps the skin's painted brows instead;
    hero renders (no bake) keep the cards."""
    import bmesh
    idx = {i for i, sl in enumerate(obj.material_slots) if sl.material and sl.material.get('forge_alpha')}
    if not idx:
        return
    bm = bmesh.new(); bm.from_mesh(obj.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in idx], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data); bm.free()


def bake(obj, size=1024, out_dir=None, name=None, samples=4, game=None, highpoly=None, high=None, islands=None):
    """Returns the new single (master instance) material. Textures are packed into the .blend and
    written by glTF export. game (or GAME[item id]): {"tris": decimate to this and bake high to low,
    "color"/"normal"/"rough": map sizes; defaults size, size, size // 2}. highpoly (or HIGH[item id]):
    {"wrinkles", "dents" (metres), "engrave": [slot keys or kinds], "engrave_depth", "tris" (high-poly
    target), "cage" (metres)}; see HIGH_DEFAULTS. high: a hand-built high mesh (machines.py): every pass
    comes off it, and it is not subdivided. Set FORGE_BAKE_DEBUG=<dir> to write every map as PNG."""
    import numpy as np
    name = name or obj.name
    _drop_alpha_cards(obj)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = samples
    s.cycles.use_denoising = False

    def _lookup(reg):
        return next((v for k, v in reg.items() if name == k or name.startswith(k + '_')), None)
    if game is None:
        game = _lookup(GAME) or {}
    if highpoly is None:
        highpoly = _lookup(HIGH)
    hp = {**HIGH_DEFAULTS, **highpoly} if highpoly else None
    cs, ns, rs = game.get('color', size), game.get('normal', size), game.get('rough', size // 2)
    tris = game.get('tris')
    flipped = _outward(obj) if hp else 0
    unwrap(obj, max(cs, ns), islands=islands)                       # on the full mesh: decimation keeps the islands whole
    decimate = bool(tris and _tris(obj) > tris) or high is not None
    if high is None:
        high = _high_low(obj, tris if decimate else None) if (decimate or hp) else None
    elif hp:
        hp['tris'] = 0
    cage = None
    stats = {}
    if hp:
        stats['levels'] = _subdivide(high, hp['tris'])
        stats['detail_m'] = _detail(high, hp)
        stats['high_tris'] = _tris(high)
    hl_full = {}
    if high is not None:
        reach = hp['cage'] + (stats.get('detail_m') or 0.0) if hp else 0.012
        cage = _cage(obj, reach)
        hl_full = dict(use_selected_to_active=True, use_cage=True, cage_object=cage.name,
                       max_ray_distance=reach * 2.5)
    emit_any = any(m.get('forge_emit', 0) > 0 for m in obj.data.materials)
    metal_any = any(m.get('forge_metal', 0) > 0 for m in obj.data.materials)
    slots = [m.name.split(':')[-1] for m in obj.data.materials]

    def _from(use_high):
        """Bake from the high mesh through the cage, or from the low mesh onto itself."""
        use_high = use_high and high is not None
        if high is not None:                       # out of the way of the low mesh's own shader AO
            high.hide_render = not use_high
        _HL.clear()
        if use_high:
            _HL.update(hl_full)
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        if use_high:
            high.select_set(True)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
    # Surface passes (colour, roughness, specular, emission) come off the high mesh only when the low
    # one was decimated. With high-poly detail alone they bake on the low mesh, exactly as tuned (the
    # materials read pointiness for wear, which a subdivided mesh would change); the high mesh gives
    # the normal, AO and curvature passes.
    surf = decimate

    # A metallic BSDF bakes near-black diffuse colour: zero metal for the colour pass, restore after.
    saved = []
    for m in obj.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and not n.inputs['Metallic'].is_linked:
                saved.append((n, n.inputs['Metallic'].default_value)); n.inputs['Metallic'].default_value = 0.0
    # With a game budget, bake at twice the map size and filter down: detail finer than a texel
    # (mail rings, grain) averages out instead of aliasing into noise that costs bytes and shimmers.
    ss = 2 if game else 1

    def _pass(img, n, kind, use_high, **kw):
        _from(use_high)
        _target(obj, img)
        _bake(kind, **kw)
        if img.size[0] != n:
            img.scale(n, n)
        return img
    _from(surf)
    spec = _spec_pass(obj, max(64, cs // 4))
    col = _pass(_img(name + '_color', cs * ss), cs, 'DIFFUSE', surf, pass_filter={'COLOR'})
    probe_fn = PROBE.pop(name, None)
    cpr = probe_cols = None
    if probe_fn is not None:
        from . import mats as _m
        probe_cols, olds = {}, {}
        for mat in obj.data.materials:
            key = mat.name.split(':')[-1]
            if isinstance(mat.get('forge_color'), str):
                o = _m.rgb(mat['forge_color'])[:3]
                probe_cols[key] = tuple(0.9 if v < 0.45 else 0.05 for v in o)
        PM = probe_fn(probe_cols)
        pm = [PM.get(k, m) for k, m in zip(slots, obj.data.materials)]
        for m in PM.values():
            for nd in m.node_tree.nodes:
                if nd.type == 'BSDF_PRINCIPLED' and not nd.inputs['Metallic'].is_linked:
                    nd.inputs['Metallic'].default_value = 0.0
        psrc = high if (surf and high is not None) else obj
        kept = _swap(psrc, pm)
        cpr = _pass(_img(name + '_probe', cs * ss), cs, 'DIFFUSE', surf, pass_filter={'COLOR'})
        _restore(psrc, kept)
        for m in PM.values():
            bpy.data.materials.remove(m)
    for n, v in saved:
        n.inputs['Metallic'].default_value = v
    nrm = _pass(_img(name + '_normal', ns * ss, non_color=True), ns, 'NORMAL', True, normal_space='TANGENT')
    rgh = _pass(_img(name + '_rough', rs * ss, non_color=True), rs, 'ROUGHNESS', surf)
    em = None
    if emit_any:
        em = _pass(_img(name + '_emit', cs // 2 * ss), cs // 2, 'EMIT', surf)

    # AO (R) and curvature (G): one emission pass off the high mesh (or the mesh itself).
    src = high if high is not None else obj
    aoc_mat = _emit_mat('__ao_curv', lambda nt: _ao_curv(nt, hp.get('ao', 0.08) if hp else 0.08))
    kept = _swap(src, aoc_mat)
    s.cycles.samples = max(samples, 16)
    aoc = _pass(_img(name + '_aocurv', cs * ss, non_color=True), cs, 'EMIT', True)
    s.cycles.samples = samples
    _restore(src, kept)
    # Material ID: flat colour per slot, baked on the low mesh itself (same slots as the high one).
    ids_m = [_emit_mat('__id%d' % i, lambda nt, i=i: _rgba(nt, _id_color(i))) for i in range(len(slots))]
    kept = _swap(obj, ids_m)
    idimg = _pass(_img(name + '_id', cs, non_color=True), cs, 'EMIT', False)
    _restore(obj, kept)
    for m in [aoc_mat] + ids_m:
        bpy.data.materials.remove(m)

    # ORM: R = AO, G = roughness, B = metal mask (guns: the smooth parts are bare metal).
    px = _pixels(rgh)
    r = px[..., 1].copy()
    # AO is low-frequency light: a small blur drops the sample noise that would cost WebP bytes.
    px[..., 0] = _blur(_resize(_pixels(aoc)[..., 0], rs), max(1, rs // 256))
    px[..., 2] = (r < 0.5).astype(np.float32) if metal_any else 0.0
    rgh.pixels.foreach_set(px.ravel())
    rgh.update()
    rgh.name = name + '_orm'
    if spec is not None:                           # alpha = specularFactor (KHR_materials_specular)
        a = np.empty(spec.size[0] * spec.size[1] * 4, dtype=np.float32); spec.pixels.foreach_get(a)
        a = a.reshape(-1, 4)
        a[:, 3] = np.clip(a[:, 0] * 2.0, 0.0, 1.0); a[:, :3] = 1.0
        spec.pixels.foreach_set(a.ravel()); spec.alpha_mode = 'STRAIGHT'; spec.update()

    defs = {}
    for mat in obj.data.materials:
        key = mat.name.split(':')[-1]
        d = {'color': mat.get('forge_color')}
        if 'forge_dirt' in mat:
            d['dirt'] = mat['forge_dirt']
        defs[key] = {k: v for k, v in d.items() if isinstance(v, (str, float, int))}
    m = master(name, col, rgh, nrm, em, spec, instance=defs)
    ac = _pixels(aoc)
    INSTANCE_DATA[name] = {'color': _pixels(col).copy(), 'ids': _decode_ids(_pixels(idimg), len(slots)),
                           'ao': ac[..., 0].copy(), 'curv': ac[..., 1].copy(), 'slots': slots}
    if cpr is not None:
        INSTANCE_DATA[name].update(probe=_pixels(cpr).copy(), probe_cols=probe_cols)
    dbg = os.environ.get('FORGE_BAKE_DEBUG')
    if dbg:
        os.makedirs(dbg, exist_ok=True)
        for im in (col, nrm, rgh, aoc, idimg, em, spec, cpr):
            if im is not None:
                im.filepath_raw = os.path.join(dbg, im.name + '.png'); im.file_format = 'PNG'; im.save()
    _HL.clear()
    _remove(high); _remove(cage)
    bpy.data.images.remove(idimg); bpy.data.images.remove(aoc)
    if cpr is not None:
        bpy.data.images.remove(cpr)
    for im in (col, nrm, rgh, em, spec):
        if im is not None:
            im.pack()
    obj.data.materials.clear()
    obj.data.materials.append(m)
    if hp:
        print('  [bake] %s: high %d tris (subdiv %d, detail %.1f mm) -> low %d tris, cage %.1f mm, %d faces turned outward'
              % (name, stats['high_tris'], stats['levels'], stats['detail_m'] * 1000, _tris(obj),
                 (hp['cage'] + stats['detail_m']) * 1000, flipped))
    return m


def _rgba(nt, c):
    rgb = nt.nodes.new('ShaderNodeRGB')
    rgb.outputs[0].default_value = c
    return rgb.outputs[0]
