"""Material library: procedural Cycles shaders in the Ashfall look (dark, worn, grimy), baked later
into one texture set per model. Every material takes a colour plus `wear` (edge chips, 0..1),
`dirt` (grime in creases and on the lower body, 0..1) and `blood` (splatter, 0..1).

Make one with   make(kind, name, color, **opts)   — kinds: fabric, camo, leather, rubber, skin,
zombie_skin, metal_painted, gunmetal, polymer, wood, cloth_torn, eyes_glow, flesh, bone.
"""
import math
import bpy
from . import texlib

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


def _f(g, color):
    return g.n('ShaderNodeSeparateColor', Color=color).outputs[0]


def _vmul(g, v, s):
    n = g.n('ShaderNodeVectorMath', _operation='MULTIPLY', Vector=v)
    n.inputs[1].default_value = s
    return n.outputs[0]


def _warp(g, v, amt, scale):
    """Domain-warp a coordinate by a low-frequency noise so patterns stop looking procedural."""
    n = _noise(g, scale, 3, 0.5, v)
    w = g.n('ShaderNodeVectorMath', _operation='MULTIPLY_ADD')
    g.set(w, 0, n.outputs['Color']); w.inputs[1].default_value = (amt, amt, amt); g.set(w, 2, v)
    return w.outputs[0]


def _tint(c, k):
    """Scale a linear RGBA by k (a number or an (r, g, b) triple)."""
    k = k if isinstance(k, (tuple, list)) else (k, k, k)
    return tuple(min(1.0, c[i] * k[i]) for i in range(3)) + (1.0,)


def _add(g, *xs):
    out = xs[0]
    for x in xs[1:]:
        out = _math(g, 'ADD', out, x, clamp=False)
    return out


def _mul(g, a, b):
    return _math(g, 'MULTIPLY', a, b, clamp=False)


RICH = ('bone', 'leather', 'fabric', 'cloth_torn', 'skin', 'wood', 'hair')
# Dielectric specular per kind (Principled 'Specular IOR Level'; 0.5 = the default 4% F0). The default
# lays a 4-5% white veil over every surface under the stage's big soft lights, which is more than a
# near-black or deep-red albedo reflects diffusely: black wool came out mid grey and the oxblood lining
# pink. Matte organics reflect far less than polished dielectrics (fibres scatter it), so they get less.
SPEC = {'hair': 0.45, 'fabric': 0.1, 'cloth_torn': 0.1, 'leather': 0.3, 'skin': 0.32, 'bone': 0.35, 'wood': 0.2,
        # the soldier kit had none of this: camo, polymer and paint sat under the default 4% veil, which
        # is why a #323a2a field jacket rendered pale grey-green next to the necro's black wool
        'camo': 0.1, 'polymer': 0.1, 'rubber': 0.1, 'metal_painted': 0.3, 'gun_polymer': 0.15}
GUN = ('gun_blued', 'gun_park', 'gun_polymer')   # gun finishes (forge/guns.py): own wear + oil, then the GRIT crease grime
GRIT = ('camo', 'polymer', 'rubber', 'metal_painted') + GUN   # non-rich kinds that get the rich kinds' crease grime


_MH_LUM = 0.35   # mean luminance of the MakeHuman skin texture (set when it is loaded)


def _mh_skin_tex():
    """MakeHuman's CC0 old-skin texture from the system assets (forge/mhproxy.py ROOT), or None."""
    import os
    global _MH_LUM
    from .mhproxy import ROOT
    p = os.path.join(ROOT, 'skins', 'old_caucasian_male', 'old_lightskinned_male_diffuse.png')
    if not os.path.exists(p):
        return None
    im = bpy.data.images.load(p, check_existing=True)
    if not im.get('forge_lum'):
        import numpy as np
        px = np.empty(im.size[0] * im.size[1] * im.channels, dtype=np.float32)
        im.pixels.foreach_get(px)
        px = px.reshape(-1, im.channels)[::17, :3]
        im['forge_lum'] = float((px @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).mean())
    _MH_LUM = im['forge_lum']
    return p


