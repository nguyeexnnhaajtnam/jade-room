"""Shared helpers for the Jade Room character pipeline (run inside Blender with MPFB 2 enabled)."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import bpy

PIPELINE = Path(__file__).resolve().parent.parent
CONFIG = PIPELINE / "config"
BUILD = PIPELINE / "build"


def mpfb():
    """MPFB services, imported lazily so a missing extension gives a clear error."""
    try:
        from bl_ext.user_default.mpfb.services.humanservice import HumanService
        from bl_ext.user_default.mpfb.services.targetservice import TargetService
        from bl_ext.user_default.mpfb.services.locationservice import LocationService
    except ImportError as e:  # pragma: no cover - environment problem
        sys.exit(f"MPFB is not installed/enabled in this Blender ({e}). See tools/asset-pipeline/README.md")
    return HumanService, TargetService, LocationService


def script_args() -> list[str]:
    """Arguments after '--' on the Blender command line."""
    argv = sys.argv
    return argv[argv.index("--") + 1 :] if "--" in argv else []


def deep_merge(base: dict, over: dict) -> dict:
    """Recipe inheritance: dicts merge key by key, anything else (lists included) replaces;
    a null value removes the inherited key."""
    out = dict(base)
    for k, v in over.items():
        if v is None:
            out.pop(k, None)
        elif isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def load_recipe(character_id: str) -> dict:
    """A character recipe, merged over the shared art direction it names in "extends"
    (config/<name>.json, itself allowed to extend another)."""
    path = CONFIG / f"{character_id}.json"
    with path.open(encoding="utf-8") as f:
        recipe = json.load(f)
    chain = [str(path)]
    if recipe.get("extends"):
        base = load_recipe(recipe["extends"])
        chain = base.pop("_chain") + chain
        recipe = deep_merge({k: v for k, v in base.items() if k not in ("_path", "id", "displayName", "brief", "description")}, recipe)
    recipe.pop("extends", None)
    recipe["_path"] = str(path)
    recipe["_chain"] = chain
    return recipe


def out_dir(character_id: str) -> Path:
    d = BUILD / character_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def reset_scene() -> None:
    bpy.ops.wm.read_homefile(use_empty=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures):
        for block in list(coll):
            if block.users == 0:
                coll.remove(block)


def mpfb_data_roots() -> list[Path]:
    """System data (shipped with MPFB) and user data (installed asset packs)."""
    _, _, LocationService = mpfb()
    roots = []
    for getter in ("get_user_data", "get_mpfb_data"):
        try:
            roots.append(Path(getattr(LocationService, getter)()))
        except Exception:
            pass
    return roots


def find_asset(subdir: str, name: str, ext: str) -> Path:
    """Locate e.g. ('clothes', 'mindfront_shoes_oxford_male', '.mhclo')."""
    for root in mpfb_data_roots():
        d = root / subdir / name
        if d.is_dir():
            hits = sorted(d.glob(f"*{ext}"))
            if hits:
                return hits[0]
    raise FileNotFoundError(f"{subdir}/{name}/*{ext} not found in {mpfb_data_roots()}")


def asset_provenance(path: Path) -> dict:
    """Author/licence as written in the asset file header and in its pack metadata."""
    header = {}
    with path.open(encoding="utf-8", errors="replace") as f:
        for line in f:
            if not line.startswith("#"):
                if line.strip():
                    break
                continue
            text = line[1:].strip()
            if "released as cc0" in text.lower():
                header["license"] = "CC0"
                header["statement"] = text
                continue
            parts = text.replace(":", " ", 1).split(None, 1) if text.lower().startswith(("author:", "license:", "licence:")) else text.split(None, 1)
            if len(parts) == 2 and parts[0].lower() in ("author", "license", "licence", "homepage") and parts[0].lower().replace("licence", "license") not in header:
                header[parts[0].lower().replace("licence", "license")] = parts[1].strip()
    pack_meta = None
    asset_name = path.parent.name
    for root in mpfb_data_roots():
        packs = root / "packs"
        if not packs.is_dir():
            continue
        for pj in packs.glob("*.json"):
            try:
                data = json.loads(pj.read_text(encoding="utf-8"))
            except Exception:
                continue
            # materials live in a subfolder of the asset they belong to (eyes/materials/brown.mhmat)
            key = next((n for n in (asset_name, path.parent.parent.name) if n in data), None)
            if key:
                pack_meta = {"pack": pj.stem, "entry": key, **{k: data[key].get(k) for k in ("author", "license", "source", "original_author", "original_source")}}
                break
        if pack_meta:
            break
    return {"asset": asset_name, "file": path.name, "header": header, "pack": pack_meta, "licenseStatus": license_status(header.get("license"), (pack_meta or {}).get("license"))}


def _license_family(text: str | None) -> str | None:
    if not text:
        return None
    t = "".join(ch for ch in text.lower() if ch.isalnum())
    for fam in ("cc0", "ccby", "agpl", "gpl", "mit"):
        if t.startswith(fam):
            return fam
    return "other:" + t


def license_status(header_license: str | None, pack_license: str | None) -> str:
    """'consistent', 'conflict' (file header and pack metadata name different licences),
    'header-only', 'pack-only' or 'unknown'. A conflict stops the build (generate.py)."""
    h, p = _license_family(header_license), _license_family(pack_license)
    if h and p:
        return "consistent" if h == p else "conflict"
    if h:
        return "header-only"
    if p:
        return "pack-only"
    return "unknown"


def log(msg: str, **extra) -> None:
    print("[jade] " + msg + ("" if not extra else " " + json.dumps(extra, default=str)), flush=True)


def tri_count(obj) -> int:
    me = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    n = sum(len(p.vertices) - 2 for p in me.polygons)
    obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear()
    return n


def env_flag(name: str) -> bool:
    return os.environ.get(name, "") not in ("", "0", "false")


def find_asset_file(subdir: str, filename: str) -> Path:
    """Locate a loose asset file such as ('eyes/materials', 'brown.mhmat')."""
    for root in mpfb_data_roots():
        p = root / subdir / filename
        if p.is_file():
            return p
    raise FileNotFoundError(f"{subdir}/{filename} not found")
