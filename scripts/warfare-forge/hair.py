"""Game hair and beards: grow the groom (forge/groom.py) on a base body, turn it into scalp shells +
alpha cards (forge/hair_cards.py) and export one GLB per piece on the head bone, so players swap
hair and beards like any other item.

Specs live with the items (specs/items/hair_*.json, beard_*.json, "kind": "hair", no inventory
block: hair is a look, not loot):

    {"id": "hair_slick", "kind": "hair", "slot": "hair", "style": "slick", "hair_len": 0.22,
     "colour": "#2a2119", "grey": 0.2, "tucked": true, "variants": {"silver": {"colour": "#d8d2c8"}},
     "bases": ["base", "base_female"]}

    python scripts/warfare-forge/hair.py                          # every hair/beard spec, every base
    python scripts/warfare-forge/hair.py specs/items/hair_slick.json --bases=base --preview=/tmp/h.png
    python scripts/warfare-forge/forge.py specs/items/hair_slick.json      # same, through the front door

Writes items/<id>[_<variant>][_tucked][@<base>].glb. `tucked` adds a copy whose long hair stops at
the collar line: the game shows it while a cape or a high collar is worn, so cards never poke
through them. Textures are rendered per colour and embedded (WebP after compression)."""
import copy
import glob
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
OUT = os.path.join(HERE, '..', '..', 'src', 'assets', 'warfare', 'models')


def specs():
    out = []
    for p in sorted(glob.glob(os.path.join(HERE, 'specs', 'items', '*.json'))):
        s = json.load(open(p))
        if isinstance(s, dict) and s.get('kind') == 'hair':
            out.append(p)
    return out


def build_spec(spec, base_id, out_dir=OUT, preview=None):
    """Every GLB of one hair spec on one base. Returns their paths."""
    import bpy
    from forge import modular, groom, hair_cards, export
    paths = []
    for variant in [None] + list(spec.get('variants', {}).keys()):
        s = copy.deepcopy(spec)
        s.update(spec.get('variants', {}).get(variant, {}) if variant else {})
        base = modular.load(base_id, 'players')
        colour = s.get('colour') or base['materials'].get('hair', {}).get('color', '#2a2119')
        grey = s.get('grey', 0.2)
        g = s.get('game', {})
        tex = hair_cards.render_textures(colour, grey, tempfile.mkdtemp(prefix='hair_'),
                                         size=g.get('color', 512), tile=g.get('tile', 128))
        for tuck in ([False, True] if s.get('tucked') else [False]):
            base_t = copy.deepcopy(base)
            base_t['gear'] = [g for g in base_t.get('gear', []) if g['type'] != 'hair']
            B, meshes = modular.assemble(base_t, [], do_bake=False)
            B.ctx.b.pop('hair_len', None)
            if s.get('hair_len') is not None:
                B.ctx.b['hair_len'] = s['hair_len']
            style = s.get('style', 'none') if s.get('slot', 'hair') == 'hair' else 'none'
            beard = s.get('beard', 'none') if s.get('slot') == 'beard' else 'none'
            objs = groom.grow(B, style=style, beard=beard, colour=colour, quality=0.6, grey=grey)
            name = s['id'] + ('_' + variant if variant else '') + ('_tucked' if tuck else '')
            mesh = hair_cards.build(B, objs, tex, name=name, tuck=tuck)
            print('hair: %s@%s %d tris' % (name, base_id, sum(len(p.vertices) - 2 for p in mesh.data.polygons)))
            if preview:
                for o in objs:
                    o.hide_render = True
                from forge import stage
                hc = B.ctx.head_c
                stage.campfire(focus=(hc.x, hc.y, hc.z - 0.03), cam=(hc.x + 0.35, hc.y - 0.8, hc.z + 0.05), lens=55,
                               fire=(0.9, -1.5, 0), subjects=[], skin=meshes + [mesh], hair=[], res=(500, 500), samples=24, fog=0.0)
                bpy.context.scene.render.filepath = os.path.abspath(preview.replace('.png', '_%s@%s.png' % (name, base_id)))
                bpy.ops.render.render(write_still=True)
            path = os.path.join(out_dir, 'items', modular.item_name(name, None, base_id) + '.glb')
            os.makedirs(os.path.dirname(path), exist_ok=True)
            export.glb(path, [B.rig, mesh], animations=False)
            paths.append(path)
    return paths


def main(argv):
    import bpy  # noqa: F401  (bmesh and mathutils come with it)
    from forge import modular
    files = [a for a in argv if a.endswith('.json')] or specs()
    only = next((a.split('=', 1)[1].split(',') for a in argv if a.startswith('--bases=')), None)
    preview = next((a.split('=', 1)[1] for a in argv if a.startswith('--preview=')), None)
    done = []
    for f in files:
        spec = json.load(open(f))
        for b in spec.get('bases', modular.BASES):
            if not only or b in only:
                done += build_spec(spec, b, preview=preview)
    if '--no-compress' not in argv:
        import importlib.util
        sp = importlib.util.spec_from_file_location('forge_main', os.path.join(HERE, 'forge.py'))
        fm = importlib.util.module_from_spec(sp); sp.loader.exec_module(fm)
        for p in done:
            fm.compress(p)
    print('\n'.join(done))


if __name__ == '__main__':
    main(sys.argv[1:])
