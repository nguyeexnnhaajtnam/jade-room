"""
Garment customization that MakeHuman assets do not provide, run on the arms-down rest pose
(after rig.apply_pose_as_rest, before hidden geometry is deleted).

roll_sleeves: cuts the shirt sleeves partway down the forearm and builds a folded cuff from the
cut edge (three rings bridged into a band that turns outward and back up), copying UVs and skin
weights from the cut edge. The forearm skin below the cuff is removed from the body's delete
group so it is kept.
"""
from __future__ import annotations

import math

import bmesh
import bpy
from mathutils import Vector

import jr_common as jr


def _bone_head(rig, name) -> Vector:
    return rig.matrix_world @ rig.data.bones[name].head_local


def _dominant(o, v, names: set[str]) -> bool:
    best, bw = None, 0.0
    for e in v.groups:
        if e.weight > bw:
            best, bw = o.vertex_groups[e.group].name, e.weight
    return best in names


def roll_sleeves(shirt, body, rig, fraction_from_wrist: float = 0.62, cuff_height: float = 0.05) -> dict:
    report = {}
    delete_group = next((g for g in body.vertex_groups if g.name.startswith("Delete.") and shirt.name.split("_cloth_")[-1] in g.name), None)
    for side in ("l", "r"):
        elbow = _bone_head(rig, f"lowerarm_{side}")
        wrist = _bone_head(rig, f"hand_{side}")
        z_cut = wrist.z + fraction_from_wrist * (elbow.z - wrist.z)
        axis_xy = Vector(((elbow.x + wrist.x) / 2, (elbow.y + wrist.y) / 2))
        arm_names = {f"lowerarm_{side}", f"hand_{side}"} | {f"{f}_0{i}_{side}" for f in ("thumb", "index", "middle", "ring", "pinky") for i in (1, 2, 3)}

        bm = bmesh.new()
        bm.from_mesh(shirt.data)
        bm.verts.ensure_lookup_table()
        deform = bm.verts.layers.deform.active
        uv = bm.loops.layers.uv.active
        group_names = {g.index: g.name for g in shirt.vertex_groups}

        # Cut perpendicular to the forearm, not at a fixed height: the forearm is not vertical.
        mw, mwi = shirt.matrix_world, shirt.matrix_world.inverted()
        axis = (wrist - elbow).normalized()  # toward the hand
        c0 = wrist + fraction_from_wrist * (elbow - wrist)  # cut centre on the forearm axis

        def beyond(v) -> float:
            return ((mw @ v.co) - c0).dot(axis)

        # The sleeve part to remove is found topologically: flood from the sleeve's own wrist
        # opening across faces lying wholly past the cut plane. A distance / weight test also
        # catches the shirt's side seam, which hangs right beside the forearm in this pose.
        bm.faces.ensure_lookup_table()
        seeds = [f for e in bm.edges if e.is_boundary and all(((mw @ v.co) - wrist).length < 0.09 for v in e.verts) for f in e.link_faces]
        if not seeds:
            raise RuntimeError(f"no sleeve opening found near the {side} wrist")
        doomed_set: set = set()
        stack = [f for f in seeds if all(beyond(v) > 0 for v in f.verts)]
        while stack:
            f = stack.pop()
            if f in doomed_set:
                continue
            doomed_set.add(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g not in doomed_set and all(beyond(v) > 0 for v in g.verts):
                        stack.append(g)
        doomed = list(doomed_set)
        cut_verts = {v for f in doomed for v in f.verts if any(lf not in doomed_set for lf in v.link_faces)}
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        boundary = [e for e in bm.edges if e.is_boundary and all(v in cut_verts for v in e.verts)]
        if not boundary:
            raise RuntimeError(f"no sleeve boundary found on side {side}")
        # Flatten the ragged cut onto the plane, then order the opening by angle around the axis
        # (no reliance on walking the boundary, which breaks on non-manifold sleeve edges).
        ref = axis.orthogonal().normalized()
        ref2 = axis.cross(ref)
        loop_set = {v for e in boundary for v in e.verts}
        polar = []
        for v in loop_set:
            p = mw @ v.co
            p = p - axis * (p - c0).dot(axis)
            v.co = mwi @ p
            r = p - c0
            polar.append((math.atan2(r.dot(ref2), r.dot(ref)), r.length, r.normalized(), v))
        polar.sort(key=lambda t: t[0])
        loop = [t[3] for t in polar]

        def ring(offset_out: float, up: float):
            """Ring `up` metres toward the elbow, `offset_out` metres outside the cut edge."""
            verts = []
            for _, radius, direction, v in polar:
                nv = bm.verts.new(mwi @ (c0 - axis * up + direction * (radius + offset_out)))
                for gi, w in v[deform].items():
                    nv[deform][gi] = w
                verts.append(nv)
            return verts

        # cut edge -> fold bottom -> outer face -> top lip tucked back toward the sleeve
        rings = [loop, ring(0.006, -0.006), ring(0.010, cuff_height * 0.55), ring(0.008, cuff_height), ring(0.002, cuff_height + 0.004)]
        # UV for new rings: reuse the cut edge's UVs shifted slightly (uniform fabric)
        edge_uv = {}
        for v in loop:
            for l in v.link_loops:
                edge_uv[v] = l[uv].uv.copy()
                break
        n = len(loop)
        for r in range(len(rings) - 1):
            a, b = rings[r], rings[r + 1]
            for i in range(n):
                j = (i + 1) % n
                try:
                    f = bm.faces.new((a[i], a[j], b[j], b[i]))
                except ValueError:
                    continue  # face already exists (duplicate boundary vertex)
                f.smooth = True
                for k, l in enumerate(f.loops):
                    src = loop[[i, j, j, i][k]]
                    base = edge_uv.get(src, Vector((0.5, 0.5)))
                    l[uv].uv = base + Vector((0, 0.004 * (r + (1 if k >= 2 else 0))))
        bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces])
        bm.to_mesh(shirt.data)
        bm.free()
        shirt.data.update()

        # keep the forearm skin below the cuff
        kept = 0
        if delete_group:
            idx = [v.index for v in body.data.vertices if (body.matrix_world @ v.co).z < z_cut + cuff_height * 0.8 and (Vector(((body.matrix_world @ v.co).x, (body.matrix_world @ v.co).y)) - axis_xy).length < 0.11 and _dominant(body, v, arm_names)]
            delete_group.remove(idx)
            kept = len(idx)
        report[side] = {"z_cut": round(z_cut, 3), "cut_centre": [round(x, 3) for x in c0], "deleted_faces": len(doomed), "cuff_ring": n, "skin_kept": kept}
    jr.log("sleeves rolled", **report)
    return report


