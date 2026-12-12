"""
Look-development contact sheet: swap one asset role through a list of candidates on an existing
character source .blend and render each (EEVEE). Used to choose assets; not part of the build.

    blender --background build/<id>/<id>_source.blend --python asset_sheet.py -- <role> <out_dir> <view> cand1,cand2,...

role: hair | eyebrows | clothes:<object-name-prefix-to-replace>
"""
from __future__ import annotations

import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import jr_common as jr  # noqa: E402
import render_preview as rp  # noqa: E402


def main():
    role, out, view, cands = jr.script_args()[:4]
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    HumanService, _, _ = jr.mpfb()
    human = next(o for o in bpy.data.objects if o.name.endswith("_body"))
    cam = rp.setup(560)
    lo, hi = rp.bounds()
    subdir = "clothes" if role.startswith("clothes") else role
    prefix = role.split(":", 1)[1] if ":" in role else None
    previous = None
    for cand in cands.split(","):
        for o in list(bpy.data.objects):
            if o.type == "MESH" and (o.name == f"{human.name.replace('_body', '')}_{role}" or (prefix and o.name.startswith(prefix)) or o is previous):
                bpy.data.objects.remove(o, do_unlink=True)
        p = jr.find_asset(subdir, cand, ".mhclo")
        previous = HumanService.add_mhclo_asset(str(p), human, asset_type=subdir.capitalize(), subdiv_levels=0, material_type="MAKESKIN")
        az, mode = rp.VIEWS[view]
        rp.frame(cam, az, mode, lo, hi)
        bpy.context.scene.render.filepath = str(out / f"{cand}.png")
        bpy.ops.render.render(write_still=True)
        prov = jr.asset_provenance(p)
        jr.log("candidate", asset=cand, tris=jr.tri_count(previous), licence=(prov["pack"] or {}).get("license"), author=(prov["pack"] or {}).get("author"))


if __name__ == "__main__":
    main()
