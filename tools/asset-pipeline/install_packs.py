"""
Install MakeHuman asset packs into MPFB's user data directory and record what was installed.

Usage (system Python 3.10+):
    python tools/asset-pipeline/install_packs.py

Packs are read from tools/asset-pipeline/vendor/packs/*.zip (git-ignored; see README for the
download list). Each zip mirrors MPFB's data layout (clothes/, hair/, skins/, ...), so
installing means extracting into <MPFB user data>. The pack licence class is taken from the
file name suffix used by makehumancommunity.org (_cc0 / _ccby); per-asset author and licence
are verified later from each asset file by licenses.py.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PACKS = HERE / "vendor" / "packs"
MANIFEST = HERE / "vendor" / "installed_packs.json"


def mpfb_user_data() -> Path:
    appdata = os.environ.get("APPDATA")
    if not appdata:
        sys.exit("APPDATA is not set (this script targets Windows; adjust the path for other OSes)")
    base = Path(appdata) / "Blender Foundation" / "Blender"
    versions = sorted((p for p in base.iterdir() if p.is_dir()), key=lambda p: [int(x) for x in p.name.split(".")])
    if not versions:
        sys.exit(f"No Blender config found under {base}")
    data = versions[-1] / "extensions" / ".user" / "user_default" / "mpfb" / "data"
    if not data.is_dir():
        sys.exit(f"MPFB user data directory not found: {data} (start Blender once with MPFB enabled)")
    return data


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    dest = mpfb_user_data()
    zips = sorted(PACKS.glob("*.zip"))
    if not zips:
        sys.exit(f"No packs in {PACKS}")
    installed = []
    for z in zips:
        with zipfile.ZipFile(z) as zf:
            bad = zf.testzip()
            if bad:
                sys.exit(f"{z.name}: corrupt member {bad}")
            for member in zf.namelist():
                target = (dest / member).resolve()
                if not str(target).startswith(str(dest.resolve())):
                    sys.exit(f"{z.name}: refusing path outside the data dir: {member}")
            zf.extractall(dest)
            names = zf.namelist()
        licence = "CC0-1.0" if z.stem.endswith("_cc0") else "CC-BY-4.0" if z.stem.endswith("_ccby") else "CC0-1.0 (functional pack)"
        installed.append({"pack": z.name, "sha256": sha256(z), "bytes": z.stat().st_size, "files": len(names), "packLicence": licence})
        print(f"installed {z.name:45s} {len(names):5d} files  {licence}")
    MANIFEST.write_text(json.dumps({"mpfbData": str(dest), "packs": installed}, indent=2), encoding="utf-8")
    print(f"manifest: {MANIFEST}")


if __name__ == "__main__":
    main()
