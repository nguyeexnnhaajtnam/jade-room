"""Build one member of the Quaternius cast (Ah Kit, Uncle Wah, Madam Lin, Mr. Cheung).

    blender -b --python build_quaternius_cast.py -- <character_id> <source_dir> <out.glb> [out.blend]

<source_dir> holds the CC0 Universal Base Characters glTFs (Superhero_{Male,Female}_FullBody.gltf).
Steps:
  1. arms-down contract bind pose (rig.py), then a warp of mesh and joints together, so that the
     superhero becomes four ordinary people with their own proportions and faces;
  2. the men wear the modelled, textured clothes of the default cast (build/<id>/<id>_baked.blend),
     refitted joint by joint and then wrapped to the new body; Madam Lin's cheongsam is cut from her
     own body surface so that the sleeves are one piece with the bodice;
  3. hair shells with combed grooves, accessories, Madam Lin's shoes;
  4. hidden skin removed, bones renamed to the contract, export.
All measurements are metres on the unscaled base body, Z up, the character facing -Y.
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import garments  # noqa: E402
import rig as jade_rig  # noqa: E402

CAST = {
    "ah_kit": dict(sex="Male", scale=0.96, head=1.09, shoulder=-0.034, torso=0.87, arm=0.76, leg=0.86, belly=0.0, neck=0.86,
                   jaw=0.95, cheek=0.001, skin="#dcab88", brow="#1b1512", brow_z=0.6),
    "uncle_wah": dict(sex="Male", scale=0.915, head=1.12, shoulder=-0.032, torso=0.95, arm=0.84, leg=0.92, belly=0.07, neck=0.98,
                      jaw=1.07, cheek=0.004, skin="#cc9977", brow="#77706a", brow_z=0.72),
    "madam_lin": dict(sex="Female", scale=0.94, head=1.07, shoulder=-0.004, torso=0.96, arm=0.86, leg=0.9, belly=0.0, neck=0.94,
                      jaw=0.97, cheek=0.002, skin="#e9bfa2", brow="#1d1512", brow_z=0.8),
    "mr_cheung": dict(sex="Male", scale=0.985, head=1.08, shoulder=-0.024, torso=0.97, arm=0.9, leg=0.95, belly=0.028, neck=0.96,
                      jaw=1.03, cheek=0.002, skin="#d3a07e", brow="#120e0c", brow_z=0.72),
}
ARMS = ("upperarm", "lowerarm", "hand", "index", "middle", "ring", "pinky", "thumb")


# ------------------------------------------------------------------ helpers
def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return np.array([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c])


def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bell(x, c, r):
    return np.exp(-(((np.asarray(x) - c) / r) ** 2))


def coords(obj):
    a = np.empty(len(obj.data.vertices) * 3)
    obj.data.vertices.foreach_get("co", a)
    return a.reshape(-1, 3)


def set_coords(obj, a):
    obj.data.vertices.foreach_set("co", np.asarray(a, float).ravel())
    obj.data.update()


def weight_sum(obj, prefixes):
    ids = {g.index for g in obj.vertex_groups if g.name.startswith(prefixes)}
    return np.array([sum(e.weight for e in v.groups if e.group in ids) for v in obj.data.vertices])


def paint(obj, colors):
    """One point colour layer, the only colour information the cloth and hair carry."""
    me = obj.data
    while me.color_attributes:
        me.color_attributes.remove(me.color_attributes[0])
    layer = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    c = np.ones((len(me.vertices), 4))
    c[:, :3] = colors
    layer.data.foreach_set("color", c.ravel())
    me.color_attributes.active_color = layer


def material(name, rough, color=(1, 1, 1), metallic=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    s = m.node_tree.nodes["Principled BSDF"]
    s.inputs["Roughness"].default_value = rough
    s.inputs["Metallic"].default_value = metallic
    at = m.node_tree.nodes.new("ShaderNodeVertexColor")
    at.layer_name = "Color"
    m.node_tree.links.new(at.outputs["Color"], s.inputs["Base Color"])
    return m


def bind(obj):
    obj.parent = RIG
    obj.modifiers.new("Armature", "ARMATURE").object = RIG
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def new_mesh(name, verts, faces, weights, color, mat):
    """weights: list of {bone: w} per vertex, or one dict for all."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    if isinstance(weights, dict):
        weights = [weights] * len(verts)
    for i, w in enumerate(weights):
        for b, x in w.items():
            (obj.vertex_groups.get(b) or obj.vertex_groups.new(name=b)).add([i], x, "REPLACE")
    paint(obj, color)
    me.materials.append(mat)
    return bind(obj)


def grid_faces(rows, cols, wrap):
    f = []
    for i in range(rows - 1):
        for j in range(cols if wrap else cols - 1):
            k = (j + 1) % cols
            f.append((i * cols + j, i * cols + k, (i + 1) * cols + k, (i + 1) * cols + j))
    return f


def isocut(bm, field):
    """Keep the part of a triangle mesh where field(vertex positions, arm weight) > 0, cut exactly on
    the zero line, so hems, necklines and hairlines are clean curves and not triangle zigzags."""
    layer = bm.verts.layers.float.get("field") or bm.verts.layers.float.new("field")
    field_all(bm, field, layer)
    for e in [e for e in bm.edges if e.verts[0][layer] * e.verts[1][layer] < 0]:
        a, b = e.verts
        fa, fb = a[layer], b[layer]
        _, v = bmesh.utils.edge_split(e, a, min(0.98, max(0.02, fa / (fa - fb))))
        v[layer] = 0.0
    for f in [f for f in bm.faces if len(f.verts) > 3]:
        zero = [v for v in f.verts if v[layer] == 0.0]
        if len(zero) == 2 and not any(set(e.verts) == set(zero) for e in f.edges):
            bmesh.utils.face_split(f, zero[0], zero[1])
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if sum(v[layer] for v in f.verts) <= 0], context="FACES")


def field_all(bm, field, layer):
    dl = bm.verts.layers.deform.active
    p = np.array([v.co[:] for v in bm.verts])
    arm = np.array([sum(w for g, w in v[dl].items() if g in ARM_IDS) for v in bm.verts])
    val = field(p, arm)
    for v, x in zip(bm.verts, val):
        v[layer] = float(x) if abs(x) > 1e-5 else 1e-5


def topology(bm):
    """Neighbour lists for relaxing; boundary vertices only see their boundary neighbours."""
    bm.verts.index_update()
    edge_v = {v for e in bm.edges if e.is_boundary for v in e.verts}
    src, dst = [], []
    for e in bm.edges:
        a, b = e.verts
        for u, w in ((a, b), (b, a)):
            if u not in edge_v or e.is_boundary:
                src.append(u.index)
                dst.append(w.index)
    return np.array(src), np.array(dst)


def relax(p, topo, n, k=0.5):
    s, d = topo
    cnt = np.maximum(np.bincount(s, minlength=len(p)), 1)[:, None]
    for _ in range(n):
        avg = np.stack([np.bincount(s, p[d, c], len(p)) for c in range(3)], 1) / cnt
        p = p + (avg - p) * k
    return p


def clear_of(p, bvh, gap):
    out = p.copy()
    for i, q in enumerate(p):
        loc, n, _, _ = bvh.find_nearest(Vector(q))
        if loc is None:
            continue
        d = (Vector(q) - loc).dot(n)
        if d < gap[i]:
            out[i] = np.array(Vector(q) + n * (gap[i] - d))
    return out


