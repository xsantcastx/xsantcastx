"""Environment materials for Ashfall: brick, concrete, plaster over brick, asphalt, paving, rusted
steel, burnt wood, soot glass and lamp glow. Same contract as mats.make (colour, wear, dirt, scale,
seed) and the same baker reads them. Anything mats.make knows (wood, metal_painted, rubber, ...) is
passed straight through, so an env spec can use either library.

    make(kind, name, color=None, **opts)

Env kinds: brick, concrete, plaster, asphalt, paving, rust, burnt, glass, glow, soil.
Dark and sooty on purpose: Ashfall is a burnt city at night."""
import bpy
from . import mats
from .mats import G, _mix, _math, _ramp, _noise, rgb

ENV_KINDS = ('brick', 'concrete', 'plaster', 'asphalt', 'paving', 'rust', 'burnt', 'glass', 'glow', 'soil',
             'planks', 'tiles', 'carpet', 'wallpaper', 'shingle')

DEFAULTS = {
    'brick': '#5a2f22', 'concrete': '#4a4844', 'plaster': '#6b6255', 'asphalt': '#1e1e20',
    'paving': '#4b4640', 'rust': '#5a3220', 'burnt': '#1c1714', 'glass': '#0d1418', 'glow': '#ffb55a',
    'soil': '#2b241c', 'planks': '#4a3524', 'tiles': '#6a675c', 'carpet': '#4a2a2a', 'wallpaper': '#4c5a4a',
    'shingle': '#2a2b30',
}
mats.PALETTE.update({
    'brick_red': '#5a2f22', 'brick_brown': '#4a3328', 'brick_soot': '#2e2420', 'concrete': '#4a4844',
    'concrete_dark': '#302f2d', 'plaster_ochre': '#5a4c38', 'plaster_grey': '#5a5852', 'plaster_teal': '#3c4e4a',
    'asphalt': '#1e1e20', 'paving': '#4b4640', 'lamp': '#ffb55a', 'lamp_cold': '#9fc4ff', 'hospital_green': '#7dff9a',
})


def _shade(c, k):
    return tuple(min(1.0, v * k) for v in c[:3]) + (1.0,)


def _scaled(g, coord, s):
    v = g.n('ShaderNodeVectorMath', _operation='MULTIPLY', Vector=coord)
    v.inputs[1].default_value = s
    return v.outputs[0]


def _bricks(g, coord, base, mortar, scale):
    """Brick courses on the wall face. Objects are built along X with Z up, so bricks read on XZ;
    using X+Y for the horizontal keeps the pattern on both faces of a corner."""
    sep = g.n('ShaderNodeSeparateXYZ', Vector=coord)
    h = _math(g, 'ADD', sep.outputs['X'], sep.outputs['Y'], clamp=False)
    comb = g.n('ShaderNodeCombineXYZ', X=h, Y=sep.outputs['Z'], Z=0.0)
    b = g.n('ShaderNodeTexBrick', Scale=4.2 * scale, _offset=0.5, _squash_frequency=2)
    b.inputs['Mortar Size'].default_value = 0.018
    b.inputs['Brick Width'].default_value = 0.5
    b.inputs['Row Height'].default_value = 0.16
    b.inputs['Color1'].default_value = base
    b.inputs['Color2'].default_value = _shade(base, 0.5)
    b.inputs['Bias'].default_value = 0.0
    b.inputs['Mortar'].default_value = mortar
    g.set(b, 'Vector', comb.outputs[0])
    return b