def _rich(g, k, obj, tc, base, wear, dirt, rough, scale, axis=None):
    """Grounded surfaces for bone, leather, fabric, torn cloth, skin and wood: colour built as
    relative tints of the base (so near-black cloth still varies), multi-scale grime (fine recesses,
    broad creases, blotches, a dusty hem), worn edges, and a roughness that follows all of it.
    Returns (colour, roughness, bump height, bump strength, extra BSDF inputs)."""
    geo = g.n('ShaderNodeNewGeometry')
    pt = geo.outputs['Pointiness']
    edge = _ramp_f(g, pt, 0.53, 0.6)                                         # convex: rubbed, worn (high so low-poly faces don't all count)
    cav = _f(g, _ramp(g, pt, 0.42, 0.495, (1, 1, 1, 1), (0, 0, 0, 1)))      # concave: grime traps
    ao_b = g.n('ShaderNodeAmbientOcclusion', Distance=0.07)
    ao_s = g.n('ShaderNodeAmbientOcclusion', Distance=0.014, _only_local=True)
    crease = _add(g, _mul(g, _math(g, 'SUBTRACT', 1.0, ao_b.outputs['AO']), 1.3),
                  _mul(g, _math(g, 'SUBTRACT', 1.0, ao_s.outputs['AO']), 2.2), _mul(g, cav, 0.6))
    z = g.n('ShaderNodeSeparateXYZ', Vector=tc.outputs['Object']).outputs['Z']
    low = _math(g, 'SUBTRACT', 1.0, _mul(g, z, 1.5))                         # 1 at the feet, 0 by the hips
    wv = _warp(g, obj, 0.25, 2.5 * scale)
    blot = _ramp_f(g, _noise(g, 3.0 * scale, 5, 0.6, wv).outputs['Fac'], 0.42, 0.72)
    speck = _ramp_f(g, _noise(g, 70 * scale, 2, 0.5, obj).outputs['Fac'], 0.58, 0.72)
    chip = _math(g, 'GREATER_THAN', _noise(g, 40, 4, 0.7, obj).outputs['Fac'], 0.55 - 0.2 * wear)
    rough_k = rough if isinstance(rough, (int, float)) else 0.85
    extra = {}
    strength = 0.3

    if k == 'bone':
        # aged ivory: yellowed and tobacco-stained in patches, fine crazing only where it has dried,
        # a few long hairline cracks, brown grime packed into every recess, polished on the high points
        stain = _noise(g, 4.0 * scale, 6, 0.6, wv).outputs['Fac']
        col = _mix(g, _tint(base, 0.98), _tint(base, (0.72, 0.6, 0.4)), _ramp(g, stain, 0.3, 0.7))
        tob = _ramp_f(g, _noise(g, 7 * scale, 5, 0.65, wv).outputs['Fac'], 0.5, 0.72)
        col = _mix(g, col, rgb('#4a3520'), _mul(g, tob, 0.75))
        craze = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=110 * scale)
        g.set(craze, 'Vector', _warp(g, obj, 0.06, 9 * scale))
        craze_f = _mul(g, _f(g, _ramp(g, craze.outputs['Distance'], 0.0, 0.05, (1, 1, 1, 1), (0, 0, 0, 1))),
                       _ramp_f(g, _noise(g, 5 * scale, 4, 0.6, obj).outputs['Fac'], 0.42, 0.62))
        hair = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=20 * scale)
        g.set(hair, 'Vector', _warp(g, obj, 0.35, 6 * scale))
        hair_f = _mul(g, _f(g, _ramp(g, hair.outputs['Distance'], 0.0, 0.012, (1, 1, 1, 1), (0, 0, 0, 1))),
                      _ramp_f(g, _noise(g, 3 * scale, 3, 0.5, obj).outputs['Fac'], 0.5, 0.62))
        crack = _math(g, 'MAXIMUM', _mul(g, craze_f, 0.75), hair_f)
        col = _mix(g, col, rgb('#21160c'), _mul(g, crack, 0.85))
        grime = _math(g, 'MULTIPLY', _add(g, crease, _mul(g, speck, 0.3), _mul(g, blot, 0.35)), 0.45 + dirt)
        col = _mix(g, col, rgb('#2a1c0f'), grime)
        col = _mix(g, col, _tint(base, 1.3), _mul(g, edge, 0.45 + 0.3 * wear))
        pores = _noise(g, 260 * scale, 3, 0.6, obj).outputs['Fac']
        bump_h = _add(g, _mul(g, pores, 0.15), _mul(g, stain, 0.3), _mul(g, crack, -0.5))
        r = _add(g, 0.48, _mul(g, grime, 0.3), _mul(g, edge, -0.15), _mul(g, pores, 0.1))
        strength = 0.35
    elif k == 'leather':
        # old leather: dark, oily where it is handled, dry and pale in scuffs, pebbled grain, creased
        mott = _noise(g, 11 * scale, 6, 0.65, wv).outputs['Fac']
        col = _mix(g, _tint(base, 0.5), _tint(base, 1.6), _ramp(g, mott, 0.3, 0.75))
        scuff_n = _noise(g, 30 * scale, 4, 0.6, _vmul(g, obj, (1.0, 1.0, 0.18))).outputs['Fac']
        scuff = _mul(g, _ramp_f(g, scuff_n, 0.57, 0.66), 0.8)
        col = _mix(g, col, _tint(base, (2.1, 2.0, 1.9)), scuff)
        grain = g.n('ShaderNodeTexVoronoi', _feature='F1', Scale=320 * scale)
        g.set(grain, 'Vector', obj)
        st = _vmul(g, obj, (1.0, 1.0, 0.35))
        folds = _noise(g, 12 * scale, 4, 0.5, st).outputs['Fac']
        wear_m = _mul(g, _mul(g, edge, chip), min(1.0, wear * 1.6))
        col = _mix(g, col, _tint(base, 2.3), wear_m)
        grime = _math(g, 'MULTIPLY', _add(g, crease, _mul(g, low, _mul(g, blot, 0.7)), _mul(g, speck, 0.3), _mul(g, blot, 0.3)), dirt)
        col = _mix(g, col, rgb('#0c0806'), grime)
        bump_h = _add(g, _mul(g, grain.outputs['Distance'], 0.14), _mul(g, folds, 0.5), _mul(g, scuff, -0.06))
        r = _add(g, 0.58, _mul(g, mott, -0.25), _mul(g, wear_m, -0.18), _mul(g, scuff, 0.3), _mul(g, grime, 0.2))
        strength = 0.45
    elif k in ('fabric', 'cloth_torn'):
        # heavy wool: weave, sun-faded on the folds' crests, ash dust up from the hem, dark creases
        mott = _mix(g, _noise(g, 4 * scale, 6, 0.6, wv).outputs['Fac'], _noise(g, 13 * scale, 5, 0.6, wv).outputs['Fac'], 0.45)
        mott = _f(g, mott)
        col = _mix(g, _tint(base, 0.55), _tint(base, 1.6), _ramp(g, mott, 0.3, 0.7))
        streak = _noise(g, 45 * scale, 3, 0.5, _vmul(g, obj, (1.0, 1.0, 0.08))).outputs['Fac']
        col = _mix(g, col, _tint(base, 0.6), _mul(g, _ramp_f(g, streak, 0.55, 0.7), 0.5))
        st = _vmul(g, obj, (1.0, 1.0, 0.35))
        folds = _noise(g, 14 * scale, 3, 0.45, st).outputs['Fac']
        wx = g.n('ShaderNodeTexWave', Scale=420 * scale, _wave_type='BANDS', _bands_direction='X', Distortion=0.5)
        g.set(wx, 'Vector', obj)
        wz = g.n('ShaderNodeTexWave', Scale=420 * scale, _wave_type='BANDS', _bands_direction='Z', Distortion=0.5)
        g.set(wz, 'Vector', obj)
        weave = _mul(g, wx.outputs['Fac'], wz.outputs['Fac'])
        fade = _add(g, _mul(g, edge, 0.6), _mul(g, _ramp_f(g, folds, 0.55, 0.8), 0.35))
        col = _mix(g, col, _tint(base, (1.9, 1.85, 1.95)), _mul(g, fade, 0.6))
        dust_amt = _mul(g, _mul(g, _math(g, 'POWER', low, 1.6), _add(g, 0.35, blot)), dirt * 0.9)
        col = _mix(g, col, rgb('#2a2520'), dust_amt)   # ash dust: a shade above black cloth, not grey
        if k == 'cloth_torn':
            # mud tide line at the hem, water stains, rips with a frayed lighter rim over the dark hole
            tide = _ramp_f(g, _add(g, low, _mul(g, _noise(g, 9 * scale, 4, 0.6, obj).outputs['Fac'], 0.5)), 1.05, 1.15)
            col = _mix(g, col, rgb('#1d1712'), _mul(g, tide, 0.8 * dirt))
            stain = _noise(g, 6 * scale, 4, 0.6, wv).outputs['Fac']
            ring = _mul(g, _ramp_f(g, stain, 0.6, 0.63), _f(g, _ramp(g, stain, 0.63, 0.66, (1, 1, 1, 1), (0, 0, 0, 1))))
            col = _mix(g, col, _tint(base, 0.45), _math(g, 'MAXIMUM', ring, _mul(g, _ramp_f(g, stain, 0.62, 0.75), 0.35)))
            rip = _noise(g, 4 * scale, 4, 0.7, obj).outputs['Fac']
            col = _mix(g, col, _tint(base, 2.2), _mul(g, _ramp_f(g, rip, 0.62, 0.66), 0.6))
            col = _mix(g, col, (0.012, 0.01, 0.009, 1), _ramp(g, rip, 0.665, 0.68))
        grime = _math(g, 'MULTIPLY', crease, 0.4 + dirt * 0.6)
        col = _mix(g, col, _tint(base, 0.25), grime)
        bump_h = _add(g, _mul(g, folds, 0.5), _mul(g, weave, 0.12), _mul(g, mott, 0.08))
        r = _add(g, 0.86, _mul(g, mott, 0.08), _mul(g, dust_amt, 0.1))
        # sheen (fibre back-scatter) rims a matte cloth at grazing angles; a little, tinted a touch
        # lighter than the cloth, so black wool keeps an edge without the hood going white
        extra = {'Sheen Weight': 0.15, 'Sheen Roughness': 0.4, 'Sheen Tint': tuple(min(1.0, 0.1 + 2.5 * v) for v in base[:3]) + (1.0,)}
    elif k == 'skin':
        # living (or barely) skin, zoned like a painted face: a warm blood layer under thin skin (nose,
        # cheeks, ears, lids), cool shadow in the sockets and a shaved jaw, darker mauve lips, hair-flecked
        # brows (the `face` attribute face.py paints; 0 on the body), freckles and age spots, blotchy red
        # and cold blue undertones, pores, grime in every crease. Less bright than its base in the
        # recesses so pale skin doesn't read as a lit plaster mask.
        m1 = _noise(g, 9 * scale, 6, 0.6, wv).outputs['Fac']
        m2 = _noise(g, 2.5 * scale, 4, 0.5, obj).outputs['Fac']
        col = _mix(g, _tint(base, 0.8), _tint(base, 1.04), m1)
        col = _mix(g, col, _tint(base, (1.08, 0.8, 0.78)), _mul(g, _ramp_f(g, m1, 0.55, 0.8), 0.6))
        col = _mix(g, col, _tint(base, (0.8, 0.86, 1.0)), _mul(g, _ramp_f(g, m2, 0.45, 0.7), 0.5))
        # MakeHuman bodies: the CC0 old-skin photo texture (system assets) under everything, as luminance
        # detail only (wrinkles, pores, blotches, veins) so the colour stays ours; 0 on other bodies
        tex = _mh_skin_tex()
        if tex:
            on = g.n('ShaderNodeAttribute', _attribute_name='mh_skin').outputs['Fac']
            uvn = g.n('ShaderNodeUVMap', _uv_map='mh_uv')
            it = g.n('ShaderNodeTexImage')
            it.image = bpy.data.images.load(tex, check_existing=True)
            g.set(it, 'Vector', uvn.outputs['UV'])
            lum = g.n('ShaderNodeRGBToBW', Color=it.outputs['Color']).outputs[0]
            det = _math(g, 'DIVIDE', lum, _MH_LUM, clamp=False)
            det = _math(g, 'POWER', det, 1.6, clamp=False)                                    # a touch more contrast
            kd = _add(g, 1.0, _mul(g, on, _math(g, 'SUBTRACT', det, 1.0, clamp=False)))
            col = _mix(g, col, g.n('ShaderNodeCombineColor', Red=kd, Green=kd, Blue=kd).outputs[0], 1.0, 'MULTIPLY')
            mh_bump = _mul(g, on, lum)
        else:
            mh_bump = None
        fa = g.n('ShaderNodeAttribute', _attribute_name='face')
        fz = g.n('ShaderNodeSeparateColor', Color=fa.outputs['Color'])
        red, lip, brow, shade = fz.outputs[0], fz.outputs[1], fz.outputs[2], fa.outputs['Alpha']
        col = _mix(g, col, _tint(base, (1.0, 0.58, 0.56)), _mul(g, red, 0.7))
        col = _mix(g, col, _tint(base, (0.3, 0.31, 0.4)), _mul(g, shade, 0.85))          # sunk, bruised sockets
        stub = _ramp_f(g, _noise(g, 900 * scale, 1, 0.5, obj).outputs['Fac'], 0.5, 0.62)       # stubble dots in the shadow
        col = _mix(g, col, _tint(base, 0.45), _mul(g, _mul(g, shade, stub), 0.35))
        col = _mix(g, col, _tint(base, (0.56, 0.34, 0.38)), lip)
        lipl = _ramp_f(g, _noise(g, 300 * scale, 2, 0.5, _vmul(g, obj, (1.0, 1.0, 0.12))).outputs['Fac'], 0.45, 0.7)
        col = _mix(g, col, _tint(base, (0.55, 0.36, 0.4)), _mul(g, _mul(g, lip, lipl), 0.4))  # vertical lip lines
        hairs = _ramp_f(g, _noise(g, 700 * scale, 2, 0.5, _vmul(g, obj, (0.25, 1.0, 1.0))).outputs['Fac'], 0.42, 0.56)
        col = _mix(g, col, _tint(base, (0.26, 0.25, 0.25)), _math(g, 'MINIMUM', _mul(g, brow, _add(g, 0.7, _mul(g, hairs, 0.6))), 1.0))
        freck = _ramp_f(g, _noise(g, 60 * scale, 3, 0.6, obj).outputs['Fac'], 0.62, 0.7)
        col = _mix(g, col, _tint(base, (0.72, 0.6, 0.52)), _mul(g, freck, 0.35))
        grime = _math(g, 'MULTIPLY', _add(g, crease, _mul(g, speck, 0.3), _mul(g, low, _mul(g, blot, 0.4))), dirt * 0.8)
        col = _mix(g, col, _tint(base, (0.42, 0.3, 0.27)), _math(g, 'MINIMUM', _mul(g, crease, 0.8), 1.0))   # warm occlusion
        col = _mix(g, col, rgb('#2b1f18'), grime)
        pores = _noise(g, 420 * scale, 2, 0.5, obj).outputs['Fac']
        pv = g.n('ShaderNodeTexVoronoi', _feature='F1', Scale=650 * scale)
        g.set(pv, 'Vector', obj)
        pit = _ramp_f(g, pv.outputs['Distance'], 0.0, 0.35)                                       # pore pits
        wr = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=55 * scale)
        g.set(wr, 'Vector', _warp(g, obj, 0.05, 10))
        bump_h = _add(g, _mul(g, pores, 0.1), _mul(g, pit, 0.16), _mul(g, wr.outputs['Distance'], 0.5), _mul(g, m1, 0.1),
                      _mul(g, _mul(g, brow, hairs), 0.25))
        if mh_bump is not None:
            bump_h = _add(g, bump_h, _mul(g, mh_bump, 0.8))
        # scars (face.py `scar` attribute): pale, glossy, raised tissue with a dark, puckered edge
        scar = g.n('ShaderNodeAttribute', _attribute_name='scar').outputs['Fac']
        rim = _mul(g, _mul(g, scar, _math(g, 'SUBTRACT', 1.0, scar)), 4.0)
        col = _mix(g, col, _tint(base, (1.45, 1.12, 1.1)), _ramp_f(g, scar, 0.25, 0.7))
        col = _mix(g, col, _tint(base, (0.4, 0.24, 0.24)), _mul(g, rim, 0.85))
        bump_h = _add(g, bump_h, _mul(g, _ramp_f(g, scar, 0.2, 0.9), 0.9), _mul(g, rim, -0.3))
        # oily on the nose and forehead, satin lips, dry and matte elsewhere; pores break up the sheen
        r = _add(g, 0.56, _mul(g, m1, 0.12), _mul(g, grime, 0.25), _mul(g, red, -0.14), _mul(g, lip, -0.16),
                 _mul(g, pit, 0.06), _mul(g, brow, 0.2), _mul(g, scar, -0.25))
        extra = {'Subsurface Weight': 0.3, 'Subsurface Radius': (1.0, 0.38, 0.22), 'Subsurface Scale': 0.008}
        strength = 0.22
    elif k == 'hair':
        # combed hair from the `strand` attribute (gear._hair_slick): fine fibre lines across each
        # strand, a tone per strand, darker roots at the hairline and in the under layers (occlusion),
        # paler dry ends, and a sheen that runs along the fibres (bump lines across them)
        sa = g.n('ShaderNodeAttribute', _attribute_name='strand')
        sv = g.n('ShaderNodeSeparateXYZ', Vector=sa.outputs['Vector'])
        u, v, tone = sv.outputs['X'], sv.outputs['Y'], sv.outputs['Z']
        fc = g.n('ShaderNodeCombineXYZ', X=_math(g, 'MULTIPLY', u, 22.0, clamp=False),
                 Y=_math(g, 'MULTIPLY', v, 1.5, clamp=False), Z=_math(g, 'MULTIPLY', tone, 7.0, clamp=False))
        fn = _noise(g, 1.0, 2, 0.5, fc.outputs[0])
        fibre = _ramp_f(g, fn.outputs['Fac'], 0.35, 0.65)
        col = _mix(g, _tint(base, 0.72), _tint(base, 1.12), _add(g, _mul(g, tone, 0.6), _mul(g, fibre, 0.4)))
        col = _mix(g, col, _tint(base, 0.4), _math(g, 'MINIMUM', _mul(g, crease, 0.9), 1.0))
        col = _mix(g, col, _tint(base, (0.36, 0.36, 0.37)), _ramp(g, v, 0.0, 0.3, (1, 1, 1, 1), (0, 0, 0, 1)))  # dark grey roots
        col = _mix(g, col, _tint(base, (1.15, 1.17, 1.2)), _mul(g, _ramp_f(g, v, 0.55, 1.0), 0.7))   # silver tips
        bump_h = _mul(g, fibre, 0.6)
        r = _add(g, 0.42, _mul(g, fibre, 0.12), _mul(g, crease, 0.2))
        extra = {'Sheen Weight': 0.25, 'Sheen Roughness': 0.3, 'Sheen Tint': (1.0, 1.0, 1.0, 1.0)}
        strength = 0.25
    else:  # wood
        # weathered wood: long grain, dark splits along it, grey where weather took the stain,
        # polished pale where hands and boots rub
        st = _vmul(g, obj, tuple(axis) if axis else (1.0, 1.0, 0.07))
        w = g.n('ShaderNodeTexWave', Scale=9 * scale, Distortion=7, Detail=4, _wave_type='RINGS')
        g.set(w, 'Vector', st)
        grain = w.outputs['Fac']
        col = _mix(g, _tint(base, 1.5), _tint(base, 0.5), grain)
        col = _mix(g, col, _tint(base, (1.7, 1.75, 1.85)), _mul(g, blot, 0.45))
        split = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=14 * scale)
        g.set(split, 'Vector', _vmul(g, obj, tuple(v * 0.7 if v < 0.5 else v for v in axis) if axis else (1.0, 1.0, 0.05)))
        split_f = _f(g, _ramp(g, split.outputs['Distance'], 0.0, 0.025, (1, 1, 1, 1), (0, 0, 0, 1)))
        col = _mix(g, col, rgb('#0a0604'), _mul(g, split_f, 0.9))
        wear_m = _mul(g, _mul(g, edge, chip), min(1.0, wear * 1.6))
        col = _mix(g, col, _tint(base, 2.4), wear_m)
        grime = _math(g, 'MULTIPLY', _add(g, crease, _mul(g, speck, 0.25)), dirt)
        col = _mix(g, col, rgb('#100a06'), grime)
        bump_h = _add(g, _mul(g, grain, 0.3), _mul(g, split_f, -0.5), _mul(g, _noise(g, 200 * scale, 2, 0.5, obj).outputs['Fac'], 0.06))
        r = _add(g, 0.72, _mul(g, grain, 0.1), _mul(g, wear_m, -0.25), _mul(g, grime, 0.1))
        strength = 0.4
    extra.setdefault('Specular IOR Level', SPEC[k])
    r = _math(g, 'MINIMUM', _math(g, 'MAXIMUM', r, 0.25), 1.0)
    if rough_k < 0.6 and k not in ('bone', 'skin'):
        r = _mul(g, r, rough_k / 0.85)
    return col, r, bump_h, strength, extra