def garment(name, field, color, gap=0.006, relaxing=14, shape=None, base=None, mat=None, fold=0.007, tone=None, hem=None, keep=None, ratio=0.6):
    """Cut a garment from the body (or another garment), relax the anatomy out of it, push it clear."""
    base = base or BODY
    bm = bmesh.new()
    bm.from_mesh(base.data)
    isocut(bm, field)
    if base is BODY:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    topo = topology(bm)
    p = np.array([v.co[:] for v in bm.verts])
    bvh = BVHTree.FromObject(base, bpy.context.evaluated_depsgraph_get()) if base is not BODY else BODY_BVH
    g = np.full(len(p), gap) if np.isscalar(gap) else gap(p)
    for _ in range(3):
        p = clear_of(relax(p, topo, relaxing), bvh, g)
    if shape is not None:
        dl = bm.verts.layers.deform.active
        arm = np.array([sum(w for k, w in v[dl].items() if k in ARM_IDS) for v in bm.verts])
        p = clear_of(relax(shape(p, arm), topo, 2), bvh, g)
    p = relax(p, topo, 2, 0.4)
    if hem is not None:
        low = np.array([v.is_boundary for v in bm.verts]) & (np.abs(p[:, 2] - hem) < 0.02) & (np.abs(p[:, 0]) < 0.24) & (arm_t(p) < 0.42)
        p[low, 2] = hem
    for v, q in zip(bm.verts, p):
        v.co = q
    if keep is not None:  # an inner layer exists only where it shows
        ok = keep(p)
        bm.verts.index_update()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not any(ok[v.index] for v in f.verts)], context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.normal_update()
    # turn every open edge under, so a hem has thickness
    edge = [e for e in bm.edges if e.is_boundary]
    nrm = {v: v.normal.copy() for e in edge for v in e.verts}
    ext = bmesh.ops.extrude_edge_only(bm, edges=edge)["geom"]
    kd = KDTree(len(nrm))
    keys = list(nrm)
    for i, v in enumerate(keys):
        kd.insert(v.co, i)
    kd.balance()
    for v in [x for x in ext if isinstance(x, bmesh.types.BMVert)]:
        v.co -= nrm[keys[kd.find(v.co)[1]]] * fold
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.materials.clear()
    me.materials.append(mat or CLOTH)
    for f in me.polygons:
        f.material_index = 0
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    for vg in base.vertex_groups:
        obj.vertex_groups.new(name=vg.name)
    if ratio < 1:
        decimate(obj, ratio)
    q = coords(obj)
    c = np.tile(srgb(color), (len(q), 1))
    # broad, soft variation: enough to stop a flat cloth reading as plastic
    c *= (1 + 0.05 * np.sin(q[:, 0] * 31 + q[:, 2] * 17) * np.sin(q[:, 1] * 27 - q[:, 2] * 23))[:, None]
    if tone is not None:
        c = tone(q, c)
    paint(obj, c)
    return bind(obj)


def decimate(obj, ratio):
    obj.modifiers.new("dec", "DECIMATE").ratio = ratio
    with bpy.context.temp_override(object=obj, active_object=obj):
        bpy.ops.object.modifier_apply(modifier="dec")


def surface(objs):
    """BVH and nearest-vertex weights of the outermost of several garments."""
    v, f, w = [], [], []
    for o in objs:
        n = len(v)
        names = {g.index: g.name for g in o.vertex_groups}
        for x in o.data.vertices:
            v.append(x.co.copy())
            w.append({names[e.group]: e.weight for e in x.groups if e.weight > 0.01})
        f += [tuple(n + i for i in p.vertices) for p in o.data.polygons]
    kd = KDTree(len(v))
    for i, x in enumerate(v):
        kd.insert(x, i)
    kd.balance()
    return BVHTree.FromPolygons(v, f), kd, w


def blend_weights(surf, p, n=4):
    acc = {}
    for _, i, d in surf[1].find_n(Vector(p), n):
        for b, x in surf[2][i].items():
            acc[b] = acc.get(b, 0) + x / max(d, 0.002)
    top = sorted(acc.items(), key=lambda t: -t[1])[:4]
    s = sum(x for _, x in top)
    return {b: x / s for b, x in top}


def ellipsoid(name, c, r, color, weights, mat, seg=16, rings=10, groove=None):
    verts, col = [], []
    base = srgb(color)
    for i in range(rings + 1):
        th = math.pi * i / rings
        for j in range(seg):
            ph = 2 * math.pi * j / seg
            k = 1 + (groove(th, ph) if groove else 0)
            verts.append((c[0] + r[0] * k * math.sin(th) * math.cos(ph), c[1] + r[1] * k * math.sin(th) * math.sin(ph), c[2] + r[2] * k * math.cos(th)))
            col.append(base * (1 + 6 * (k - 1)))
    faces = [f[::-1] for f in grid_faces(rings + 1, seg, True)]
    return new_mesh(name, verts, faces, weights, np.clip(col, 0, 1), mat)


