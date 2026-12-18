"""Modular players: one base body + separate equippable pieces, all on one shared skeleton.

    base   specs/players/base.json      body numbers, underclothes, clips   -> characters/player.glb
    item   specs/items/<id>.json        one piece (garment and/or gear)     -> items/<id>.glb (+ variants)
    loadout specs/loadouts/<id>.json    base + list of items (presets, bots) -> renders, optional merged GLB

Every item GLB carries the same armature (bone names, rest pose) as player.glb and a skinned mesh
bound to it, with no animations. In the game, load player.glb once, then for each equipped item
re-bind its SkinnedMesh to the player's skeleton by bone name (see README: "Equipping in Three.js").

Item spec:
{
  "id": "jacket_field", "kind": "item", "slot": "torso",          slot: head, face, torso, vest, back,
                                                                   hands, legs, feet, knees, belt, arm
  "texture": 512,
  "materials": {"jacket": {"kind": "camo", "color": "ranger_green", ...}},
  "garment": [{"regions": ["torso", "upper_arm", "forearm"], "mat": "jacket", "thickness": 0.014}],
  "gear": [{"type": "cuffs", "sleeve": "jacket", "trouser": null}],       any gear.py piece
  "variants": {"desert": {"materials": {"jacket": {"color": "tan", "color2": "khaki"}}}}
}
Garments are the base body's own surface in those regions, pushed out along the normals, so they
carry the body's skin weights and bend exactly with it (no poke-through when animating).
"""
import copy
import json
import os
import bmesh
import bpy
from . import util, body as bodymod, rig as rigmod, anim, mats, gear, bake, export
from .character import REGION_OF, DEFAULT_MATS, region_materials, inflate

HERE = os.path.dirname(os.path.abspath(__file__))
SPECS = os.path.join(os.path.dirname(HERE), 'specs')


def load(path_or_id, folder):
    p = path_or_id if path_or_id.endswith('.json') else os.path.join(SPECS, folder, path_or_id + '.json')
    return json.load(open(p))


def _mats(defs, prefix):
    M = {}
    for i, (k, d) in enumerate({**DEFAULT_MATS, **defs}.items()):
        d = dict(d); kind = d.pop('kind', 'fabric')
        M[k] = mats.make(kind, f'{prefix}:{k}', seed=i + 1, **d)
    return M


