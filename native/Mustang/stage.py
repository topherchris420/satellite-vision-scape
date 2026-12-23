"""Blender scene for the Mustang: materials, light and cameras, rendered with Cycles."""
import math
import bpy
import numpy as np
from kit import to_blender


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def add(name, mesh, material=None):
    """Puts a Mesh in the scene, with its own normals."""
    me = bpy.data.meshes.new(name)
    n = len(mesh.f)
    me.vertices.add(len(mesh.p))
    me.vertices.foreach_set("co", to_blender(mesh.p).ravel())
    me.loops.add(n * 3)
    me.loops.foreach_set("vertex_index", mesh.f.ravel())
    me.polygons.add(n)
    me.polygons.foreach_set("loop_start", np.arange(n) * 3)
    me.polygons.foreach_set("use_smooth", np.ones(n, bool))
    me.update(calc_edges=True)
    me.validate()
    me.normals_split_custom_set_from_vertices(to_blender(mesh.n))
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if material:
        me.materials.append(material)
    return ob


def principled(name, **kw):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    for k, v in kw.items():
        b.inputs[k.replace("_", " ")].default_value = (*v, 1) if isinstance(v, (tuple, list)) and len(v) == 3 else v
    return m


def area_light(at, look, size, power, color=(1, 1, 1), camera=False):
    li = bpy.data.lights.new("softbox", "AREA")
    li.shape = "RECTANGLE"
    li.size, li.size_y = size
    li.energy, li.color = power, color
    ob = bpy.data.objects.new("softbox", li)
    a, b = to_blender(at), to_blender(look)
    from mathutils import Vector
    ob.location = a
    ob.rotation_euler = Vector(b - a).to_track_quat("-Z", "Y").to_euler()
    ob.visible_camera = camera
    bpy.context.collection.objects.link(ob)
    return ob


def camera(at, look, fov=30, dof=None):
    from mathutils import Vector
    c = bpy.data.cameras.new("cam")
    c.sensor_fit = "HORIZONTAL"
    c.angle = math.radians(fov)
    c.clip_start = 0.02
    ob = bpy.data.objects.new("cam", c)
    a, b = to_blender(at), to_blender(look)
    ob.location = a
    ob.rotation_euler = Vector(b - a).to_track_quat("-Z", "Y").to_euler()
    if dof:
        c.dof.use_dof = True
        c.dof.focus_distance = float(np.linalg.norm(np.asarray(b) - a)) if dof is True else dof
        c.dof.aperture_fstop = 5.6
    bpy.context.collection.objects.link(ob)
    bpy.context.scene.camera = ob
    return ob


def studio(floor=(0.09, 0.09, 0.095)):
    """A dark cove with one long softbox overhead and a strip along each side."""
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.16, 0.17, 0.19, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    bpy.ops.mesh.primitive_plane_add(size=60)
    f = bpy.context.object
    f.data.materials.append(principled("floor", Base_Color=floor, Roughness=0.35))
    area_light((0, 5.2, 0), (0, 0, 0), (2.6, 7.5), 900)
    area_light((2, 2.4, 7), (0, 0.6, 0), (9, 1.2), 350)
    area_light((-2, 2.4, -7), (0, 0.6, 0), (9, 1.2), 350)
    area_light((9, 2.2, 1), (1, 0.6, 0), (5, 1.4), 300)
    area_light((-9, 2.2, 0), (-1, 0.6, 0), (5, 1.4), 300)


def sky(sun=(38, 130), strength=0.09, ground=(0.2, 0.19, 0.175)):
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    t = w.node_tree
    s = t.nodes.new("ShaderNodeTexSky")
    s.sun_elevation, s.sun_rotation = math.radians(sun[0]), math.radians(sun[1])
    s.sun_size = math.radians(1.5)
    t.links.new(s.outputs[0], t.nodes["Background"].inputs[0])
    t.nodes["Background"].inputs[1].default_value = strength
    bpy.ops.mesh.primitive_plane_add(size=400)
    bpy.context.object.data.materials.append(principled("ground", Base_Color=ground, Roughness=0.9))


VIEWS = {
    "front34": ((5.6, 1.35, 3.9), (0.35, 0.55, 0.0), 30),
    "rear34": ((-5.7, 1.45, 3.7), (-0.4, 0.55, 0.0), 30),
    "photo": ((-4.3, 2.05, -3.7), (-0.25, 0.72, -0.15), 32),
    "side": ((0.0, 0.9, 9.5), (0.0, 0.62, 0), 29),
    "front": ((8.5, 0.95, 0.0), (0, 0.62, 0), 15),
    "rear": ((-8.5, 1.0, 0.0), (0, 0.62, 0), 15),
    "top": ((0.02, 11.0, 0.0), (0.02, 0, 0), 27),
    "nose": ((3.8, 1.05, 1.7), (1.95, 0.6, 0.35), 30),
    "tail": ((-3.8, 1.1, 1.7), (-1.95, 0.65, 0.35), 30),
    "tail2": ((-3.6, 1.25, 2.2), (-1.7, 0.72, 0.35), 34),
    "seat": ((-0.2, 1.65, 1.9), (-0.25, 0.72, 0.1), 45),
    "cabin": ((-1.9, 2.3, 1.7), (0.1, 0.8, 0.0), 40),
    "dash": ((-0.50, 1.18, -0.10), (0.5, 0.82, -0.06), 72),
    "card": ((-0.05, 1.05, -0.35), (0.05, 0.62, 0.72), 75),
    "driver": ((-0.42, 1.12, -0.36), (0.5, 0.86, -0.32), 52),
    "wheel": ((1.75, 0.55, 2.6), (1.31, 0.33, 0.80), 24),
    "spoke": ((-1.75, 0.75, 1.75), (-1.263, 0.33, 0.82), 26),
    "corner": ((3.0, 0.95, 2.1), (1.99, 0.63, 0.66), 14),
    "door": ((0.9, 1.25, 3.2), (0.1, 0.65, 0.6), 34),
    "joint": ((-3.2, 1.35, 1.6), (-2.05, 0.92, 0.62), 12),
    "eave": ((1.9, 1.75, 2.4), (0.0, 1.2, 0.5), 16),
    "pane": ((-3.4, 1.9, 1.6), (-1.45, 1.10, 0.35), 20),
    "stop": ((-3.4, 1.2, 0.0), (-2.1, 0.97, 0.05), 14),
    "haunch": ((-3.6, 1.7, 3.0), (-1.75, 0.85, 0.7), 22),
    "wing": ((3.6, 1.6, 3.0), (1.6, 0.75, 0.6), 24),
}


def render(out, size=(1280, 720), samples=48, exposure=0.0, look="AgX - Medium High Contrast"):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 12
    s.cycles.transparent_max_bounces = 16
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.render.resolution_x, s.render.resolution_y = size
    s.render.resolution_percentage = 100
    s.view_settings.view_transform = "AgX"
    try:
        s.view_settings.look = look
    except TypeError:
        pass
    s.view_settings.exposure = exposure
    s.render.image_settings.file_format = "PNG" if str(out).endswith("png") else "JPEG"
    s.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