def tube(name, pts, radii, color, weights, mat, seg=8, flat=1.0, closed=False, outward=None):
    """Tapered tube along points; flat < 1 squashes it along `outward(point)`: a lock of hair."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    verts = []
    for i, p in enumerate(pts):
        t = (pts[(i + 1) % n] - pts[i - 1]) if closed else (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])
        t.normalize()
        o = (outward(p) if outward else Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((0, 1, 0)))
        s = t.cross(o).normalized()
        o = s.cross(t).normalized()
        for j in range(seg):
            a = 2 * math.pi * j / seg
            verts.append(p + s * math.cos(a) * radii[i] + o * math.sin(a) * radii[i] * flat)
    faces = grid_faces(n, seg, True)
    if closed:
        faces += [((n - 1) * seg + j, (n - 1) * seg + (j + 1) % seg, (j + 1) % seg, j) for j in range(seg)]
    # (s, t, o) is right-handed: the ring runs from s to o, clockwise about t
    faces = [f[::-1] for f in faces]
    return new_mesh(name, verts, faces, weights if weights else {"head": 1.0}, np.tile(srgb(color), (len(verts), 1)), mat)


# ------------------------------------------------------------------ base body
def load_base(src):
    global RIG, BODY, BONES
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src))
    RIG = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    for o in [o for o in bpy.data.objects if o.type == "MESH" and not o.vertex_groups]:
        bpy.data.objects.remove(o)  # the importer's bone-shape helper
    RIG.data.bones["Head"].name = "head"
    for s in "lr":
        jade_rig.arms_down(RIG, s)
    jade_rig.apply_pose_as_rest(RIG)
    for o in jade_rig._mesh_objects(RIG):
        mw = o.matrix_world.copy()
        o.parent = None
        o.data.transform(mw)
        o.matrix_world.identity()
        o.data.normals_split_custom_set_from_vertices([(0, 0, 0)] * len(o.data.vertices))
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
        bm.to_mesh(o.data)
        bm.free()
        with bpy.context.temp_override(object=o, active_object=o, mesh=o.data):
            if o.data.has_custom_normals:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        o.parent = RIG
    if RIG.matrix_world != RIG.matrix_world.Identity(4):
        RIG.data.transform(RIG.matrix_world)
        RIG.matrix_world.identity()
    BODY = max(jade_rig._mesh_objects(RIG), key=lambda o: len(o.data.vertices))
    BONES = {b.name: np.array(b.head_local) for b in RIG.data.bones}


def islands(obj):
    parent = list(range(len(obj.data.vertices)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for e in obj.data.edges:
        parent[find(e.vertices[0])] = find(e.vertices[1])
    isles = {}
    for i in range(len(parent)):
        isles.setdefault(find(i), []).append(i)
    return [np.array(i) for i in isles.values()]


def brows(obj):
    """The two eyebrow islands of the Eyebrows mesh (on the female base it also holds the lashes)."""
    z = coords(obj)[:, 2]
    isles = islands(obj)
    top = max(z[i].mean() for i in isles)
    return [i for i in isles if z[i].mean() > top - 0.006]


def warp(c, female):
    """Move mesh and joints together into the character's proportions."""
    head0 = BONES["head"].copy()
    zf = -0.043 if female else 0.0  # the female face sits this much lower
    eye = np.array([0.031, 0, 1.703 + zf])

    def torso(p, arm):
        q = p.copy()
        up = smooth(1.0, 1.25, q[:, 2]) * (1 - smooth(1.52, 1.58, q[:, 2]))
        k = 1 + (c["torso"] - 1) * smooth(0.98, 1.1, q[:, 2]) * (1 - smooth(1.5, 1.58, q[:, 2]))
        if female:
            k *= 1 - 0.09 * bell(q[:, 2], 0.86, 0.13)
            q[:, 1] -= 0.022 * bell(q[:, 2], 0.9, 0.09) * smooth(0.06, 0.13, q[:, 1]) * (1 - arm)
        else:  # an ordinary waist and a flat back instead of the V
            k *= 1 + 0.15 * bell(q[:, 2], 1.15, 0.09) - 0.05 * bell(q[:, 2], 1.38, 0.08)
            q[:, 1] += 0.028 * bell(q[:, 2], 1.16, 0.09) * smooth(0.0, 0.07, q[:, 1]) * (1 - arm)
            q[:, 2] -= 0.55 * np.maximum(q[:, 2] - 1.45, 0) * arm
        side = np.sign(q[:, 0])
        q[:, 0] = np.where(arm > 0.999, q[:, 0], q[:, 0] * (k + (1 - k) * arm))
        q[:, 0] += side * c["shoulder"] * np.maximum(arm, up * smooth(0.06, 0.2, np.abs(p[:, 0])) * (1 - arm))
        return q

    def face(p, soft):
        q = p.copy()
        x, y, z = p.T
        front = smooth(-0.02, -0.06, y)
        # a lower, softer nose bridge and a shorter tip; flatter brow ridge
        nose = bell(x, 0, 0.014) * smooth(-0.078, -0.1, y)
        q[:, 1] += nose * (0.008 * bell(z, eye[2] - 0.012, 0.022) + 0.009 * bell(z, eye[2] - 0.046, 0.016))
        q[:, 0] *= 1 + 0.10 * bell(z, eye[2] - 0.05, 0.012) * bell(x, 0, 0.02) * front
        q[:, 1] += 0.0025 * bell(z, eye[2] + 0.018, 0.012) * front
        # cheeks and jaw
        q[:, 0] += np.sign(x) * c["cheek"] * bell(z, eye[2] - 0.04, 0.03) * smooth(0.02, 0.06, np.abs(x))
        q[:, 0] *= 1 + (c["jaw"] - 1) * bell(z, eye[2] - 0.105, 0.045)
        # upper lid rests lower, outer corner a touch higher
        ex = np.abs(x)
        lid = bell(ex, eye[0], 0.021) * front
        if soft:
            q[:, 2] -= 0.0026 * lid * bell(z, eye[2] + 0.007, 0.0045)
            q[:, 1] -= 0.0008 * lid * bell(z, eye[2] + 0.006, 0.005)
        q[:, 2] += 0.0012 * bell(ex, 0.05, 0.012) * bell(z, eye[2], 0.014) * front
        return q

    arm_axis = {s: (BONES[f"upperarm_{s}"].copy(), BONES[f"hand_{s}"].copy()) for s in "lr"}
    leg_axis = {s: [BONES[f"{b}_{s}"].copy() for b in ("thigh", "calf", "foot")] for s in "lr"}
    for o in jade_rig._mesh_objects(RIG):
        p = coords(o)
        arm, hand = weight_sum(o, ARMS), weight_sum(o, ARMS[2:])
        leg = weight_sum(o, ("thigh", "calf"))
        hd = weight_sum(o, ("head",))
        nk = weight_sum(o, ("neck",))
        if o is BODY:
            for s, sg in (("l", 1), ("r", -1)):
                sel = p[:, 0] * sg > 0
                a, b = arm_axis[s]
                d = (b - a) / np.linalg.norm(b - a)
                on = a + np.outer((p - a) @ d, d)
                k = 1 + (c["arm"] - 1) * np.clip(arm - hand, 0, 1) * (1 - 0.35 * smooth(0.7, 1, ((p - a) @ d) / np.linalg.norm(b - a)))
                p = np.where(sel[:, None], on + (p - on) * k[:, None], p)
                th, kn, ft = leg_axis[s]
                on = np.stack([np.interp(p[:, 2], [ft[2], kn[2], th[2]], [ft[i], kn[i], th[i]]) for i in (0, 1)], 1)
                k = 1 + (c["leg"] - 1) * leg * (1 - smooth(0.8, 0.95, p[:, 2])) * smooth(0.08, 0.2, p[:, 2])
                p[:, :2] = np.where(sel[:, None], on + (p[:, :2] - on) * k[:, None], p[:, :2])
            # superhero trapezius down to an ordinary shoulder line
            if not female:
                p[:, 2] -= 0.016 * bell(np.abs(p[:, 0]), 0.105, 0.045) * smooth(1.47, 1.54, p[:, 2]) * (1 - hd) * (1 - arm)
            f = c["belly"] * bell(p[:, 2], 1.12, 0.1) * smooth(0.03, -0.09, p[:, 1]) * (1 - arm)
            p[:, 1] -= f
            p[:, 0] += np.sign(p[:, 0]) * c["belly"] * 0.35 * bell(p[:, 2], 1.1, 0.1) * smooth(0.05, 0.13, np.abs(p[:, 0])) * (1 - arm)
            yc = 0.035
            k = 1 + (c["neck"] - 1) * np.clip(nk, 0, 1) * bell(p[:, 2], 1.555 + zf * 0.8, 0.045)
            p[:, 0] *= k
            p[:, 1] = yc + (p[:, 1] - yc) * k
        eyes = "Eyes" in o.name
        p = face(p, not eyes)
        if "Eyebrow" in o.name:
            for isle in brows(o):
                mid = p[isle, 2].mean()
                p[isle, 2] = mid + 0.002 + (p[isle, 2] - mid) * c["brow_z"] + 0.0025 * bell(np.abs(p[isle, 0]), 0.012, 0.014)
        p = torso(p, arm)
        p = p + (p - head0) * ((c["head"] - 1) * hd)[:, None]
        set_coords(o, p)
    names = list(BONES)
    arr = np.array([BONES[n] for n in names])
    moved = torso(arr, np.array([1.0 if n.startswith(ARMS) else 0.0 for n in names]))
    clav = [n.startswith("clavicle") for n in names]
    moved[clav] = arr[clav]
    BONES.update({n: q for n, q in zip(names, moved)})
    bpy.context.view_layer.objects.active = RIG
    bpy.ops.object.mode_set(mode="EDIT")
    for b in RIG.data.edit_bones:
        b.use_connect = False
    for b in RIG.data.edit_bones:
        d = b.tail - b.head
        b.head = Vector(BONES[b.name])
        b.tail = b.head + d
    bpy.ops.object.mode_set(mode="OBJECT")


# ------------------------------------------------------------------ clothes
def arm_t(p):
    """Distance along the arm from the shoulder joint, both sides."""
    out = np.zeros(len(p))
    for s, sg in (("l", 1), ("r", -1)):
        a, b = BONES[f"upperarm_{s}"], BONES[f"hand_{s}"]
        d = (b - a) / np.linalg.norm(b - a)
        out = np.where(p[:, 0] * sg > 0, (p - a) @ d, out)
    return out


ARM_LEN = lambda: float(np.linalg.norm(BONES["hand_l"] - BONES["upperarm_l"]))


def top_field(hem, sleeve, neck=(1.516, 0.38), vee=None):
    """Torso from hem to neckline plus the arms down to `sleeve` metres. neck: (z at y=0, slope)."""
    def f(p, arm):
        x, y, z = p.T
        body = z - hem
        nk = np.maximum(neck[0] + neck[1] * y - z, np.minimum(np.abs(x) - 0.1, 1.58 - z))
        body = np.minimum(body, nk)
        if vee:
            depth, half, top = vee  # open front: lowest point, half width at height `top`
            body = np.minimum(body, np.maximum(np.abs(x) - half * np.clip((z - depth) / (top - depth), 0, 1.2) + 0.0001 * (z < depth), y - 0.0))
        return np.where(arm > 0.5, sleeve - arm_t(p), body)
    return f


