"""Bake a multi-material mesh into one texture set (base colour JPEG-ready, normal, roughness/metal,
emission) on one UV map, and swap in a single glTF-friendly material. One draw call per model.

Game budget (spec "game": {"tris", "color", "normal", "rough"}, see GAME): when the built mesh is
over game.tris, the UVs are laid out on the full mesh, a copy of it is kept as the high-poly source,
the game mesh is decimated in place (keeping those UVs), and every pass is baked from high to low,
so lames, rivets and folds survive as baked normals. color/normal/rough are per-map sizes in pixels.

Specular: each material's Specular IOR Level (mats.SPEC: matte cloth 0.1, leather 0.3, ...) is baked
into a small `_spec` image (alpha = glTF specularFactor); export.py writes it as
KHR_materials_specular, so matte black cloth stays black in the game instead of wearing glTF's
default 4% white reflection veil."""
import bpy
import os

# item id -> its spec's "game" block (filled by forge.py)
GAME = {}


def unwrap(obj, size=1024, margin_px=2.5):
    """Smart-project, then even out texel density and repack tightly. Smart project's own packing
    (a fixed 0.004 margin per island, thousands of islands on armour) used only ~7% of the map, so
    engraving and bump detail were averaged away in the bake; this packs to ~30%, about 4x the texel
    density. The gap is a fixed number of pixels at the bake size."""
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
    """Keep a full-detail copy of obj as the bake source and decimate obj itself (same object, so
    callers keep their reference) to `tris`. Returns the high copy."""
    high = obj.copy(); high.data = obj.data.copy(); high.name = obj.name + '_high'
    bpy.context.scene.collection.objects.link(high)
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


def bake(obj, size=1024, out_dir=None, name=None, samples=4, game=None):
    """Returns the new single material. Textures are packed into the .blend and written by glTF export.
    game (or GAME[item id]): {"tris": decimate to this and bake high to low, "color"/"normal"/"rough":
    map sizes; defaults size, size, size // 2}."""
    name = name or obj.name
    _drop_alpha_cards(obj)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = samples
    s.cycles.use_denoising = False
    if game is None:
        game = next((v for k, v in GAME.items() if name == k or name.startswith(k + '_')), {})
    cs, ns, rs = game.get('color', size), game.get('normal', size), game.get('rough', size // 2)
    tris = game.get('tris')
    unwrap(obj, max(cs, ns))                       # on the full mesh: decimation keeps the islands whole
    high = _high_low(obj, tris) if tris and _tris(obj) > tris else None
    _HL.clear()
    if high is not None:
        high.select_set(True); obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        _HL.update(use_selected_to_active=True, cage_extrusion=0.012, max_ray_distance=0.04)
    emit_any = any(m.get('forge_emit', 0) > 0 for m in obj.data.materials)
    metal_any = any(m.get('forge_metal', 0) > 0 for m in obj.data.materials)

    # A metallic BSDF bakes near-black diffuse colour: zero metal for the colour pass, restore after.
    saved = []
    for m in obj.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and not n.inputs['Metallic'].is_linked:
                saved.append((n, n.inputs['Metallic'].default_value)); n.inputs['Metallic'].default_value = 0.0
    # With a game budget, bake at twice the map size and filter down: detail finer than a texel
    # (mail rings, grain) averages out instead of aliasing into noise that costs bytes and shimmers.
    ss = 2 if game else 1

    def _pass(img, n, kind, **kw):
        _target(obj, img)
        _bake(kind, **kw)
        if img.size[0] != n:
            img.scale(n, n)
        return img
    spec = _spec_pass(obj, max(64, cs // 4))
    col = _pass(_img(name + '_color', cs * ss), cs, 'DIFFUSE', pass_filter={'COLOR'})
    for n, v in saved:
        n.inputs['Metallic'].default_value = v
    nrm = _pass(_img(name + '_normal', ns * ss, non_color=True), ns, 'NORMAL', normal_space='TANGENT')
    rgh = _pass(_img(name + '_rough', rs * ss, non_color=True), rs, 'ROUGHNESS')
    em = None
    if emit_any:
        em = _pass(_img(name + '_emit', cs // 2 * ss), cs // 2, 'EMIT')

    # One material: base colour, normal, roughness (+metal constant), emission.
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
    # glTF metallicRoughness: G = roughness, B = metal. The roughness bake is grey in all channels,
    # so rewrite it: R = 1, G = roughness, B = metal mask (guns: the smooth parts are bare metal).
    import numpy as np
    px = np.empty(rgh.size[0] * rgh.size[1] * 4, dtype=np.float32)
    rgh.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    r = px[:, 1].copy()
    px[:, 0] = 1.0
    px[:, 2] = (r < 0.5).astype(np.float32) if metal_any else 0.0
    rgh.pixels.foreach_set(px.ravel())
    rgh.update()
    tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = rgh
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tr.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    if em is not None:
        te = nt.nodes.new('ShaderNodeTexImage'); te.image = em
        nt.links.new(te.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = 1.0
    if spec is not None:                           # alpha = specularFactor (KHR_materials_specular)
        a = np.empty(spec.size[0] * spec.size[1] * 4, dtype=np.float32); spec.pixels.foreach_get(a)
        a = a.reshape(-1, 4)
        a[:, 3] = np.clip(a[:, 0] * 2.0, 0.0, 1.0); a[:, :3] = 1.0
        spec.pixels.foreach_set(a.ravel()); spec.alpha_mode = 'STRAIGHT'; spec.update()
        m['forge_specular'] = spec.name            # exported as material extras; export.py embeds it
    _HL.clear()
    if high is not None:
        me = high.data
        bpy.data.objects.remove(high)
        bpy.data.meshes.remove(me)
    for im in (col, nrm, rgh, em, spec):
        if im is not None:
            im.pack()
    obj.data.materials.clear()
    obj.data.materials.append(m)
    return m
