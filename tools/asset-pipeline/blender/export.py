"""
Step 5 — glTF export of the baked, rigged character (unoptimised; optimize.mjs compresses it).

Exports Y-up glTF binary with skins (4 influences), no animations (clips are baked at runtime
from the skeleton contract by apps/web/src/animation/clipLibrary.ts), rest pose as bind pose.
"""
from __future__ import annotations

from pathlib import Path

import bpy

import jr_common as jr


def run(recipe: dict, rig, out: Path) -> dict:
    for o in bpy.data.objects:
        o.select_set(False)
    keep = [o for o in bpy.data.objects if o.type == "MESH" and any(m.type == "ARMATURE" for m in o.modifiers)]
    for o in bpy.data.objects:
        if o.type in ("MESH", "ARMATURE") and o not in keep and o != rig:
            bpy.data.objects.remove(o, do_unlink=True)
    rig.data.pose_position = "REST"
    for o in keep + [rig]:
        o.select_set(True)
    glb = out / f"{recipe['id']}_raw.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_influence_nb=4,
        export_all_influences=False,
        export_def_bones=False,
        export_animations=False,
        export_morph=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=True,
        export_extras=False,
    )
    stats = {"glb": str(glb), "bytes": glb.stat().st_size, "meshes": {o.name: jr.tri_count(o) for o in keep}, "bones": len(rig.data.bones)}
    stats["triangles"] = sum(stats["meshes"].values())
    jr.log("exported", **stats)
    return stats