def shoes(color, sole, height=0.075, toe=0.036, open_top=False):
    out = []
    p = coords(BODY)
    foot = weight_sum(BODY, ("foot", "ball"))
    for s, sg in (("l", 1), ("r", -1)):
        q = p[(foot > 0.6) & (p[:, 0] * sg > 0) & (p[:, 2] < 0.07)]
        y0, y1 = q[:, 1].min() - 0.012, q[:, 1].max() + 0.007
        ball = BONES[f"ball_{s}"][1]
        rows, seg = 22, 20
        verts, cols, wts = [], [], []
        for i in range(rows):
            t = i / (rows - 1)
            y = y1 + (y0 - y1) * (0.5 - 0.5 * math.cos(math.pi * t)) if i not in (0, rows - 1) else (y1 if i == 0 else y0)
            near = q[np.abs(q[:, 1] - min(max(y, y0 + 0.035), y1 - 0.02)) < 0.016]
            lo, hi = near[:, 0].min(), near[:, 0].max()
            u = (y - y0) / (y1 - y0)
            end = math.sqrt(max(0.0, 1 - max(0, (0.2 - u) / 0.2) ** 2)) * math.sqrt(max(0.0, 1 - max(0, (u - 0.9) / 0.1) ** 2))
            cx, hw = (lo + hi) / 2, ((hi - lo) / 2 + 0.006) * max(end, 0.05)
            top = float(np.interp(u, [0, 0.12, 0.35, 0.62, 0.8, 1], [toe * 0.75, toe, toe * 1.35, height, height, height * 0.86]))
            if open_top:
                top = float(np.interp(u, [0, 0.12, 0.27, 0.36, 0.7, 0.93, 1], [toe * 0.7, toe, toe * 1.1, 0.022, 0.02, 0.05, 0.05]))
            for j in range(seg):
                a = 2 * math.pi * j / seg
                ca, sa = math.cos(a), math.sin(a)
                x = cx + hw * np.sign(ca) * abs(ca) ** 0.8 * (1.03 if sa < -0.2 else 1)
                z = (top * abs(sa) ** 0.75 if sa > 0 else -0.012 * min(1, abs(sa) * 2.2)) + 0.006
                if open_top and sa > 0.25 and u > 0.33:
                    # dip inside the foot: the shoe mouth
                    z = min(z, 0.012)
                verts.append((x, y, z))
                cols.append(srgb(sole if sa < -0.15 else color))
                w = float(smooth(ball + 0.02, ball - 0.03, y))
                wts.append({f"foot_{s}": 1 - w, f"ball_{s}": w})
        n = len(verts)
        faces = grid_faces(rows, seg, True) + [tuple(range(seg))[::-1], tuple(range(n - seg, n))]
        o = new_mesh("shoe_" + s, verts, faces, wts, cols, TRIM)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(o.data)
        bm.free()
        out.append(o)
    return out


# ------------------------------------------------------------------ the men's clothes
LIMBS = {"UpperArm": "LowerArm", "LowerArm": "Hand", "UpperLeg": "LowerLeg", "LowerLeg": "Foot", "Foot": "Toe"}


def donor(cid):
    """Cloth mesh of the default character, its joints, and which stock garment each vertex is from."""
    build = HERE.parent / "build" / cid
    with bpy.data.libraries.load(str(build / f"{cid}_baked.blend")) as (src, dst):
        dst.objects = [n for n in src.objects if n == f"{cid}_cloth"]
        rig = [n for n in src.objects if n.endswith("_rig")]
    cloth = dst.objects[0]
    rig = cloth.find_armature()
    joints = {b.name: np.array(rig.matrix_world @ b.head_local) for b in rig.data.bones}
    p = np.array([cloth.matrix_world @ v.co for v in cloth.data.vertices])
    with bpy.data.libraries.load(str(build / f"{cid}_rigged.blend")) as (src, dst):
        dst.objects = [n for n in src.objects if "_cloth_" in n]
    parts = list(dst.objects)
    kd = KDTree(sum(len(o.data.vertices) for o in parts))
    label, n = [], 0
    for o in parts:
        for v in o.data.vertices:
            kd.insert(o.matrix_world @ v.co, n)
            label.append(o.name.split("_cloth_")[1])
            n += 1
    kd.balance()
    label = np.array([label[kd.find(Vector(q))[1]] for q in p])
    names = {g.index: g.name for g in cloth.vertex_groups}
    w = [{names[e.group]: e.weight for e in v.groups if e.weight > 0.005} for v in cloth.data.vertices]
    me = cloth.data.copy()
    for o in parts + [cloth, rig]:
        bpy.data.objects.remove(o)
    return me, p, w, joints, label


