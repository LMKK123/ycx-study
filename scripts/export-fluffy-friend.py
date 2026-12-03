"""One-time export of the user-provided fluffy friend for lzh.
Run Blender with --factory-startup --disable-autoexec and an absolute output path.
"""
import bpy
import sys
import json
import math
from pathlib import Path
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
out = Path(args[0]).resolve()
out.mkdir(parents=True, exist_ok=True)
meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH' and not obj.hide_render]
if not meshes:
    raise RuntimeError('模型里没有可展示的网格')
for image in bpy.data.images:
    if image.source == 'FILE' and not image.packed_file and not Path(bpy.path.abspath(image.filepath)).is_file():
        raise RuntimeError('模型贴图缺失，请在 Blender 中打包外部资源后重试')
points = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
minimum = Vector(tuple(min(p[i] for p in points) for i in range(3)))
maximum = Vector(tuple(max(p[i] for p in points) for i in range(3)))
extent = max(maximum - minimum)
if not math.isfinite(extent) or extent <= 0:
    raise RuntimeError('模型尺寸无效')
center = (minimum + maximum) / 2
bpy.ops.object.select_all(action='DESELECT')
for obj in meshes:
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out / 'model.glb'), export_format='GLB', use_selection=True,
    export_apply=True, export_animations=False, export_cameras=False, export_lights=False, export_image_format='AUTO')
# Neutral studio thumbnail, with unchanged source mesh/materials/texture resolution.
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 16
scene.cycles.use_denoising = True
scene.render.resolution_x = 512
scene.render.resolution_y = 512
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.use_compositing = False
scene.render.use_sequencer = False
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
for obj in list(scene.objects):
    if obj.type in {'CAMERA', 'LIGHT'}:
        bpy.data.objects.remove(obj, do_unlink=True)
world = bpy.data.worlds.new('Collectible studio')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Strength'].default_value = .45
scene.world = world
def aim(obj):
    obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()
for name, offset, energy in [('Key', (2, -3, 4), 650), ('Fill', (-3, -1, 2), 400), ('Rim', (1, 3, 3), 800)]:
    light = bpy.data.lights.new(name, 'AREA')
    light.energy = energy * extent * extent
    light.shape = 'DISK'
    light.size = extent * 3
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = center + Vector(offset) * extent
    aim(obj)
camera = bpy.data.objects.new('Preview', bpy.data.cameras.new('Preview'))
scene.collection.objects.link(camera)
camera.data.type = 'ORTHO'
camera.data.ortho_scale = extent * 1.35
camera.location = center + Vector((2.2, -4.5, 2.1)) * extent
aim(camera)
scene.camera = camera
scene.render.filepath = str(out / 'thumbnail.png')
bpy.ops.render.render(write_still=True)
(out / 'report.json').write_text(json.dumps({'faces': sum(len(obj.data.polygons) for obj in meshes),
    'images': [{'name': img.name, 'size': list(img.size)} for img in bpy.data.images if img.packed_file]}), encoding='utf-8')
