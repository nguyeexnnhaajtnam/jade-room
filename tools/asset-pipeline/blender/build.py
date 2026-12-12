"""
Character build orchestrator (Blender, MPFB 2).

    blender --background --python tools/asset-pipeline/blender/build.py -- <character_id> [--stage rig|materials|export]

Stages (each saves a .blend under build/<id>/ so it can be opened and inspected):
  generate   -> <id>_source.blend     editable MakeHuman source (generate.py)
  rig        -> <id>_rigged.blend     contract skeleton, arms-down rest pose (rig.py)
  materials  -> <id>_baked.blend      stylized materials baked to atlases, meshes joined (materials.py)
  export     -> <id>_raw.glb          glTF for optimize.mjs (export.py)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import jr_common as jr  # noqa: E402

STAGES = ["generate", "rig", "materials", "export"]


def find_pair(recipe):
    human = bpy.data.objects[recipe["id"] + "_body"]
    rig = bpy.data.objects[recipe["id"] + "_rig"]
    return human, rig


def main():
    args = jr.script_args()
    cid = args[0]
    last = args[args.index("--stage") + 1] if "--stage" in args else "export"
    recipe = jr.load_recipe(cid)
    out = jr.out_dir(cid)
    report = {"character": cid, "recipe": recipe["_path"]}

    import generate
    human, rig, provenance = generate.build(recipe)
    (out / "provenance.json").write_text(json.dumps(provenance, indent=2), encoding="utf-8")
    bpy.ops.wm.save_as_mainfile(filepath=str(out / f"{cid}_source.blend"))
    if last == "generate":
        return

    import rig as rigstep
    human, rig = find_pair(recipe)
    report["rig"] = rigstep.run(human, rig, recipe)
    bpy.ops.wm.save_as_mainfile(filepath=str(out / f"{cid}_rigged.blend"))
    if last == "rig":
        (out / "build_report.json").write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
        return

    import materials
    report["materials"] = materials.run(recipe, rig, out)
    bpy.ops.wm.save_as_mainfile(filepath=str(out / f"{cid}_baked.blend"))
    if last == "materials":
        (out / "build_report.json").write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
        return

    import export
    report["export"] = export.run(recipe, rig, out)
    (out / "build_report.json").write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    jr.log("build complete", glb=report["export"]["glb"])


if __name__ == "__main__":
    main()