def tailor(cid, tint, grade=None, sleeve_gap=0.022, girth=1.0, neck_gap=0.03, is_shoe=("shoes",)):
    """Refit the default character's clothes: map every vertex through the joints it follows, then
    wrap the result to the new body with a smoothed displacement, which keeps folds and collars."""
    me, p, w, D, label = donor(cid)
    bone_map = json.loads((HERE.parent / "config" / "bone_map.game_engine.json").read_text(encoding="utf-8"))
    back = {v: k for k, v in {**bone_map["required"], **bone_map.get("optional", {})}.items()}
    T = {n: BONES[back[n]] for n in D if n in back and back[n] in BONES}
    size = (T["Neck"][2] - T["Foot_L"][2]) / (D["Neck"][2] - D["Foot_L"][2])

    zD = [D["UpperLeg_L"][2], D["UpperArm_L"][2], D["Neck"][2]]
    zT = [T["UpperLeg_L"][2], T["UpperArm_L"][2], T["Neck"][2]]

    def trunk(q):
        z = q[:, 2]
        nz = np.interp(z, zD, zT)
        nz = np.where(z < zD[0], zT[0] + (z - zD[0]) * size, np.where(z > zD[2], zT[2] + (z - zD[2]) * size, nz))
        sx = np.interp(z, zD, [T["UpperLeg_L"][0] / D["UpperLeg_L"][0], T["UpperArm_L"][0] / D["UpperArm_L"][0], size])
        # body centre line, front to back, on both bodies
        cD = np.interp(z, zD, [D["UpperLeg_L"][1], D["UpperArm_L"][1], D["Neck"][1]])
        cT = np.interp(z, zD, [T["UpperLeg_L"][1], T["UpperArm_L"][1] - 0.02, T["Neck"][1]])
        return np.stack([q[:, 0] * sx, cT + (q[:, 1] - cD) * size * girth, nz], 1)

    def limb(q, b, side):
        a0, a1 = D[f"{b}_{side}"], D[f"{LIMBS[b]}_{side}"]
        b0, b1 = T[f"{b}_{side}"], T[f"{LIMBS[b]}_{side}"]
        u, v = Vector(a1 - a0), Vector(b1 - b0)
        if b == "Foot":  # shoes keep their shape; only the heading follows
            u.z = v.z = 0
            R = np.array(u.rotation_difference(v).to_matrix())
            return b0 + (q - a0) @ R.T * size
        R = np.array(u.rotation_difference(v).to_matrix())
        d = np.array(u.normalized())
        t = (q - a0) @ d
        perp = (q - a0) - np.outer(t, d)
        return b0 + (np.outer(t * v.length / u.length, d) + perp * size) @ R.T

    base = trunk(p)
    out, tot = np.zeros_like(p), np.zeros(len(p))
    maps = {None: base}
    for sd in "LR":
        for b in LIMBS:
            maps[f"{b}_{sd}"] = limb(p, b, sd)
        maps[f"Hand_{sd}"] = maps[f"LowerArm_{sd}"]
        maps[f"Toe_{sd}"] = maps[f"Foot_{sd}"]
    for i, ws in enumerate(w):
        for b, x in ws.items():
            out[i] += x * maps.get(b, base)[i]
            tot[i] += x
    q = out / tot[:, None]

    arm = np.array([sum(x for b, x in ws.items() if b.startswith(("UpperArm", "LowerArm", "Hand"))) for ws in w])
    shoe = np.array([any(k in n for k in is_shoe) for n in label])
    top = np.array([any(k in n for k in ("sweater",)) for n in label])
    # spatial neighbours (sleeves and trunk apart) carry layers of cloth along together
    near = np.zeros((len(q), 16), int)
    for cls in (0, 1, 2):
        m = np.where(shoe, 2, arm > 0.5).astype(int) == cls
        idx = np.flatnonzero(m)
        if not len(idx):
            continue
        kd = KDTree(len(idx))
        for k, i in enumerate(idx):
            kd.insert(q[i], k)
        kd.balance()
        for i in idx:
            hit = [idx[k] for _, k, _ in kd.find_n(q[i], 16)]
            near[i] = (hit * 16)[:16]
    for step in range(8):
        d = np.zeros_like(q)
        for i in np.flatnonzero(~shoe):
            loc, n, _, dist = BODY_BVH.find_nearest(Vector(q[i]))
            g = (Vector(q[i]) - loc).dot(n)
            lim = sleeve_gap if arm[i] > 0.5 else neck_gap if q[i, 2] > T["UpperArm_L"][2] + 0.02 else 0.06
            low = 0.024 if top[i] and q[i, 2] < 1.12 else 0.014 if top[i] and arm[i] < 0.5 else 0.005  # tops hang over the waistband
            if g < low:
                d[i] = np.array(n) * (low - g)
            elif g > lim:
                d[i] = -np.array(n) * (g - lim) * 0.5
        for _ in range(5 if step < 6 else 1):
            d = d[near].mean(1)
        q = q + d

    # weights: limbs as authored; the trunk's share follows this skeleton's own spine
    chain = ["Hips", "Spine", "Spine1", "Spine2"]
    cz = [T["Hips"][2] + 0.03] + [T[b][2] + 0.03 for b in chain[1:]]
    for i, ws in enumerate(w):
        # a collar belongs to the shirt: the neck only pulls it a little
        neck = ws.pop("Neck", 0) + ws.pop("Head", 0)
        share = sum(ws.pop(b, 0) for b in chain) + 0.75 * neck
        if neck:
            ws["Neck"] = 0.25 * neck
        if share:
            t = float(np.interp(q[i, 2], cz, range(4)))
            k = min(int(t), 2)
            ws[chain[k]] = share * (1 - (t - k))
            ws[chain[k + 1]] = share * (t - k)

    me.vertices.foreach_set("co", q.ravel())
    obj = bpy.data.objects.new("cloth_fitted", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.vertex_groups.clear()
    for i, ws in enumerate(w):
        for b, x in ws.items():
            if x > 0.005:
                g = back[b]
                (obj.vertex_groups.get(g) or obj.vertex_groups.new(name=g)).add([i], x, "REPLACE")
    col = np.ones((len(q), 3))
    for key, c in tint.items():
        col[[key in n for n in label]] = c
    paint(obj, col)
    me.materials.clear()
    me.materials.append(textured(cid, grade, label))
    return bind(obj)


def textured(cid, grade, label):
    tex = HERE.parent / "build" / cid / "textures"
    m = bpy.data.materials.new("outfit")
    m.use_nodes = True
    nt, sh = m.node_tree, m.node_tree.nodes["Principled BSDF"]

    def image(name, data, size):
        im = bpy.data.images.load(str(tex / f"{name}.png"), check_existing=False)
        im.name = f"{name}_q"
        if data:
            im.colorspace_settings.name = "Non-Color"
        if im.size[0] > size:
            im.scale(size, size)
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = im
        return im, n
    im, n = image("cloth_albedo", False, 2048)
    if grade:
        a = np.empty(im.size[0] * im.size[1] * 4, np.float32)
        im.pixels.foreach_get(a)
        a = a.reshape(-1, 4)
        a[:, :3] = np.clip(grade(a[:, :3]), 0, 1)
        im.pixels.foreach_set(a.ravel())
        im.update()
    im.pack()
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    at = nt.nodes.new("ShaderNodeVertexColor")
    at.layer_name = "Color"
    nt.links.new(n.outputs["Color"], mix.inputs[6])
    nt.links.new(at.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], sh.inputs["Base Color"])
    im, n = image("cloth_normal", True, 1024)
    im.pack()
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(n.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], sh.inputs["Normal"])
    im, n = image("cloth_orm", True, 1024)
    im.pack()
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(n.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], sh.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], sh.inputs["Metallic"])
    return m


def hide_under(cloths, rings=2, reach=0.075, below=1.40, above=0.1, sleeve=None, neck=0.072):
    """Mark skin that lies under cloth, except a margin at every opening."""
    bvhs = [BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get()) for o in cloths]
    hid = np.zeros(len(BODY.data.vertices), bool)
    for v in BODY.data.vertices:
        for b in bvhs:
            if b.ray_cast(v.co - v.normal * 0.012, v.normal, reach)[0] is not None:
                hid[v.index] = True
                break
    bare = weight_sum(BODY, ARMS[2:] + ("head",)) > 0.05  # a hand hangs beside the trousers, not under them
    hid &= ~bare
    covered = hid.copy()
    e = np.array([x.vertices[:] for x in BODY.data.edges])
    for _ in range(rings):
        bad = ~hid
        grow = bad.copy()
        grow[e[bad[e[:, 0]], 1]] = True
        grow[e[bad[e[:, 1]], 0]] = True
        hid = ~grow
    # deep inside the outfit skin is never seen, whatever the fit
    p, arm = coords(BODY), weight_sum(BODY, ARMS)
    if sleeve is None:
        t = np.concatenate([arm_t(coords(o))[weight_sum(o, ARMS) > 0.9] for o in cloths])
        sleeve = float(np.percentile(t, 97))
    print("[sleeve]", round(sleeve, 3))
    hid |= np.where(arm > 0.3, arm_t(p) < sleeve - 0.045, (p[:, 2] > above) & ((p[:, 2] < below) | (p[:, 2] < 1.49) & (np.abs(p[:, 0]) > neck) | (p[:, 2] < 1.57) & (np.abs(p[:, 0]) > max(neck, 0.086))))
    hid &= ~bare
    HIDDEN.append(hid)
    # the margin that stays under the cloth sits a little deeper, so it cannot surface in a pose
    n = np.array([v.normal[:] for v in BODY.data.vertices])
    set_coords(BODY, p - n * (0.009 * (covered | hid))[:, None])


# ------------------------------------------------------------------ hair
def hair_shell(c, line, thick, color, groove, female, streak=0.35):
    """line: [(angle from the front in degrees, hairline z)]; thick(x, y, z) in metres."""
    h0, k = HEAD0, c["head"]
    zf = -0.043 if female else 0.0
    canon = lambda p: h0 + (p - h0) / k - np.array([0, 0, zf])
    la, lz = np.radians([a for a, _ in line]), [z for _, z in line]

    def field(p, arm):
        q = canon(p)
        a = np.arctan2(np.abs(q[:, 0]), -(q[:, 1] - 0.012))
        return np.where(q[:, 2] < 1.58, -1.0, (q[:, 2] - np.interp(a, la, lz)))

    bm = bmesh.new()
    bm.from_mesh(BODY.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < HEAD0[2] - 0.02], context="VERTS")
    # ears stay out of the hair
    isocut(bm, field)
    for _ in range(2):
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    topo = topology(bm)
    p = relax(np.array([v.co[:] for v in bm.verts]), topo, 6)
    for v, q in zip(bm.verts, p):
        v.co = q
    bm.normal_update()
    n = np.array([v.normal[:] for v in bm.verts])
    f = field(p, None)
    q = canon(p)
    g = groove(q)
    t = thick(*q.T) * (0.12 + 0.88 * smooth(0.0, 0.03, f))
    p2 = p + n * (t * (1 + 0.16 * g) + 0.0015)[:, None]
    p2 = relax(p2, topo, 1, 0.3)
    rim = np.array([v.is_boundary for v in bm.verts])
    p2[rim] = p[rim] - n[rim] * 0.002
    me = bpy.data.meshes.new("hair")
    for v, x in zip(bm.verts, p2):
        v.co = x
    bm.to_mesh(me)
    bm.free()
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.materials.clear()
    me.materials.append(HAIR)
    for poly in me.polygons:
        poly.material_index = 0
    o = bpy.data.objects.new("hair", me)
    bpy.context.scene.collection.objects.link(o)
    o.vertex_groups.clear()
    o.vertex_groups.new(name="head").add(list(range(len(p2))), 1.0, "REPLACE")
    paint(o, srgb(color) * (1 + streak * g)[:, None])
    decimate(o, 0.6)
    return bind(o)