def make(kind, name, color=None, wear=0.4, dirt=0.6, blood=0.0, rough=0.9, metal=0.0, scale=1.0, seed=0,
         emit=0.0, soot=0.4, color2=None, cracks=0.0, **_):
    if kind not in ENV_KINDS:
        return mats.make(kind, name, color=color or 'charcoal', wear=wear, dirt=dirt, blood=blood, rough=rough,
                         metal=metal, scale=scale, seed=seed, emit=emit, color2=color2)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    g = G(m)
    tc = g.n('ShaderNodeTexCoord')
    obj = tc.outputs['Object']
    # Add the object's own position: copies laid side by side (district renders) get continuous,
    # non-repeating stains and cracks. A baked asset sits at the origin, so its bake is unchanged.
    oi = g.n('ShaderNodeObjectInfo')
    wpos = g.n('ShaderNodeVectorMath', _operation='ADD', Vector=obj)
    g.set(wpos, 1, oi.outputs['Location'])
    obj = wpos.outputs[0]
    if seed:
        add = g.n('ShaderNodeVectorMath', _operation='ADD', Vector=obj)
        add.inputs[1].default_value = (seed * 7.1, seed * 3.3, seed * 1.7)
        obj = add.outputs[0]
    base = rgb(color or DEFAULTS[kind])
    bump_h = None
    k = kind
    if k in ('brick', 'plaster'):
        bc = rgb(color2) if (k == 'plaster' and color2) else rgb('brick_red') if k == 'plaster' else base
        br = _bricks(g, obj, bc, rgb('#5d574e'), scale)
        col = br.outputs['Color']
        # per-brick tone and chipped faces
        mott = _noise(g, 9 * scale, 6, 0.6, obj)
        col = _mix(g, col, _shade(bc, 0.55), _ramp(g, mott.outputs['Fac'], 0.45, 0.8))
        bump_h = _math(g, 'ADD', _math(g, 'MULTIPLY', _math(g, 'SUBTRACT', 1.0, br.outputs['Fac']), 0.0),
                       _math(g, 'MULTIPLY', _noise(g, 70 * scale, 3, 0.6, obj).outputs['Fac'], 0.25))
        # mortar lines recessed
        bump_h = _math(g, 'SUBTRACT', bump_h, _math(g, 'MULTIPLY', br.outputs['Fac'], 0.6))
        if k == 'plaster':
            # plaster skin with big flaked patches showing the brick underneath
            pn = _noise(g, 1.6 * scale, 5, 0.62, obj)
            keep = _ramp(g, pn.outputs['Fac'], 0.47, 0.5)
            pl = _mix(g, base, _shade(base, 0.72), _noise(g, 5 * scale, 6, 0.55, obj).outputs['Fac'])
            col = _mix(g, col, pl, keep)
            bump_h = _mix(g, bump_h, _math(g, 'ADD', 0.6, _math(g, 'MULTIPLY', _noise(g, 40 * scale, 3, 0.5, obj).outputs['Fac'], 0.1)), keep)
            bump_h = g.n('ShaderNodeSeparateColor', Color=bump_h).outputs[0]
    elif k in ('concrete', 'paving', 'asphalt', 'soil'):
        mott = _noise(g, 3 * scale, 6, 0.6, obj)
        col = _mix(g, base, _shade(base, 0.68), _ramp(g, mott.outputs['Fac'], 0.35, 0.7))
        fine = _noise(g, 90 * scale, 3, 0.6, obj)
        col = _mix(g, col, _shade(base, 1.25), _ramp(g, fine.outputs['Fac'], 0.62, 0.7))
        bump_h = _math(g, 'MULTIPLY', fine.outputs['Fac'], 0.25)
        # cracks: voronoi edges, masked so they wander
        vor = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=2.2 * scale)
        g.set(vor, 'Vector', obj)
        crack = _ramp(g, vor.outputs['Distance'], 0.0, 0.012, (1, 1, 1, 1), (0, 0, 0, 1))
        cm = _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=crack).outputs[0],
                   _math(g, 'GREATER_THAN', _noise(g, 1.3 * scale, 2, 0.5, obj).outputs['Fac'], 0.47))
        col = _mix(g, col, (0.01, 0.01, 0.01, 1), cm)
        bump_h = _math(g, 'SUBTRACT', bump_h, _math(g, 'MULTIPLY', cm, 0.5))
        if k == 'paving':
            sep = g.n('ShaderNodeSeparateXYZ', Vector=obj)
            comb = g.n('ShaderNodeCombineXYZ', X=sep.outputs['X'], Y=sep.outputs['Y'], Z=0.0)
            pv = g.n('ShaderNodeTexBrick', Scale=1.0 * scale, _offset=0.5)
            pv.inputs['Mortar Size'].default_value = 0.025
            pv.inputs['Brick Width'].default_value = 0.6
            pv.inputs['Row Height'].default_value = 0.4
            pv.inputs['Color1'].default_value = (1, 1, 1, 1); pv.inputs['Color2'].default_value = (0.75, 0.75, 0.75, 1)
            pv.inputs['Mortar'].default_value = (0, 0, 0, 1)
            g.set(pv, 'Vector', comb.outputs[0])
            col = _mix(g, col, _shade(base, 0.35), _math(g, 'SUBTRACT', 1.0, g.n('ShaderNodeSeparateColor', Color=pv.outputs['Color']).outputs[0]))
            bump_h = _math(g, 'SUBTRACT', bump_h, _math(g, 'MULTIPLY', pv.outputs['Fac'], 0.5))
        if k == 'asphalt':
            rough = 0.75
    elif k in ('rust', 'burnt'):
        mott = _noise(g, 6 * scale, 8, 0.65, obj)
        alt = rgb('#7a4426') if k == 'rust' else rgb('#3a2a20')
        col = _mix(g, base, alt, _ramp(g, mott.outputs['Fac'], 0.4, 0.72))
        flake = _noise(g, 30 * scale, 5, 0.7, obj)
        col = _mix(g, col, _shade(base, 0.4), _ramp(g, flake.outputs['Fac'], 0.6, 0.66))
        bump_h = _math(g, 'MULTIPLY', flake.outputs['Fac'], 0.4)
        if k == 'burnt':
            w = g.n('ShaderNodeTexWave', Scale=5 * scale, Distortion=6, Detail=3, _wave_type='BANDS')
            g.set(w, 'Vector', obj)
            col = _mix(g, col, (0.008, 0.007, 0.006, 1), _ramp(g, w.outputs['Fac'], 0.5, 0.7))
    elif k == 'glass':
        # dark tinted pane with a diagonal sheen band (a fake reflection that survives the bake, so
        # the glass reads from the iso camera even unlit), optional crack web
        sep = g.n('ShaderNodeSeparateXYZ', Vector=obj)
        diag = _math(g, 'ADD', _math(g, 'ADD', sep.outputs['X'], sep.outputs['Y'], clamp=False), _math(g, 'MULTIPLY', sep.outputs['Z'], 1.4, clamp=False), clamp=False)
        band = _math(g, 'SINE', _math(g, 'MULTIPLY', diag, 5.0, clamp=False), clamp=False)
        sheen = _ramp(g, band, 0.55, 0.95)
        col = _mix(g, base, _shade(rgb(color2 or '#5f7a86'), 1.0), _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=sheen).outputs[0], 0.55))
        if cracks:
            vor = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=7.0)
            g.set(vor, 'Vector', obj)
            web = _ramp(g, vor.outputs['Distance'], 0.0, 0.02, (1, 1, 1, 1), (0, 0, 0, 1))
            amt = _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=web).outputs[0], cracks)
            col = _mix(g, col, rgb('#b9c6c8'), amt)
        rough = 0.12
        metal = max(metal, 0.25)
    elif k in ('planks', 'tiles', 'shingle'):
        # floorboards (long staggered strips), kitchen tiles (square grid) or roof shingle (courses
        # running along X, stepping up the slope in Z): a brick node with per-piece tone
        sep = g.n('ShaderNodeSeparateXYZ', Vector=obj)
        if k == 'shingle':
            comb = g.n('ShaderNodeCombineXYZ', X=sep.outputs['X'], Y=sep.outputs['Z'], Z=0.0)
        else:
            comb = g.n('ShaderNodeCombineXYZ', X=sep.outputs['X'], Y=sep.outputs['Y'], Z=0.0)
        bw, rh, off, ms, grout = {'planks': (1.4, 0.16, 0.37, 0.012, '#0e0a07'), 'tiles': (0.3, 0.3, 0.0, 0.02, '#2c2a24'),
                                  'shingle': (0.34, 0.16, 0.5, 0.025, '#0b0b0d')}[k]
        b = g.n('ShaderNodeTexBrick', Scale=1.0 * scale, _offset=off, _squash_frequency=2)
        b.inputs['Mortar Size'].default_value = ms
        b.inputs['Brick Width'].default_value = bw
        b.inputs['Row Height'].default_value = rh
        b.inputs['Color1'].default_value = base
        b.inputs['Color2'].default_value = rgb(color2) if color2 else _shade(base, 0.62)
        b.inputs['Bias'].default_value = 0.0
        b.inputs['Mortar'].default_value = rgb(grout)
        g.set(b, 'Vector', comb.outputs[0])
        col = b.outputs['Color']
        if k == 'planks':
            grain = _noise(g, 3 * scale, 6, 0.6, _scaled(g, obj, (0.25, 6.0, 6.0)))
            col = _mix(g, col, _shade(base, 0.55), _ramp(g, grain.outputs['Fac'], 0.4, 0.7))
            rough = 0.8
        if k == 'tiles':
            stain = _noise(g, 1.4 * scale, 5, 0.6, obj)
            col = _mix(g, col, rgb('#3a2e1e'), _ramp(g, stain.outputs['Fac'], 0.55, 0.75))
            rough = 0.45
        if k == 'shingle':
            moss = _noise(g, 2.2 * scale, 5, 0.6, obj)
            col = _mix(g, col, rgb('#262b1e'), _ramp(g, moss.outputs['Fac'], 0.58, 0.72))
        bump_h = _math(g, 'ADD', _math(g, 'MULTIPLY', _math(g, 'SUBTRACT', 1.0, b.outputs['Fac']), 0.4),
                       _math(g, 'MULTIPLY', _noise(g, 60 * scale, 3, 0.5, obj).outputs['Fac'], 0.15))
    elif k == 'carpet':
        # worn wool: a faded border-and-lozenge weave, threadbare patches and dark stains
        sep = g.n('ShaderNodeSeparateXYZ', Vector=obj)
        a = _math(g, 'ADD', sep.outputs['X'], sep.outputs['Y'], clamp=False)
        b2 = _math(g, 'SUBTRACT', sep.outputs['X'], sep.outputs['Y'], clamp=False)
        lz = _math(g, 'MULTIPLY', _math(g, 'SINE', _math(g, 'MULTIPLY', a, 7.0, clamp=False), clamp=False),
                   _math(g, 'SINE', _math(g, 'MULTIPLY', b2, 7.0, clamp=False), clamp=False), clamp=False)
        # thin lines where the product crosses zero: a diamond lattice, like a worn Persian runner
        line = _ramp(g, _math(g, 'ABSOLUTE', lz), 0.0, 0.12, (1, 1, 1, 1), (0, 0, 0, 1))
        col = _mix(g, base, rgb(color2 or '#7a6040'), _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=line).outputs[0], 0.55))
        bare = _noise(g, 2.4 * scale, 6, 0.62, obj)
        col = _mix(g, col, rgb('#5a4a3c'), _ramp(g, bare.outputs['Fac'], 0.6, 0.72))
        stains = _noise(g, 1.7 * scale, 4, 0.6, _scaled(g, obj, (1.0, 1.0, 1.0)))
        col = _mix(g, col, rgb('#1a0c08'), _ramp(g, stains.outputs['Fac'], 0.63, 0.67))
        bump_h = _math(g, 'MULTIPLY', _noise(g, 150 * scale, 2, 0.5, obj).outputs['Fac'], 0.3)
        rough = 1.0
    elif k == 'wallpaper':
        # faded striped paper: vertical stripes, damp tide-marks low down, torn patches showing plaster
        sep = g.n('ShaderNodeSeparateXYZ', Vector=obj)
        h = _math(g, 'ADD', sep.outputs['X'], sep.outputs['Y'], clamp=False)
        stripe = _math(g, 'SINE', _math(g, 'MULTIPLY', h, 22.0 * scale, clamp=False), clamp=False)
        col = _mix(g, base, rgb(color2 or '#384534'), _ramp(g, stripe, 0.2, 0.35))
        fine = _math(g, 'SINE', _math(g, 'MULTIPLY', h, 88.0 * scale, clamp=False), clamp=False)
        col = _mix(g, col, _shade(base, 1.25), _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=_ramp(g, fine, 0.85, 0.95)).outputs[0], 0.4))
        damp = _math(g, 'ADD', _math(g, 'MULTIPLY', _noise(g, 2.0, 4, 0.6, obj).outputs['Fac'], 0.9), _math(g, 'MULTIPLY', sep.outputs['Z'], -0.35, clamp=False), clamp=False)
        col = _mix(g, col, rgb('#2e2416'), _ramp(g, damp, 0.32, 0.5))
        tear = _noise(g, 1.8 * scale, 5, 0.65, obj)
        torn = _ramp(g, tear.outputs['Fac'], 0.64, 0.66)
        col = _mix(g, col, rgb('#6a6458'), torn)
        bump_h = _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=torn).outputs[0], -0.4)
    elif k == 'glow':
        # embers and lamp glass: hot patches over a darker bed so fire never reads as a white disc
        hot = _noise(g, 9 * scale, 4, 0.6, obj)
        col = _mix(g, _shade(base, 0.25), base, _ramp(g, hot.outputs['Fac'], 0.35, 0.65))
        emit = emit or 8.0
        rough = 0.4
    else:
        col = base

    if wear > 0 and k not in ('glow', 'glass'):
        geo = g.n('ShaderNodeNewGeometry')
        chip = _noise(g, 25, 4, 0.7, obj)
        edge = _ramp(g, geo.outputs['Pointiness'], 0.52 - 0.02 * wear, 0.58 - 0.03 * wear)
        mask = _math(g, 'MULTIPLY', g.n('ShaderNodeSeparateColor', Color=edge).outputs[0],
                     _math(g, 'GREATER_THAN', chip.outputs['Fac'], 0.55 - 0.2 * wear))
        col = _mix(g, col, _shade(base, 1.6), _math(g, 'MULTIPLY', mask, min(1, wear * 1.2)))
    if dirt > 0 and k not in ('glow',):
        ao = g.n('ShaderNodeAmbientOcclusion', Distance=0.25)
        crease = _math(g, 'SUBTRACT', 1.0, ao.outputs['AO'])
        sep = g.n('ShaderNodeSeparateXYZ', Vector=tc.outputs['Object'])
        low = _math(g, 'SUBTRACT', 1.0, _math(g, 'MULTIPLY', sep.outputs['Z'], 0.9))
        grime_n = _noise(g, 2.5, 6, 0.65, obj).outputs['Fac']
        amt = _math(g, 'MULTIPLY', _math(g, 'ADD', _math(g, 'MULTIPLY', crease, 1.8), _math(g, 'MULTIPLY', low, grime_n)), dirt)
        col = _mix(g, col, rgb('#120e0b'), amt)
    if soot > 0 and k not in ('glow', 'glass', 'asphalt', 'soil'):
        # fire soot licks up from the top and from openings: dark streaks, vertical
        sep = g.n('ShaderNodeSeparateXYZ', Vector=tc.outputs['Object'])
        st = _scaled(g, obj, (3.0, 3.0, 0.4))
        sn = _noise(g, 2.0 * scale, 5, 0.6, st).outputs['Fac']
        hi = _math(g, 'MULTIPLY', sep.outputs['Z'], 0.38)
        amt = _math(g, 'MULTIPLY', _ramp(g, _math(g, 'ADD', _math(g, 'MULTIPLY', sn, 0.8), hi), 0.62, 0.95), soot)
        col = _mix(g, col, (0.012, 0.01, 0.009, 1), g.n('ShaderNodeSeparateColor', Color=amt).outputs[0])
    bsdf = g.n('ShaderNodeBsdfPrincipled', Roughness=rough, Metallic=metal)
    g.set(bsdf, 'Base Color', col)
    if emit:
        g.set(bsdf, 'Emission Color', col)
        g.set(bsdf, 'Emission Strength', emit)
    if bump_h is not None:
        bump = g.n('ShaderNodeBump', Strength=0.35, Distance=0.01)
        g.set(bump, 'Height', bump_h)
        g.set(bsdf, 'Normal', bump.outputs['Normal'])
    out = g.n('ShaderNodeOutputMaterial')
    g.link(bsdf.outputs['BSDF'], out.inputs['Surface'])
    m['forge_kind'] = kind
    m['forge_emit'] = float(emit)
    m['forge_metal'] = float(metal)
    return m
