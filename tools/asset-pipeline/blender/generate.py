"""
Step 1 — character generation from a recipe (config/<id>.json) with MPFB 2.

    blender --background --python tools/asset-pipeline/blender/generate.py -- ah_kit [--variant key=value ...]

Creates the MakeHuman base mesh with the recipe's macro values and face/body targets, adds the
'game_engine' rig, equips skin, eyes, eyebrows, eyelashes, hair and clothes, and saves the
editable source file build/<id>/<id>_source.blend. Later steps (customize, rig, export) read it.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import jr_common as jr  # noqa: E402


def build(recipe: dict, overrides: dict | None = None):
    HumanService, TargetService, _ = jr.mpfb()
    r = json.loads(json.dumps(recipe))
    for k, v in (overrides or {}).items():
        r["assets"][k] = v

    jr.reset_scene()
    macro = TargetService.get_default_macro_info_dict()
    for k, v in r["macro"].items():
        if k != "race":
            macro[k] = v
    macro["race"] = dict(r["macro"]["race"])
    human = HumanService.create_human(macro_detail_dict=macro)
    human.name = r["id"] + "_body"

    # Face and body shaping targets (values are MakeHuman target weights).
    for name, weight in r.get("targets", {}).items():
        path = TargetService.target_full_path(name)
        if not path:
            raise FileNotFoundError(f"target {name} not found")
        TargetService.load_target(human, path, weight=float(weight), name=name)
    jr.log("targets loaded", count=len(r.get("targets", {})))

    # Resting expression: ARKit face units (faceunits01 pack, CC0, Mika Suominen) at low weights,
    # loaded before hair, brows and lashes are fitted so those follow the face. Baked with the
    # other targets in the rig step; the runtime has no blend shapes.
    expression_prov = []
    for name, weight in r.get("expression", {}).items():
        path = next((root / "targets" / "faceunits" / f"{name}.target" for root in jr.mpfb_data_roots() if (root / "targets" / "faceunits" / f"{name}.target").is_file()), None)
        if path is None:
            raise FileNotFoundError(f"face unit {name} not found")
        TargetService.load_target(human, str(path), weight=float(weight), name=f"expr_{name}")
        meta = {}
        for root in jr.mpfb_data_roots():
            pj = root / "packs" / "faceunits01.json"
            if pj.is_file():
                meta = json.loads(pj.read_text(encoding="utf-8")).get(name, {})
        expression_prov.append({
            "role": "expression", "asset": name, "weight": float(weight), "file": f"targets/faceunits/{name}.target",
            "header": {}, "pack": {"pack": "faceunits01", "entry": name, "author": meta.get("author", ""), "license": meta.get("license", ""), "source": meta.get("source", "")},
            "licenseStatus": "consistent" if meta.get("license") == "CC0" else "unknown",
        })
    if expression_prov:
        jr.log("expression loaded", units=len(expression_prov))

    rig = HumanService.add_builtin_rig(human, r["rig"])
    rig.name = r["id"] + "_rig"

    provenance = []
    a = r["assets"]
    skin = jr.find_asset("skins", a["skin"], ".mhmat")
    HumanService.set_character_skin(str(skin), human, skin_type="MAKESKIN")
    provenance.append({"role": "skin", **jr.asset_provenance(skin)})

    for role, subdir in (("eyes", "eyes"), ("eyebrows", "eyebrows"), ("eyelashes", "eyelashes"), ("hair", "hair")):
        if not a.get(role):
            continue
        p = jr.find_asset(subdir, a[role], ".mhclo")
        obj = HumanService.add_mhclo_asset(str(p), human, asset_type=subdir.capitalize(), subdiv_levels=0, material_type="MAKESKIN")
        obj.name = f"{r['id']}_{role}"
        provenance.append({"role": role, **jr.asset_provenance(p)})
    if a.get("eyeMaterial"):
        em = jr.find_asset_file("eyes/materials", a["eyeMaterial"] + ".mhmat")
        provenance.append({"role": "eyeMaterial", **jr.asset_provenance(em)})

    for i, name in enumerate(a.get("clothes", [])):
        p = jr.find_asset("clothes", name, ".mhclo")
        obj = HumanService.add_mhclo_asset(str(p), human, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
        obj.name = f"{r['id']}_cloth_{name}"
        provenance.append({"role": "clothes", **jr.asset_provenance(p)})

    provenance.extend(expression_prov)

    # Garments the pipeline generates itself (garments.make_*): project-authored, no third-party input.
    for gen in r.get("generated", []):
        provenance.append({
            "role": "generated", "asset": gen["name"], "type": gen["type"], "licenseStatus": "project",
            "header": {"license": "project source", "author": "Jade Room asset pipeline"},
            "pack": None, "generator": "tools/asset-pipeline/blender/garments.py",
        })

    bad = [f"{p['role']}:{p['asset']} ({p['licenseStatus']}: header {p['header'].get('license')!r}, pack {(p['pack'] or {}).get('license')!r})" for p in provenance if p["licenseStatus"] in ("conflict", "unknown")]
    if bad:
        raise RuntimeError("asset licence not verifiable, choose another asset: " + "; ".join(bad))
    return human, rig, provenance


def main() -> None:
    args = jr.script_args()
    if not args:
        sys.exit("usage: generate.py -- <character_id> [role=asset ...]")
    recipe = jr.load_recipe(args[0])
    overrides = {}
    for kv in args[1:]:
        k, v = kv.split("=", 1)
        overrides[k] = v.split(",") if k == "clothes" else v
    human, rig, provenance = build(recipe, overrides)
    out = jr.out_dir(recipe["id"])
    (out / "provenance.json").write_text(json.dumps(provenance, indent=2), encoding="utf-8")
    bpy.ops.wm.save_as_mainfile(filepath=str(out / f"{recipe['id']}_source.blend"))
    for o in bpy.data.objects:
        if o.type == "MESH":
            jr.log("object", name=o.name, tris=jr.tri_count(o), materials=len(o.data.materials))
    jr.log("saved", path=str(out / f"{recipe['id']}_source.blend"))


if __name__ == "__main__":
    main()
