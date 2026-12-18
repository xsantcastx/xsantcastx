"""Material library: procedural Cycles shaders in the Ashfall look (dark, worn, grimy), baked later
into one texture set per model. Every material takes a colour plus `wear` (edge chips, 0..1),
`dirt` (grime in creases and on the lower body, 0..1) and `blood` (splatter, 0..1).

Make one with   make(kind, name, color, **opts)   — kinds: fabric, camo, leather, rubber, skin,
zombie_skin, metal_painted, gunmetal, polymer, wood, cloth_torn, eyes_glow, flesh, bone.
"""
import bpy

PALETTE = {
    # Ashfall war colours: desaturated, sooty. Hex sRGB.
    'olive': '#3d4230', 'olive_dark': '#2a2e22', 'khaki': '#6b6248', 'tan': '#7d6a4d', 'coyote': '#6e5a40',
    'ranger_green': '#353a2c', 'charcoal': '#232325', 'black': '#141416', 'slate': '#3a3f46', 'navy': '#20263a',
    'rust': '#6b3a22', 'blood': '#4a0b0a', 'bone': '#b5a88a', 'teal': '#2f5f5c', 'ember': '#c2561e',
    'skin_light': '#c49a7c', 'skin_mid': '#a0705a', 'skin_dark': '#5e4034',
    'rot_green': '#58664a', 'rot_grey': '#6c6e62', 'bruise': '#4b3a4e', 'denim': '#2f3a4c', 'flannel_red': '#5a2324',
    'steel': '#5b5f66', 'gunmetal': '#2a2c30', 'brass': '#8a6a32', 'polymer': '#1d1e20', 'fde': '#7a6648',
}


