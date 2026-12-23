"""
Builds the Mustang and writes it out.

    python build.py [--detail 1.0] [--out mustang.glb] [--blend mustang.blend] [--fbx mustang.fbx]

Needs Blender's Python module (`pip install bpy`) or `blender -b -P build.py -- <options>`.
The GLB holds one node for each thing that moves and one primitive for each material.
Its vertex colour is ambient occlusion, baked by Cycles with the car on the ground.
"""
import argparse
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
import kit  # noqa: E402

#: Badges, letters and beading: too thin to shade what they are stuck to.
FLUSH = ("badge", "chrome", "tail_red", "white")
CLEAR = ("glass", "lens", "flute", "lens_red", "lens_smoke", "bulb")


def occlusion(car, samples=96, reach=0.75):
    """How much of the sky each vertex sees, 0..1, for the car standing on the ground."""
    import assemble
    import stage

    stage.reset()
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = reach
    grey = stage.principled("grey", Base_Color=(1, 1, 1), Roughness=1)
    bpy.ops.mesh.primitive_plane_add(size=20)
    todo = []
    for (owner, mat), m in car.items():
        copies = [assemble.placed(m, k) for k in range(4)] if owner == 0 else [m]
        for k, q in enumerate(copies):
            if mat in CLEAR:
                continue
            ob = stage.add(f"{owner}-{mat}-{k}", q, grey)
            ob.visible_shadow = mat not in FLUSH
            if k == 0:
                todo.append(((owner, mat), ob))
    out = {key: np.ones(len(m.p)) for key, m in car.items()}
    bpy.ops.object.select_all(action="DESELECT")
    for key, ob in todo:
        at = ob.data.color_attributes.new("ao", "FLOAT_COLOR", "POINT")
        ob.data.color_attributes.active_color = at
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
    sc.render.bake.target = "VERTEX_COLORS"
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    for key, ob in todo:
        a = np.empty(len(ob.data.vertices) * 4)
        ob.data.color_attributes["ao"].data.foreach_get("color", a)
        out[key] = np.clip(a[::4], 0, 1)
    return {key: smoothed(car[key], a, SPREAD.get(key[1], 0.01)) if key[1] not in CLEAR else a for key, a in out.items()}


#: How far round a corner its shade is averaged, metres. A shut line is a real gap in the
#: model, so the paint beside it need not darken too: stretched over a large triangle of
#: the game's version, that one dark corner would be a smear.
SPREAD = {"paint": 0.03, "vinyl": 0.03, "amber": 0.015, "reflector": 0.015, "reflector_red": 0.015}


