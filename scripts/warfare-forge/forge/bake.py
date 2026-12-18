"""Bake a multi-material mesh into one texture set (base colour JPEG-ready, normal, roughness/metal,
emission) on one UV map, and swap in a single glTF-friendly material. One draw call per model."""
import bpy
import os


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


def _bake(kind, **kw):
    bpy.ops.object.bake(type=kind, margin=4, use_clear=True, **kw)


def bake(obj, size=1024, out_dir=None, name=None, samples=4):
    """Returns the new single material. Textures are packed into the .blend and written by glTF export."""
    name = name or obj.name
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = samples
    s.cycles.use_denoising = False
    unwrap(obj, size)
    emit_any = any(m.get('forge_emit', 0) > 0 for m in obj.data.materials)
    metal_any = any(m.get('forge_metal', 0) > 0 for m in obj.data.materials)

    # A metallic BSDF bakes near-black diffuse colour: zero metal for the colour pass, restore after.
    saved = []
    for m in obj.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and not n.inputs['Metallic'].is_linked:
                saved.append((n, n.inputs['Metallic'].default_value)); n.inputs['Metallic'].default_value = 0.0
    col = _img(name + '_color', size)
    _target(obj, col)
    _bake('DIFFUSE', pass_filter={'COLOR'})
    for n, v in saved:
        n.inputs['Metallic'].default_value = v
    nrm = _img(name + '_normal', size, non_color=True)
    _target(obj, nrm)
    _bake('NORMAL', normal_space='TANGENT')
    rgh = _img(name + '_rough', size // 2, non_color=True)
    _target(obj, rgh)
    _bake('ROUGHNESS')
    em = None
    if emit_any:
        em = _img(name + '_emit', size // 2)
        _target(obj, em)
        _bake('EMIT')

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
    for im in (col, nrm, rgh, em):
        if im is not None:
            im.pack()
    obj.data.materials.clear()
    obj.data.materials.append(m)
    return m
