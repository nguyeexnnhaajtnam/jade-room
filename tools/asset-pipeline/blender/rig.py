"""
Step 3 — rig preparation: convert the MPFB 'game_engine' rig to the Jade Room skeleton contract.

Operates on the open character file (called from build.py). What it does, in order:

1. Bakes shape targets into the body and applies the helper/delete masks, so hidden geometry
   (MakeHuman helpers, skin under clothes) is removed.
2. Re-poses the arms from MakeHuman's A-pose to the contract bind pose (arms hanging, palms
   facing the thighs) with explicit hinge rotations: the upper arm is lowered about the
   character's forward axis, the elbow and wrist are straightened about their own hinge axes,
   then the upper arm is twisted until the knuckle line points forward. The pose is applied
   to every mesh and becomes the new rest pose.
3. Renames bones and vertex groups through config/bone_map.<rig>.json (no implicit renames;
   unmapped bones are an error unless listed in dropBones, whose weights merge into the
   parent).
4. Limits skin influences to 4 per vertex and normalises them (three.js uses 4).
5. Gives every bone the same rest orientation (pointing up, roll 0). Mesh positions at rest
   do not depend on bone orientation, and with all bones aligned the glTF exporter writes
   identity rest rotations, which the contract requires (validated again after export).
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector

import jr_common as jr

ARM_ABDUCTION_DEG = 8.0


def _mesh_objects(rig):
    return [o for o in bpy.data.objects if o.type == "MESH" and any(m.type == "ARMATURE" and m.object == rig for m in o.modifiers)]


def bake_targets(human) -> None:
    _, TargetService, _ = jr.mpfb()
    if human.data.shape_keys:
        TargetService.bake_targets(human)


def _world_dir(rig, name):
    pb = rig.pose.bones[name]
    m = rig.matrix_world @ pb.matrix
    head = m.translation
    tail = rig.matrix_world @ (pb.matrix @ Vector((0, pb.bone.length, 0)))
    return head, (tail - head).normalized()


def _rotate_about_head(rig, name, q: Quaternion):
    """Rotate a pose bone (and its children) by world rotation q about its head."""
    pb = rig.pose.bones[name]
    head = pb.matrix.translation.copy()
    rot = q.to_matrix().to_4x4()
    pb.matrix = Matrix.Translation(head) @ rot @ Matrix.Translation(-head) @ pb.matrix
    bpy.context.view_layer.update()


def _signed_angle(a: Vector, b: Vector, axis: Vector) -> float:
    a = (a - axis * a.dot(axis)).normalized()
    b = (b - axis * b.dot(axis)).normalized()
    return math.atan2(axis.dot(a.cross(b)), a.dot(b))


def arms_down(rig, side: str) -> dict:
    """side 'l' (character left, +X) or 'r'. Returns a report of the applied rotations."""
    s = 1.0 if side == "l" else -1.0
    ab = math.radians(ARM_ABDUCTION_DEG)
    target = Vector((s * math.sin(ab), 0.0, -math.cos(ab))).normalized()
    report = {}
    # 1. upper arm: minimal rotation to the hanging direction (about ~forward axis)
    _, d = _world_dir(rig, f"upperarm_{side}")
    q = d.rotation_difference(target)
    _rotate_about_head(rig, f"upperarm_{side}", q)
    report["upperarm_deg"] = math.degrees(q.angle)
    # 2. elbow, then wrist: straighten about the joint's own hinge axis
    for parent, child in ((f"upperarm_{side}", f"lowerarm_{side}"), (f"lowerarm_{side}", f"hand_{side}")):
        _, dp = _world_dir(rig, parent)
        _, dc = _world_dir(rig, child)
        axis = dc.cross(dp)
        if axis.length > 1e-6:
            angle = dc.angle(dp)
            _rotate_about_head(rig, child, Quaternion(axis.normalized(), angle))
            report[f"{child}_deg"] = math.degrees(angle)
    # 3. twist the whole arm about its axis so the knuckle line (pinky -> index) points forward (-Y)
    _, arm_axis = _world_dir(rig, f"upperarm_{side}")
    ih, _ = _world_dir(rig, f"index_01_{side}")
    ph, _ = _world_dir(rig, f"pinky_01_{side}")
    knuckles = (ih - ph).normalized()
    twist = _signed_angle(knuckles, Vector((0, -1, 0)), arm_axis)
    _rotate_about_head(rig, f"upperarm_{side}", Quaternion(arm_axis, twist))
    report["twist_deg"] = math.degrees(twist)
    _, final = _world_dir(rig, f"hand_{side}")
    report["hand_dir"] = [round(v, 3) for v in final]
    return report


def apply_pose_as_rest(rig) -> None:
    meshes = _mesh_objects(rig)
    for o in meshes:
        mod = next(m for m in o.modifiers if m.type == "ARMATURE" and m.object == rig)
        name = mod.name
        if o.data.shape_keys:
            raise RuntimeError(f"{o.name} still has shape keys; bake them before posing")
        with bpy.context.temp_override(object=o, active_object=o):
            bpy.ops.object.modifier_apply(modifier=name)
        m = o.modifiers.new("Armature", "ARMATURE")
        m.object = rig
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def rename_and_drop(rig, bone_map: dict) -> dict:
    mapping = {**bone_map["required"], **bone_map.get("optional", {})}
    drop = set(bone_map.get("dropBones", []))
    names = [b.name for b in rig.data.bones]
    unmapped = [n for n in names if n not in mapping and n not in drop]
    if unmapped:
        raise RuntimeError(f"bones without a mapping: {unmapped}")
    missing = [n for n in bone_map["required"] if n not in names]
    if missing:
        raise RuntimeError(f"required source bones missing: {missing}")
    meshes = _mesh_objects(rig)
    # merge weights of dropped bones into their parents
    for n in drop:
        parent = rig.data.bones[n].parent
        for o in meshes:
            g = o.vertex_groups.get(n)
            if not g:
                continue
            if parent is None:
                o.vertex_groups.remove(g)
                continue
            pg = o.vertex_groups.get(parent.name) or o.vertex_groups.new(name=parent.name)
            for v in o.data.vertices:
                for e in v.groups:
                    if e.group == g.index and e.weight > 0:
                        pg.add([v.index], e.weight, "ADD")
            o.vertex_groups.remove(g)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    for n in drop:
        b = eb[n]
        for c in b.children:
            c.use_connect = False
            c.parent = b.parent
        eb.remove(b)
    bpy.ops.object.mode_set(mode="OBJECT")
    for src, dst in mapping.items():
        if src in rig.data.bones:
            rig.data.bones[src].name = dst  # Blender renames the matching vertex groups too
    # vertex groups that are not bones (MakeHuman body-part groups) are not skin weights: drop them
    bone_names = {b.name for b in rig.data.bones}
    for o in meshes:
        for g in list(o.vertex_groups):
            if g.name not in bone_names:
                o.vertex_groups.remove(g)
    return {"bones": len(rig.data.bones), "dropped": sorted(drop)}


def limit_weights(rig) -> None:
    for o in _mesh_objects(rig):
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        with bpy.context.temp_override(object=o, active_object=o):
            bpy.ops.object.vertex_group_clean(group_select_mode="ALL", limit=0.01)
            bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
            bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
        o.select_set(False)
        unweighted = sum(1 for v in o.data.vertices if not v.groups)
        if unweighted:
            raise RuntimeError(f"{o.name}: {unweighted} vertices have no skin weight")


def align_bone_axes(rig) -> None:
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for b in rig.data.edit_bones:
        b.use_connect = False
    for b in rig.data.edit_bones:
        length = max(b.length, 0.01)
        b.tail = b.head + Vector((0, 0, length))
        b.roll = 0.0
    bpy.ops.object.mode_set(mode="OBJECT")


def run(human, rig, recipe: dict) -> dict:
    import garments

    bone_map = json.loads((jr.CONFIG / recipe["boneMap"]).read_text(encoding="utf-8"))
    bake_targets(human)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    report = {"arms": {side: arms_down(rig, side) for side in ("l", "r")}}
    bpy.ops.object.mode_set(mode="OBJECT")
    apply_pose_as_rest(rig)
    g = recipe.get("garments", {})
    sleeveless, accessories = set(), set()
    for gen in recipe.get("generated", []):
        name = recipe["id"] + "_cloth_" + gen["name"]
        if gen["type"] == "cheongsam":
            obj, rep = garments.make_cheongsam(human, rig, name, gen)
            sleeveless.add(obj.name)
        elif gen["type"] == "bangle":
            obj, rep = garments.make_bangle(human, rig, name, gen.get("side", "l"), gen)
            accessories.add(obj.name)
        else:
            raise ValueError(f"unknown generated garment type {gen['type']}")
        report.setdefault("generated", {})[gen["name"]] = rep
    # garments of the stock assets are fitted to the default body; strong targets push skin through
    # The crotch is left alone: the base mesh's shape there would push trousers into a bulge.
    hip_z = (garments._bone_head(rig, "thigh_l").z + garments._bone_head(rig, "thigh_r").z) / 2
    crotch = lambda p: abs(p.x) < 0.06 and hip_z - 0.22 < p.z < hip_z + 0.02
    if g.get("tightenHair"):
        t = g["tightenHair"]
        report["hairTightened"] = garments.tighten_hair(bpy.data.objects[recipe["id"] + "_hair"], human, t.get("fraction", 0.3), t.get("clearance", 0.006), below_z=t.get("belowZ"))
    # modelled details to flatten (e.g. patch pockets), before the fit restores skin clearance
    for spec in g.get("smoothRegions", []):
        o = bpy.data.objects[recipe["id"] + "_cloth_" + spec["garment"]]
        report.setdefault("smoothed", {})[o.name] = garments.smooth_regions(o, spec["regions"], spec.get("iterations", 12), spec.get("factor", 0.5))
    for o in [o for o in bpy.data.objects if o.type == "MESH" and "_cloth_" in o.name and o.name not in accessories]:
        report.setdefault("fitted", {})[o.name] = garments.fit_to_body(o, human, g.get("fitClearance", 0.004), skip=crotch)
    if g.get("rollSleeves"):
        shirt = bpy.data.objects[recipe["id"] + "_cloth_" + g["rollSleeves"]["garment"]]
        report["sleeves"] = garments.roll_sleeves(shirt, human, rig, g["rollSleeves"].get("fractionFromWrist", 0.62))
    # buttons first, so the tuck moves (and trims) their replacement discs with the shirt
    for name in g.get("simplifySmallParts", []):
        report.setdefault("smallParts", {})[name] = garments.simplify_small_parts(bpy.data.objects[recipe["id"] + "_cloth_" + name])
    if g.get("tuck"):
        t = g["tuck"]
        report["tuck"] = garments.tuck_shirt(bpy.data.objects[recipe["id"] + "_cloth_" + t["garment"]], bpy.data.objects[recipe["id"] + "_cloth_" + t["into"]], t.get("depth", 0.06))
    cloth = [o for o in bpy.data.objects if o.type == "MESH" and "_cloth_" in o.name and o.name not in accessories]
    report["coveredVerts"] = garments.covered_by_garments(human, cloth, sleeveless=sleeveless)
    report["visibleKept"] = garments.keep_visible(human, cloth)
    report["hiddenVertsDeleted"] = garments.delete_hidden(human)
    bpy.context.view_layer.update()
    report["decimated"] = {}
    for role, ratio in recipe.get("decimate", {}).items():
        o = bpy.data.objects[recipe["id"] + ("_cloth_" + role.split(":", 1)[1] if role.startswith("cloth:") else "_" + role)]
        report["decimated"][o.name] = garments.decimate(o, ratio)
    jr.log("body after hidden-geometry removal", tris=jr.tri_count(human))
    report["rename"] = rename_and_drop(rig, bone_map)
    limit_weights(rig)
    align_bone_axes(rig)
    jr.log("rig converted", **report)
    return report
