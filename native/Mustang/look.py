"""How each material of the Mustang looks in Blender."""
import bpy
from stage import principled

# name: base colour, roughness, metalness, clear coat
SOLID = {
    "paint": ((0.80, 0.80, 0.785), 0.42, 0, 1.0),
    "black": ((0.018, 0.018, 0.0195), 0.46, 0, 0),
    "seal": ((0.012, 0.012, 0.013), 0.55, 0, 0),
    "rubber": ((0.016, 0.016, 0.017), 0.62, 0, 0),
    "void": ((0.006, 0.008, 0.009), 0.8, 0, 0),
    "chrome": ((0.86, 0.87, 0.88), 0.07, 1, 0),
    "steel": ((0.52, 0.51, 0.50), 0.32, 1, 0),
    "cast": ((0.25, 0.25, 0.26), 0.5, 1, 0),
    "alloy": ((0.60, 0.61, 0.63), 0.33, 0.9, 1.0),
    "reflector": ((0.82, 0.83, 0.84), 0.16, 1, 0),
    "reflector_red": ((0.70, 0.030, 0.024), 0.34, 0.55, 0),
    "amber": ((0.95, 0.27, 0.015), 0.25, 0.35, 0),
    "amber_bulb": ((0.95, 0.38, 0.05), 0.2, 0, 1),
    "badge": ((0.012, 0.035, 0.22), 0.25, 0.2, 1),
    "plate": ((0.74, 0.735, 0.70), 0.4, 0, 0.5),
    "etch": ((0.56, 0.555, 0.525), 0.55, 0, 0),
    "tyre": ((0.021, 0.021, 0.022), 0.72, 0, 0),
    "disc": ((0.42, 0.41, 0.40), 0.30, 1, 0),
    "seat": ((0.235, 0.011, 0.014), 0.42, 0, 0),
    "trim": ((0.17, 0.009, 0.012), 0.55, 0, 0),
    "carpet": ((0.115, 0.006, 0.008), 0.95, 0, 0),
    "pad": ((0.020, 0.020, 0.021), 0.50, 0, 0),
    "steel_grey": ((0.060, 0.062, 0.066), 0.45, 0, 0),
    "boot": ((0.020, 0.020, 0.022), 0.85, 0, 0),
    "white": ((0.85, 0.85, 0.83), 0.5, 0, 0),
    "vinyl": ((0.70, 0.70, 0.685), 0.58, 0, 0),
    "tail_red": ((0.55, 0.02, 0.02), 0.3, 0, 1),
    "dial": ((0.02, 0.02, 0.022), 0.5, 0, 0),
    "needle": ((0.95, 0.16, 0.03), 0.4, 0, 0),
    "mirror": ((0.9, 0.91, 0.92), 0.015, 1, 0),
}
# name: tint, reflecting power, milkiness
CLEAR = {
    "glass": ((0.90, 0.945, 0.92), 1.0, 0.0),
    "lens": ((0.96, 0.965, 0.96), 1.0, 0.0),
    "flute": ((0.93, 0.935, 0.93), 2.2, 0.10),
    "lens_rim": ((0.30, 0.30, 0.30), 1.2, 0.30),
    "lens_red": ((0.60, 0.020, 0.015), 1.0, 0.10),
    "lens_smoke": ((0.42, 0.41, 0.40), 1.0, 0.04),
    "bulb": ((0.95, 0.95, 0.95), 1.5, 0.05),
}


def clear(name, tint, power, milk):
    """A thin sheet: tinted straight-through light, a mirror's Fresnel on top, a little haze."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out = t.nodes.new("ShaderNodeOutputMaterial")
    through = t.nodes.new("ShaderNodeBsdfTransparent")
    through.inputs[0].default_value = (*tint, 1)
    haze = t.nodes.new("ShaderNodeBsdfDiffuse")
    haze.inputs[0].default_value = (*tint, 1)
    a = t.nodes.new("ShaderNodeMixShader")
    a.inputs[0].default_value = milk
    t.links.new(through.outputs[0], a.inputs[1])
    t.links.new(haze.outputs[0], a.inputs[2])
    gloss = t.nodes.new("ShaderNodeBsdfGlossy")
    gloss.inputs["Roughness"].default_value = 0.015 if milk < 0.08 else 0.12
    fr = t.nodes.new("ShaderNodeFresnel")
    fr.inputs[0].default_value = 1.5 if power < 1.4 else 1.8
    b = t.nodes.new("ShaderNodeMixShader")
    t.links.new(fr.outputs[0], b.inputs[0])
    t.links.new(a.outputs[0], b.inputs[1])
    t.links.new(gloss.outputs[0], b.inputs[2])
    t.links.new(b.outputs[0], out.inputs[0])
    return m


def ready():
    for k, (c, r, metal, coat) in SOLID.items():
        principled(k, Base_Color=c, Roughness=r, Metallic=metal, Coat_Weight=coat, Coat_Roughness=0.03)
    for k, v in CLEAR.items():
        clear(k, *v)


def mat(name):
    return bpy.data.materials[name]