class Base:
    """The base body in the current scene: mesh, rig, joints, per-vertex regions, measuring context."""

    def __init__(self, spec):
        self.spec = spec
        self.body, self.J, self.b = bodymod.build_body(spec.get('body', {}), tris=spec.get('tris', 6000), name='player_body')
        self.rig = rigmod.build_armature(self.J, 'player_rig')
        rigmod.skin(self.body, self.rig)
        names = [g.name for g in self.body.vertex_groups]
        self.vreg = []
        for v in self.body.data.vertices:
            best = max(v.groups, key=lambda g: g.weight, default=None)
            self.vreg.append(REGION_OF.get((names[best.group] if best else 'chest').split('.')[0], 'torso'))
        # pristine skinned copy: garments are cut from it, even after the body is dressed/joined
        self.ref = util.link(bpy.data.objects.new('player_ref', self.body.data.copy()))
        for g in self.body.vertex_groups:
            if g.name not in self.ref.vertex_groups:
                self.ref.vertex_groups.new(name=g.name)
        self.ref.hide_render = True
        self.ctx_M = {}
        self.ctx = gear.Ctx(self.J, self.ctx_M, self.body, self.b)
        self.ctx.ref, self.ctx.vreg = self.ref, self.vreg      # cloth sims collide with the bare body

    def dress(self):
        """Underclothes on the bare body (material regions only), bake, parent."""
        M = _mats(self.spec.get('materials', {}), 'base')
        outfit = {r: 'skin' for r in ('head', 'neck', 'torso', 'hips', 'upper_arm', 'forearm', 'hand', 'thigh', 'shin', 'foot')}
        outfit.update(self.spec.get('outfit', {}))
        region_materials(self.body, outfit, M)
        inflate(self.body, self.vreg, outfit, self.spec.get('thickness', {}))
        parts = [self.body]
        self.ctx.M.clear(); self.ctx.M.update(M)
        for item in self.spec.get('gear', []):
            for obj, bone in gear.GEAR[item['type']](self.ctx, item):
                util.set_group(obj, bone); parts.append(obj)
        mesh = util.join(parts, 'player') if len(parts) > 1 else self.body
        self._parent(mesh)
        return mesh

    def _parent(self, mesh):
        mesh.parent = self.rig
        if not any(m.type == 'ARMATURE' for m in mesh.modifiers):
            m = mesh.modifiers.new('rig', 'ARMATURE'); m.object = self.rig

    def garment(self, regions, mat, thickness=0.012, name='garment'):
        """Copy the body surface in `regions`, push it out by `thickness`. Keeps weights."""
        me = self.ref.data.copy()
        o = util.link(bpy.data.objects.new(name, me))
        for g in self.ref.vertex_groups:
            if g.name not in o.vertex_groups:
                o.vertex_groups.new(name=g.name)
        keep = set(regions)
        bm = bmesh.new(); bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        dead = []
        for f in bm.faces:
            regs = [self.vreg[v.index] for v in f.verts]
            if max(set(regs), key=regs.count) not in keep:
                dead.append(f)
        bmesh.ops.delete(bm, geom=dead, context='FACES')
        bm.normal_update()
        for v in bm.verts:
            v.co += v.normal * thickness
        for f in bm.faces:
            f.material_index = 0
        bm.to_mesh(me); bm.free()
        me.materials.clear(); me.materials.append(mat)
        return o

    def item(self, spec, variant=None, do_bake=True):
        """Build one item mesh (joined, weighted, parented, baked) in this scene."""
        mdefs = copy.deepcopy(spec.get('materials', {}))
        if variant:
            for k, d in spec['variants'][variant].get('materials', {}).items():
                mdefs.setdefault(k, {}).update(d)
        iid = spec['id'] + (('_' + variant) if variant else '')
        M = _mats(mdefs, iid)
        self.ctx.M.clear(); self.ctx.M.update(M)
        parts = []
        for g in spec.get('garment', []):
            parts.append(self.garment(g['regions'], M[g['mat']], g.get('thickness', 0.012), iid + '_garment'))
        for item in spec.get('gear', []):
            for obj, bone in gear.GEAR[item['type']](self.ctx, item):
                util.set_group(obj, bone); parts.append(obj)
        mesh = util.join(parts, iid)
        budget = spec.get('tris')
        if do_bake and budget and util.tri_count(mesh) > budget:
            mesh = util.decimate_to(mesh, budget)
        if do_bake:
            bake.bake(mesh, size=spec.get('texture', 512), name=iid)
        self._parent(mesh)
        mesh['slot'] = spec.get('slot', 'misc')
        return mesh


def _export_one(path, rig, mesh, animations=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    export.glb(path, [rig, mesh], animations=animations)
    return path


def build_base(spec, out_dir):
    util.reset()
    B = Base(spec)
    mesh = B.dress()
    bake.bake(mesh, size=spec.get('texture', 1024), name='player')
    anim.bake_clips(B.rig, anim.soldier_clips(), True)
    return _export_one(os.path.join(out_dir, 'characters', spec.get('id', 'player') + '.glb'), B.rig, mesh, True)


def build_item(spec, base_spec, out_dir):
    """Exports the item and each of its variants (skins)."""
    paths = []
    for variant in [None] + list(spec.get('variants', {}).keys()):
        util.reset()
        B = Base(base_spec)
        B.body.hide_render = True
        mesh = B.item(spec, variant)
        name = spec['id'] + (('_' + variant) if variant else '')
        paths.append(_export_one(os.path.join(out_dir, 'items', name + '.glb'), B.rig, mesh))
    return paths


def assemble(base_spec, item_specs, variants=None, do_bake=True):
    """Base + items on one rig in the current scene (renders, loadout previews). Returns (rig, meshes).
    do_bake=False keeps the live procedural materials and full detail (hero renders)."""
    util.reset()
    B = Base(base_spec)
    body = B.dress()
    if do_bake:
        bake.bake(body, size=base_spec.get('texture', 1024), name='player')
    meshes = [body]
    for s in item_specs:
        meshes.append(B.item(s, (variants or {}).get(s['id']), do_bake=do_bake))
    return B, meshes
