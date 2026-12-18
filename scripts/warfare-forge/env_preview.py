"""Thumbnails and a contact sheet of the environment kit, in the game's night light.

    /tmp/bpyenv/bin/python scripts/warfare-forge/env_preview.py [ids...] [--sheet out.png] [--samples 24]

Writes catalogue/<id>.jpg for each env asset (all of them when no ids are given; the library
registry links these) and, with --sheet, one labelled sheet of everything rendered.
Pieces are built straight from their specs (full procedural shaders), so this needs no GLB."""
import argparse
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def frame(objs):
    from mathutils import Vector
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return (lo + hi) / 2, hi - lo


def thumb(asset_id, out, size, samples):
    import bpy
    from forge import env, library, render, util
    util.reset()
    parts = env.make_parts(library.resolve(asset_id))
    bpy.context.view_layer.update()
    objs = [o for v in parts.values() for o in v]
    c, d = frame(objs)
    ext = max(d.x, d.y) * 1.05 + d.z * 0.85
    render.stage(center=(c.x, c.y, c.z), ortho=max(1.0, ext * 1.08), res=(size, size), samples=samples)
    for o in bpy.data.objects:   # sink the backdrop so ground slabs (top at z = 0) show
        if o.type == 'MESH' and o.data.materials and o.data.materials[0].name.startswith('ground'):
            o.location.z = -0.12
    s = bpy.context.scene
    s.render.image_settings.file_format = 'JPEG'
    s.render.image_settings.quality = 88
    # a little extra fill so dark props still read on a thumbnail
    for o in bpy.data.objects:
        if o.name == 'moon':
            o.data.energy = 3.0
    render.render(out)


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('ids', nargs='*'); ap.add_argument('--sheet'); ap.add_argument('--samples', type=int, default=24)
    ap.add_argument('--size', type=int, default=320); ap.add_argument('--skip-existing', action='store_true')
    a = ap.parse_args(argv)
    from forge import library
    ids = a.ids or [i for i, p in library.spec_paths().items() if '/env/' in p.replace(os.sep, '/')]
    os.makedirs(os.path.join(HERE, 'catalogue'), exist_ok=True)
    for i in ids:
        out = os.path.join(HERE, 'catalogue', i + '.jpg')
        if a.skip_existing and os.path.exists(out):
            continue
        thumb(i, out, a.size, a.samples)
        print('thumb', i)
    if a.sheet:
        sheet(ids, a.sheet)


def sheet(ids, out):
    from PIL import Image, ImageDraw, ImageFont
    cols = 8
    t = 240
    rows = math.ceil(len(ids) / cols)
    W, H = cols * t, rows * (t + 22) + 54
    im = Image.new('RGB', (W, H), (14, 15, 18))
    d = ImageDraw.Draw(im)
    try:
        f = ImageFont.truetype('DejaVuSans-Bold.ttf', 26); fs = ImageFont.truetype('DejaVuSans.ttf', 14)
    except OSError:
        f = fs = ImageFont.load_default()
    d.text((14, 12), f'ASHFALL environment kit  ·  {len(ids)} assets  ·  night light', fill=(236, 200, 120), font=f)
    for k, i in enumerate(sorted(ids)):
        p = os.path.join(HERE, 'catalogue', i + '.jpg')
        if not os.path.exists(p):
            continue
        x, y = (k % cols) * t, 54 + (k // cols) * (t + 22)
        im.paste(Image.open(p).resize((t, t)), (x, y))
        d.text((x + 6, y + t + 3), i, fill=(205, 205, 205), font=fs)
    im.save(out)
    print('sheet', out)


if __name__ == '__main__':
    main(sys.argv[1:])
