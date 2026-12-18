"""MakeHuman CC0 proxy assets (eyebrows, eyelashes, hair, clothes) fitted onto a Forge MakeHuman body.

A proxy (.mhclo) ties each of its vertices to three base-mesh vertices (barycentric weights) plus an
offset scaled by the body's own measurements, so it follows any body the targets make. The fit is done
here from the file itself, onto the finished Forge body (posed into the Forge rest pose, scaled to the
spec's height): MakeHuman's base-mesh body vertices keep their original indices there (forge/makehuman.py
deletes only the helper geometry, which comes after them).

Assets come from MakeHuman's system assets pack (CC0, files.makehumancommunity.org; README "MakeHuman
assets"), unpacked to $FORGE_MH_ASSETS (default /tmp/mhassets/sys). They are read at build time and never
copied into the repo; the GLBs made from them are ours (CC0 allows it).
"""
import os

import bpy
from mathutils import Vector

ROOT = os.environ.get('FORGE_MH_ASSETS', '/tmp/mhassets/sys')


def path(kind, name):
    p = os.path.join(ROOT, kind, name, name + '.mhclo')
    return p if os.path.exists(p) else None


def _read_mhclo(fn):
    d = {'scale': {}, 'refs': [], 'obj': None, 'z_depth': 0}
    in_verts = False
    for line in open(fn, encoding='utf-8', errors='replace'):
        s = line.split('#', 1)[0].strip()
        if not s:
            continue
        w = s.split()
        if in_verts:
            if w[0].lstrip('-').isdigit():
                if len(w) >= 9:
                    d['refs'].append(([int(x) for x in w[:3]], [float(x) for x in w[3:6]], [float(x) for x in w[6:9]]))
                    continue
                if len(w) == 1:
                    d['refs'].append(([int(w[0])] * 3, [1.0, 0.0, 0.0], [0.0, 0.0, 0.0]))
                    continue
            in_verts = False
        if w[0] == 'verts':
            in_verts = True
        elif w[0] in ('x_scale', 'y_scale', 'z_scale'):
            d['scale'][w[0][0]] = (int(w[1]), int(w[2]), float(w[3]))
        elif w[0] == 'obj_file':
            d['obj'] = os.path.join(os.path.dirname(fn), w[1])
        elif w[0] == 'material':
            d['mat'] = os.path.join(os.path.dirname(fn), w[1])
    return d


def _read_obj(fn):
    vt, faces = [], []
    for line in open(fn, encoding='utf-8', errors='replace'):
        w = line.split()
        if not w:
            continue
        if w[0] == 'vt':
            vt.append((float(w[1]), float(w[2])))
        elif w[0] == 'f':
            faces.append([(int(t.split('/')[0]) - 1, int(t.split('/')[1]) - 1 if '/' in t and t.split('/')[1] else None) for t in w[1:]])
    return vt, faces


def _texture(mhmat):
    tex = None
    for line in open(mhmat, encoding='utf-8', errors='replace'):
        w = line.split()
        if w and w[0] == 'diffuseTexture':
            tex = os.path.join(os.path.dirname(mhmat), w[1])
    return tex


def material(name, tex, colour, rough=0.6):
    """Alpha-card material: the asset's texture for coverage (alpha) and strand detail, tinted to colour."""
    from .mats import rgb
    m = bpy.data.materials.new(name)
    if not m.node_tree:
        m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    bs = nt.nodes.new('ShaderNodeBsdfPrincipled')
    img = nt.nodes.new('ShaderNodeTexImage')
    img.image = bpy.data.images.load(tex, check_existing=True)
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 1.0
    nt.links.new(img.outputs['Color'], mix.inputs['A'])
    mix.inputs['B'].default_value = rgb(colour)
    nt.links.new(mix.outputs['Result'], bs.inputs['Base Color'])
    nt.links.new(img.outputs['Alpha'], bs.inputs['Alpha'])
    bs.inputs['Roughness'].default_value = rough
    bs.inputs['Specular IOR Level'].default_value = 0.2
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(bs.outputs[0], out.inputs['Surface'])
    m['forge_kind'], m['forge_alpha'] = 'mh_card', True
    if hasattr(m, 'surface_render_method'):
        m.surface_render_method = 'DITHERED'
    return m


def fit(body, fn, colour, name=None):
    """Fit the proxy file fn onto body (a Forge MakeHuman body, original base indices). Returns the object."""
    d = _read_mhclo(fn)
    V = body.data.vertices
    sc = {}
    for ax, (a, b, den) in d['scale'].items():
        # MakeHuman axes are Y up, Z forward; the Forge (as MPFB imports them) is Z up, -Y forward
        k = {'x': 0, 'y': 2, 'z': 1}[ax]
        sc[ax] = abs(V[a].co[k] - V[b].co[k]) / den
    pts = []
    for (i1, i2, i3), (w1, w2, w3), (dx, dy, dz) in d['refs']:
        p = V[i1].co * w1 + V[i2].co * w2 + V[i3].co * w3
        pts.append(p + Vector((dx * sc.get('x', 0.1), -dz * sc.get('z', 0.1), dy * sc.get('y', 0.1))))
    vt, faces = _read_obj(d['obj'])
    me = bpy.data.meshes.new(name or os.path.basename(fn)[:-6])
    me.from_pydata([tuple(p) for p in pts], [], [[i for i, _ in f] for f in faces])
    uv = me.uv_layers.new(name='UVMap')
    li = 0
    for f in faces:
        for _, t in f:
            if t is not None:
                uv.data[li].uv = vt[t]
            li += 1
    o = bpy.data.objects.new(me.name, me)
    bpy.context.collection.objects.link(o)
    tex = _texture(d['mat']) if d.get('mat') else None
    if tex:
        me.materials.append(material(me.name, tex, colour))
    for p in me.polygons:
        p.use_smooth = True
    return o


def dress_face(body, b):
    """Eyebrows and eyelashes from the system assets (body knobs `mh_brows`, `mh_lashes`: asset names,
    or 'none'), tinted from `brow_colour` (default a dark ash grey). Returns the names of the objects
    made (stored in b['mh_proxies'] and handed out by the eyes gear, face.g_eyes_human)."""
    out = []
    for kind, key, default, col in (('eyebrows', 'mh_brows', 'eyebrow010', b.get('brow_colour', '#7a7570')),
                                    ('eyelashes', 'mh_lashes', 'eyelashes02', '#2a2522')):
        nm = b.get(key, default)
        fn = path(kind, nm) if nm and nm != 'none' else None
        if fn:
            out.append(fit(body, fn, col, 'mh_' + kind).name)
    return out
