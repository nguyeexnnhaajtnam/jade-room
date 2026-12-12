"""
Turntable preview renders of a character .blend (Blender EEVEE). For look development only:
approval screenshots are taken in the game engine itself (see README).

    blender --background <file.blend> --python tools/asset-pipeline/blender/render_preview.py -- <out_dir> [views] [res]

views: comma list of front,side,rear,threequarter,face,faceside,hands (default: all but hands)
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import jr_common as jr  # noqa: E402


def bounds():
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in bpy.data.objects:
        if o.type != "MESH" or o.hide_render:
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    return lo, hi


def setup(res: int):
    scene = bpy.context.scene
    engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    scene.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in engines else "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.film_transparent = False
    # match the game's ACES filmic tone mapping where this Blender build offers it
    for vt in ("ACES 1.3", "ACES 2.0", "Khronos PBR Neutral", "AgX", "Filmic"):
        try:
            scene.view_settings.view_transform = vt
            break
        except TypeError:
            continue
    world = bpy.data.worlds.new("preview") if not scene.world else scene.world
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.16, 0.15, 0.14, 1)
    bg.inputs[1].default_value = 0.6

    def light(name, kind, loc, energy, color, size=1.0):
        data = bpy.data.lights.new(name, kind)
        data.energy = energy
        data.color = color
        if kind == "AREA":
            data.size = size
        obj = bpy.data.objects.new(name, data)
        obj.location = loc
        scene.collection.objects.link(obj)
        direction = Vector((0, 0, 1.1)) - Vector(loc)
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return obj

    light("key", "AREA", (-1.6, -2.2, 2.4), 150, (1.0, 0.86, 0.68), 1.4)  # warm tungsten key
    light("fill", "AREA", (2.2, -1.6, 1.3), 45, (0.85, 0.9, 1.0), 2.0)
    light("rim", "AREA", (1.2, 2.4, 2.2), 110, (0.6, 0.85, 1.0), 1.0)  # cool rim
    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


VIEWS = {
    # name: (azimuth deg around Z, 0 = in front of the character (which faces -Y), framing)
    "front": (0, "full"),
    "threequarter": (35, "full"),
    "side": (90, "full"),
    "rear": (180, "full"),
    "face": (12, "face"),
    "faceside": (75, "face"),
    "hands": (20, "hands"),
}


def frame(cam, az_deg: float, mode: str, lo: Vector, hi: Vector):
    height = hi.z - lo.z
    if mode == "full":
        target = Vector((0, 0, lo.z + height * 0.5))
        lens, dist = 50, height * 1.75
    elif mode == "face":
        target = Vector((0, 0, lo.z + height * 0.925))
        lens, dist = 85, 0.85
    else:  # hands
        target = Vector((0.0, 0, lo.z + height * 0.47))
        lens, dist = 85, 1.0
    az = math.radians(az_deg)
    cam.data.lens = lens
    cam.location = target + Vector((math.sin(az) * dist, -math.cos(az) * dist, 0.02 * dist))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()


def main():
    args = jr.script_args()
    # Resolve here: Blender reads a relative render filepath against its own idea of the base
    # directory, not the process cwd, and silently writes nothing we can find.
    out = (Path(args[0]) if args else jr.BUILD / "preview").resolve()
    views = args[1].split(",") if len(args) > 1 and args[1] else ["front", "threequarter", "side", "rear", "face", "faceside"]
    res = int(args[2]) if len(args) > 2 else 900
    out.mkdir(parents=True, exist_ok=True)
    cam = setup(res)
    lo, hi = bounds()
    for v in views:
        az, mode = VIEWS[v]
        frame(cam, az, mode, lo, hi)
        bpy.context.scene.render.filepath = str(out / f"{v}.png")
        bpy.ops.render.render(write_still=True)
        jr.log("rendered", view=v)


if __name__ == "__main__":
    main()
