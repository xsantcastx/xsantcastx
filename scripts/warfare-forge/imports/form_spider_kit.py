"""What form_spider.py and form_bat.py share: the maps, the skin, keys from whole-bone matrices, and the packing.

Both creatures ship as the other characters do: one skinned mesh, one material with colour, normal, glow and roughness maps
in WebP, meshopt geometry (forge.compress), and a LOD1 made by forge/lod.py. Blender Z up, faces -Y (glTF +z), metres.
"""
import importlib.util
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from forge import lod  # noqa: E402

_door = importlib.util.spec_from_file_location('forge_door', os.path.join(os.path.dirname(HERE), 'forge.py'))   # forge/ hides forge.py
door = importlib.util.module_from_spec(_door)
_door.loader.exec_module(door)

FPS = 30
# Kept at 1024 (the other characters are capped at 512): a creature is one to three soldiers wide and stands mid-screen.
door.MAP_PX = {}


# ── Noise and maps ─────────────────────────────────────────────────────────

def noise(p, scale, seed=0):
    """Value noise in 0..1 at points p (..., 3), `scale` cells a metre."""
    q = np.asarray(p, np.float64) * scale + seed * 17.3
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = (i[..., 0] + dx) * 374761393 + (i[..., 1] + dy) * 668265263 + (i[..., 2] + dz) * 2147483647 + seed * 144665
                h = (h ^ (h >> 13)) * 1274126177
                h = ((h ^ (h >> 16)) & 0xffff) / 65535.0
                out = out + h * (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
    return out


def fbm(p, scale, seed=0, octaves=4):
    return sum(noise(p, scale * 2 ** o, seed + o) / 2 ** (o + 1) for o in range(octaves)) / (1 - 0.5 ** octaves)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t)[..., None]
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def rgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def spread(img, known, steps=12):
    """Grow the painted texels outward, so no background bleeds in at the seams when the map is made smaller."""
    img, known = img.copy(), known.copy()
    for _ in range(steps):
        total, n = np.zeros_like(img), np.zeros(known.shape)
        for ax, by in ((0, 1), (0, -1), (1, 1), (1, -1)):
            k = np.roll(known, by, ax)
            total += np.roll(img, by, ax) * k[..., None]
            n += k
        new = ~known & (n > 0)
        img[new] = total[new] / n[new][:, None]
        known |= new
    return img


def image(name, px, size=None, data=False):
    """A packed Blender image from an (h, w, 3) array of display values, bottom row first."""
    h, w = px.shape[:2]
    im = bpy.data.images.new(name, w, h, is_data=data)
    if data:
        im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.dstack([np.clip(px, 0, 1), np.ones((h, w))]).astype(np.float32).ravel())
    if size and size != w:
        im.scale(size, size)
    im.pack()
    return im


def material(name, colour, normal, glow, rough, specular, small=512):
    """One material. Glow and roughness are broad shapes: half the size is plenty."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = False
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']

    def tex(im):
        n = nt.nodes.new('ShaderNodeTexImage')
        n.image = im
        return n
    nt.links.new(tex(image(f'{name}_color', colour)).outputs[0], b.inputs['Base Color'])
    nt.links.new(tex(image(f'{name}_emit', glow, small)).outputs[0], b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = 1
    orm = np.dstack([np.ones_like(rough), rough, np.zeros_like(rough)])
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tex(image(f'{name}_orm', orm, small, True)).outputs[0], sep.inputs[0])
    nt.links.new(sep.outputs[1], b.inputs['Roughness'])
    nt.links.new(sep.outputs[2], b.inputs['Metallic'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tex(image(f'{name}_normal', normal, small, True)).outputs[0], nm.inputs['Color'])
    nt.links.new(nm.outputs[0], b.inputs['Normal'])
    b.inputs['Specular IOR Level'].default_value = specular
    return m


# ── Rig ────────────────────────────────────────────────────────────────────

def rig(name, bones):
    """`bones`: [(name, parent, head, tail, roll axis)], the bone's X axis turned to that axis where given."""
    data = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for n, parent, head, tail, x in bones:
        b = data.edit_bones.new(n)
        b.head, b.tail = head, tail
        if x is not None:
            b.align_roll(Vector(x).cross(Vector(tail) - Vector(head)))
        if parent:
            b.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return arm