def locks(c, guides, color, female, lift=0.012, r=0.011, steps=12):
    """Hand-placed locks: guides are canonical (x, y, z) control points, laid over the scalp."""
    zf = -0.043 if female else 0.0
    centre = Vector(HEAD0 + (np.array([0, 0.01, 1.70 + zf]) - HEAD0) * c["head"])
    out = []
    for i, guide in enumerate(guides):
        g = np.array(guide, float)
        g[:, 2] += zf
        g = HEAD0 + (g - HEAD0) * c["head"]
        t = np.linspace(0, 1, len(g))
        pts = []
        for u in np.linspace(0, 1, steps):
            # Lagrange through the control points: smooth enough for 3-4 points
            w = [np.prod([(u - t[m]) / (t[j] - t[m]) for m in range(len(t)) if m != j]) for j in range(len(t))]
            v = Vector(np.array(w) @ g)
            loc, n, _, _ = BODY_BVH.find_nearest(v)
            d = (v - loc).dot(n)
            want = lift * (1 - 0.55 * u)
            pts.append(v + n * (min(max(d, want), want + 0.004) - d))
        rad = [r * (0.55 + 0.45 * math.sin(math.pi * min(1, u * 1.15))) * (1 - 0.92 * max(0, (u - 0.6) / 0.4) ** 1.5) for u in np.linspace(0, 1, steps)]
        o = tube(f"lock{i}", pts, rad, color, None, HAIR, seg=8, flat=0.5, outward=lambda q: (q - centre).normalized())
        paint(o, np.tile(srgb(color) * (0.85 + 0.3 * ((i * 7) % 5) / 4), (len(o.data.vertices), 1)))
        out.append(o)
    return out


def head_point(c, x, y, z, female=False):
    q = np.array([x, y, z - (0.043 if female else 0)])
    return HEAD0 + (q - HEAD0) * c["head"]


# ------------------------------------------------------------------ the four looks
HIDDEN = []  # masks of skin vertices covered by clothes


def dress_ah_kit(c):
    hide_under([tailor("ah_kit", {"shirt": (0.62, 0.86, 0.84)})], below=1.45)
    line = [(0, 1.765), (25, 1.765), (50, 1.755), (66, 1.738), (73, 1.705), (79, 1.71), (86, 1.723), (122, 1.722), (135, 1.655), (180, 1.635)]
    part = lambda q: bell(q[:, 0], 0.036, 0.004) * smooth(0.03, -0.02, q[:, 1]) * smooth(1.77, 1.79, q[:, 2])
    hair_shell(c, line, lambda x, y, z: 0.008 + 0.015 * smooth(1.70, 1.80, z), "#191411",
               lambda q: 0.6 * np.sin(q[:, 1] * 330 + 8 * q[:, 0] + 3 * np.sin(q[:, 0] * 60)) - 2.2 * part(q), False)
    g = []
    for i in range(6):  # fringe sweeping from the parting across the forehead
        y = -0.03 - 0.010 * i
        g.append([(0.036, y, 1.812), (-0.012 - 0.002 * i, y - 0.028, 1.808 - 0.003 * i), (-0.052, -0.068 - 0.004 * i, 1.776 - 0.006 * i), (-0.074, -0.056 - 0.002 * i, 1.742 - 0.004 * i)])
    for i in range(4):
        y = -0.03 - 0.013 * i
        g.append([(0.038, y, 1.812), (0.06, y - 0.014, 1.796 - 0.003 * i), (0.079, -0.045 - 0.007 * i, 1.752 - 0.003 * i)])
    locks(c, g, "#1c1613", False, 0.016, 0.0135)


def dress_uncle_wah(c):
    hide_under([tailor("uncle_wah", {"sweater": (1.0, 0.56, 0.34)}, neck_gap=0.009)], neck=0.1)
    line = [(0, 1.803), (25, 1.80), (45, 1.79), (62, 1.765), (73, 1.712), (79, 1.713), (86, 1.723), (122, 1.722), (135, 1.65), (180, 1.63)]
    hair_shell(c, line, lambda x, y, z: 0.006 + 0.001 * np.sin(x * 90), "#6f6a65",
               lambda q: 0.55 * np.sin(np.arctan2(q[:, 0], q[:, 2] - 1.70) * 34 + 2 * np.sin(q[:, 1] * 50)), False, streak=0.45)
    # reading glasses
    W = {"head": 1.0}
    for sg in (-1, 1):
        ring = [head_point(c, sg * 0.032 + 0.0215 * math.cos(a), -0.094 + 0.006 * abs(math.cos(a)) * (1 if math.cos(a) * sg > 0 else 0), 1.700 + 0.0175 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 28, endpoint=False)]
        tube("rim", ring, [0.0016] * 28, "#3a2a1a", W, TRIM, 6, closed=True)
        tube("temple", [head_point(c, sg * x, y, z) for x, y, z in ((0.0535, -0.088, 1.704), (0.076, -0.07, 1.706), (0.0865, -0.02, 1.707), (0.0875, 0.028, 1.704))], [0.0015] * 4, "#3a2a1a", W, TRIM, 6)
    tube("bridge", [head_point(c, x, y, 1.7035) for x, y in ((-0.0105, -0.094), (0, -0.1), (0.0105, -0.094))], [0.0015] * 3, "#3a2a1a", W, TRIM, 6)


def navy(rgb):
    """Charcoal wool to a navy that still reads under the parlour lamp; shirt and tie untouched."""
    lum = rgb.mean(1, keepdims=True)
    k = 1 - smooth(0.32, 0.45, lum)
    return rgb * (1 - k) + k * rgb * np.array([1.05, 1.25, 1.75])


def dress_mr_cheung(c):
    hide_under([tailor("mr_cheung", {}, grade=navy)], below=1.475, neck=0.055)
    # gold watch on the left wrist
    a, b = BONES["upperarm_l"], BONES["hand_l"]
    d = Vector((b - a) / np.linalg.norm(b - a))
    ctr = Vector(b) - d * 0.004
    side = d.cross(Vector((0, 1, 0))).normalized()
    fwd = side.cross(d).normalized()
    ring = [ctr + side * 0.030 * math.cos(t) + fwd * 0.036 * math.sin(t) for t in np.linspace(0, 2 * math.pi, 24, endpoint=False)]
    tube("watch", ring, [0.005] * 24, "#c9a04a", {"lowerarm_l": 0.6, "hand_l": 0.4}, METAL, 6, closed=True)
    out = ctr + side * (0.034 if side.x > 0 else -0.034)
    ellipsoid("dial", out, (0.006, 0.017, 0.017), "#efe6cc", {"lowerarm_l": 0.6, "hand_l": 0.4}, METAL)
    line = [(0, 1.772), (18, 1.777), (38, 1.782), (55, 1.762), (66, 1.738), (73, 1.705), (79, 1.71), (86, 1.723), (122, 1.722), (135, 1.655), (180, 1.63)]
    hair_shell(c, line, lambda x, y, z: 0.007 + 0.011 * smooth(1.73, 1.80, z) * smooth(0.10, -0.06, y) + 0.003 * smooth(0.0, 0.1, y), "#121012",
               lambda q: np.sin(np.arctan2(q[:, 0], q[:, 2] - 1.70) * 26 + 1.2 * np.sin(q[:, 1] * 28)), False, streak=0.6)


