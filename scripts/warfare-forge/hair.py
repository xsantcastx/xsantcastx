"""Game hair and beards: grow the groom (forge/groom.py) on a base body, turn it into scalp shells +
alpha cards (forge/hair_cards.py) and export one GLB per piece on the head bone, so players swap
hair and beards like any other item.

    python scripts/warfare-forge/hair.py                       # every style and beard, both bodies
    python scripts/warfare-forge/hair.py --style long_greasy --beard none --base base_female
        [--colour '#2a2119'] [--grey 0.3] [--preview out.png] [--no-compress]

Writes src/assets/warfare/models/items/hair_<style>[@<base>].glb and beard_<kind>[@<base>].glb.
Colour: the base spec's hair colour unless --colour. The textures are rendered per colour into
a temp folder and embedded (WebP after compression)."""
import argparse
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
OUT = os.path.join(HERE, '..', '..', 'src', 'assets', 'warfare', 'models', 'items')


def build_one(base_id, style, beard, colour, grey, out_dir, preview=None):
    import bpy
    from forge import modular, groom, hair_cards, export, util
    base = modular.load(base_id, 'players')
    colour = colour or base['materials'].get('hair', {}).get('color', '#2a2119')
    grey = 0.2 if grey is None else grey
    tex = hair_cards.render_textures(colour, grey, tempfile.mkdtemp(prefix='hair_'))
    pieces = [('hair_' + style, style, 'none')] if style != 'none' else []
    if beard != 'none':
        pieces.append(('beard_' + beard, 'none', beard))
    paths = []
    for name, st, bd in pieces:
        base['gear'] = [g for g in base.get('gear', []) if g['type'] != 'hair']
        B, meshes = modular.assemble(base, [], do_bake=False)
        objs = groom.grow(B, style=st, beard=bd, colour=colour, quality=0.6, grey=grey)
        mesh = hair_cards.build(B, objs, tex, name=name)
        print('hair: %s %d tris' % (name, sum(len(p.vertices) - 2 for p in mesh.data.polygons)))
        if preview:
            for o in objs:
                o.hide_render = True
            from forge import stage
            hc = B.ctx.head_c
            stage.campfire(focus=(hc.x, hc.y, hc.z - 0.03), cam=(hc.x + 0.35, hc.y - 0.8, hc.z + 0.05), lens=55,
                           fire=(0.9, -1.5, 0), subjects=[], skin=meshes + [mesh], hair=[], res=(500, 500), samples=24, fog=0.0)
            bpy.context.scene.render.filepath = os.path.abspath(preview.replace('.png', '_' + name + '.png'))
            bpy.ops.render.render(write_still=True)
        path = os.path.join(out_dir, modular.item_name(name, None, base_id) + '.glb')
        os.makedirs(out_dir, exist_ok=True)
        export.glb(path, [B.rig, mesh], animations=False)
        paths.append(path)
    return paths


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--style', default=None); ap.add_argument('--beard', default=None)
    ap.add_argument('--base', default=None); ap.add_argument('--colour', default=None)
    ap.add_argument('--grey', type=float, default=None); ap.add_argument('--preview', default=None)
    ap.add_argument('--no-compress', action='store_true'); ap.add_argument('--out', default=OUT)
    a = ap.parse_args(argv)
    from forge import groom
    styles = [a.style] if a.style else list(groom.STYLES)
    beards = [a.beard] if a.beard else list(groom.BEARDS)
    bases = [a.base] if a.base else ['base', 'base_female']
    done = []
    for b in bases:
        for i, st in enumerate(styles):
            bd = beards[i] if i < len(beards) and b != 'base_female' else 'none'
            if a.beard:
                bd = a.beard
            done += build_one(b, st, bd, a.colour, a.grey, a.out, a.preview)
    if not a.no_compress:
        import importlib.util
        spec = importlib.util.spec_from_file_location('forge_main', os.path.join(HERE, 'forge.py'))
        fm = importlib.util.module_from_spec(spec); spec.loader.exec_module(fm)
        for p in done:
            fm.compress(p)
    print('\n'.join(done))


if __name__ == '__main__':
    main(sys.argv[1:])
