"""Convert the Quaternius preview GLB to the Jade Room seated rig."""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here))
import rig as jade_rig

source, output = map(Path, sys.argv[sys.argv.index("--") + 1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
armature = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")

mapping = json.loads((here.parent / "config" / "bone_map.game_engine.json").read_text(encoding="utf-8"))
mapping["required"]["Head"] = mapping["required"].pop("head")
mapping["dropBones"] = [bone.name for bone in armature.data.bones if bone.name == "root" or "leaf" in bone.name]
for side in ("l", "r"):
    jade_rig.arms_down(armature, side)
jade_rig.apply_pose_as_rest(armature)
jade_rig.rename_and_drop(armature, mapping)
jade_rig.limit_weights(armature)
jade_rig.align_bone_axes(armature)

def matte(name, color):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*color, 1)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = 0.85
    return material


body = max(jade_rig._mesh_objects(armature), key=lambda obj: len(obj.data.vertices))
points = [body.matrix_world @ v.co for v in body.data.vertices]
head = armature.matrix_world @ armature.data.bones["Head"].head_local
body_inverse = body.matrix_world.inverted()

# Take the superhero's squared chin down a notch and soften the nasal bridge.
for vertex, point in zip(body.data.vertices, points):
    x, y, z = point
    if 1.52 < z < 1.67 and y < -0.015:
        jaw = max(0.0, 1.0 - abs(z - 1.57) / 0.075)
        bridge = max(0.0, 1.0 - abs(z - 1.64) / 0.05) * max(0.0, 1.0 - abs(x) / 0.035)
        vertex.co = body_inverse @ Vector((x * (1 - 0.12 * jaw), y + 0.006 * bridge, z))

shirt = matte("Ah Kit warm ivory shirt", (0.61, 0.52, 0.38))
body.data.materials.append(shirt)
shirt_slot = len(body.data.materials) - 1
hair_faces = []
hair_indices = {}
hair_points = []
for face in body.data.polygons:
    center = sum((points[i] for i in face.vertices), Vector()) / len(face.vertices)
    if 0.94 < center.z < 1.49 and (abs(center.x) < 0.20 or center.z > 1.28):
        face.material_index = shirt_slot
    # A compact swept hair cap. The centre part raises the front hairline slightly.
    hairline = 1.66 + 0.055 * max(0, min(1, -center.y / 0.08))
    hairline += 0.013 * max(0, 1 - abs(center.x - 0.021) / 0.045)
    if center.z < hairline:
        continue
    indices = []
    for index in face.vertices:
        if index not in hair_indices:
            p = points[index]
            hair_indices[index] = len(hair_points)
            hair_points.append(head + (p - head) * 1.06 + Vector((0.004, 0, 0.004)))
        indices.append(hair_indices[index])
    hair_faces.append(indices)

hair_material = matte("Ah Kit dark hair", (0.022, 0.015, 0.011))
if hair_faces:
    mesh = bpy.data.meshes.new("Ah Kit swept hair")
    mesh.from_pydata(hair_points, [], hair_faces)
    mesh.update()
    hair = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.collection.objects.link(hair)
    hair.parent = armature
    hair.matrix_parent_inverse = armature.matrix_world.inverted()
    hair.data.materials.append(hair_material)
    hair.vertex_groups.new(name="Head").add(list(range(len(hair_points))), 1, "REPLACE")
    hair.modifiers.new("Armature", "ARMATURE").object = armature
    for face in mesh.polygons:
        face.use_smooth = True

for obj in jade_rig._mesh_objects(armature):
    for material in obj.data.materials:
        if material and material.name == "MI_Hair_1" and material.use_nodes:
            shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
            base_color = shader.inputs["Base Color"]
            for link in list(base_color.links):
                material.node_tree.links.remove(link)
            base_color.default_value = (*hair_material.diffuse_color[:3], 1)

bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB", export_animations=False)
