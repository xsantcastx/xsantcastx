"""Bake the real-motion clips straight into the shipped bodies, without rebuilding their meshes or
textures: stances, steps and deaths for the soldiers (forge/anim.stance_clips), falls and steps for the
undead (forge/anim.undead_falls, undead_moves). Run it after any full build of an undead body, whose own
steps are the older hand-made ones.

    /tmp/bpyenv/bin/python scripts/warfare-forge/clips.py [player walker ...] [--keep /tmp/dir]

Each body gets clips fitted to its own proportions. The common dead's LOD1 files get theirs too, because phones
play those whole; the soldiers' and bosses' LODs are left alone (the game plays the full model's clips)."""
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'src', 'assets', 'warfare', 'models', 'characters'))
TOOL = os.path.join(HERE, 'glb_clips.mjs')


# The undead that stand (Crawlers die lying down, with their own clip), and how slowly they fall.
UNDEAD = {'walker': 1.0, 'runner': 0.8, 'ghoul': 1.0, 'soldier_zombie': 1.0, 'bloated': 1.5, 'brute': 1.35}
# Bosses keep their own hand-made blows and falls (specs/undead); only the way they walk and run is recorded.
BOSSES = ('zombie_king', 'foreman')


def controls(rig):
    """The IK targets and poles a shipped GLB no longer has (same places as forge/rig.build_armature)."""
    import bpy
    from mathutils import Vector
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    grip = eb['gun'].head.copy()
    for name, head, step, parent in [
            ('ik_hand.L', grip + Vector((0, -0.27, 0.03)), Vector((0, -0.05, 0)), 'gun'),
            ('ik_hand.R', grip, Vector((0, -0.05, 0)), 'gun'),
            *[('pole.' + s, eb['forearm.' + s].head + Vector((x * 0.35, 0.25, -0.35)), Vector((0, 0, 0.05)), 'chest')
              for s, x in (('L', 1), ('R', -1))]]:
        b = eb.new(name); b.head = head; b.tail = head + step; b.parent = eb[parent]
    bpy.ops.object.mode_set(mode='OBJECT')


def bake(name, tmp):
    import bpy
    from forge import anim, export, util
    util.reset()
    plain = os.path.join(tmp, name + '_plain.glb')
    subprocess.run(['node', TOOL, 'unpack', os.path.join(OUT, name + '.glb'), plain], check=True)
    bpy.ops.import_scene.gltf(filepath=plain, bone_heuristic='BLENDER')
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    rig.animation_data_clear()
    kind = name.removesuffix('_lod1')
    if kind in UNDEAD:
        anim.bake_clips(rig, anim.undead_falls(UNDEAD[kind]) + anim.undead_moves(kind), False)
    elif name in BOSSES:
        anim.bake_clips(rig, anim.undead_moves(name), False)
    else:
        controls(rig)
        anim.bake_clips(rig, anim.stance_clips(), True)
    out = os.path.join(tmp, name + '_clips.glb')
    for o in list(bpy.data.objects):       # only the skeleton and its clips are needed
        if o.type == 'MESH':
            bpy.data.objects.remove(o)
    bpy.context.view_layer.update()
    export.glb(out, [rig])
    return out


def main(argv):
    keep = argv[argv.index('--keep') + 1] if '--keep' in argv else None
    names = [a for a in argv if not a.startswith('--') and a != keep] or ['player', 'player_female', *UNDEAD, *(u + '_lod1' for u in UNDEAD), *BOSSES]
    with tempfile.TemporaryDirectory() as tmp:
        for name in names:
            clips = bake(name, keep or tmp)
            path = os.path.join(OUT, name + '.glb')
            before = os.path.getsize(path)
            subprocess.run(['node', TOOL, 'graft', path, clips], check=True)
            print(f'{name}.glb: {before // 1024} -> {os.path.getsize(path) // 1024} KB')


if __name__ == '__main__':
    main(sys.argv[1:])