def rgb(c):
    """'#rrggbb' or palette name -> linear RGBA."""
    c = PALETTE.get(c, c)
    if isinstance(c, (tuple, list)):
        return tuple(c) + ((1.0,) if len(c) == 3 else ())
    c = c.lstrip('#')
    out = []
    for i in (0, 2, 4):
        v = int(c[i:i + 2], 16) / 255
        out.append(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


class G:
    """Tiny node-graph builder."""

    def __init__(self, mat):
        self.nt = mat.node_tree
        self.nt.nodes.clear()
        self.x = 0

    def n(self, kind, **inputs):
        node = self.nt.nodes.new(kind)
        node.location = (self.x, 0); self.x += 200
        for k, v in inputs.items():
            if k.startswith('_'):
                setattr(node, k[1:], v)
            else:
                self.set(node, k, v)
        return node

    def set(self, node, key, v):
        sock = node.inputs[key]
        if hasattr(v, 'is_output') or isinstance(v, bpy.types.NodeSocket):
            self.nt.links.new(v, sock)
        else:
            sock.default_value = v

    def link(self, a, b):
        self.nt.links.new(a, b)


def _mix(g, a, b, fac, mode='MIX'):
    m = g.n('ShaderNodeMix', _data_type='RGBA', _blend_type=mode)
    g.set(m, 0, fac)
    g.set(m, 6, a); g.set(m, 7, b)
    return m.outputs[2]


def _math(g, op, a, b=0.5, clamp=True):
    m = g.n('ShaderNodeMath', _operation=op, _use_clamp=clamp)
    g.set(m, 0, a); g.set(m, 1, b)
    return m.outputs[0]


def _ramp(g, fac, lo, hi, c0=(0, 0, 0, 1), c1=(1, 1, 1, 1)):
    r = g.n('ShaderNodeValToRGB')
    r.color_ramp.elements[0].position = lo; r.color_ramp.elements[0].color = c0
    r.color_ramp.elements[1].position = hi; r.color_ramp.elements[1].color = c1
    g.set(r, 'Fac', fac)
    return r.outputs['Color']


def _ramp_f(g, fac, lo, hi):
    return g.n('ShaderNodeSeparateColor', Color=_ramp(g, fac, lo, hi)).outputs[0]


def _noise(g, scale, detail=6, rough=0.6, coord=None, dim='3D', w=0.0):
    n = g.n('ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough)
    if coord is not None:
        g.set(n, 'Vector', coord)
    return n


def make(kind, name, color='olive', wear=0.3, dirt=0.5, blood=0.0, rough=0.85, metal=0.0,
         color2=None, color3=None, scale=1.0, seed=0, emit=0.0):
    """Build a material. The node graph ends in one Principled BSDF the baker reads."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    g = G(m)
    tc = g.n('ShaderNodeTexCoord')
    obj = tc.outputs['Object']
    if seed:
        obj = g.n('ShaderNodeVectorMath', _operation='ADD', Vector=obj).outputs[0]
        g.nt.nodes[-1].inputs[1].default_value = (seed * 7.1, seed * 3.3, seed * 1.7)
    base = rgb(color)
    col = None
    bump_h = None
    k = kind

    if k in ('fabric', 'camo', 'cloth_torn', 'leather'):
        # weave + folds + mottling
        mott = _noise(g, 6 * scale, 8, 0.55, obj)
        col = _mix(g, base, tuple(v * 0.62 for v in base[:3]) + (1,), _ramp(g, mott.outputs['Fac'], 0.35, 0.7))
        if k == 'camo':
            c2, c3 = rgb(color2 or 'khaki'), rgb(color3 or 'olive_dark')
            n1 = _noise(g, 3.2 * scale, 3, 0.5, obj)
            n2 = _noise(g, 5.0 * scale, 3, 0.5, obj)
            col = _mix(g, col, c2, _ramp(g, n1.outputs['Fac'], 0.52, 0.56))
            col = _mix(g, col, c3, _ramp(g, n2.outputs['Fac'], 0.56, 0.6))
        # folds: soft low-frequency creases stretched along the body's length, plus fine weave grain
        stretch = g.n('ShaderNodeVectorMath', _operation='MULTIPLY', Vector=obj)
        stretch.inputs[1].default_value = (1.0, 1.0, 0.35)
        folds = _noise(g, 14 * scale, 3, 0.45, stretch.outputs[0])
        fine = _noise(g, 160 * scale, 2, 0.5, obj)
        bump_h = _math(g, 'ADD', _math(g, 'MULTIPLY', folds.outputs['Fac'], 0.5), _math(g, 'MULTIPLY', fine.outputs['Fac'], 0.12))
        if k == 'leather':
            rough = min(rough, 0.6)
        if k == 'cloth_torn':
            # rips: holes show dark under-layer (skin is a separate material under it in the spec)
            rip = _noise(g, 4 * scale, 4, 0.7, obj)
            col = _mix(g, col, (0.02, 0.015, 0.012, 1), _ramp(g, rip.outputs['Fac'], 0.66, 0.68))
    elif k in ('skin', 'zombie_skin', 'flesh'):
        mott = _noise(g, 14 * scale, 6, 0.6, obj)
        col = _mix(g, tuple(v * 0.8 for v in base[:3]) + (1,), tuple(min(1, v * 1.1) for v in base[:3]) + (1,), mott.outputs['Fac'])
        if k == 'zombie_skin':
            veins = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=12 * scale)
            g.set(veins, 'Vector', obj)
            vm = _ramp(g, veins.outputs['Distance'], 0.0, 0.025, (0.45, 0.45, 0.45, 1), (0, 0, 0, 1))
            col = _mix(g, col, rgb('bruise'), _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=vm).outputs[0], _noise(g, 3, 2, 0.5, obj).outputs['Fac']))
            sores = _noise(g, 5 * scale, 5, 0.6, obj)
            col = _mix(g, col, rgb('#3a1410'), _ramp(g, sores.outputs['Fac'], 0.63, 0.7))
        if k == 'flesh':
            rough = 0.45
        bump_h = _math(g, 'MULTIPLY', _noise(g, 60 * scale, 4, 0.6, obj).outputs['Fac'], 0.3)
    elif k in ('metal_painted', 'gunmetal', 'polymer'):
        mott = _noise(g, 18 * scale, 6, 0.6, obj)
        col = _mix(g, base, tuple(v * 0.75 for v in base[:3]) + (1,), _ramp(g, mott.outputs['Fac'], 0.3, 0.75))
        bump_h = _math(g, 'MULTIPLY', _noise(g, 90 * scale, 3, 0.5, obj).outputs['Fac'], 0.15)
        if k == 'gunmetal':
            metal, rough = 0.85, 0.42
        if k == 'polymer':
            rough = 0.6
    elif k == 'rubber':
        col = _mix(g, base, tuple(v * 0.7 for v in base[:3]) + (1,), _noise(g, 25, 4, 0.5, obj).outputs['Fac'])
        bump_h = _math(g, 'MULTIPLY', _noise(g, 120, 2, 0.5, obj).outputs['Fac'], 0.2)
        rough = 0.9
    elif k == 'wood':
        w = g.n('ShaderNodeTexWave', Scale=6 * scale, Distortion=4, Detail=4, _wave_type='RINGS')
        g.set(w, 'Vector', obj)
        col = _mix(g, base, tuple(v * 0.55 for v in base[:3]) + (1,), w.outputs['Fac'])
        bump_h = _math(g, 'MULTIPLY', w.outputs['Fac'], 0.2)
    elif k == 'bone':
        # aged bone: ivory to tobacco stain, porous grain, hairline cracks (voronoi edges)
        stain = _noise(g, 9 * scale, 5, 0.6, obj)
        col = _mix(g, base, rgb('#5e4a30'), _ramp(g, stain.outputs['Fac'], 0.42, 0.72))
        cr = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=22 * scale)
        g.set(cr, 'Vector', obj)
        crack = _ramp(g, cr.outputs['Distance'], 0.0, 0.03, (1, 1, 1, 1), (0, 0, 0, 1))
        crack_f = g.n('ShaderNodeSeparateColor', Color=crack).outputs[0]
        col = _mix(g, col, rgb('#2a1e12'), _math(g, 'MULTIPLY', crack_f, 0.8))
        pores = _noise(g, 140 * scale, 3, 0.6, obj).outputs['Fac']
        bump_h = _math(g, 'SUBTRACT', _math(g, 'MULTIPLY', pores, 0.18), _math(g, 'MULTIPLY', crack_f, 0.25), clamp=False)
        rough = min(rough, 0.62)
    elif k == 'mail':
        # scale mail: overlapping rounded scales (voronoi cells, stretched downward) on dark steel
        st = g.n('ShaderNodeVectorMath', _operation='MULTIPLY', Vector=obj)
        st.inputs[1].default_value = (1.0, 1.0, 0.7)
        sc = g.n('ShaderNodeTexVoronoi', _feature='F1', Scale=95 * scale)
        g.set(sc, 'Vector', st.outputs[0])
        edge = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=95 * scale)
        g.set(edge, 'Vector', st.outputs[0])
        rim = _ramp(g, edge.outputs['Distance'], 0.0, 0.08, (0, 0, 0, 1), (1, 1, 1, 1))
        rim_f = g.n('ShaderNodeSeparateColor', Color=rim).outputs[0]
        col = _mix(g, tuple(v * 0.35 for v in base[:3]) + (1,), base, rim_f)
        bump_h = _math(g, 'MULTIPLY', _math(g, 'SUBTRACT', 1.0, sc.outputs['Distance']), rim_f)
        metal = 0.85
        rough = 0.38
    elif k == 'iron':
        # blackened forged iron: hammer dents, rust blooms in the creases, polished where it rubs
        ham = g.n('ShaderNodeTexVoronoi', _feature='F1', Scale=55 * scale)
        g.set(ham, 'Vector', obj)
        mott = _noise(g, 12 * scale, 6, 0.65, obj)
        col = _mix(g, base, tuple(v * 0.55 for v in base[:3]) + (1,), _ramp(g, mott.outputs['Fac'], 0.3, 0.75))
        ao_r = g.n('ShaderNodeAmbientOcclusion', Distance=0.04)
        rust_n = _noise(g, 18 * scale, 8, 0.7, obj).outputs['Fac']
        rust = _math(g, 'MULTIPLY', _math(g, 'SUBTRACT', 1.0, ao_r.outputs['AO']), _math(g, 'MULTIPLY', rust_n, 3.0))
        col = _mix(g, col, rgb('#4a2614'), _math(g, 'MULTIPLY', _ramp_f(g, rust, 0.6, 1.4), 0.5 + dirt))
        bump_h = _math(g, 'ADD', _math(g, 'MULTIPLY', ham.outputs['Distance'], 0.25), _math(g, 'MULTIPLY', _noise(g, 200 * scale, 2, 0.5, obj).outputs['Fac'], 0.05))
        metal = 0.9 if not metal else metal
        rough = _ramp(g, mott.outputs['Fac'], 0.3, 0.8, (0.2, 0.2, 0.2, 1), (0.5, 0.5, 0.5, 1))
        rough = g.n('ShaderNodeSeparateColor', Color=rough).outputs[0]
        # etched filigree: thin flowing grooves (distorted bands), dark in the cut, carved into the bump
        wv = g.n('ShaderNodeTexWave', Scale=14 * scale, Distortion=6.0, Detail=2.0, _wave_type='BANDS', _bands_direction='Z')
        g.set(wv, 'Vector', obj)
        line = _ramp(g, wv.outputs['Fac'], 0.44, 0.5, (0, 0, 0, 1), (1, 1, 1, 1))
        line2 = _ramp(g, wv.outputs['Fac'], 0.5, 0.56, (1, 1, 1, 1), (0, 0, 0, 1))
        groove = _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=line).outputs[0], g.n('ShaderNodeSeparateColor', Color=line2).outputs[0])
        col = _mix(g, col, rgb('#0c0b0a'), _math(g, 'MULTIPLY', groove, 0.9))
        bump_h = _math(g, 'SUBTRACT', bump_h, _math(g, 'MULTIPLY', groove, 1.6), clamp=False)
    elif k == 'eyes_glow':
        col = base
        emit = emit or 6.0
    else:
        col = base

    # Edge wear: convex edges (Cycles pointiness) chip to a lighter/bare colour.
    if wear > 0 and k not in ('eyes_glow',):
        geo = g.n('ShaderNodeNewGeometry')
        chip = _noise(g, 40, 4, 0.7, obj)
        edge = _ramp(g, geo.outputs['Pointiness'], 0.52 - 0.02 * wear, 0.6 - 0.03 * wear)
        mask = _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=edge).outputs[0], _math(g, 'GREATER_THAN', chip.outputs['Fac'], 0.55 - 0.2 * wear))
        bare = rgb('#8d9298') if k == 'iron' else rgb('steel') if k in ('metal_painted', 'gunmetal') else tuple(min(1, v * 1.8 + 0.03) for v in base[:3]) + (1,)
        col = _mix(g, col, bare, _math(g, 'MULTIPLY', mask, min(1, wear * 1.4)))
    # Dirt: creases (ambient occlusion) and soot/mud, heavier low down.
    if dirt > 0:
        ao = g.n('ShaderNodeAmbientOcclusion', Distance=0.06)
        crease = _math(g, 'SUBTRACT', 1.0, ao.outputs['AO'])
        sep = g.n('ShaderNodeSeparateXYZ', Vector=tc.outputs['Object'])
        low = _math(g, 'MULTIPLY', _math(g, 'SUBTRACT', 1.0, _math(g, 'MULTIPLY', sep.outputs['Z'], 1.6)), 0.6)
        grime_n = _noise(g, 8, 6, 0.65, obj).outputs['Fac']
        amt = _math(g, 'MULTIPLY', _math(g, 'ADD', _math(g, 'MULTIPLY', crease, 2.2), _math(g, 'MULTIPLY', low, grime_n)), dirt)
        col = _mix(g, col, rgb('#1a140e'), amt)
    # Blood: splatter blotches, darker where dried.
    if blood > 0:
        bn = _noise(g, 7, 6, 0.75, obj)
        spots = _ramp(g, bn.outputs['Fac'], 0.66 - 0.12 * blood, 0.69 - 0.12 * blood)
        col = _mix(g, col, rgb('blood'), spots)
    bsdf = g.n('ShaderNodeBsdfPrincipled', Roughness=rough, Metallic=metal)
    g.set(bsdf, 'Base Color', col)
    if emit:
        g.set(bsdf, 'Emission Color', col)
        g.set(bsdf, 'Emission Strength', emit)
    if bump_h is not None:
        bump = g.n('ShaderNodeBump', Strength=0.6 if k in ('mail', 'iron') else 0.22, Distance=0.003)
        g.set(bump, 'Height', bump_h)
        g.set(bsdf, 'Normal', bump.outputs['Normal'])
    out = g.n('ShaderNodeOutputMaterial')
    g.link(bsdf.outputs['BSDF'], out.inputs['Surface'])
    m['forge_kind'] = kind
    m['forge_emit'] = float(emit)
    m['forge_metal'] = float(metal)
    return m
