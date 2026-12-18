"""glTF binary export with the options the game expects."""
import bpy


def glb(path, objects, animations=True, jpeg=True):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True,
        export_apply=False, export_yup=True,
        export_image_format='JPEG' if jpeg else 'AUTO', export_jpeg_quality=86,
        export_animations=animations, export_animation_mode='ACTIONS',
        export_force_sampling=False, export_optimize_animation_size=True,
        export_def_bones=False, export_skins=True, export_morph=False,
        export_tangents=False, export_extras=True,
    )