def smoothed(m, ao, reach):
    """The median shade of the surface around each corner, by area and by which way it faces."""
    from scipy.spatial import cKDTree

    a, b, c = (m.p[m.f[:, k]] for k in range(3))
    size = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 6
    weight = np.bincount(m.f.reshape(-1), np.repeat(size, 3), len(m.p))
    # Corners at the same place share their light.
    _, first, back = np.unique(np.round(m.p * 2e4).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    back = back.reshape(-1)
    tree = cKDTree(m.p[first])
    area = np.bincount(back, weight, len(first))
    shade = np.bincount(back, ao * weight, len(first)) / np.maximum(area, 1e-12)
    out = np.empty(len(ao))
    near = tree.query_ball_point(m.p, reach, workers=-1)
    for i, k in enumerate(near):
        w = area[k] * np.maximum(m.n[first[k]] @ m.n[i], 0.15) + 1e-15
        order = np.argsort(shade[k])
        run = np.cumsum(w[order])
        out[i] = shade[k][order[np.searchsorted(run, run[-1] / 2)]]
    return out


def tidy(m, ao):
    """Drops empty triangles and joins corners that are the same in every way."""
    a, b, c = (m.p[m.f[:, k]] for k in range(3))
    f = m.f[np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10]
    key = np.c_[np.round(m.p * 5e4), np.round(m.n * 120)].astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    f = inv.reshape(-1)[f]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    used = np.unique(f)
    back = np.full(len(first), -1)
    back[used] = np.arange(len(used))
    keep = first[used]
    return m.p[keep], m.n[keep], ao[keep], back[f]


def material(name):
    import look

    if name in look.SOLID:
        c, r, metal, coat = look.SOLID[name]
        m = {"name": name, "pbrMetallicRoughness": {"baseColorFactor": [*c, 1], "roughnessFactor": r, "metallicFactor": metal}}
        if coat:
            m["extensions"] = {"KHR_materials_clearcoat": {"clearcoatFactor": coat, "clearcoatRoughnessFactor": 0.03}}
        if name in ("glass", "mirror"):
            m["doubleSided"] = True
        return m
    tint, _, milk = look.CLEAR[name]
    # Blended glass: dark tints cover more of what is behind them.
    alpha = min(0.92, max(0.08, 1 - max(tint) + milk))
    return {"name": name, "alphaMode": "BLEND", "doubleSided": True, "pbrMetallicRoughness": {"baseColorFactor": [*tint, alpha], "roughnessFactor": 0.03, "metallicFactor": 0}}


def write_glb(path, car, ao):
    import assemble

    names = sorted({mat for _, mat in car})
    blob, views, accessors, meshes, nodes = bytearray(), [], [], [], []

    def put(a, kind, target, bounds=False, normalized=False):
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes, "target": target})
        ctype = {"float32": 5126, "uint32": 5125, "uint8": 5121}[a.dtype.name]
        acc = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(a) if kind != "SCALAR" else a.size, "type": kind}
        if normalized:
            acc["normalized"] = True
        if bounds:
            acc["min"], acc["max"] = a.min(0).tolist(), a.max(0).tolist()
        accessors.append(acc)
        blob.extend(a.tobytes())
        return len(accessors) - 1

    count = 0
    for owner, node in assemble.OWNERS.items():
        prims = []
        for mat in names:
            if (owner, mat) not in car:
                continue
            p, n, a, f = tidy(car[owner, mat], ao[owner, mat])
            count += len(f)
            col = np.repeat(np.round(a[:, None] * 255), 4, 1).astype(np.uint8)
            col[:, 3] = 255
            prims.append({
                "attributes": {"POSITION": put(p.astype(np.float32), "VEC3", 34962, True), "NORMAL": put(n.astype(np.float32), "VEC3", 34962), "COLOR_0": put(col, "VEC4", 34962, normalized=True)},
                "indices": put(f.astype(np.uint32).reshape(-1), "SCALAR", 34963),
                "material": names.index(mat),
            })
        meshes.append({"name": node, "primitives": prims})
        nodes.append({"name": node, "mesh": len(meshes) - 1})
    used = ["KHR_materials_clearcoat"]
    doc = {
        "asset": {"version": "2.0", "generator": "native/Mustang/build.py"},
        "extensionsUsed": used, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes, "meshes": meshes, "materials": [material(m) for m in names],
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
    }
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    blob += b"\0" * (-len(blob) % 4)
    with open(path, "wb") as fh:
        fh.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
        fh.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        fh.write(struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    print(f"{path}: {count} triangles, {os.path.getsize(path) / 1e6:.1f} MB")


def rig(car):
    """The car as objects an engine can move: one a part, its origin where it turns, under one empty."""
    import assemble
    import look
    import stage
    from cabin import DIAL, HUB
    from kit import Mesh, to_blender

    pivots = {4: HUB, 5: (DIAL["x"], DIAL["y"], DIAL["tach"]), 6: (DIAL["x"], DIAL["y"], DIAL["speed"]), 7: (0.725, 0, -0.8), 8: (0.725, 0, 0.8)}
    corners = ("wheel_FR", "wheel_RR", "wheel_FL", "wheel_RL")
    root = bpy.data.objects.new("Mustang", None)
    bpy.context.collection.objects.link(root)
    for owner, name in assemble.OWNERS.items():
        mats = [m for o, m in car if o == owner]
        for k in range(4 if owner == 0 else 1):
            at = assemble.placed(Mesh([[0, 0, 0]], [[0, 0, 1]], np.zeros((0, 3), int)), k).p[0] if owner == 0 else np.array(pivots.get(owner, (0, 0, 0)), float)
            whole, slots = Mesh(), []
            for i, mat in enumerate(mats):
                m = assemble.placed(car[owner, mat], k) if owner == 0 else car[owner, mat]
                whole = whole + m
                slots.append(np.full(len(m.f), i))
            ob = stage.add(corners[k] if owner == 0 else name, whole.move(-at))
            for mat in mats:
                ob.data.materials.append(look.mat(mat))
            ob.data.polygons.foreach_set("material_index", np.concatenate(slots))
            ob.location = to_blender(at)
            ob.parent = root


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--detail", type=float, default=1.0)
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--out")
    ap.add_argument("--blend")
    ap.add_argument("--fbx")
    a = ap.parse_args(argv)
    kit.DETAIL = a.detail
    import assemble
    import look
    import stage

    car = assemble.parts()
    if a.out:
        write_glb(a.out, car, occlusion(car, a.samples))
    if a.blend or a.fbx:
        stage.reset()
        look.ready()
        rig(car)
        if a.blend:
            bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.blend), compress=True)
        if a.fbx:
            bpy.ops.export_scene.fbx(
                filepath=os.path.abspath(a.fbx), object_types={"EMPTY", "MESH"}, apply_unit_scale=True,
                mesh_smooth_type="FACE", use_tspace=True, add_leaf_bones=False, bake_anim=False,
            )


if __name__ == "__main__":
    main()