def trim_dress(dress, waist, collar):
    """Keep the skirt (below the waist) and the standing collar of the generated sheath."""
    bm = bmesh.new()
    bm.from_mesh(dress.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if any(waist < v.co.z < collar for v in f.verts) or any((v.co.x ** 2) > 0.0144 and v.co.z > waist for v in f.verts)], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(dress.data)
    bm.free()


def bodice_from_body(dress, spec, rep, seam, sleeve):
    """Bodice and sleeves in one piece, cut from the body and meeting the skirt at the waist. It shares
    the dress texture through the same round-the-body mapping."""
    skirt = BVHTree.FromObject(dress, bpy.context.evaluated_depsgraph_get())
    lo, hi = min(v.co.z for v in dress.data.vertices), max(v.co.z for v in dress.data.vertices)

    def meet(p, arm):
        q = p.copy()
        # the sheath bridges the bust like a lined dress, then hands over to the shoulders
        for i in np.flatnonzero((p[:, 2] < 1.41) & (arm < 0.3)):
            loc = skirt.find_nearest(Vector(p[i]))[0]
            k = (1 - float(smooth(1.34, 1.41, p[i, 2]))) * (1 - float(smooth(0.02, 0.3, arm[i])))
            q[i] += (np.array(loc) - p[i]) * k
        return q
    o = garment("bodice", top_field(seam, sleeve, neck=(1.497, 0.30)), "#ffffff", gap=0.005, relaxing=10, shape=meet, mat=dress.data.materials[0], hem=seam, ratio=1, fold=0.002)
    paint(o, np.ones((len(o.data.vertices), 3)))
    p, arm, t = coords(o), weight_sum(o, ARMS), arm_t(coords(o))
    c = np.array([0.0, float(np.median(p[arm < 0.1, 1]))])
    uv = o.data.uv_layers.new(name="UVMap")
    around = ((np.arctan2(p[:, 1] - c[1], p[:, 0]) - math.pi / 2) % (2 * math.pi)) / (2 * math.pi)
    up = (p[:, 2] - lo) / (hi - lo)
    for f in o.data.polygons:
        u = around[list(f.vertices)]
        wrap = u.max() - u.min() > 0.5
        for l, v, x in zip(f.loop_indices, f.vertices, u):
            uv.data[l].uv = (x + 1 if wrap and x < 0.5 else x, up[v])
    # piping round the sleeve hems
    for sd, sg in (("l", 1), ("r", -1)):
        rim = p[(np.abs(t - sleeve) < 0.012) & (arm > 0.5) & (p[:, 0] * sg > 0)]
        a, b = BONES[f"upperarm_{sd}"], BONES[f"hand_{sd}"]
        d = (b - a) / np.linalg.norm(b - a)
        ctr = rim.mean(0)
        e1 = np.cross(d, [0, 1, 0]); e1 /= np.linalg.norm(e1)
        e2 = np.cross(e1, d)
        ang, rad = np.arctan2((rim - ctr) @ e2, (rim - ctr) @ e1), np.linalg.norm((rim - ctr) - np.outer((rim - ctr) @ d, d), axis=1)
        pts = []
        for x in np.linspace(-math.pi, math.pi, 32, endpoint=False):
            k = np.exp(-(((ang - x + math.pi) % (2 * math.pi) - math.pi) / 0.25) ** 2)
            pts.append(ctr + (e1 * math.cos(x) + e2 * math.sin(x)) * ((k * rad).sum() / k.sum()) + d * (sleeve - float((ctr - a) @ d)))
        # weights from the hem itself, never from the bodice beside it
        names = {g.index: g.name for g in o.vertex_groups}
        ids = np.flatnonzero((np.abs(t - sleeve) < 0.012) & (arm > 0.5) & (p[:, 0] * sg > 0))
        hem = KDTree(len(ids))
        for k, i in enumerate(ids):
            hem.insert(p[i], k)
        hem.balance()
        surf = (None, hem, [{names[e.group]: e.weight for e in o.data.vertices[int(i)].groups if e.weight > 0.01} for i in ids])
        tube("piping", pts, [0.0032] * 32, "#a9803d", [blend_weights(surf, v) for v in pts for _ in range(6)], CLOTH, 6, closed=True)
    return o


def dress_madam_lin(c):
    spec = next(g for g in json.loads((HERE.parent / "config" / "madam_lin.json").read_text(encoding="utf-8"))["generated"] if g["type"] == "cheongsam")
    # its cross-sections need denser vertices than the base mesh has
    dense = BODY.copy()
    dense.data = BODY.data.copy()
    bpy.context.scene.collection.objects.link(dense)
    bm = bmesh.new()
    bm.from_mesh(dense.data)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > 0.012], cuts=2, use_grid_fill=True)
    bm.to_mesh(dense.data)
    bm.free()
    dress, rep = garments.make_cheongsam(dense, RIG, "cheongsam", spec)
    bpy.data.objects.remove(dense)
    paint(dress, np.ones((len(dress.data.vertices), 3)))
    seam, collar = 1.12, rep["collarTopZ"] - 0.041
    bodice = bodice_from_body(dress, spec, rep, seam, 0.135)
    trim_dress(dress, seam + 0.02, collar)
    hide_under([dress, bodice], rings=1, above=rep["hemZ"] + 0.03, sleeve=0.135)
    a, b = BONES["upperarm_l"], BONES["hand_l"]
    d = Vector((b - a) / np.linalg.norm(b - a))
    ctr = Vector(b) - d * 0.012
    side = d.cross(Vector((0, 1, 0))).normalized()
    fwd = side.cross(d).normalized()
    tube("bangle", [ctr + side * 0.030 * math.cos(t) + fwd * 0.034 * math.sin(t) for t in np.linspace(0, 2 * math.pi, 28, endpoint=False)],
         [0.0042] * 28, "#4f9a72", {"lowerarm_l": 0.7, "hand_l": 0.3}, TRIM, 8, closed=True)
    shoes("#8f2434", "#1d1210", 0.05, 0.034, open_top=True)
    line = [(0, 1.768), (20, 1.77), (45, 1.76), (62, 1.742), (73, 1.718), (80, 1.718), (87, 1.722), (122, 1.718), (135, 1.65), (180, 1.625)]
    comb = lambda q: np.sin(np.arctan2(q[:, 0], q[:, 2] - 1.69) * 30 + 2.0 * np.sin(q[:, 1] * 25))
    hair_shell(c, line, lambda x, y, z: 0.007 + 0.017 * smooth(1.74, 1.80, z) * smooth(0.09, -0.05, y), "#1a1311", comb, True, streak=0.5)
    g = []
    for i in range(5):  # a soft wave swept to her left, tucked over the temple
        g.append([(-0.03 + 0.006 * i, -0.055 - 0.006 * i, 1.802 - 0.004 * i), (0.022, -0.078 - 0.003 * i, 1.803 - 0.007 * i), (0.066, -0.052 - 0.002 * i, 1.775 - 0.007 * i), (0.084, -0.002, 1.745 - 0.006 * i)])
    for i in range(3):
        g.append([(-0.034, -0.055 - 0.008 * i, 1.802 - 0.004 * i), (-0.066, -0.052 - 0.003 * i, 1.778 - 0.007 * i), (-0.084, -0.002, 1.745 - 0.007 * i)])
    locks(c, g, "#1d1512", True, 0.016, 0.012)
    W = {"head": 1.0}
    bun = head_point(c, 0, 0.128, 1.705, True)
    ellipsoid("bun", bun, (0.05, 0.036, 0.045), "#1a1311", W, HAIR, 28, 16, lambda th, ph: 0.045 * math.sin(3 * ph + 9 * math.cos(th)))
    tube("coil", [bun + np.array([0.047 * math.cos(t), -0.012 + 0.004 * math.sin(3 * t), 0.042 * math.sin(t)]) for t in np.linspace(0, 2 * math.pi, 32, endpoint=False)], [0.013 + 0.002 * math.sin(6 * t) for t in np.linspace(0, 2 * math.pi, 32, endpoint=False)], "#201715", W, HAIR, 8, closed=True)
    tube("hairpin", [bun + np.array(v) for v in ((-0.078, 0.0, 0.03), (0.0, 0.026, 0.004), (0.078, 0.004, -0.022))], [0.0024, 0.0022, 0.0014], "#cfa550", W, METAL, 6)
    ellipsoid("pinhead", bun + np.array((-0.081, -0.001, 0.031)), (0.008,) * 3, "#5aa67c", W, TRIM)
    for sg in (-1, 1):
        # earrings hang from the lobes, found on the mesh
        p = coords(BODY)
        ear = p[(p[:, 0] * sg > 0.07) & (weight_sum(BODY, ("head",)) > 0.9)]
        ear = ear[np.abs(ear[:, 1] - 0.02) < 0.03]
        lobe = ear[ear[:, 2].argmin()]
        x = lobe + np.array([sg * 0.003, -0.002, 0.003])
        ellipsoid("stud", x, (0.0035,) * 3, "#cfa550", W, METAL, 8, 6)
        ellipsoid("drop", x + np.array([0, 0, -0.013]), (0.005, 0.005, 0.008), "#5aa67c", W, TRIM, 10, 8)


