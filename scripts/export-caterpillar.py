"""Run with Blender --factory-startup --disable-autoexec --background SOURCE --python this_file.

The source .blend is only read. Web assets are exported relative to the project root.
"""
import bpy
import json
from pathlib import Path
from mathutils import Vector

out = Path(__file__).resolve().parents[1] / 'public' / 'collectibles'
out.mkdir(parents=True, exist_ok=True)
meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
if not meshes:
    raise RuntimeError('The source has no mesh')

source_faces = sum(len(obj.data.polygons) for obj in meshes)
# Preserve the source topology, normals, UVs, materials and object transforms.
# Delivery compression is a separate lossless step, verified byte for byte.
bpy.ops.object.select_all(action='DESELECT')
for obj in meshes:
    obj.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=str(out.parents[1] / '.tmp' / 'caterpillar-source-full.glb'),
    export_format='GLB', use_selection=True, export_apply=True,
    export_animations=False, export_cameras=False, export_lights=False,
    export_image_format='AUTO',
)

# Render the same textured mesh for the warehouse, draw reel and WebGL fallback.
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 640
scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
world = bpy.data.worlds.new('Collection thumbnail studio')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (.6, .65, .72, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = .45
scene.world = world
points = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
minimum = Vector(tuple(min(p[i] for p in points) for i in range(3)))
maximum = Vector(tuple(max(p[i] for p in points) for i in range(3)))
center = (minimum + maximum) / 2
extent = max(maximum - minimum)

def aim(obj):
    obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()

for name, offset, energy, size in [
    ('Key', (2, -3, 4), 800, 4),
    ('Fill', (-3, -1, 2), 500, 3),
    ('Rim', (1, 3, 3), 1000, 3),
]:
    light = bpy.data.lights.new(name, 'AREA')
    light.energy = energy
    light.shape = 'DISK'
    light.size = size
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = center + Vector(offset)
    aim(obj)
camera = bpy.data.objects.new('Thumbnail camera', bpy.data.cameras.new('Thumbnail camera'))
scene.collection.objects.link(camera)
camera.data.type = 'ORTHO'
camera.data.ortho_scale = extent * 1.28
scene.camera = camera
for suffix, offset, path in [
    ('front', (2.2, -4.5, 2.1), out / 'tactical-caterpillar-original-v2.png'),
    ('back', (-2.2, 4.5, 2.1), out.parents[1] / '.tmp' / 'caterpillar-back.png'),
]:
    camera.location = center + Vector(offset)
    aim(camera)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
print(json.dumps({'source_faces': source_faces, 'web_faces': sum(len(obj.data.polygons) for obj in meshes),
                  'glb_bytes': (out.parents[1] / '.tmp' / 'caterpillar-source-full.glb').stat().st_size}))
