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
import math
from mathutils import Vector
from . import util, body as bodymod, rig as rigmod, anim, mats, gear, bake, export
from .character import REGION_OF, DEFAULT_MATS, region_materials, inflate

HERE = os.path.dirname(os.path.abspath(__file__))
SPECS = os.path.join(os.path.dirname(HERE), 'specs')


def load(path_or_id, folder):
    p = path_or_id if path_or_id.endswith('.json') else os.path.join(SPECS, folder, path_or_id + '.json')
    return json.load(open(p))


# Base bodies every item is built for: the first is the default (items/<id>.glb), each other one
# gets its own fitted copy (items/<id>@<base>.glb). Gear reads the body's joints and girth, so one
# build per body is what makes every piece fit both. An item spec may narrow it with "bases".
BASES = ['base', 'base_female']


def item_name(item_id, variant=None, base=None):
    """items/ file stem: <id>[_<skin>][@<base>] (no @ for the default base)."""
    return item_id + (('_' + variant) if variant else '') + (('@' + base) if base and base != BASES[0] else '')


def loadout_base(spec, base=None):
    """The base-body spec a loadout wears, with its body and skin/hair overrides. `base` (default:
    the loadout's own "base") switches the body; overrides for another body come from
    spec["bodies"][base], the loadout's own "body" only applies to its own base."""
    own = spec.get('base', BASES[0])
    base = base or own
    b = copy.deepcopy(load(base, 'players'))
    body = spec.get('body', {}) if base == own else spec.get('bodies', {}).get(base, {})
    b.setdefault('body', {}).update(body)
    for k, d in spec.get('base_materials', {}).items():
        b.setdefault('materials', {}).setdefault(k, {}).update(d)
    return b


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

    def garment(self, regions, mat, thickness=0.012, name='garment', folds=None, detail=False, hem=None):
        """Copy the body surface in `regions`, push it out by `thickness`. Keeps weights.
        hem: optional metres: the region cut leaves a saw-tooth edge (whole faces kept or dropped), so
        relax the open edges into smooth lines and turn them in as a rolled hem that thick.
        folds: optional {"depth", "seams", "placket", "seed"}: cloth folds and sewn seams (see _folds);
        detail subdivides once first (full-detail renders; game items keep the body's density)."""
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
        if hem:
            _relax_edges(bm, 30)
        if folds and detail:                       # new verts interpolate the deform weights
            bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
        bm.normal_update()
        dl = bm.verts.layers.deform.verify()
        names = [g.name for g in o.vertex_groups]
        for v in bm.verts:
            off = thickness
            if folds:
                w = v[dl]
                bone = names[max(w.keys(), key=lambda k: w[k])] if len(w) else 'chest'
                off += _folds(self.J, bone, v.co, folds)
            v.co += v.normal * off
        if hem:
            _roll_hem(bm, hem)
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
            parts.append(self.garment(g['regions'], M[g['mat']], g.get('thickness', 0.012), iid + '_garment',
                                      g.get('folds'), detail=not do_bake, hem=g.get('hem')))
        for item in spec.get('gear', []):
            for obj, bone in gear.GEAR[item['type']](self.ctx, item):
                util.set_group(obj, bone); parts.append(obj)
        mesh = util.join(parts, iid)
        budget = spec.get('tris')
        if do_bake and budget and util.tri_count(mesh) > budget:
            mesh = util.decimate_to(mesh, budget)
        if do_bake:
            if not variant and spec.get('variants'):   # skins: one probe colour pass makes them exact
                def _probe(colors, mdefs=mdefs, iid=iid):
                    d2 = copy.deepcopy(mdefs)
                    for k, c in colors.items():
                        d2.setdefault(k, {})['color'] = c
                    return _mats(d2, iid + '~probe')
                bake.PROBE[iid] = _probe
            bake.bake(mesh, size=spec.get('texture', 512), name=iid)
        self._parent(mesh)
        mesh['slot'] = spec.get('slot', 'misc')
        return mesh


_LIMB = {'upper_arm': 'forearm', 'forearm': 'hand', 'thigh': 'shin', 'shin': 'foot'}