def make(kind, name, color='olive', wear=0.3, dirt=0.5, blood=0.0, rough=0.85, metal=0.0,
         color2=None, color3=None, scale=1.0, seed=0, emit=0.0, grain=None):
    """grain: wood only, the (x, y, z) squash of the grain coordinates; the default runs the grain up Z
    (planks, posts), guns pass (1, 0.07, 1) to run it down the barrel axis and get handling dents too."""
    """Build a material. The node graph ends in one Principled BSDF the baker reads."""
    m = bpy.data.materials.new(name)
    m['forge_kind'], m['forge_color'], m['forge_dirt'] = kind, color, dirt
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
    rich = k in RICH
    bump_s, extra = None, {}

    if rich:
        col, rough, bump_h, bump_s, extra = _rich(g, k, obj, tc, base, wear, dirt, rough, scale, grain)
        if k == 'wood' and grain:
            # a gun stock is handled, dropped and dragged: small round dents and long scratches across the grain
            dn = g.n('ShaderNodeTexVoronoi', _feature='F1', Scale=55 * scale, Randomness=1.0)
            g.set(dn, 'Vector', obj)
            dent = _mul(g, _f(g, _ramp(g, dn.outputs['Distance'], 0.0, 0.12, (1, 1, 1, 1), (0, 0, 0, 1))),
                        _ramp_f(g, _noise(g, 6 * scale, 2, 0.5, obj).outputs['Fac'], 0.5, 0.62))
            scr_n = _noise(g, 1.0, 2, 0.5, _vmul(g, obj, (40 * scale, 4 * scale, 220 * scale)))
            scr = _mul(g, _ramp_f(g, scr_n.outputs['Fac'], 0.62, 0.66), _ramp_f(g, _noise(g, 4 * scale, 2, 0.5, obj).outputs['Fac'], 0.45, 0.6))
            col = _mix(g, col, _tint(base, 0.35), _mul(g, dent, 0.7))
            col = _mix(g, col, _tint(base, 1.9), _mul(g, scr, 0.55))
            bump_h = _add(g, bump_h, _mul(g, dent, -0.6), _mul(g, scr, -0.25))
    elif k == 'camo':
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
        extra = {'Sheen Weight': 0.12, 'Sheen Roughness': 0.4, 'Sheen Tint': tuple(min(1.0, 0.1 + 2.5 * v) for v in base[:3]) + (1.0,)}
    elif k in ('zombie_skin', 'flesh'):
        # shared: domain-warped mottling, crease occlusion (broad + tight) and concave pointiness
        pt = g.n('ShaderNodeNewGeometry').outputs['Pointiness']
        cav = _f(g, _ramp(g, pt, 0.42, 0.495, (1, 1, 1, 1), (0, 0, 0, 1)))
        ao_b = g.n('ShaderNodeAmbientOcclusion', Distance=0.06)
        ao_s = g.n('ShaderNodeAmbientOcclusion', Distance=0.015, _only_local=True)
        crease = _add(g, _mul(g, _math(g, 'SUBTRACT', 1.0, ao_b.outputs['AO']), 1.2),
                      _mul(g, _math(g, 'SUBTRACT', 1.0, ao_s.outputs['AO']), 2.0), _mul(g, cav, 0.5))
        crease = _math(g, 'MINIMUM', crease, 1.0)
        wv = _warp(g, obj, 0.3, 2.0 * scale)
        m1 = _noise(g, 6 * scale, 6, 0.6, wv).outputs['Fac']
        m2 = _noise(g, 2.2 * scale, 4, 0.5, obj).outputs['Fac']
        pores = _noise(g, 300 * scale, 2, 0.5, obj).outputs['Fac']
        extra = {}
        grime_k, dirt = dirt, 0          # this branch lays its own grime; skip the generic brown dirt pass
        if k == 'zombie_skin':
            # dead skin: grey-green mottling bruising to purple, dark veins under it, wet sores with a
            # peeling pale rim, grime packed in every crease; only the sores and creases are wet
            col = _mix(g, _tint(base, 0.5), _tint(base, 1.05), m1)
            col = _mix(g, col, _tint(base, (0.8, 1.15, 0.75)), _mul(g, _ramp_f(g, _noise(g, 4 * scale, 5, 0.6, wv).outputs['Fac'], 0.52, 0.75), 0.7))
            bruise = _ramp_f(g, m2, 0.5, 0.74)
            col = _mix(g, col, _tint(base, (1.25, 0.7, 1.35)), _mul(g, bruise, 0.85))
            col = _mix(g, col, rgb('#1a0c1c'), _mul(g, _ramp_f(g, m2, 0.66, 0.8), 0.6))      # bruise cores
            veins = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=9 * scale)
            g.set(veins, 'Vector', _warp(g, obj, 0.18, 6 * scale))
            vl = _f(g, _ramp(g, veins.outputs['Distance'], 0.0, 0.02, (1, 1, 1, 1), (0, 0, 0, 1)))
            vl = _mul(g, vl, _ramp_f(g, _noise(g, 3 * scale, 3, 0.5, obj).outputs['Fac'], 0.42, 0.62))
            col = _mix(g, col, rgb('#0e0812'), _mul(g, vl, 0.75))
            sn = _noise(g, 5 * scale, 5, 0.6, wv).outputs['Fac']
            sore = _ramp_f(g, sn, 0.645, 0.685)
            rim = _mul(g, _ramp_f(g, sn, 0.6, 0.645), _math(g, 'SUBTRACT', 1.0, sore))
            col = _mix(g, col, _tint(base, (1.9, 1.75, 1.2)), _mul(g, rim, 0.55))            # peeling, pale dead edge
            col = _mix(g, col, rgb('#260605'), sore)                                          # raw, wet sore
            flake = _ramp_f(g, _noise(g, 22 * scale, 4, 0.7, obj).outputs['Fac'], 0.62, 0.66)
            col = _mix(g, col, _tint(base, 1.6), _mul(g, flake, 0.35))
            grime = _math(g, 'MINIMUM', _mul(g, crease, 0.6 + 0.6 * grime_k), 1.0)
            col = _mix(g, col, rgb('#080605'), grime)
            wet = _math(g, 'MAXIMUM', sore, _mul(g, crease, 0.15))
            rough = _math(g, 'MAXIMUM', _add(g, 0.8, _mul(g, wet, -0.55), _mul(g, flake, 0.15), _mul(g, m1, 0.08)), 0.18)
            bump_h = _add(g, _mul(g, pores, 0.12), _mul(g, m1, 0.15), _mul(g, vl, 0.25), _mul(g, sore, -0.5), _mul(g, rim, 0.25))
            # dry dead skin is matte (a full dielectric sheen reads pale on near-black albedo); wet bits gloss
            extra = {'Coat Weight': _mul(g, sore, 0.6), 'Coat Roughness': 0.2, 'Specular IOR Level': _add(g, 0.22, _mul(g, wet, 0.5))}
            bump_s = 0.3
        else:
            # raw meat: dark red, glistening, fibres along the body, black clotted crevices, yellow fat
            fib = g.n('ShaderNodeTexWave', Scale=60 * scale, Distortion=4, Detail=3, _wave_type='BANDS', _bands_direction='Z')
            g.set(fib, 'Vector', _warp(g, obj, 0.08, 8 * scale))
            ff = fib.outputs['Fac']
            col = _mix(g, _tint(base, 0.6), _tint(base, 1.5), _mul(g, _add(g, _mul(g, m1, 0.6), _mul(g, ff, 0.4)), 1.0))
            fat = _ramp_f(g, _noise(g, 14 * scale, 4, 0.6, wv).outputs['Fac'], 0.66, 0.72)
            col = _mix(g, col, rgb('#5a4216'), _mul(g, fat, 0.6))
            col = _mix(g, col, rgb('#0c0101'), _math(g, 'MINIMUM', _mul(g, crease, 0.6 + 0.4 * grime_k), 1.0))
            rough = _add(g, 0.22, _mul(g, m1, 0.15), _mul(g, fat, 0.1))
            bump_h = _add(g, _mul(g, ff, 0.35), _mul(g, pores, 0.1), _mul(g, m1, 0.2))
            extra = {'Coat Weight': 0.6, 'Coat Roughness': 0.15}
            bump_s = 0.35
    elif k in ('metal_painted', 'gunmetal', 'polymer'):
        mott = _noise(g, 18 * scale, 6, 0.6, obj)
        col = _mix(g, base, tuple(v * 0.75 for v in base[:3]) + (1,), _ramp(g, mott.outputs['Fac'], 0.3, 0.75))
        bump_h = _math(g, 'MULTIPLY', _noise(g, 90 * scale, 3, 0.5, obj).outputs['Fac'], 0.15)
        if k == 'gunmetal':
            metal, rough = 0.85, 0.42
        if k == 'polymer':
            rough = 0.74            # moulded nylon is satin, not glossy (0.6 lit knee pads white)
    elif k in GUN:
        # Gun finishes, after how real guns age (and loot shooters paint them): hot bluing rubs through to bright
        # steel on every edge and wherever hands and holsters ride, and fades to a plum-brown in patches;
        # parkerizing is a matte grey-green phosphate that greys and rusts in the pores and polishes silver on
        # edges; polymer scuffs to grey on edges and flats and darkens in oily, satin blotches. Edges by the
        # Bevel-normal test (real edges, not whole rounded shells); handling wear by a broad warped noise.
        geo = g.n('ShaderNodeNewGeometry')
        bev = g.n('ShaderNodeBevel', Radius=0.0025, _samples=8)
        dt = g.n('ShaderNodeVectorMath', _operation='DOT_PRODUCT')
        g.set(dt, 0, bev.outputs['Normal']); g.set(dt, 1, geo.outputs['Normal'])
        edge = _ramp_f(g, _math(g, 'SUBTRACT', 1.0, dt.outputs['Value']), 0.004, 0.02)
        wv = _warp(g, obj, 0.3, 4.0 * scale)
        chip = _ramp_f(g, _noise(g, 60 * scale, 5, 0.7, obj).outputs['Fac'], 0.5 - 0.25 * wear, 0.56 - 0.25 * wear)
        edge_w = _math(g, 'MINIMUM', _mul(g, edge, _add(g, 0.35, _mul(g, chip, 0.9))), 1.0)
        handle = _ramp_f(g, _noise(g, 5 * scale, 4, 0.6, wv).outputs['Fac'], 0.62 - 0.12 * wear, 0.78 - 0.12 * wear)
        oil = _ramp_f(g, _noise(g, 7 * scale, 4, 0.6, _warp(g, obj, 0.4, 3 * scale)).outputs['Fac'], 0.55, 0.7)
        grain_n = _noise(g, 260 * scale, 2, 0.6, obj).outputs['Fac']
        streak = _ramp_f(g, _noise(g, 1.0, 3, 0.6, _vmul(g, obj, (90 * scale, 6 * scale, 90 * scale))).outputs['Fac'], 0.6, 0.68)
        mott = _noise(g, 14 * scale, 6, 0.6, obj).outputs['Fac']
        if k == 'gun_blued':
            col = _mix(g, base, _tint(base, 0.7), _ramp(g, mott, 0.3, 0.75))
            col = _mix(g, col, rgb('#3a302c'), _mul(g, handle, 0.55))           # faded bluing goes plum-brown
            col = _mix(g, col, rgb('#a3a8b0'), _mul(g, _add(g, _mul(g, edge_w, 0.85), _mul(g, handle, 0.25 * wear)), 1.0))
            rough = _add(g, 0.38, _mul(g, grain_n, 0.08), _mul(g, edge_w, -0.18), _mul(g, oil, -0.12), _mul(g, streak, 0.08))
            metal = 0.92
            bump_h = _add(g, _mul(g, grain_n, 0.05), _mul(g, streak, -0.04))
        elif k == 'gun_park':
            speck = _ramp_f(g, grain_n, 0.45, 0.75)
            col = _mix(g, base, _tint(base, 1.35), _mul(g, speck, 0.6))         # phosphate crystals catch light
            col = _mix(g, col, _tint(base, 0.6), _ramp(g, mott, 0.35, 0.8))
            col = _mix(g, col, rgb('#4a2c1a'), _mul(g, _ramp_f(g, _noise(g, 22 * scale, 5, 0.7, wv).outputs['Fac'], 0.66, 0.74), 0.5 * dirt + 0.15))
            col = _mix(g, col, rgb('#9a9fa6'), _mul(g, edge_w, 0.8))
            rough = _add(g, 0.66, _mul(g, speck, 0.1), _mul(g, edge_w, -0.32), _mul(g, oil, -0.15))
            metal = 0.6
            bump_h = _mul(g, grain_n, 0.12)
        else:   # gun_polymer
            col = _mix(g, base, _tint(base, 0.8), _ramp(g, mott, 0.3, 0.75))
            col = _mix(g, col, _tint(base, 1.9), _mul(g, _add(g, _mul(g, edge_w, 0.7), _mul(g, streak, 0.5), _mul(g, handle, 0.3)), 1.0))
            col = _mix(g, col, _tint(base, 0.55), _mul(g, oil, 0.5))           # oily blotches darken
            rough = _add(g, 0.7, _mul(g, oil, -0.28), _mul(g, edge_w, -0.12), _mul(g, grain_n, 0.06), _mul(g, streak, 0.1))
            bump_h = _add(g, _mul(g, grain_n, 0.08), _mul(g, streak, -0.08))
        rough = _math(g, 'MINIMUM', _math(g, 'MAXIMUM', rough, 0.18), 1.0)
    elif k == 'rubber':
        col = _mix(g, base, tuple(v * 0.7 for v in base[:3]) + (1,), _noise(g, 25, 4, 0.5, obj).outputs['Fac'])
        bump_h = _math(g, 'MULTIPLY', _noise(g, 120, 2, 0.5, obj).outputs['Fac'], 0.2)
        rough = 0.9
    elif k == 'mail':
        # scale mail: a regular lattice of overlapping domed scales (voronoi with no jitter, turned
        # 45 degrees so it reads as diamonds on front, back and sides), dark seams, a glint per scale
        rot = g.n('ShaderNodeVectorRotate', _rotation_type='EULER_XYZ', Vector=obj)
        rot.inputs['Rotation'].default_value = (0.62, 0.0, 0.785)
        st = g.n('ShaderNodeVectorMath', _operation='MULTIPLY', Vector=rot.outputs[0])
        st.inputs[1].default_value = (1.0, 1.0, 0.75)
        sc = g.n('ShaderNodeTexVoronoi', _feature='F1', Scale=42 * scale, Randomness=0.12)
        g.set(sc, 'Vector', st.outputs[0])
        edge = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=42 * scale, Randomness=0.12)
        g.set(edge, 'Vector', st.outputs[0])
        rim_f = _ramp_f(g, edge.outputs['Distance'], 0.0, 0.12)
        dome = _math(g, 'POWER', _math(g, 'SUBTRACT', 1.0, sc.outputs['Distance']), 1.6)
        glint = g.n('ShaderNodeSeparateColor', Color=sc.outputs['Color']).outputs[0]
        lit = tuple(min(1, v * 1.1) for v in base[:3]) + (1,)
        col = _mix(g, _tint(base, 0.4), lit, _math(g, 'MULTIPLY', glint, 0.7))
        col = _mix(g, tuple(v * 0.18 for v in base[:3]) + (1,), col, rim_f)
        ao_m = g.n('ShaderNodeAmbientOcclusion', Distance=0.03)
        col = _mix(g, col, rgb('#0e0c0a'), _math(g, 'MULTIPLY', _math(g, 'SUBTRACT', 1.0, ao_m.outputs['AO']), 1.2))
        bump_h = _math(g, 'MULTIPLY', dome, _math(g, 'ADD', _math(g, 'MULTIPLY', rim_f, 0.8), 0.2))
        metal = 0.9
        rough = _math(g, 'ADD', 0.34, _math(g, 'MULTIPLY', glint, 0.26))
    elif k == 'iron':
        # blackened forged iron, read like a dark-fantasy hero render: dark satin faces, every small
        # edge polished to a crisp bright line, black grime and rust packed in the recesses, fine
        # scratches, soft hammer dents. Engraved: a guilloche border (two scored lines and two
        # interlaced vines) inset along every plate edge plus a band of scrollwork inside it, from the
        # 'plate' attribute the armour kit writes (s along the edge, d in from it); grime packs the cuts.
        dent = g.n('ShaderNodeTexVoronoi', _feature='SMOOTH_F1', Scale=24 * scale, Smoothness=1.0)
        g.set(dent, 'Vector', obj)
        mott = _noise(g, 12 * scale, 6, 0.65, obj)
        mf = mott.outputs['Fac']
        col = _mix(g, _tint(base, 0.55), _tint(base, 0.28), _ramp(g, mf, 0.3, 0.75))
        # cavities: broad + tight occlusion and concave pointiness
        geo_i = g.n('ShaderNodeNewGeometry')
        pt = geo_i.outputs['Pointiness']
        ao_r = g.n('ShaderNodeAmbientOcclusion', Distance=0.03)
        ao_t = g.n('ShaderNodeAmbientOcclusion', Distance=0.008, _only_local=True)
        cav = _add(g, _math(g, 'SUBTRACT', 1.0, ao_r.outputs['AO']), _mul(g, _math(g, 'SUBTRACT', 1.0, ao_t.outputs['AO']), 1.5),
                   _mul(g, _f(g, _ramp(g, pt, 0.43, 0.49, (1, 1, 1, 1), (0, 0, 0, 1))), 0.7))
        rust_n = _noise(g, 18 * scale, 8, 0.7, obj).outputs['Fac']
        rust = _math(g, 'MULTIPLY', cav, _math(g, 'MULTIPLY', rust_n, 3.0))
        col = _mix(g, col, rgb('#3a1f10'), _math(g, 'MULTIPLY', _ramp_f(g, rust, 0.5, 1.3), 0.35 + dirt))
        grime = _ramp_f(g, cav, 0.08, 0.5)
        col = _mix(g, col, rgb('#060505'), _mul(g, grime, 0.95))
        # fine scratches: thin ridge lines of stretched noise, two directions, only in patches
        def lines(stretch, sc):
            n_ = _noise(g, sc * scale, 2, 0.5, _vmul(g, _warp(g, obj, 0.02, 30), stretch)).outputs['Fac']
            ab = g.n('ShaderNodeMath', _operation='ABSOLUTE')
            g.set(ab, 0, _math(g, 'SUBTRACT', n_, 0.5, clamp=False))
            return _f(g, _ramp(g, ab.outputs[0], 0.0, 0.012, (1, 1, 1, 1), (0, 0, 0, 1)))
        scr = _math(g, 'MAXIMUM', lines((1.0, 1.0, 0.06), 60), lines((0.07, 1.0, 1.0), 55))
        scr = _mul(g, scr, _ramp_f(g, _noise(g, 4 * scale, 3, 0.5, obj).outputs['Fac'], 0.4, 0.6))
        scr = _mul(g, scr, _math(g, 'SUBTRACT', 1.0, grime))
        col = _mix(g, col, rgb('#6c7076'), _mul(g, scr, 0.55))
        # engraving
        pa = g.n('ShaderNodeAttribute', _attribute_name='plate')
        pv = g.n('ShaderNodeSeparateXYZ', Vector=pa.outputs['Vector'])
        es, ed, on = pv.outputs['X'], pv.outputs['Y'], pv.outputs['Z']
        es = _math(g, 'MULTIPLY', es, 1.0 / scale, clamp=False)

        def score(centre, w):
            dist = g.n('ShaderNodeMath', _operation='ABSOLUTE')
            g.set(dist, 0, _math(g, 'SUBTRACT', ed, centre, clamp=False))
            return _math(g, 'SUBTRACT', 1.0, _ramp_f(g, dist.outputs[0], w, w * 1.8))
        wave = _math(g, 'SINE', _math(g, 'MULTIPLY', es, math.tau / 0.05, clamp=False), clamp=False)
        vine_a = score(_math(g, 'ADD', 0.02, _math(g, 'MULTIPLY', wave, 0.0065, clamp=False), clamp=False), 0.0011)
        vine_b = score(_math(g, 'SUBTRACT', 0.02, _math(g, 'MULTIPLY', wave, 0.0065, clamp=False), clamp=False), 0.0011)
        groove = _math(g, 'MAXIMUM', _math(g, 'MAXIMUM', score(0.0095, 0.0012), score(0.0305, 0.0012)),
                       _math(g, 'MAXIMUM', vine_a, vine_b))
        # scrollwork band inside the border: curling contour lines of two crossed waves
        ph = _add(g, _mul(g, es, math.tau / 0.07), _mul(g, _math(g, 'SINE', _mul(g, ed, math.tau / 0.045), clamp=False), 2.2))
        sc_ = g.n('ShaderNodeMath', _operation='ABSOLUTE')
        g.set(sc_, 0, _math(g, 'SINE', ph, clamp=False))
        scroll = _f(g, _ramp(g, sc_.outputs[0], 0.0, 0.16, (1, 1, 1, 1), (0, 0, 0, 1)))
        band_in = _mul(g, _ramp_f(g, ed, 0.036, 0.04), _f(g, _ramp(g, ed, 0.07, 0.075, (1, 1, 1, 1), (0, 0, 0, 1))))
        groove = _math(g, 'MAXIMUM', groove, _mul(g, scroll, band_in))
        groove = _math(g, 'MULTIPLY', groove, on)
        # a narrow polished band right at the edge, inside the scored border
        band = _math(g, 'MULTIPLY', _math(g, 'SUBTRACT', 1.0, _ramp_f(g, ed, 0.004, 0.0075)), on)
        col = _mix(g, col, rgb('#9a9ea4'), _math(g, 'MULTIPLY', band, 0.45))
        col = _mix(g, col, rgb('#050404'), _math(g, 'MULTIPLY', groove, 0.95))
        # crisp polish on every convex edge and ridge, and on the engraving's raised lands
        # edges by the Bevel node: where the normal rounded over a few mm turns away from the surface
        # normal there is an edge; gentle curvature of a whole plate (which pointiness counts as
        # convex everywhere, and on a low-poly face interpolates across the whole face) does not. Bakes into the colour map like the rest.
        bev = g.n('ShaderNodeBevel', Radius=0.003, _samples=8)
        dt = g.n('ShaderNodeVectorMath', _operation='DOT_PRODUCT')
        g.set(dt, 0, bev.outputs['Normal']); g.set(dt, 1, geo_i.outputs['Normal'])
        edge_i = _ramp_f(g, _math(g, 'SUBTRACT', 1.0, dt.outputs['Value']), 0.006, 0.03)
        chip_i = _ramp_f(g, _noise(g, 35 * scale, 4, 0.7, obj).outputs['Fac'], 0.42 - 0.2 * wear, 0.5 - 0.2 * wear)
        pol = _mul(g, _mul(g, edge_i, _add(g, 0.45, _mul(g, chip_i, 0.55))), _math(g, 'SUBTRACT', 1.0, groove))
        # how bright the polish runs: worn plate is rubbed bright, muddy plate (boots, low gear) isn't;
        # at wear 0.7 / dirt 0.15 (the Gravewarden plate) this is the old 0.9
        pol_k = max(0.15, min(0.9, 0.9 * (0.45 + 0.65 * wear) / 0.905 * (1.0 - 0.75 * dirt) / 0.8875))
        col = _mix(g, col, rgb('#c4c8ce'), _math(g, 'MULTIPLY', pol, pol_k))
        bump_h = _math(g, 'ADD', _math(g, 'MULTIPLY', dent.outputs['Distance'], 0.12),
                       _math(g, 'MULTIPLY', _noise(g, 200 * scale, 2, 0.5, obj).outputs['Fac'], 0.03))
        bump_h = _math(g, 'SUBTRACT', bump_h, _math(g, 'MULTIPLY', groove, 0.9), clamp=False)
        bump_h = _math(g, 'SUBTRACT', bump_h, _math(g, 'MULTIPLY', scr, 0.12), clamp=False)
        metal = 0.9 if not metal else metal
        r_base = g.n('ShaderNodeSeparateColor', Color=_ramp(g, mf, 0.3, 0.8, (0.3, 0.3, 0.3, 1), (0.44, 0.44, 0.44, 1))).outputs[0]
        rough = _add(g, r_base, _mul(g, pol, -0.3), _mul(g, scr, -0.14), _mul(g, grime, 0.35), _mul(g, groove, 0.35),
                     0.35 * max(0.0, dirt - 0.2))     # a muddy film dulls the mirror (low plate stopped mirroring the fire-lit ground)
        rough = _math(g, 'MAXIMUM', rough, 0.14)
        bump_s = 0.9
    elif k == 'eyes_glow':
        col = base
        emit = emit or 6.0
    else:
        col = base

    # Edge wear: convex edges (Cycles pointiness) chip to a lighter/bare colour.
    if wear > 0 and k not in ('eyes_glow', 'iron') + GUN and not rich:
        geo = g.n('ShaderNodeNewGeometry')
        chip = _noise(g, 40, 4, 0.7, obj)
        # real edges only (the Bevel-normal test the iron uses): pointiness counts a whole rounded shell
        # (helmet, knee pad) as one convex edge, so the soldier's helmet chipped to bare steel all over
        bev = g.n('ShaderNodeBevel', Radius=0.004, _samples=8)
        dt = g.n('ShaderNodeVectorMath', _operation='DOT_PRODUCT')
        g.set(dt, 0, bev.outputs['Normal']); g.set(dt, 1, geo.outputs['Normal'])
        edge = _ramp_f(g, _math(g, 'SUBTRACT', 1.0, dt.outputs['Value']), 0.006, 0.03)
        mask = _math(g, 'MULTIPLY', edge, _math(g, 'GREATER_THAN', chip.outputs['Fac'], 0.55 - 0.2 * wear))
        bare = rgb('#8d9298') if k == 'iron' else rgb('steel') if k in ('metal_painted', 'gunmetal') else tuple(min(1, v * 1.8 + 0.03) for v in base[:3]) + (1,)
        col = _mix(g, col, bare, _math(g, 'MULTIPLY', mask, min(1, wear * 1.4)))
    # Dirt: creases (ambient occlusion) and soot/mud, heavier low down.
    if dirt > 0 and not rich and k != 'iron':
        ao = g.n('ShaderNodeAmbientOcclusion', Distance=0.06)
        crease = _math(g, 'SUBTRACT', 1.0, ao.outputs['AO'])
        sep = g.n('ShaderNodeSeparateXYZ', Vector=tc.outputs['Object'])
        low = _math(g, 'MULTIPLY', _math(g, 'SUBTRACT', 1.0, _math(g, 'MULTIPLY', sep.outputs['Z'], 1.6)), 0.6)
        grime_n = _noise(g, 8, 6, 0.65, obj).outputs['Fac']
        amt = _math(g, 'MULTIPLY', _math(g, 'ADD', _math(g, 'MULTIPLY', crease, 2.2), _math(g, 'MULTIPLY', low, grime_n)), dirt)
        col = _mix(g, col, rgb('#1a140e'), amt)
        if k in GRIT:
            # what the rich kinds have and these lacked: tight crease occlusion (seams, pocket flaps,
            # straps over cloth) packed black, sweat/oil darkening in blotches, ash dust up from the boots
            ao_t = g.n('ShaderNodeAmbientOcclusion', Distance=0.015, _only_local=True)
            tight = _math(g, 'MINIMUM', _mul(g, _math(g, 'SUBTRACT', 1.0, ao_t.outputs['AO']), 2.4), 1.0)
            col = _mix(g, col, rgb('#080706'), _mul(g, tight, 0.5 + 0.4 * dirt))
            blot = _ramp_f(g, _noise(g, 3.0 * scale, 5, 0.6, _warp(g, obj, 0.25, 2.5 * scale)).outputs['Fac'], 0.45, 0.72)
            col = _mix(g, col, rgb('#0d0b09'), _mul(g, blot, 0.35 * dirt))
            dust = _mul(g, _mul(g, _math(g, 'POWER', _math(g, 'MAXIMUM', _math(g, 'SUBTRACT', 1.0, _mul(g, sep.outputs['Z'], 1.6)), 0.0), 1.6), _add(g, 0.35, blot)), 0.55 * dirt)
            col = _mix(g, col, rgb('#2e2924'), dust)
    # Blood: splatter blotches, darker where dried.
    if blood > 0:
        bn = _noise(g, 7, 6, 0.75, obj)
        spots = _ramp(g, bn.outputs['Fac'], 0.66 - 0.12 * blood, 0.69 - 0.12 * blood)
        col = _mix(g, col, rgb('blood'), spots)
    # Real surface under the procedural look (forge/texlib.py, texlib.json): a CC0 scan's luminance and
    # roughness, as ratios around 1, modulate ours and its height adds to the bump. Tint, wear, dirt
    # and blood stay ours; the scan adds real grain, pores and pitting. None when off or offline.
    tl = texlib.layer(g, k, obj, scale)
    if tl:
        w = tl['w']
        if 'albedo' in tl and w['albedo']:
            col = _mix(g, col, _add(g, 1.0 - w['albedo'], _mul(g, tl['albedo'], w['albedo'])), 1.0, 'MULTIPLY')
        if 'rough' in tl and w['rough']:
            rough = _math(g, 'MINIMUM', _mul(g, rough, _add(g, 1.0 - w['rough'], _mul(g, tl['rough'], w['rough']))), 1.0)
        if 'height' in tl and w['height']:
            hv = _mul(g, g.n('ShaderNodeSeparateColor', Color=tl['height']).outputs[0], w['height'])
            bump_h = hv if bump_h is None else _add(g, bump_h, hv)
    if k in SPEC and not rich:
        extra.setdefault('Specular IOR Level', SPEC[k])
    bsdf = g.n('ShaderNodeBsdfPrincipled', Roughness=rough, Metallic=metal)
    g.set(bsdf, 'Base Color', col)
    for key, v in extra.items():
        g.set(bsdf, key, v)
    if emit:
        g.set(bsdf, 'Emission Color', col)
        g.set(bsdf, 'Emission Strength', emit)
    if bump_h is not None:
        bump = g.n('ShaderNodeBump', Strength=bump_s or (0.6 if k in ('mail', 'iron') else 0.22), Distance=0.003)
        g.set(bump, 'Height', bump_h)
        g.set(bsdf, 'Normal', bump.outputs['Normal'])
    out = g.n('ShaderNodeOutputMaterial')
    g.link(bsdf.outputs['BSDF'], out.inputs['Surface'])
    m['forge_kind'] = kind
    m['forge_emit'] = float(emit)
    m['forge_metal'] = float(metal)
    return m