def _smoothstep(e0: float, e1: float, x: float) -> float:
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def tuck_shirt(shirt, trousers, depth: float = 0.06, inset: float = 0.01, blend: float = 0.035) -> dict:
    """Tuck a shirt into trousers: pull the shirt's lower band inside the trouser surface, then
    cut the hem away `depth` below the waistband. An untucked hem skinned to the thighs tears
    when the character sits; a tucked shirt is also right for the period.

    Each shirt vertex below the waistband (+ `blend` above it) is moved toward its nearest point
    on the trousers, `inset` inside that surface, with a smooth falloff so the shirt blouses a
    little over the waistband instead of creasing sharply."""
    from mathutils.bvhtree import BVHTree

    dg = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(trousers, dg)
    t_mw = trousers.matrix_world
    t_inv = t_mw.inverted()
    t_rot_inv = t_inv.to_3x3()
    tverts = [t_mw @ v.co for v in trousers.data.vertices]
    waist = max(p.z for p in tverts)
    band = [p for p in tverts if p.z > waist - 0.1]
    centre = sum(band, Vector()) / len(band)  # the waist's vertical centre line (x, y)
    s_inv = shirt.matrix_world.inverted()
    # Only the torso is tucked. With the arms hanging, sleeves and rolled cuffs sit at waist height
    # too, and pulling them toward the trousers would drag them onto the hips.
    arm_bone = ("upperarm_", "lowerarm_", "hand_", "thumb_", "index_", "middle_", "ring_", "pinky_")
    groups = {g.index: g.name for g in shirt.vertex_groups}

    def hit(origin, direction, dist):
        loc, _, _, d = tree.ray_cast(t_inv @ origin, (t_rot_inv @ direction).normalized(), dist)
        return None if loc is None else t_mw @ loc

    moved = 0
    for v in shirt.data.vertices:
        if v.groups and groups.get(max(v.groups, key=lambda e: e.weight).group, "").startswith(arm_bone):
            continue
        p = shirt.matrix_world @ v.co
        w = _smoothstep(waist + blend, waist + 0.005, p.z)  # fully inside from the waistband top down
        if w <= 0:
            continue
        out = Vector((p.x - centre.x, p.y - centre.y, 0))
        if out.length < 1e-6:
            continue
        out.normalize()
        # Inside the trousers already if a ray going outward meets them (belt, waistband, fly).
        if hit(p + out * 0.0005, out, 0.15) is not None:
            continue
        surface = hit(p, -out, 0.2)
        if surface is None:
            continue
        target = surface - out * inset
        v.co = s_inv @ p.lerp(target, w)
        moved += 1
    bm = bmesh.new()
    bm.from_mesh(shirt.data)
    cut = waist - depth
    doomed = [f for f in bm.faces if all((shirt.matrix_world @ v.co).z < cut for v in f.verts)]
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(shirt.data)
    bm.free()
    shirt.data.update()
    report = {"waist_z": round(waist, 3), "moved": moved, "deleted_faces": len(doomed)}
    jr.log("shirt tucked", **report)
    return report