def _folds(J, bone, co, f):
    """Offset (metres, along the normal) that sculpts cloth into a garment at point co riding `bone`:
    compression folds that ring the limbs and bunch at elbows, knees and behind the joints, slack
    vertical drape on the torso bunching at the waist, and sewn seams (a crease with a raised welt
    each side) down the outside and inside of each limb, the torso sides, round the shoulder, and a
    front placket when f["placket"]. Deterministic, so every skin of an item matches."""
    depth = f.get('depth', 0.006)
    seed = f.get('seed', 1) * 1.37
    base, _, side = bone.partition('.')
    out = 0.0
    seam_at = []                                 # (signed distance to the seam line, metres)
    if base in _LIMB and side:
        A, B = J[bone], J[_LIMB[base] + '.' + side]
        d = (B - A); L = d.length; d = d / L
        w = co - A
        t = w.dot(d) / L
        rad = w - d * w.dot(d)
        fwd = Vector((0, -1, 0)); fwd = (fwd - d * fwd.dot(d)).normalized()
        sideways = d.cross(fwd).normalized()
        ang = math.atan2(rad.dot(sideways), rad.dot(fwd))
        r = rad.length
        # bunching at the bend: near the far end of the upper segment, near the start of the lower one
        bend = math.exp(-((1 - t) / 0.28) ** 2) if base in ('upper_arm', 'thigh') else math.exp(-(t / 0.3) ** 2)
        if base == 'shin':                         # trousers bloused over the boot tops
            bend = max(bend, math.exp(-((1 - t) / 0.22) ** 2))
        inner = 0.5 + 0.5 * math.cos(ang - (math.pi if base in ('upper_arm', 'forearm') else 0.0))
        ph = (t * L) / 0.045 * 2 * math.pi + 1.6 * math.sin(2 * ang + seed) + 0.9 * math.sin(3 * ang - seed * 2)
        out += depth * (0.25 + 0.95 * bend * (0.6 + 0.4 * inner)) * math.sin(ph) ** 3
        out += depth * 0.35 * math.sin(t * L / 0.11 * 2 * math.pi + 2.3 * math.cos(ang + seed))
        if f.get('seams', True):
            for a0 in (math.pi / 2, -math.pi / 2):        # outseam and inseam
                da = (ang - a0 + math.pi) % (2 * math.pi) - math.pi
                seam_at.append(da * r)
            if base in ('upper_arm',):                      # set-in sleeve seam round the shoulder
                seam_at.append((t - 0.06) * L)
            if base == 'forearm':                           # cuff band
                seam_at.append((t - 0.86) * L)
    elif base in ('chest', 'spine', 'hips', 'neck'):
        ang = math.atan2(co.x, -(co.y - J['spine'].y))
        waist = J['hips'].z + 0.1
        z = co.z
        drape = 0.45 + 0.9 * math.exp(-((z - waist) / 0.12) ** 2)
        ph = ang * 7 + 2.2 * math.sin(z / 0.09 + seed) + 0.5 * math.sin(ang * 3 + seed)
        out += depth * drape * 0.8 * math.sin(ph) ** 3
        out += depth * 0.9 * math.exp(-((z - waist) / 0.05) ** 2) * math.sin(z / 0.018 + 1.5 * math.sin(ang * 4 + seed))
        if f.get('seams', True):
            for a0 in (math.pi / 2, -math.pi / 2):        # side seams
                seam_at.append(((ang - a0 + math.pi) % (2 * math.pi) - math.pi) * 0.14)
            if f.get('placket') and co.y < J['spine'].y:
                seam_at.append(co.x - 0.012); seam_at.append(co.x + 0.012)
            if base == 'hips':                              # waistband
                seam_at.append(z - (J['hips'].z + 0.075))
    sw = f.get('seam_w', 0.004)
    for s in seam_at:
        q = s / sw
        out += f.get('seam_depth', 0.0028) * (0.45 * math.exp(-((abs(q) - 1.4) ** 2) * 2) - math.exp(-q * q))
    return out