class Clips:
    """Clips keyed from where each bone stands (armature space matrices), one key a frame, linear."""

    def __init__(self, arm):
        self.arm = arm
        self.rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
        self.parent = {b.name: b.parent.name if b.parent else None for b in arm.data.bones}
        self.actions = []

    def add(self, name, seconds, pose):
        """`pose(t)` with t 0..1 gives {bone: matrix}; a bone left out follows its parent as at rest."""
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        self.arm.animation_data_create()
        self.arm.animation_data.action = act
        n, last = round(seconds * FPS), {}
        for f in range(n + 1):
            at = self.whole(pose(f / n))
            for b, m in at.items():
                p, pb = self.parent[b], self.arm.pose.bones[b]
                local = self.rest[p].inverted() @ self.rest[b] if p else self.rest[b]
                basis = local.inverted() @ (at[p].inverted() @ m if p else m)
                loc, q, s = basis.decompose()
                if b in last and last[b].dot(q) < 0:
                    q.negate()
                last[b] = q
                pb.location, pb.rotation_quaternion, pb.scale = loc, q, s
                for path in ('location', 'rotation_quaternion', 'scale'):
                    pb.keyframe_insert(path, frame=f)
        for c in curves(act):
            for k in c.keyframe_points:
                k.interpolation = 'LINEAR'
        act.frame_start, act.frame_end = 0, n
        act.use_frame_range = True
        self.actions.append(act)

    def whole(self, some):
        out = {}
        for b in self.arm.data.bones:           # parents come before their children
            p = b.parent.name if b.parent else None
            out[b.name] = some.get(b.name) or (out[p] @ self.rest[p].inverted() @ self.rest[b.name] if p else self.rest[b.name].copy())
        return out


def curves(act):
    return [c for layer in act.layers for strip in layer.strips for bag in strip.channelbags for c in bag.fcurves]


def turn(axis, deg, at=(0, 0, 0)):
    """A turn of `deg` about an axis through `at`."""
    at = Vector(at)
    return Matrix.Translation(at) @ Matrix.Rotation(np.radians(deg), 4, axis) @ Matrix.Translation(-at)


def ease(t, *keys):
    """Smooth steps between (time, value) keys; values may be tuples."""
    if t <= keys[0][0]:
        return np.asarray(keys[0][1], float)
    for (a, va), (b, vb) in zip(keys, keys[1:]):
        if t <= b:
            return np.asarray(va, float) + (np.asarray(vb, float) - np.asarray(va, float)) * smooth(a, b, t)
    return np.asarray(keys[-1][1], float)


# ── Out ────────────────────────────────────────────────────────────────────

def ship(out, arm, mesh, lod1):
    """Write out.glb and out_lod1.glb. `lod1`: share of the triangles to aim for."""
    arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix()
    for o in bpy.context.view_layer.objects:
        o.select_set(o in (arm, mesh))
    bpy.context.view_layer.objects.active = arm
    bpy.context.scene.render.fps = FPS
    bpy.context.scene.frame_start = 0
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_animations=True,
                              export_animation_mode='ACTIONS', export_force_sampling=True, export_sampling_interpolation_fallback='LINEAR',
                              export_optimize_animation_size=True, export_def_bones=False, export_skins=True, export_morph=False)
    small = lod.make(out, 'character', {'ratios': [lod1], 'error': [0.05], 'maps': [512]})[0][0]
    for p in (out, small):
        door.compress(p)
        print(json.dumps({'file': p, 'tris': lod.tris(p), 'kb': os.path.getsize(p) // 1024}))