def simplify_small_parts(obj, max_verts: int = 300, max_extent: float = 0.03, sides: int = 6) -> dict:
    """Replace tiny loose parts (modelled buttons: ~60 islands, ~3000 vertices on this shirt) by a
    `sides`-gon disc at the part's centre, facing along its average normal, carrying the part's
    average UV and skin weights. At game distance a button is a few pixels; its silhouette is kept,
    its geometry is not."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    uv = bm.loops.layers.uv.active
    deform = bm.verts.layers.deform.active
    seen, parts = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        comp, stack = [], [v]
        seen.add(v.index)
        while stack:
            x = stack.pop()
            comp.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y.index not in seen:
                    seen.add(y.index)
                    stack.append(y)
        parts.append(comp)
    # nearby tiny parts (a button and its thread rings) collapse into one disc
    small = []
    for comp in parts:
        if len(comp) > max_verts:
            continue
        lo = Vector(map(min, *[c.co for c in comp])) if len(comp) > 1 else comp[0].co.copy()
        hi = Vector(map(max, *[c.co for c in comp])) if len(comp) > 1 else comp[0].co.copy()
        if (hi - lo).length > max_extent:
            continue
        small.append(comp)
    clusters: list[list] = []
    for comp in small:
        c = sum((x.co for x in comp), Vector()) / len(comp)
        for cl in clusters:
            if (cl[0] - c).length < 0.012:
                cl[1].extend(comp)
                break
        else:
            clusters.append([c, list(comp)])
    removed = sum(len(cl[1]) for cl in clusters)
    discs = []
    for centre, verts in clusters:
        n = sum((x.normal for x in verts), Vector())
        n = n.normalized() if n.length > 1e-6 else Vector((0, -1, 0))
        radius = max((x.co - centre).length for x in verts) * 0.8
        uvs = [l[uv].uv for x in verts for l in x.link_loops]
        uv_c = sum(uvs, Vector((0, 0))) / max(1, len(uvs))
        weights: dict[int, float] = {}
        for x in verts:
            for g, w in x[deform].items():
                weights[g] = weights.get(g, 0.0) + w / len(verts)
        discs.append((centre + n * 0.001, n, radius, uv_c, weights))
    bmesh.ops.delete(bm, geom=[x for _, vs in clusters for x in vs], context="VERTS")
    for centre, n, radius, uv_c, weights in discs:
        t = n.orthogonal().normalized()
        b = n.cross(t)
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            nv = bm.verts.new(centre + (t * math.cos(a) + b * math.sin(a)) * radius)
            for g, w in weights.items():
                nv[deform][g] = w
            ring.append(nv)
        f = bm.faces.new(ring)
        f.smooth = True
        if f.normal.dot(n) < 0:
            f.normal_flip()
        for l in f.loops:
            l[uv].uv = uv_c
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    report = {"parts": len(small), "discs": len(discs), "verts_removed": removed}
    jr.log("small parts simplified", obj=obj.name, **report)
    return report


def _hemisphere_dirs(n: Vector) -> list[Vector]:
    """The normal plus two rings of directions at 40 and 70 degrees from it."""
    n = n.normalized()
    t = n.orthogonal().normalized()
    b = n.cross(t)
    dirs = [n]
    for tilt, count in ((math.radians(40), 8), (math.radians(70), 12)):
        for k in range(count):
            a = 2 * math.pi * k / count
            dirs.append((n * math.cos(tilt) + (t * math.cos(a) + b * math.sin(a)) * math.sin(tilt)).normalized())
    return dirs


def keep_visible(body, garments, reach: float = 0.2) -> int:
    """Remove from every 'Delete.*' group the body vertices that can still be seen past the clothes.

    MakeHuman garments ship delete groups authored for their own fit, and covered_by_garments only
    measures distance, so both can mark skin that an open collar or a short sleeve leaves on show.
    A vertex is kept when any ray from it across its outward hemisphere travels `reach` metres
    without hitting a garment. Deleting skin is only for skin nobody can see; it is not a way to
    hide collisions."""
    from mathutils.bvhtree import BVHTree

    dg = bpy.context.evaluated_depsgraph_get()
    verts, polys = [], []
    for g in garments:
        ev = g.evaluated_get(dg)
        me = ev.to_mesh()
        base = len(verts)
        verts.extend(g.matrix_world @ v.co for v in me.vertices)
        polys.extend([base + i for i in p.vertices] for p in me.polygons)
        ev.to_mesh_clear()
    tree = BVHTree.FromPolygons(verts, polys)
    groups = [g for g in body.vertex_groups if g.name.startswith("Delete.")]
    gidx = {g.index for g in groups}
    rot = body.matrix_world.to_3x3()
    visible = []
    for v in body.data.vertices:
        if not any(e.group in gidx and e.weight > 0.5 for e in v.groups):
            continue
        p = body.matrix_world @ v.co
        n = (rot @ v.normal).normalized()
        origin = p + n * 0.001
        if any(tree.ray_cast(origin, d, reach)[0] is None for d in _hemisphere_dirs(n)):
            visible.append(v.index)
    for g in groups:
        g.remove(visible)
    return len(visible)


def delete_hidden(body) -> int:
    """Delete body vertices hidden by clothes (MPFB 'Delete.*' groups) and the MakeHuman helpers."""
    before = len(body.data.vertices)
    groups = {g.index for g in body.vertex_groups if g.name.startswith("Delete.")}
    keep_group = body.vertex_groups.get("body")
    bm = bmesh.new()
    bm.from_mesh(body.data)
    deform = bm.verts.layers.deform.active
    doomed = []
    for v in bm.verts:
        w = v[deform]
        if any(g in w and w[g] > 0.5 for g in groups) or (keep_group is not None and w.get(keep_group.index, 0.0) < 0.5):
            doomed.append(v)
    bmesh.ops.delete(bm, geom=doomed, context="VERTS")
    bm.to_mesh(body.data)
    bm.free()
    for m in list(body.modifiers):
        if m.type == "MASK":
            body.modifiers.remove(m)
    return before - len(body.data.vertices)


def covered_by_garments(body, garments, margin: float = 0.03, max_gap: float = 0.04, sleeveless: set | None = None) -> int:
    """Add body vertices that are inside a garment (behind its surface, within max_gap of it)
    and at least `margin` away from every garment opening to a 'Delete.covered' group.
    For garments named in `sleeveless`, arm skin never counts as covered: the arm hangs beside
    the bodice and only touches it at the armhole."""
    sleeveless = sleeveless or set()
    _BONE_NAMES.clear()
    arm = body.find_armature()
    _BONE_NAMES.update(b.name for b in arm.data.bones) if arm else None
    from mathutils.bvhtree import BVHTree
    from mathutils.kdtree import KDTree

    group = body.vertex_groups.get("Delete.covered") or body.vertex_groups.new(name="Delete.covered")
    added = 0
    for g in garments:
        dg = bpy.context.evaluated_depsgraph_get()
        tree = BVHTree.FromObject(g, dg)
        bm = bmesh.new()
        bm.from_mesh(g.data)
        openings = [g.matrix_world @ v.co for e in bm.edges if e.is_boundary for v in e.verts]
        bm.free()
        kd = KDTree(max(1, len(openings)))
        for i, p in enumerate(openings):
            kd.insert(p, i)
        kd.balance()
        inv = g.matrix_world.inverted()
        idx = []
        keep_below = g.get("jr_arm_skin_kept_below") if g.name in sleeveless else None
        for v in body.data.vertices:
            p = body.matrix_world @ v.co
            if keep_below is not None and p.z < keep_below and (_dominant_bone(body, v) or "").startswith(ARM_PREFIXES):
                continue
            loc, normal, _, dist = tree.find_nearest(inv @ p)
            if loc is None or dist > max_gap:
                continue
            if (inv @ p - loc).dot(normal) >= 0:
                continue  # outside the garment surface
            if openings and kd.find(p)[2] < margin:
                continue
            idx.append(v.index)
        group.add(idx, 1.0, "REPLACE")
        added += len(idx)
    return added


def decimate(obj, ratio: float) -> tuple[int, int]:
    """Collapse decimation that keeps UV seams and the vertex-group boundaries usable for skinning."""
    import jr_common as _jr

    before = _jr.tri_count(obj)
    mod = obj.modifiers.new("Decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = False
    mod.delimit = {"UV", "SEAM"}
    # decimation must run on the rest mesh before the armature modifier
    while obj.modifiers[0] != mod:
        with bpy.context.temp_override(object=obj, active_object=obj):
            bpy.ops.object.modifier_move_up(modifier=mod.name)
    with bpy.context.temp_override(object=obj, active_object=obj):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return before, _jr.tri_count(obj)


# ---------------------------------------------------------------- generated garments

ARM_PREFIXES = ("upperarm_", "lowerarm_", "hand_", "thumb_", "index_", "middle_", "ring_", "pinky_")
LOWER_LEG_PREFIXES = ("calf_", "foot_", "ball_")


def _dominant_bone(o, v) -> str | None:
    best, bw = None, 0.0
    for e in v.groups:
        g = o.vertex_groups[e.group]
        if e.weight > bw and g.name in _BONE_NAMES:
            best, bw = g.name, e.weight
    return best


_BONE_NAMES: set[str] = set()


def _hull2d(pts):
    """Convex hull (monotone chain), counter-clockwise."""
    pts = sorted(set(pts))
    if len(pts) < 3:
        return pts
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def _ray_polygon(c, d, poly) -> float:
    """Largest t with c + t*d on the polygon boundary (c inside a convex polygon)."""
    best = 0.0
    n = len(poly)
    for i in range(n):
        ax, ay = poly[i]
        bx, by = poly[(i + 1) % n]
        ex, ey = bx - ax, by - ay
        den = d[0] * ey - d[1] * ex
        if abs(den) < 1e-12:
            continue
        t = ((ax - c[0]) * ey - (ay - c[1]) * ex) / den
        u = ((ax - c[0]) * d[1] - (ay - c[1]) * d[0]) / den
        if t > best and -1e-9 <= u <= 1 + 1e-9:
            best = t
    return best


def _smooth(rows, passes, axis_wrap):
    import numpy as np
    a = np.array(rows, dtype=float)
    for _ in range(passes):
        if axis_wrap:
            a = 0.25 * np.roll(a, 1, axis=1) + 0.5 * a + 0.25 * np.roll(a, -1, axis=1)
        b = a.copy()
        b[1:-1] = 0.25 * a[:-2] + 0.5 * a[1:-1] + 0.25 * a[2:]
        a = b
    return a


def cheongsam_pattern(size: int, uv_marks: dict, spec: dict):
    """Paint the cheongsam's silk in its own UV space (u around the body, v up the dress):
    a tone-on-tone floral medallion lattice, contrast piping at the hem, collar and the
    diagonal front opening, and knotted frog closures along the opening. Returns an RGBA image."""
    import numpy as np

    base = np.array(spec.get("color", (0.33, 0.04, 0.07)))
    motif = np.array(spec.get("motifColor", (0.40, 0.06, 0.09)))
    pip = np.array(spec.get("pipingColor", (0.55, 0.40, 0.18)))
    h = w = size
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (u + 0.5) / w
    v = (v + 0.5) / h
    circ, height = uv_marks["circumference"], uv_marks["height"]
    x, y = u * circ, v * height  # metres on the garment
    # medallion lattice (staggered), 8-petal blossoms, ~7 cm pitch
    pitch = spec.get("motifPitch", 0.07)
    gx = x / pitch
    gy = y / (pitch * 0.866)
    row = np.floor(gy)
    gx = gx + 0.5 * (row % 2)
    fx, fy = gx - np.floor(gx) - 0.5, gy - row - 0.5
    fx, fy = fx * pitch, fy * pitch * 0.866
    r = np.hypot(fx, fy)
    th = np.arctan2(fy, fx)
    petal = 0.5 + 0.5 * np.cos(8 * th)
    R = pitch * 0.32
    bloom = np.clip((R * (0.55 + 0.45 * petal) - r) / 0.0015, 0, 1)
    eye = np.clip((R * 0.18 - r) / 0.001, 0, 1)
    bloom = np.clip(bloom - eye * 0.7, 0, 1)
    vine = np.clip(1 - np.abs(np.sin(2 * np.pi * (x / pitch + 0.3 * np.sin(2 * np.pi * y / pitch)))) / 0.06, 0, 1) * 0.35
    m = np.clip(bloom + vine * (bloom < 0.1), 0, 1)
    col = base[None, None, :] * (1 - m[..., None]) + motif[None, None, :] * m[..., None]
    # piping (metres): hem, collar top, collar seam, front opening
    pw = spec.get("pipingWidth", 0.004)
    piping = np.zeros((h, w), dtype=np.float32)
    def band(dist):
        return np.clip(1 - (dist - pw * 0.5) / 0.0008, 0, 1)
    piping = np.maximum(piping, band(np.abs(y - uv_marks["hemV"] * height) - 0.002))
    piping = np.maximum(piping, band(np.abs(y - uv_marks["collarTopV"] * height) - 0.002))
    piping = np.maximum(piping, band(np.abs(y - uv_marks["collarBaseV"] * height)))
    # opening: from the collar seam at centre front, a curve across the chest to the right
    # underarm, then straight down the right side seam to the waist
    pts = uv_marks["opening"]  # list of (u, v) sampled along the path
    P = np.array([(pu * circ, pv * height) for pu, pv in pts], dtype=np.float32)
    d = np.full((h, w), 1e9, dtype=np.float32)
    for (ax, ay), (bx, by) in zip(P[:-1], P[1:]):
        ex, ey = bx - ax, by - ay
        L2 = ex * ex + ey * ey + 1e-12
        t = np.clip(((x - ax) * ex + (y - ay) * ey) / L2, 0, 1)
        d = np.minimum(d, np.hypot(x - (ax + t * ex), y - (ay + t * ey)))
    piping = np.maximum(piping, band(d))
    # frog closures: knotted loops across the opening at fixed spacing
    frogs = np.zeros((h, w), dtype=np.float32)
    for (fu, fv) in uv_marks["frogs"]:
        cx, cy = fu * circ, fv * height
        dx, dy = (x - cx), (y - cy)
        loop = np.abs(np.hypot(dx / 1.9, dy) - 0.0045) < 0.0011
        knot = np.hypot(dx, dy) < 0.0028
        frogs = np.maximum(frogs, (loop | knot).astype(np.float32))
    k = np.maximum(piping, frogs)[..., None]
    col = col * (1 - k) + pip[None, None, :] * k
    rgba = np.concatenate([col, np.ones((h, w, 1), dtype=np.float32)], axis=-1)
    img = bpy.data.images.new("cheongsam_pattern", w, h, alpha=True)
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.pack()
    return img


def _cheongsam_sleeves(bm, rig, arm_pts, spec, z_cap, fold, dress_height, dress_circ):
    """Short set-in sleeves: a tube lofted round each upper arm from inside the bodice's shoulder
    cap down to `sleeves.belowArmpit` under the armpit, following the arm's own cross-sections
    (eased, flaring slightly toward the hem so the cloth stands off the arm instead of shrink-
    wrapping it). The hem turns inwards, which gives the sleeve edge a visible thickness. UVs
    sample a plain strip of the dress fabric with the hem piping at the sleeve edge."""
    import numpy as np
    sl = spec["sleeves"]
    segs = sl.get("segments", 32)
    dz = sl.get("ringSpacing", 0.012)
    ease = sl.get("ease", 0.006)
    flare = sl.get("flare", 0.008)
    armpit = (_bone_head(rig, "upperarm_l").z + _bone_head(rig, "upperarm_r").z) / 2 - spec.get("underarmDrop", 0.11)
    z0 = armpit - sl.get("belowArmpit", 0.05)
    z1 = z_cap + sl.get("topAbove", 0.012)
    levels = list(np.arange(z0, z1, dz)) + [z1]
    angles = np.linspace(0, 2 * np.pi, segs, endpoint=False)
    dirs = np.stack([np.cos(angles), np.sin(angles)], axis=1)
    faces = []
    for side, ap in arm_pts.items():
        if not ap:
            continue
        P = np.array([(p.x, p.y, p.z) for p, _ in ap])
        radii, centres = [], []
        for z in levels:
            sel = np.abs(P[:, 2] - z) < dz * 0.75
            if sel.sum() < 6:
                radii.append(radii[-1] if radii else np.full(segs, 0.04))
                centres.append(centres[-1] if centres else tuple(P[:, :2].mean(axis=0)))
                continue
            hull = _hull2d([tuple(q) for q in P[sel][:, :2].round(5)])
            c = tuple(np.mean(np.array(hull), axis=0))
            centres.append(c)
            radii.append([_ray_polygon(c, d, hull) for d in dirs])
        radii = _smooth(radii, 2, True)
        cen = _smooth(centres, 2, False)
        for i, z in enumerate(levels):
            t = (z - z0) / max(1e-6, z1 - z0)
            # the top tucks just inside the bodice cap (which carries the full ease): no z-fighting
            radii[i] += ease * (1 - 0.6 * t) + flare * (1 - t) ** 2
        rings = []
        for i, z in enumerate(levels):
            rings.append([bm.verts.new((cen[i][0] + dirs[j][0] * radii[i, j], cen[i][1] + dirs[j][1] * radii[i, j], z)) for j in range(segs)])
        hem_in = fold(rings[0], sl.get("hemInward", 0.003), sl.get("hemDepth", 0.012))
        seq = [hem_in] + rings
        vs = [0.0, 0.0] + [(z - z0) / dress_height + 0.004 for z in levels[1:]]
        circ = float(np.mean([2 * np.pi * np.mean(r) for r in radii]))
        u_span = circ / dress_circ
        u0 = sl.get("uStart", 0.02) + (0.0 if side == "l" else u_span + 0.02)
        uv_layer = bm.loops.layers.uv.active
        for i in range(len(seq) - 1):
            lo, hi = seq[i], seq[i + 1]
            for j in range(segs):
                j2 = (j + 1) % segs
                f = bm.faces.new((lo[j], lo[j2], hi[j2], hi[j]))
                ua, ub = u0 + u_span * j / segs, u0 + u_span * (j + 1) / segs
                for loop, (uu, vv) in zip(f.loops, ((ua, vs[i]), (ub, vs[i]), (ub, vs[i + 1]), (ua, vs[i + 1]))):
                    loop[uv_layer].uv = (uu, vv)
                f.smooth = True
                faces.append(f)
    return faces


def make_cheongsam(body, rig, name: str, spec: dict) -> tuple:
    """Build a fitted, sleeveless cheongsam on the arms-down rest pose.

    Shape: horizontal cross-sections of the body's own skin (MakeHuman helper geometry and
    arm/head vertices excluded) are wrapped by their 2-D convex hull, which bridges the legs into
    a sheath skirt and the cleavage and spine groove the way a fitted dress does. The hulls are
    sampled at fixed angles, smoothed, eased outward and lofted into rings from just above the
    knee to a mandarin collar. Hem and collar edges fold inwards so the inside never shows as a
    hole. Skin weights are the distance-weighted average of the nearest body skin, without arm,
    head and lower-leg bones (sleeveless; the hem stays on the thighs when seated)."""
    import numpy as np
    from mathutils.kdtree import KDTree

    _BONE_NAMES.clear()
    _BONE_NAMES.update(b.name for b in rig.data.bones)
    segs = spec.get("segments", 64)
    dz = spec.get("ringSpacing", 0.015)
    ease = spec.get("ease", 0.007)
    knee = (_bone_head(rig, "calf_l").z + _bone_head(rig, "calf_r").z) / 2
    neck_head = _bone_head(rig, "neck_01")
    neck, neck_xy = neck_head.z, (neck_head.x, neck_head.y)
    z_hem = knee + spec.get("hemAboveKnee", 0.03)
    z_collar0 = neck + spec.get("collarBase", -0.005)
    z_top = z_collar0 + spec.get("collarHeight", 0.042)
    z_cap = (_bone_head(rig, "upperarm_l").z + _bone_head(rig, "upperarm_r").z) / 2 - spec.get("capBelowShoulder", 0.06)
    cap_blend = spec.get("capBlend", 0.035)

    mw = body.matrix_world
    body_group = body.vertex_groups.get("body")
    pts, wts = [], []
    arm_pts = {"l": [], "r": []}  # upper-arm skin, for the short sleeves
    for v in body.data.vertices:
        if body_group is not None and not any(e.group == body_group.index and e.weight >= 0.5 for e in v.groups):
            continue
        b = _dominant_bone(body, v)
        if b is None or b == "head":
            continue
        p = mw @ v.co
        if b.startswith("upperarm_"):
            arm_pts[b[-1]].append((p, {body.vertex_groups[e.group].name: e.weight for e in v.groups if body.vertex_groups[e.group].name in _BONE_NAMES}))
        # grown-on cap sleeves: the upper arm joins the cross-sections above the cap line
        if b.startswith(ARM_PREFIXES) and not (b.startswith("upperarm_") and p.z > z_cap - cap_blend):
            continue
        pts.append(p)
        wts.append({body.vertex_groups[e.group].name: e.weight for e in v.groups if body.vertex_groups[e.group].name in _BONE_NAMES})
    zs = np.array([p.z for p in pts])
    xy = np.array([(p.x, p.y) for p in pts])
    is_arm = np.array([b.startswith("upperarm_") for b in (max(w_, key=w_.get) if w_ else "" for w_ in wts)])

    levels = list(np.arange(z_hem, z_collar0, dz)) + list(np.linspace(z_collar0, z_top, 4))
    angles = np.linspace(0, 2 * np.pi, segs, endpoint=False)
    dirs = np.stack([np.cos(angles), np.sin(angles)], axis=1)
    radii, centres = [], []
    for z in levels:
        sel = np.abs(zs - z) < dz * 0.75
        if z >= z_collar0 - 1e-6:  # collar: the neck only, not the trapezius at the same height
            sel &= np.abs(zs - z) < 0.012
            sel &= np.hypot(xy[:, 0] - neck_xy[0], xy[:, 1] - neck_xy[1]) < spec.get("collarRadius", 0.075)
        if sel.sum() < 8:
            radii.append(radii[-1] if radii else np.full(segs, 0.05))
            centres.append(centres[-1] if centres else (0.0, 0.0))
            continue
        torso = sel & ~is_arm
        hull0 = _hull2d([tuple(p) for p in xy[torso].round(5)])
        c = tuple(np.mean(np.array(hull0), axis=0))
        centres.append(c)
        r0 = np.array([_ray_polygon(c, d, hull0) for d in dirs])
        if (sel & is_arm).any():
            # the cap blends in over cap_blend below the cap line, so its edge runs as a smooth
            # curve across the arm instead of a stair-stepped horizontal cut
            hull1 = _hull2d([tuple(p) for p in xy[sel].round(5)])
            r1 = np.array([_ray_polygon(c, d, hull1) for d in dirs])
            t = min(1.0, max(0.0, (z - (z_cap - cap_blend)) / cap_blend))
            r0 = r0 + (r1 - r0) * (t * t * (3 - 2 * t))
        radii.append(list(r0))
    ncol = len(levels) - 4  # the last four rings are the collar: smoothed on their own
    body_r = _smooth(_smooth(radii[:ncol], spec.get("smoothPasses", 2), True), spec.get("verticalSmoothPasses", 4), False)
    collar_r = _smooth(radii[ncol:], 1, True)
    radii = np.concatenate([body_r, collar_r], axis=0)
    cen = np.concatenate([_smooth(centres[:ncol], 3, False), _smooth(centres[ncol:], 1, False)], axis=0)
    radii[ncol:] += spec.get("collarEase", 0.004)  # collar stands slightly off the neck
    radii += ease

    import bmesh
    me = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    bm = bmesh.new()
    rings = []
    for i, z in enumerate(levels):
        ring = []
        for j in range(segs):
            x, y = cen[i] + dirs[j] * radii[i, j]
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    # folded edges: hem turns up inside, collar turns down inside
    def fold(ring, inward, dzf):
        out = []
        c = Vector((0, 0, 0))
        for vv in ring:
            c += vv.co
        c /= len(ring)
        for vv in ring:
            r = Vector((vv.co.x - c.x, vv.co.y - c.y, 0)).normalized()
            out.append(bm.verts.new(vv.co - r * inward + Vector((0, 0, dzf))))
        return out
    hem_in = fold(rings[0], 0.004, 0.018)
    top_in = fold(rings[-1], 0.004, -0.015)
    seq = [hem_in] + rings + [top_in]
    height = z_top - z_hem
    vs = [0.0] + [(z - z_hem) / height for z in levels] + [1.0]
    vs[0], vs[-1] = 0.0, 1.0
    uv_layer = bm.loops.layers.uv.new("UVMap")
    # u: 0 at centre back, 0.5 at centre front (Blender: the character faces -Y)
    us = [((a - np.pi / 2) % (2 * np.pi)) / (2 * np.pi) for a in angles]
    # Quads (lo j, lo j+1, hi j+1, hi j) with angle increasing counter-clockwise: the normal is
    # outward where hi is above lo, and inward on the two folds (hi below lo), which is the side
    # seen from inside the hem and the collar.
    for i in range(len(seq) - 1):
        lo, hi = seq[i], seq[i + 1]
        for j in range(segs):
            j2 = (j + 1) % segs
            f = bm.faces.new((lo[j], lo[j2], hi[j2], hi[j]))
            u0 = us[j]
            u1 = u0 + 1.0 / segs  # reaches exactly 1.0 at the centre-back seam
            for loop, (uu, vv) in zip(f.loops, ((u0, vs[i]), (u1, vs[i]), (u1, vs[i + 1]), (u0, vs[i + 1]))):
                loop[uv_layer].uv = (uu, vv)
            f.smooth = True
    sleeve_faces = _cheongsam_sleeves(bm, rig, arm_pts, spec, z_cap, fold, height, float(2 * math.pi * np.mean(radii[ncol // 2]))) if spec.get("sleeves") else []
    bm.normal_update()
    sleeve_verts = {v.index for f in sleeve_faces for v in f.verts}
    bm.to_mesh(me)
    bm.free()

    # skin weights from the nearest skin (sleeves: from the upper-arm skin of their own side)
    kd = KDTree(len(pts))
    for i, p in enumerate(pts):
        kd.insert(p, i)
    kd.balance()
    drop = lambda b: (b.startswith(ARM_PREFIXES) and not b.startswith("upperarm_")) or b.startswith(LOWER_LEG_PREFIXES) or b == "head"
    arm_kd = {}
    for side, ap in arm_pts.items():
        if ap:
            k = KDTree(len(ap))
            for i, (p, _) in enumerate(ap):
                k.insert(p, i)
            k.balance()
            arm_kd[side] = k
    groups = {}
    for v in me.vertices:
        acc = {}
        if v.index in sleeve_verts:
            side = "l" if v.co.x > 0 else "r"
            near = [(p, idx, dist, arm_pts[side][idx][1]) for p, idx, dist in arm_kd[side].find_n(v.co, spec.get("weightNeighbours", 12))]
        else:
            near = [(p, idx, dist, wts[idx]) for p, idx, dist in kd.find_n(v.co, spec.get("weightNeighbours", 12))]
        for p, idx, dist, w_ in near:
            wgt = 1.0 / max(dist, 0.005)
            for b, wv in w_.items():
                if not drop(b):
                    acc[b] = acc.get(b, 0.0) + wv * wgt
        top = sorted(acc.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(wv for _, wv in top) or 1.0
        for b, wv in top:
            g = groups.get(b) or obj.vertex_groups.new(name=b)
            groups[b] = g
            g.add([v.index], wv / tot, "REPLACE")
    obj.parent = rig
    obj.matrix_parent_inverse = rig.matrix_world.inverted()
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = rig

    # opening path and frog positions in UV space
    vcol = vs[1 + ncol]  # collar seam
    arm_z = (_bone_head(rig, "upperarm_r").z - spec.get("underarmDrop", 0.11))
    v_arm = (arm_z - z_hem) / height
    v_waist = (spec.get("openingEndZ", (_bone_head(rig, "spine_02").z)) - z_hem) / height
    u_front, u_side = 0.5, 0.25  # character's right side is -X: angle pi -> u 0.25
    path = []
    for k in range(25):  # cubic-ish curve from the collar to the underarm
        t = k / 24
        uu = u_front + (u_side - u_front) * (1 - (1 - t) ** 2)
        vv = vcol + (v_arm - vcol) * (t ** 1.6)
        path.append((uu + 0.012 * math.sin(math.pi * t), vv))
    path.append((u_side, v_waist))
    frogs = [path[0], path[8], path[16], path[-2], ((u_side), (v_arm + v_waist) / 2)]
    marks = {
        "circumference": float(2 * math.pi * np.mean(radii[ncol // 2])),
        "height": float(height),
        "hemV": 0.004, "collarTopV": 0.996, "collarBaseV": float(vcol),
        "opening": path, "frogs": frogs,
    }
    img = cheongsam_pattern(spec.get("textureSize", 2048), marks, spec.get("pattern", {}))
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    mat.node_tree.links.new(tex.outputs["Color"], mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    me.materials.append(mat)
    obj["jr_arm_skin_kept_below"] = float(z_cap - cap_blend)  # read by covered_by_garments
    report = {"verts": len(me.vertices), "tris": jr.tri_count(obj), "rings": len(levels), "capZ": round(z_cap, 3), "hemZ": round(z_hem, 3), "collarTopZ": round(z_top, 3), "bones": sorted(groups)}
    return obj, report


def make_bangle(body, rig, name: str, side: str, spec: dict):
    """A jade bangle resting at the wrist: an elliptical torus fitted to the forearm cross-section
    just above the wrist joint, skinned to the forearm and hand."""
    import bmesh
    import numpy as np

    _BONE_NAMES.clear()
    _BONE_NAMES.update(b.name for b in rig.data.bones)
    wrist = _bone_head(rig, f"hand_{side}")
    elbow = _bone_head(rig, f"lowerarm_{side}")
    axis = (elbow - wrist).normalized()
    centre = wrist + axis * spec.get("aboveWrist", 0.025)
    # forearm cross-section at the centre plane
    mw = body.matrix_world
    pts = []
    for v in body.data.vertices:
        if _dominant_bone(body, v) not in (f"lowerarm_{side}", f"hand_{side}"):
            continue
        p = mw @ v.co
        if abs((p - centre).dot(axis)) < 0.006 and (p - centre).length < 0.06:
            pts.append(p - centre)
    if len(pts) < 8:
        raise RuntimeError(f"bangle: forearm cross-section not found ({len(pts)} points)")
    t1 = axis.orthogonal().normalized()
    t2 = axis.cross(t1)
    r1 = max(abs(p.dot(t1)) for p in pts) + spec.get("gap", 0.008)
    r2 = max(abs(p.dot(t2)) for p in pts) + spec.get("gap", 0.008)
    tube = spec.get("tube", 0.0055)
    nu, nv = spec.get("segments", 32), spec.get("tubeSegments", 8)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    grid = []
    for i in range(nu):
        a = 2 * math.pi * i / nu
        c = centre + t1 * (r1 * math.cos(a)) + t2 * (r2 * math.sin(a))
        radial = (t1 * (r2 * math.cos(a)) + t2 * (r1 * math.sin(a))).normalized()
        row = []
        for k in range(nv):
            b = 2 * math.pi * k / nv
            row.append(bm.verts.new(c + radial * (tube * math.cos(b)) + axis * (tube * 1.1 * math.sin(b))))
        grid.append(row)
    for i in range(nu):
        for k in range(nv):
            i2, k2 = (i + 1) % nu, (k + 1) % nv
            f = bm.faces.new((grid[i][k], grid[i2][k], grid[i2][k2], grid[i][k2]))
            for loop, (uu, vv) in zip(f.loops, ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))):
                loop[uv_layer].uv = (uu / nu, vv / nv)
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    g1 = obj.vertex_groups.new(name=f"lowerarm_{side}")
    g2 = obj.vertex_groups.new(name=f"hand_{side}")
    idx = list(range(len(me.vertices)))
    g1.add(idx, 0.75, "REPLACE")
    g2.add(idx, 0.25, "REPLACE")
    obj.parent = rig
    obj.matrix_parent_inverse = rig.matrix_world.inverted()
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    mat = bpy.data.materials.new(name)
    me.materials.append(mat)
    return obj, {"tris": jr.tri_count(obj), "radii": [round(r1, 4), round(r2, 4)]}


def smooth_regions(obj, regions: list, iterations: int = 12, factor: float = 0.5) -> int:
    """Relax a garment's surface inside rest-pose boxes (metres; Blender Z up, the character faces
    -Y): removes modelled bulges such as patch pockets that stand off the chest. Each region is
    {"x": [lo, hi], "z": [lo, hi], "side": "front"|"back"|None, "soft": metres}; the effect fades
    out over `soft` at the box edges so no step appears. Laplacian smoothing shrinks a convex
    surface slightly; fit_to_body (run afterwards) restores the clearance over the skin.
    Returns the number of vertices affected."""
    import bmesh

    def smooth01(x):
        x = min(1.0, max(0.0, x))
        return x * x * (3 - 2 * x)

    def weight(p):
        w = 1.0
        for r in regions:
            soft = r.get("soft", 0.015)
            wx = smooth01((p.x - r["x"][0]) / soft + 0.5) * smooth01((r["x"][1] - p.x) / soft + 0.5)
            wz = smooth01((p.z - r["z"][0]) / soft + 0.5) * smooth01((r["z"][1] - p.z) / soft + 0.5)
            ws = 1.0
            if r.get("side") == "front":
                ws = smooth01(-p.y / 0.03)
            elif r.get("side") == "back":
                ws = smooth01(p.y / 0.03)
            w = min(w, 1.0 - wx * wz * ws)
        return 1.0 - w

    mw, mi = obj.matrix_world, obj.matrix_world.inverted()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    wts = [weight(mw @ v.co) for v in bm.verts]
    active = [v for v in bm.verts if wts[v.index] > 1e-3 and not v.is_boundary]
    for _ in range(iterations):
        new = {}
        for v in active:
            nb = [e.other_vert(v).co for e in v.link_edges]
            if not nb:
                continue
            avg = sum(nb, v.co * 0) / len(nb)
            new[v.index] = v.co + (avg - v.co) * factor * wts[v.index]
        for i, co in new.items():
            bm.verts[i].co = co
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return len(active)


def tighten_hair(hair, body, fraction: float = 0.3, clearance: float = 0.006, reach: float = 0.12, below_z: float | None = None) -> int:
    """Reduce a hair mesh's volume over the scalp: every vertex moves toward the nearest skin so
    its height above the head shrinks by `fraction` (never below `clearance`). Stock MakeHuman
    short hair stands well off the skull, which reads as a helmet; real short hair lies within
    a centimetre or two. `below_z` (rest pose, metres) leaves vertices under that height alone
    (e.g. a bun or nape). Returns the number of vertices moved."""
    from mathutils.bvhtree import BVHTree

    mw = body.matrix_world
    tree = BVHTree.FromPolygons([mw @ v.co for v in body.data.vertices], [list(p.vertices) for p in body.data.polygons])
    hw, hi = hair.matrix_world, hair.matrix_world.inverted()
    moved = 0
    for v in hair.data.vertices:
        p = hw @ v.co
        if below_z is not None and p.z < below_z:
            continue
        loc, n, _, dist = tree.find_nearest(p, reach)
        if loc is None:
            continue
        d = (p - loc).dot(n)
        if d <= clearance:
            continue
        target = max(clearance, d * (1.0 - fraction))
        v.co = hi @ (p - n * (d - target))
        moved += 1
    hair.data.update()
    return moved


def fit_to_body(garment, body, clearance: float = 0.004, reach: float = 0.03, passes: int = 2, skip=None) -> int:
    """Push garment vertices that sit inside the body (or closer than `clearance` to the skin)
    back out along the skin normal. MakeHuman garments are fitted to the default body, and
    strong body targets (a belly, broad shoulders, a full chest) make the skin come through the
    cloth. Only the body's real skin is used (helper geometry excluded). Neighbouring vertices
    are relaxed towards the moved ones so the fabric does not dimple. Returns vertices moved."""
    from mathutils.bvhtree import BVHTree

    group = body.vertex_groups.get("body")
    mw = body.matrix_world
    keep = set()
    for v in body.data.vertices:
        if group is None or any(e.group == group.index and e.weight >= 0.5 for e in v.groups):
            keep.add(v.index)
    polys = [list(p.vertices) for p in body.data.polygons if all(i in keep for i in p.vertices)]
    tree = BVHTree.FromPolygons([mw @ v.co for v in body.data.vertices], polys)
    gw, gi = garment.matrix_world, garment.matrix_world.inverted()
    moved = set()
    for _ in range(passes):
        for v in garment.data.vertices:
            p = gw @ v.co
            if skip is not None and skip(p):
                continue
            loc, n, _, dist = tree.find_nearest(p, reach)
            if loc is None:
                continue
            d = (p - loc).dot(n)
            if d < clearance:
                v.co = gi @ (p + n * (clearance - d))
                moved.add(v.index)
    if moved:
        # one relaxation ring: neighbours of moved vertices follow halfway, so no dents appear
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(garment.data)
        bm.verts.ensure_lookup_table()
        shift = {}
        for i in moved:
            for e in bm.verts[i].link_edges:
                o = e.other_vert(bm.verts[i])
                if o.index not in moved:
                    p = gw @ o.co
                    loc, n, _, dist = tree.find_nearest(p, reach)
                    if loc is not None:
                        d = (p - loc).dot(n)
                        if d < clearance * 2:
                            shift[o.index] = gi @ (p + n * (clearance * 2 - d) * 0.5)
        for i, co in shift.items():
            bm.verts[i].co = co
        bm.to_mesh(garment.data)
        bm.free()
    garment.data.update()
    return len(moved)
