"""Characters from a spec: body → skeleton + weights → clothing regions → gear → one baked texture
set → baked animation clips → one GLB (skinned mesh + `weapon` socket bone + clips).

Spec (JSON), every block optional except id:
{
  "id": "soldier", "kind": "character", "clips": "soldier" | "zombie" | "brute",
  "body":  {height, bulk, shoulders, hunch, gaunt, plan: "brute", ...  see body.DEFAULT_BODY},
  "tris":  7000, "texture": 1024,
  "materials": {"jacket": {"kind": "camo", "color": "olive", "color2": "khaki", "wear": 0.4, "dirt": 0.6}, ...},
  "outfit": {"head": "skin", "neck": "skin", "torso": "jacket", "upper_arm": "jacket", "forearm": "jacket",
             "hand": "gloves", "hips": "trousers", "thigh": "trousers", "shin": "trousers", "foot": "boots"},
  "thickness": {"jacket": 0.012, "trousers": 0.01, "boots": 0.012, "gloves": 0.004},
  "gear": [{"type": "helmet", "style": "combat"}, {"type": "plate_carrier", "pouches": 3}, ...]
}
"""
import json
import os
import bpy
from mathutils import Vector
from . import util, body as bodymod, rig as rigmod, anim, mats, gear, bake, export

REGION_OF = {
    'head': 'head', 'neck': 'neck', 'chest': 'torso', 'spine': 'torso', 'hips': 'hips',
    'shoulder': 'torso', 'upper_arm': 'upper_arm', 'forearm': 'forearm', 'hand': 'hand',
    'thigh': 'thigh', 'shin': 'shin', 'foot': 'foot', 'toe': 'foot',
}

DEFAULT_MATS = {
    'skin': {'kind': 'skin', 'color': 'skin_mid', 'wear': 0, 'dirt': 0.5},
    'gear': {'kind': 'fabric', 'color': 'coyote', 'wear': 0.4, 'dirt': 0.5},
    'metal': {'kind': 'gunmetal', 'color': 'gunmetal', 'wear': 0.5, 'dirt': 0.3},
    'strap': {'kind': 'fabric', 'color': 'black', 'wear': 0.2, 'dirt': 0.4},
    'sole': {'kind': 'rubber', 'color': 'black', 'wear': 0.2, 'dirt': 0.8},
    'lens': {'kind': 'eyes_glow', 'color': '#3a2a10', 'emit': 0.6},
    'eyes': {'kind': 'eyes_glow', 'color': '#d8e04a', 'emit': 8.0},
    'bone': {'kind': 'bone', 'color': 'bone', 'wear': 0.2, 'dirt': 0.6},
}

CLIPS = {'soldier': (anim.soldier_clips, True), 'zombie': (lambda: anim.zombie_clips(1.0), False),
         'brute': (lambda: anim.zombie_clips(1.35), False), 'ghoul': (anim.ghoul_clips, False),
         'runner': (anim.runner_clips, False), 'bloated': (anim.bloated_clips, False), 'crawler': (anim.crawler_clips, False),
         'npc': (anim.npc_clips, False)}


def region_materials(obj, outfit, M):
    """Each face takes the material of its region (dominant bone) from the outfit."""
    names = [g.name for g in obj.vertex_groups]
    keys = []
    for key in outfit.values():
        if key not in keys:
            keys.append(key)
    obj.data.materials.clear()
    for k in keys:
        obj.data.materials.append(M[k])
    vreg = []
    for v in obj.data.vertices:
        best = max(v.groups, key=lambda g: g.weight, default=None)
        bone = names[best.group] if best else 'chest'
        vreg.append(REGION_OF.get(bone.split('.')[0], 'torso'))
    for p in obj.data.polygons:
        regs = [vreg[i] for i in p.vertices]
        reg = max(set(regs), key=regs.count)
        p.material_index = keys.index(outfit.get(reg, outfit.get('torso')))
    return vreg


def inflate(obj, vreg, outfit, thickness):
    """Clothes sit proud of the skin: push garment regions out along normals."""
    for v, reg in zip(obj.data.vertices, vreg):
        t = thickness.get(outfit.get(reg, ''), 0.0)
        if t:
            v.co += v.normal * t


def build(spec, out_dir, do_bake=True, do_anim=True, keep_scene=False):
    if spec.get('maker'):          # not a body in clothes (the machines): forge/<maker>.py builds it whole
        import importlib
        return importlib.import_module('.' + spec['maker'], __package__).build(spec, out_dir, do_bake, do_anim)
    util.reset()
    sid = spec['id']
    b = spec.get('body', {})
    tris = spec.get('tris', 7000)
    body_obj, J, b = bodymod.build_body(b, tris=tris, name=sid + '_body')
    rig = rigmod.build_armature(J, sid + '_rig')
    rigmod.skin(body_obj, rig)

    mdefs = {**DEFAULT_MATS, **spec.get('materials', {})}
    M = {}
    for i, (k, d) in enumerate(mdefs.items()):
        d = dict(d); kind = d.pop('kind', 'fabric')
        M[k] = mats.make(kind, k, seed=i + 1, **d)

    outfit = {r: 'skin' for r in ('head', 'neck', 'torso', 'hips', 'upper_arm', 'forearm', 'hand', 'thigh', 'shin', 'foot')}
    outfit.update(spec.get('outfit', {}))
    vreg = region_materials(body_obj, outfit, M)
    inflate(body_obj, vreg, outfit, spec.get('thickness', {}))

    ctx = gear.Ctx(J, M, body_obj, b)
    parts = [body_obj]
    for item in spec.get('gear', []):
        fn = gear.GEAR[item['type']]
        for obj, bone in fn(ctx, item):
            util.set_group(obj, bone)
            parts.append(obj)
    # keep weights of the body: join keeps vertex groups by name
    mesh = util.join(parts, sid)
    budget = spec.get('total_tris', int(tris * 1.6))
    if util.tri_count(mesh) > budget:      # gear included: one collapse pass keeps weights and regions
        mesh = util.decimate_to(mesh, budget)
    mesh.parent = rig
    mod = mesh.modifiers.new('rig', 'ARMATURE'); mod.object = rig
    if do_bake:
        bake.bake(mesh, size=spec.get('texture', 1024), name=sid)
    if do_anim:
        fn, armed = CLIPS[spec.get('clips', 'soldier')]
        anim.bake_clips(rig, fn(), armed)
    path = None
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
        path = os.path.join(out_dir, sid + '.glb')
        export.glb(path, [rig, mesh], animations=do_anim)
    return mesh, rig, path


def main(argv=None):
    import sys, argparse
    ap = argparse.ArgumentParser(description='Build Warfare characters from spec JSON files')
    ap.add_argument('specs', nargs='+')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', '..', '..', 'src', 'assets', 'warfare', 'models', 'characters'))
    ap.add_argument('--no-bake', action='store_true')
    a = ap.parse_args(argv if argv is not None else sys.argv[1:])
    for p in a.specs:
        spec = json.load(open(p))
        mesh, rig, path = build(spec, a.out, do_bake=not a.no_bake)
        print(f'{spec["id"]}: {util.tri_count(mesh)} tris -> {path} ({os.path.getsize(path) // 1024} KB)')
