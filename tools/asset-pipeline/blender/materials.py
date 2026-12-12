"""
Step 4 — stylized materials, baked into per-group atlases, then meshes joined per material.

Each recipe "materialGroups" entry lists source objects (by role) and an atlas size. For every
source object we build a look-development node graph (stylization recipe in recipe["looks"]),
then bake with Cycles into the group's atlas on a new 'atlas' UV map:
  * base colour (EMIT bake of the look graph, alpha baked separately for cut-out cards)
  * roughness (ROUGHNESS bake of the Principled input)
  * tangent-space normal (only for groups with "normal": true)
Finally the objects of a group are joined and given one glTF-friendly Principled material.

Texture-level stylization ("restrained detail"): source images are first passed through
`soften_image`, which keeps large-scale colour (shading, make-up, features) and reduces pore-level
noise, before colour grading in the node graph.
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy
import numpy as np

import jr_common as jr

ROLE_OBJECTS = {
    "body": "_body",
    "eyes": "_eyes",
    "eyebrows": "_eyebrows",
    "eyelashes": "_eyelashes",
    "hair": "_hair",
}


def obj_for(recipe: dict, role: str):
    if role.startswith("cloth:"):
        return bpy.data.objects[recipe["id"] + "_cloth_" + role.split(":", 1)[1]]
    return bpy.data.objects[recipe["id"] + ROLE_OBJECTS[role]]


# ---------------------------------------------------------------- image processing (numpy)

def _box_blur(a: np.ndarray, r: int) -> np.ndarray:
    if r <= 0:
        return a
    out = a
    for axis in (0, 1):
        c = np.cumsum(np.pad(out, [(r + 1, r) if i == axis else (0, 0) for i in range(out.ndim)], mode="edge"), axis=axis)
        n = out.shape[axis]
        hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
        lo = np.take(c, np.arange(0, n), axis=axis)
        out = (hi - lo) / (2 * r + 1)
    return out


def soften_image(src: bpy.types.Image, radius: int, keep_detail: float, name: str) -> bpy.types.Image:
    """Edge-aware detail reduction: blur, then re-add a fraction of the high-frequency detail,
    more of it where the local contrast is strong (features) than where it is noise."""
    w, h = src.size
    px = np.empty(w * h * 4, dtype=np.float32)
    src.pixels.foreach_get(px)
    a = px.reshape(h, w, 4)
    rgb = a[..., :3]
    base = np.stack([_box_blur(_box_blur(rgb[..., k], radius), radius) for k in range(3)], axis=-1)
    detail = rgb - base
    mag = np.abs(detail).mean(axis=-1, keepdims=True)
    edge = np.clip((mag - 0.02) / 0.06, 0.0, 1.0)  # strong local contrast = real feature
    out = base + detail * (keep_detail + (1 - keep_detail) * edge)
    a = a.copy()
    a[..., :3] = np.clip(out, 0, 1)
    img = bpy.data.images.new(name, w, h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = src.colorspace_settings.name
    img.pixels.foreach_set(a.ravel())
    img.pack()
    return img


# ---------------------------------------------------------------- look graphs

def _source_image(obj, prefer_normal=False):
    for m in obj.data.materials:
        if not m or not m.use_nodes:
            continue
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                is_nrm = "nrm" in n.image.name.lower() or "normal" in n.image.name.lower()
                if is_nrm == prefer_normal:
                    return n.image
    return None


def build_look(obj, look: dict) -> bpy.types.Material:
    """One material per source object implementing the look recipe; outputs Principled BSDF."""
    mat = bpy.data.materials.new(f"look_{obj.name}")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    uv = nt.nodes.new("ShaderNodeUVMap")
    uv.uv_map = "UVMap"

    src = _source_image(obj)
    color = None
    alpha = None
    if src is not None and look.get("useTexture", True):
        img = soften_image(src, look.get("softenRadius", 0), look.get("keepDetail", 1.0), f"soft_{obj.name}") if look.get("softenRadius") else src
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        nt.links.new(uv.outputs[0], tex.inputs[0])
        color, alpha = tex.outputs["Color"], tex.outputs["Alpha"]
        if look.get("detailOnly"):
            # use only the texture's normalised luminance as detail over a flat colour
            bw = nt.nodes.new("ShaderNodeRGBToBW")
            nt.links.new(color, bw.inputs[0])
            ramp = nt.nodes.new("ShaderNodeMapRange")
            ramp.inputs["From Min"].default_value = look.get("detailLow", 0.0)
            ramp.inputs["From Max"].default_value = look.get("detailHigh", 1.0)
            ramp.inputs["To Min"].default_value = 1.0 - look.get("detailStrength", 0.15)
            ramp.inputs["To Max"].default_value = 1.0
            nt.links.new(bw.outputs[0], ramp.inputs["Value"])
            mul = nt.nodes.new("ShaderNodeMix")
            mul.data_type = "RGBA"
            mul.blend_type = "MULTIPLY"
            mul.inputs["Factor"].default_value = 1.0
            mul.inputs["A"].default_value = (*look["color"], 1)
            nt.links.new(ramp.outputs[0], mul.inputs["B"])
            color = mul.outputs["Result"]
    if color is None:
        rgb = nt.nodes.new("ShaderNodeRGB")
        rgb.outputs[0].default_value = (*look.get("color", (0.5, 0.5, 0.5)), 1)
        color = rgb.outputs[0]

    if look.get("hsv"):
        hsv = nt.nodes.new("ShaderNodeHueSaturation")
        hsv.inputs["Hue"].default_value, hsv.inputs["Saturation"].default_value, hsv.inputs["Value"].default_value = look["hsv"]
        nt.links.new(color, hsv.inputs["Color"])
        color = hsv.outputs[0]
    if look.get("tint"):
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["B"].default_value = (*look["tint"], 1)
        nt.links.new(color, mix.inputs["A"])
        color = mix.outputs["Result"]
    if look.get("weave"):
        # fine woven fabric: two crossing wave textures, very low contrast
        coord = nt.nodes.new("ShaderNodeTexCoord")
        prod = None
        for rot in (0.0, math.pi / 2):
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.inputs["Rotation"].default_value = (0, 0, rot)
            nt.links.new(coord.outputs["UV"], mp.inputs["Vector"])
            wv = nt.nodes.new("ShaderNodeTexWave")
            wv.inputs["Scale"].default_value = look["weave"]
            wv.inputs["Distortion"].default_value = 1.5
            nt.links.new(mp.outputs[0], wv.inputs["Vector"])
            prod = wv.outputs["Fac"] if prod is None else prod
        rng = nt.nodes.new("ShaderNodeMapRange")
        rng.inputs["To Min"].default_value = 1.0 - look.get("weaveStrength", 0.05)
        rng.inputs["To Max"].default_value = 1.0
        nt.links.new(prod, rng.inputs["Value"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        nt.links.new(color, mix.inputs["A"])
        nt.links.new(rng.outputs[0], mix.inputs["B"])
        color = mix.outputs["Result"]
    if look.get("ao"):
        ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
        ao.inputs["Distance"].default_value = look["ao"].get("distance", 0.06)
        ao.samples = 16
        # onlyLocal: occlusion from the object itself. Skin must not take AO from hair cards,
        # whose transparent parts still block rays in the bake and would paint a dark band.
        ao.only_local = bool(look["ao"].get("onlyLocal", False))
        rng = nt.nodes.new("ShaderNodeMapRange")
        rng.inputs["To Min"].default_value = 1.0 - look["ao"].get("strength", 0.4)
        rng.inputs["To Max"].default_value = 1.0
        nt.links.new(ao.outputs["AO"], rng.inputs["Value"])
        warm = nt.nodes.new("ShaderNodeMix")  # occlusion turns warmer, not grey (painted skin)
        warm.data_type = "RGBA"
        warm.blend_type = "MULTIPLY"
        warm.inputs["Factor"].default_value = 1.0
        tint = look["ao"].get("tint", (1, 1, 1))
        comb = nt.nodes.new("ShaderNodeMix")
        comb.data_type = "RGBA"
        comb.inputs["A"].default_value = (*tint, 1)
        comb.inputs["B"].default_value = (1, 1, 1, 1)
        nt.links.new(rng.outputs[0], comb.inputs["Factor"])
        nt.links.new(color, warm.inputs["A"])
        mulv = nt.nodes.new("ShaderNodeMix")
        mulv.data_type = "RGBA"
        mulv.blend_type = "MULTIPLY"
        mulv.inputs["Factor"].default_value = 1.0
        nt.links.new(comb.outputs["Result"], mulv.inputs["A"])
        val = nt.nodes.new("ShaderNodeCombineColor")
        for k in range(3):
            nt.links.new(rng.outputs[0], val.inputs[k])
        nt.links.new(val.outputs[0], mulv.inputs["B"])
        nt.links.new(mulv.outputs["Result"], warm.inputs["B"])
        color = warm.outputs["Result"]

    if look.get("socks"):
        # paint socks on the feet: a colour attribute masks the skin below `belowZ` (rest pose, metres)
        sk = look["socks"]
        z0, fade = sk.get("belowZ", 0.15), sk.get("fade", 0.02)
        attr = obj.data.color_attributes.get("sock") or obj.data.color_attributes.new("sock", "FLOAT_COLOR", "POINT")
        amount = sk.get("amount", 1.0)  # < 1: sheer stockings rather than opaque socks
        for i, v in enumerate(obj.data.vertices):
            z = (obj.matrix_world @ v.co).z
            m = min(1.0, max(0.0, (z0 - z) / fade + 0.5)) * amount
            attr.data[i].color = (m, m, m, 1.0)
        ca = nt.nodes.new("ShaderNodeVertexColor")
        ca.layer_name = "sock"
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        nt.links.new(ca.outputs["Color"], mix.inputs["Factor"])
        nt.links.new(color, mix.inputs["A"])
        mix.inputs["B"].default_value = (*sk.get("color", (0.03, 0.03, 0.035)), 1)
        color = mix.outputs["Result"]

    nt.links.new(color, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = look.get("roughness", 0.6)
    if look.get("roughnessNoise"):
        nz = nt.nodes.new("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = look["roughnessNoise"].get("scale", 40)
        rng = nt.nodes.new("ShaderNodeMapRange")
        r0 = look.get("roughness", 0.6)
        d = look["roughnessNoise"].get("amount", 0.1)
        rng.inputs["To Min"].default_value = r0 - d
        rng.inputs["To Max"].default_value = r0 + d
        nt.links.new(nz.outputs["Fac"], rng.inputs["Value"])
        nt.links.new(rng.outputs[0], bsdf.inputs["Roughness"])
    if alpha is not None and look.get("alphaCutout"):
        if look.get("alphaGain"):
            # thin cards (brows, lashes) read as faint smudges at game distance: densify them
            gain = nt.nodes.new("ShaderNodeMath")
            gain.operation = "MULTIPLY"
            gain.use_clamp = True
            gain.inputs[1].default_value = look["alphaGain"]
            nt.links.new(alpha, gain.inputs[0])
            alpha = gain.outputs[0]
        if look.get("thin"):
            # thinning hair: fewer cards survive the alpha test towards the crown (and the front,
            # for a receding line), so the scalp shows through. Per-vertex mask, rest pose.
            th = look["thin"]
            zs = [(obj.matrix_world @ v.co) for v in obj.data.vertices]
            top = max(p.z for p in zs)
            ymin, ymax = min(p.y for p in zs), max(p.y for p in zs)
            depth, amount, bias = th.get("depth", 0.07), th.get("amount", 0.5), th.get("frontBias", 0.0)
            attr = obj.data.color_attributes.get("thin") or obj.data.color_attributes.new("thin", "FLOAT_COLOR", "POINT")
            for i, p in enumerate(zs):
                t = min(1.0, max(0.0, (p.z - (top - depth)) / (depth * 0.7)))
                w = t * t * (3 - 2 * t)
                front = (ymax - p.y) / max(1e-6, ymax - ymin)  # Blender: the character faces -Y
                w *= (1 - bias) + bias * front
                k = 1.0 - amount * w
                attr.data[i].color = (k, k, k, 1.0)
            ca = nt.nodes.new("ShaderNodeVertexColor")
            ca.layer_name = "thin"
            mul = nt.nodes.new("ShaderNodeMath")
            mul.operation = "MULTIPLY"
            nt.links.new(alpha, mul.inputs[0])
            nt.links.new(ca.outputs["Color"], mul.inputs[1])
            alpha = mul.outputs[0]
        nt.links.new(alpha, bsdf.inputs["Alpha"])
    nrm_src = _source_image(obj, prefer_normal=True)
    normal_out = None
    if look.get("useNormalMap", True) and nrm_src is not None:
        nt_tex = nt.nodes.new("ShaderNodeTexImage")
        nt_tex.image = nrm_src
        nrm_src.colorspace_settings.name = "Non-Color"
        nt.links.new(uv.outputs[0], nt_tex.inputs[0])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.uv_map = "UVMap"
        nt.links.new(nt_tex.outputs["Color"], nm.inputs["Color"])
        normal_out = nm.outputs[0]
    elif look.get("bump"):
        nz = nt.nodes.new("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = look["bump"].get("scale", 200)
        if look["bump"].get("detail") is not None:
            nz.inputs["Detail"].default_value = look["bump"]["detail"]
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = look["bump"].get("strength", 0.1)
        if look["bump"].get("distance") is not None:
            bump.inputs["Distance"].default_value = look["bump"]["distance"]
        nt.links.new(nz.outputs["Fac"], bump.inputs["Height"])
        normal_out = bump.outputs[0]
    for fold in look.get("folds", []):
        normal_out = _fold_bump(nt, fold, normal_out)
    if normal_out is not None:
        nt.links.new(normal_out, bsdf.inputs["Normal"])
    mat["alpha_source"] = bool(alpha is not None and look.get("alphaCutout"))
    return mat


def _fold_bump(nt, fold: dict, normal_in):
    """Fabric creases as baked normal detail, in a band of the rest-pose body (object space,
    metres; Blender Z up, the character faces -Y). A distorted wave texture gives irregular
    soft ridges running across the band ("axis": the direction the creases run along is
    perpendicular to it). Masks: the band in Z (smooth edges), optionally only the front or the
    back half, and optionally only where |x| is above or below a limit (side seams, the lap).
    Geometry is unchanged: this shades the folds a garment of this cut would show; it cannot add
    silhouette folds."""
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs[0])
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = fold.get("axis", "Z").upper()
    wave.wave_profile = "SIN"
    wave.inputs["Scale"].default_value = fold.get("frequency", 30.0)
    wave.inputs["Distortion"].default_value = fold.get("distortion", 6.0)
    wave.inputs["Detail"].default_value = 2.0
    wave.inputs["Detail Scale"].default_value = 1.5
    nt.links.new(coord.outputs["Object"], wave.inputs["Vector"])

    def smooth_band(value, lo, hi, soft):
        up = nt.nodes.new("ShaderNodeMapRange")
        up.interpolation_type = "SMOOTHSTEP"
        up.inputs["From Min"].default_value = lo - soft
        up.inputs["From Max"].default_value = lo + soft
        nt.links.new(value, up.inputs["Value"])
        down = nt.nodes.new("ShaderNodeMapRange")
        down.interpolation_type = "SMOOTHSTEP"
        down.inputs["From Min"].default_value = hi + soft
        down.inputs["From Max"].default_value = hi - soft
        nt.links.new(value, down.inputs["Value"])
        m = nt.nodes.new("ShaderNodeMath")
        m.operation = "MULTIPLY"
        nt.links.new(up.outputs[0], m.inputs[0])
        nt.links.new(down.outputs[0], m.inputs[1])
        return m.outputs[0]

    z0, z1 = fold["z"]
    mask = smooth_band(sep.outputs["Z"], z0, z1, fold.get("soft", 0.03))
    side = fold.get("side")
    if side in ("front", "back"):
        f = nt.nodes.new("ShaderNodeMapRange")
        f.interpolation_type = "SMOOTHSTEP"
        # front is -Y
        f.inputs["From Min"].default_value = 0.02 if side == "front" else -0.02
        f.inputs["From Max"].default_value = -0.04 if side == "front" else 0.04
        nt.links.new(sep.outputs["Y"], f.inputs["Value"])
        m = nt.nodes.new("ShaderNodeMath")
        m.operation = "MULTIPLY"
        nt.links.new(mask, m.inputs[0])
        nt.links.new(f.outputs[0], m.inputs[1])
        mask = m.outputs[0]
    if fold.get("absX"):
        lo, hi = fold["absX"]
        ax = nt.nodes.new("ShaderNodeMath")
        ax.operation = "ABSOLUTE"
        nt.links.new(sep.outputs["X"], ax.inputs[0])
        m = nt.nodes.new("ShaderNodeMath")
        m.operation = "MULTIPLY"
        nt.links.new(mask, m.inputs[0])
        nt.links.new(smooth_band(ax.outputs[0], lo, hi, 0.02), m.inputs[1])
        mask = m.outputs[0]
    h = nt.nodes.new("ShaderNodeMath")
    h.operation = "MULTIPLY"
    nt.links.new(wave.outputs["Fac"], h.inputs[0])
    nt.links.new(mask, h.inputs[1])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = fold.get("strength", 0.3)
    bump.inputs["Distance"].default_value = fold.get("depth", 0.004)
    nt.links.new(h.outputs[0], bump.inputs["Height"])
    if normal_in is not None:
        nt.links.new(normal_in, bump.inputs["Normal"])
    return bump.outputs[0]


# ---------------------------------------------------------------- atlas + bake

def add_atlas_uv(obj, rect) -> None:
    x0, y0, x1, y1 = rect
    me = obj.data
    src = me.uv_layers["UVMap"]
    dst = me.uv_layers.get("atlas") or me.uv_layers.new(name="atlas")
    data = np.empty(len(me.loops) * 2, dtype=np.float32)
    src.data.foreach_get("uv", data)
    uv = data.reshape(-1, 2)
    lo, hi = uv.min(axis=0), uv.max(axis=0)
    if lo.min() < -0.01 or hi.max() > 1.01:
        jr.log("warning: UVs outside 0..1, wrapping", obj=obj.name, lo=lo.tolist(), hi=hi.tolist())
        uv = uv - np.floor(uv)
    uv[:, 0] = x0 + uv[:, 0] * (x1 - x0)
    uv[:, 1] = y0 + uv[:, 1] * (y1 - y0)
    dst.data.foreach_set("uv", uv.ravel())


def _bake(objects, image, bake_type, margin=8, samples=1, pass_filter=None):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    for o in bpy.data.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
        o.data.uv_layers.active = o.data.uv_layers["atlas"]
        for m in o.data.materials:
            nt = m.node_tree
            node = nt.nodes.get("__bake_target") or nt.nodes.new("ShaderNodeTexImage")
            node.name = "__bake_target"
            node.image = image
            for n in nt.nodes:
                n.select = False
            node.select = True
            nt.nodes.active = node
    bpy.context.view_layer.objects.active = objects[0]
    kw = {"type": bake_type, "margin": margin, "use_clear": False, "target": "IMAGE_TEXTURES"}
    if bake_type == "NORMAL":
        kw.update(normal_space="TANGENT")
    if pass_filter:
        kw["pass_filter"] = pass_filter
    bpy.ops.object.bake(**kw)


def _emit_graph(mat, which: str):
    """Temporarily route Base Color (or Alpha) to an Emission output for EMIT baking."""
    nt = mat.node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    emit = nt.nodes.get("__emit") or nt.nodes.new("ShaderNodeEmission")
    emit.name = "__emit"
    sock = bsdf.inputs["Base Color" if which == "color" else "Alpha"]
    for l in list(emit.inputs[0].links):
        nt.links.remove(l)
    if sock.links:
        nt.links.new(sock.links[0].from_socket, emit.inputs[0])
    else:
        v = sock.default_value
        emit.inputs[0].default_value = tuple(v) if hasattr(v, "__len__") else (v, v, v, 1)
    nt.links.new(emit.outputs[0], out.inputs[0])
    return lambda: nt.links.new(bsdf.outputs[0], out.inputs[0])


def _new_image(name, size, fill, non_color=False):
    img = bpy.data.images.new(name, size, size, alpha=True, float_buffer=False)
    img.generated_color = fill
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def run(recipe: dict, rig, out: Path) -> dict:
    report = {}
    tex_dir = out / "textures"
    tex_dir.mkdir(exist_ok=True)
    for gname, group in recipe["materialGroups"].items():
        objs, looks = [], {}
        for role, spec in group["members"].items():
            o = obj_for(recipe, role)
            if recipe["looks"][spec["look"]].get("dropTransparentFaces"):
                jr.log("dropped transparent faces", obj=o.name, faces=drop_transparent_faces(o))
            add_atlas_uv(o, spec["rect"])
            mat = build_look(o, recipe["looks"][spec["look"]])
            o.data.materials.clear()
            o.data.materials.append(mat)
            objs.append(o)
            looks[o.name] = mat
        size = group["size"]
        albedo = _new_image(f"{recipe['id']}_{gname}_albedo", size, (0.5, 0.5, 0.5, 1))
        for o in objs:
            restore = _emit_graph(looks[o.name], "color")
            _bake([o], albedo, "EMIT", samples=16 if any(recipe["looks"][s["look"]].get("ao") for s in group["members"].values()) else 1)
            restore()
        rough = _new_image(f"{recipe['id']}_{gname}_rough", size, (0.6, 0.6, 0.6, 1), non_color=True)
        _bake(objs, rough, "ROUGHNESS")
        has_alpha = any(m.get("alpha_source") for m in looks.values())
        if has_alpha:
            alpha = _new_image(f"{recipe['id']}_{gname}_alpha", size, (1, 1, 1, 1), non_color=True)
            for o in objs:
                restore = _emit_graph(looks[o.name], "alpha")
                _bake([o], alpha, "EMIT")
                restore()
            a = np.empty(size * size * 4, dtype=np.float32)
            alpha.pixels.foreach_get(a)
            c = np.empty(size * size * 4, dtype=np.float32)
            albedo.pixels.foreach_get(c)
            c.reshape(-1, 4)[:, 3] = a.reshape(-1, 4)[:, 0]
            albedo.pixels.foreach_set(c)
        normal = None
        if group.get("normal"):
            # "normalSize": a smaller normal atlas where only broad surface detail is baked (skin)
            normal = _new_image(f"{recipe['id']}_{gname}_normal", group.get("normalSize", size), (0.5, 0.5, 1.0, 1), non_color=True)
            _bake(objs, normal, "NORMAL")
        # ORM: R occlusion (baked into albedo already -> 1), G roughness, B metalness 0
        r = np.empty(size * size * 4, dtype=np.float32)
        rough.pixels.foreach_get(r)
        orm = r.reshape(-1, 4).copy()
        orm[:, 0] = 1.0
        orm[:, 2] = 0.0
        orm[:, 1] = r.reshape(-1, 4)[:, 0]
        orm_img = _new_image(f"{recipe['id']}_{gname}_orm", size, (1, 0.6, 0, 1), non_color=True)
        orm_img.pixels.foreach_set(orm.ravel())
        files = {}
        for key, img in (("albedo", albedo), ("orm", orm_img), ("normal", normal)):
            if img is None:
                continue
            path = tex_dir / f"{gname}_{key}.png"
            img.filepath_raw = str(path)
            img.file_format = "PNG"
            img.save()
            files[key] = str(path)
        # join and assign the final glTF material
        for o in bpy.data.objects:
            o.select_set(False)
        for o in objs:
            o.select_set(True)
            o.data.materials.clear()
            for uvl in [u for u in o.data.uv_layers if u.name != "atlas"]:
                o.data.uv_layers.remove(uvl)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        joined = bpy.context.view_layer.objects.active
        joined.name = f"{recipe['id']}_{gname}"
        joined.data.uv_layers["atlas"].name = "UVMap"
        final = final_material(f"{recipe['id']}_{gname}", files, has_alpha, recipe["groupsShading"].get(gname, {}))
        joined.data.materials.append(final)
        report[gname] = {"object": joined.name, "tris": jr.tri_count(joined), "size": size, "alpha": has_alpha, "files": files}
        jr.log("material group baked", group=gname, **report[gname])
    return report


def final_material(name, files, has_alpha, shading: dict):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    def tex(path, non_color):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(path)
        if non_color:
            n.image.colorspace_settings.name = "Non-Color"
        return n
    al = tex(files["albedo"], False)
    nt.links.new(al.outputs["Color"], bsdf.inputs["Base Color"])
    if has_alpha:
        # Alpha test as nodes: 1 - (alpha < 0.5). EEVEE (Blender 4.2+) has no clip blend mode, so
        # this keeps previews identical to the runtime, and the glTF exporter reads this exact
        # pattern as alphaMode MASK with alphaCutoff 0.5.
        lt = nt.nodes.new("ShaderNodeMath")
        lt.operation = "LESS_THAN"
        lt.inputs[1].default_value = 0.5
        nt.links.new(al.outputs["Alpha"], lt.inputs[0])
        inv = nt.nodes.new("ShaderNodeMath")
        inv.operation = "SUBTRACT"
        inv.inputs[0].default_value = 1.0
        nt.links.new(lt.outputs[0], inv.inputs[1])
        nt.links.new(inv.outputs[0], bsdf.inputs["Alpha"])
    orm = tex(files["orm"], True)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(orm.outputs["Color"], sep.inputs[0])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    if "normal" in files:
        nrm = tex(files["normal"], True)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(nrm.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs[0], bsdf.inputs["Normal"])
    if shading.get("specular") is not None:
        key = "Specular IOR Level" if "Specular IOR Level" in bsdf.inputs else "Specular"
        bsdf.inputs[key].default_value = shading["specular"]
    return mat


def drop_transparent_faces(obj, threshold: float = 0.5) -> int:
    """Remove faces that sample fully transparent texels (e.g. MakeHuman's cornea shell)."""
    import bmesh
    img = _source_image(obj)
    if img is None:
        return 0
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv = bm.loops.layers.uv.active
    doomed = []
    for f in bm.faces:
        cx = sum(l[uv].uv.x for l in f.loops) / len(f.loops)
        cy = sum(l[uv].uv.y for l in f.loops) / len(f.loops)
        if px[min(h - 1, max(0, int(cy * h))), min(w - 1, max(0, int(cx * w))), 3] < threshold:
            doomed.append(f)
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    return len(doomed)