def _export_one(path, rig, mesh, animations=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    export.glb(path, [rig, mesh], animations=animations)
    return path


def build_base(spec, out_dir):
    util.reset()
    B = Base(spec)
    mesh = B.dress()
    bake.bake(mesh, size=spec.get('texture', 1024), name='player', game=spec.get('game'))
    anim.bake_clips(B.rig, anim.soldier_clips(), True)
    return _export_one(os.path.join(out_dir, 'characters', spec.get('id', 'player') + '.glb'), B.rig, mesh, True)


def build_item(spec, base_spec, out_dir, base=None):
    """Exports the item and each of its variants (skins), fitted to base_spec (named `base`). A skin that only changes instance params
    (colour, wear, dirt of existing slots) is an instance of the master material: same mesh, same
    normal/ORM maps, its colour map made from the first bake (bake.instance). Any other skin, or one
    with "rebake": true, is rebuilt and baked on its own."""
    paths = []
    defs = {**DEFAULT_MATS, **spec.get('materials', {})}
    util.reset()
    B = Base(base_spec)
    B.body.hide_render = True
    mesh = B.item(spec)
    paths.append(_export_one(os.path.join(out_dir, 'items', item_name(spec['id'], None, base) + '.glb'), B.rig, mesh))
    rebuild = []
    for variant, v in spec.get('variants', {}).items():
        name = spec['id'] + '_' + variant
        over = v.get('materials', {})
        if v.get('rebake') or set(v) - {'materials'} or not bake.instance_ok(defs, over) \
                or spec['id'] not in bake.INSTANCE_DATA:
            rebuild.append(variant)
            continue
        bake.apply_instance(mesh, spec['id'], name, over, defs)
        paths.append(_export_one(os.path.join(out_dir, 'items', item_name(spec['id'], variant, base) + '.glb'), B.rig, mesh))
    for variant in rebuild:
        util.reset()
        B = Base(base_spec)
        B.body.hide_render = True
        mesh = B.item(spec, variant)
        paths.append(_export_one(os.path.join(out_dir, 'items', item_name(spec['id'], variant, base) + '.glb'), B.rig, mesh))
    bake.INSTANCE_DATA.pop(spec['id'], None)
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


def _relax_edges(bm, iters=6):
    """Smooth the open (boundary) edge loops of a cut surface: each boundary vertex moves halfway to
    the mean of its two boundary neighbours, a few times, so a stair-step cut becomes a clean line."""
    for _ in range(3):                          # first drop the teeth: faces hanging on by one edge or a corner
        teeth = [f for f in bm.faces if sum(e.is_boundary for e in f.edges) >= 2
                 or any(sum(e.is_boundary for e in v.link_edges) > 2 for v in f.verts)]
        if not teeth:
            break
        bmesh.ops.delete(bm, geom=teeth, context='FACES')
    for _ in range(iters):
        moves = {}
        for v in bm.verts:
            nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(nb) == 2:
                moves[v] = v.co * 0.5 + (nb[0].co + nb[1].co) * 0.25
        for v, co in moves.items():
            v.co = co
    bm.normal_update()


def _roll_hem(bm, t):
    """Turn every open edge in: lift the edge a little (the roll), extrude it back under the cloth by
    `t`, so the garment ends in a thick rounded lip instead of a paper-thin cut. Extruded vertices
    keep the deform weights of the edge they came from."""
    edges = [e for e in bm.edges if e.is_boundary]
    if not edges:
        return
    nrm = {}
    for e in edges:
        for v in e.verts:
            nrm[v] = v.normal.copy()
    for v, n in nrm.items():
        v.co += n * t * 0.35
    ret = bmesh.ops.extrude_edge_only(bm, edges=edges)
    new = [g for g in ret['geom'] if isinstance(g, bmesh.types.BMVert)]
    for v in new:
        src = next((e.other_vert(v) for e in v.link_edges if e.other_vert(v) in nrm), None)
        if src is not None:
            v.co = src.co - nrm[src] * t * 1.35
    bm.normal_update()