# ------------------------------------------------------------------ skin, export
def grade_skin(c, cid):
    """Move the base texture to this character's complexion and shrink it to runtime size."""
    for img in bpy.data.images:
        if not img.size[0]:
            continue
        if img.name.endswith("_q"):
            continue  # clothes textures are prepared by textured()
        if max(img.size) > 1024:
            img.scale(1024, 1024)
        n = img.name.lower()
        if "superhero" in n and "normal" not in n and "rough" not in n:
            a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
            img.pixels.foreach_get(a)
            a = a.reshape(-1, 4)
            rgb = a[:, :3]
            lum = rgb.mean(1, keepdims=True)
            rgb = lum + (rgb - lum) * 0.8  # less orange than the source
            # bring the typical skin texel to the character's complexion, keeping the painted shading
            typical = np.median(rgb[(lum[:, 0] > 0.3) & (a[:, 3] > 0.5)], axis=0)
            want = np.array([int(c["skin"][i:i + 2], 16) / 255 for i in (1, 3, 5)])
            a[:, :3] = np.clip(rgb ** (np.log(want) / np.log(typical)), 0, 1)
            img.pixels.foreach_set(a.ravel())
            img.update()
            img.pack()
        elif "eye_brown" in n:
            a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
            img.pixels.foreach_get(a)
            a = a.reshape(-1, 4)
            sat = a[:, :3].max(1) - a[:, :3].min(1)
            a[:, :3] *= (1 - 0.55 * smooth(0.08, 0.25, sat))[:, None]  # dark brown iris, white kept
            img.pixels.foreach_set(a.ravel())
            img.update()
            img.pack()
        elif max(img.size) == 1024:
            img.pack()


def tint_face(c, cid, female):
    p = coords(BODY)
    q = HEAD0 + (p - HEAD0) / c["head"] + np.array([0, 0, 0.043 if female else 0])
    col = np.ones((len(p), 3))
    hd = weight_sum(BODY, ("head",)) > 0.5
    if female:
        blush = bell(np.abs(q[:, 0]), 0.045, 0.017) * bell(q[:, 2], 1.668, 0.014) * (q[:, 1] < -0.04) * hd
        col *= 1 - blush[:, None] * np.array([0.0, 0.14, 0.10])
        lips = bell(q[:, 0], 0, 0.019) * smooth(0.0125, 0.0085, np.abs(q[:, 2] - 1.6275)) * (q[:, 1] < -0.07) * hd
        col *= 1 - np.clip(lips * 1.3, 0, 1)[:, None] * np.array([0.12, 0.62, 0.5])
    paint(BODY, col)


def finish(cid, c, out, blend):
    global BODY
    # remove skin that a garment covers with margin to spare
    p = coords(BODY)
    hide = np.any(HIDDEN, axis=0)
    foot = weight_sum(BODY, ("foot", "ball")) > 0.5
    # toes (and, for closed shoes, the whole foot) are inside the shoe
    hide |= foot & ((p[:, 1] < -0.045) | (p[:, 2] < 0.014) | ((p[:, 2] < 0.07) if c["sex"] == "Male" else False))
    bm = bmesh.new()
    bm.from_mesh(BODY.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(hide[v.index] for v in f.verts)], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(BODY.data)
    bm.free()
    # one mesh per material class
    groups = {}
    for o in jade_rig._mesh_objects(RIG):
        groups.setdefault(o.data.materials[0].name, []).append(o)
    for name, objs in groups.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        objs[0].name = objs[0].data.name = f"{cid}_{name.replace('MI_', '').lower()}"
        uv = objs[0].data.uv_layers
        while len(uv) > 1:
            uv.remove(uv[-1])
    # overall height, last, so everything above is authored on the base body's scale
    for o in jade_rig._mesh_objects(RIG):
        set_coords(o, coords(o) * c["scale"])
    bpy.context.view_layer.objects.active = RIG
    bpy.ops.object.mode_set(mode="EDIT")
    for b in RIG.data.edit_bones:
        b.head, b.tail = b.head * c["scale"], b.tail * c["scale"]
    bpy.ops.object.mode_set(mode="OBJECT")
    mapping = json.loads((HERE.parent / "config" / "bone_map.game_engine.json").read_text(encoding="utf-8"))
    mapping["dropBones"] = [b.name for b in RIG.data.bones if b.name == "root" or "leaf" in b.name]
    jade_rig.rename_and_drop(RIG, mapping)
    jade_rig.limit_weights(RIG)
    jade_rig.align_bone_axes(RIG)
    RIG.name = f"{cid}_rig"
    total = 0
    for o in jade_rig._mesh_objects(RIG):
        o.data.calc_loop_triangles()
        total += len(o.data.loop_triangles)
        print("[mesh]", o.name, len(o.data.vertices), "verts", len(o.data.loop_triangles), "tris")
    print("[total]", cid, total, "tris")
    if blend:
        bpy.ops.wm.save_as_mainfile(filepath=str(blend))
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_animations=False, export_vertex_color="ACTIVE",
                              export_active_vertex_color_when_no_material=True, export_all_vertex_colors=False)


def main():
    global BODY_BVH, ARM_IDS, HEAD0, CLOTH, TRIM, HAIR, METAL, SKIN
    args = sys.argv[sys.argv.index("--") + 1:]
    cid, src, out = args[0], Path(args[1]), Path(args[2])
    c = CAST[cid]
    female = c["sex"] == "Female"
    load_base(src / f"Superhero_{c['sex']}_FullBody.gltf")
    HEAD0 = BONES["head"].copy()
    warp(c, female)
    CLOTH, TRIM = material("cloth", 0.86), material("trim", 0.42)
    HAIR, METAL = material("hair", 0.5), material("metal", 0.3, metallic=0.7)
    ARM_IDS = {g.index for g in BODY.vertex_groups if g.name.startswith(ARMS)}
    BODY_BVH = BVHTree.FromObject(BODY, bpy.context.evaluated_depsgraph_get())
    SKIN = surface([BODY])
    grade_skin(c, cid)
    tint_face(c, cid, female)
    for o in jade_rig._mesh_objects(RIG):
        if "Eyebrow" in o.name:
            q = coords(o)
            for isle in brows(o):
                inside = min((Vector(v) - BODY_BVH.find_nearest(Vector(v))[0]).dot(BODY_BVH.find_nearest(Vector(v))[1]) for v in q[isle])
                q[isle, 1] -= max(0.0, -inside - 0.002)
            set_coords(o, q)
            paint(o, np.tile(srgb(c["brow"]), (len(o.data.vertices), 1)))
            o.data.materials.clear()
            o.data.materials.append(HAIR)
        elif "Eyes" in o.name:
            paint(o, np.ones((len(o.data.vertices), 3)))
    globals()[f"dress_{cid}"](c)
    finish(cid, c, out, args[3] if len(args) > 3 else None)


main()
