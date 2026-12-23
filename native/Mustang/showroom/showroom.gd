extends Node3D
## Shows the Blender Mustang in Godot's Forward+ renderer and photographs it.
##
##   godot --path native/Mustang/showroom -- --car /abs/mustang.glb [--out dir] [--only front,cabin] [--settle 24]
##
## The car is the uncompressed file native/Mustang/build.py writes. Without --out the
## window stays open and the camera walks round the car.

const HUBS := [Vector3(1.31, 0.327, 0.757), Vector3(-1.263, 0.327, 0.757), Vector3(1.31, 0.327, -0.757), Vector3(-1.263, 0.327, -0.757)]
## Eye, target, field of view. Car space: x forward, y up, z to the right.
const VIEWS := {
	"front": [Vector3(4.7, 1.15, 3.5), Vector3(0.1, 0.62, 0.0), 32.0],
	"rear": [Vector3(-4.6, 1.5, -3.6), Vector3(-0.1, 0.65, 0.0), 32.0],
	"cabin": [Vector3(0.25, 1.95, -2.2), Vector3(0.05, 0.8, 0.1), 40.0],
	"wheel": [Vector3(2.3, 0.5, 2.2), Vector3(1.31, 0.4, 0.8), 32.0],
}
var camera := Camera3D.new()
var args := {}


func _ready() -> void:
	var words := OS.get_cmdline_user_args()
	for i in range(0, words.size() - 1, 2):
		args[words[i].trim_prefix("--")] = words[i + 1]
	light()
	floor_()
	if not car(args.get("car", "")):
		get_tree().quit(1)
		return
	add_child(camera)
	camera.current = true
	aim("front")
	if args.has("out"):
		photograph()


func _process(_delta: float) -> void:
	if not args.has("out"):
		var a := Time.get_ticks_msec() * 0.00015
		camera.look_at_from_position(Vector3(cos(a) * 5.6, 1.3, sin(a) * 5.6), Vector3(0, 0.62, 0))


func car(path: String) -> bool:
	var doc := GLTFDocument.new()
	var state := GLTFState.new()
	var err := doc.append_from_file(path, state)
	if err != OK:
		push_error("Cannot read --car '%s': %s" % [path, error_string(err)])
		return false
	var root := doc.generate_scene(state)
	add_child(root)
	for mesh: MeshInstance3D in root.find_children("*", "MeshInstance3D", true, false):
		for i in mesh.mesh.get_surface_count():
			surface(mesh.mesh.surface_get_material(i))
	# The file holds one right-hand wheel about its own hub. Turned round, it is a left-hand one.
	var wheel: Node3D = root.find_child("wheel", true, false)
	for hub: Vector3 in HUBS:
		var copy := wheel.duplicate() as Node3D
		copy.transform = Transform3D(Basis(Vector3.UP, 0.0 if hub.z > 0 else PI), hub)
		root.add_child(copy)
	wheel.visible = false
	return true


## What glTF cannot say, or Godot does not read: clear coats, and occlusion that is not paint.
func surface(m: BaseMaterial3D) -> void:
	m.vertex_color_use_as_albedo = false
	match m.resource_name:
		"paint", "alloy", "badge", "tail_red":
			m.clearcoat_enabled = true
			m.clearcoat = 1.0
			m.clearcoat_roughness = 0.04
		"seat":
			m.roughness = 0.42
		"glass", "lens", "flute", "lens_rim", "lens_red", "lens_smoke":
			m.roughness = 0.02
			m.metallic_specular = 0.55
	if m.resource_name != "paint" and m.transparency == BaseMaterial3D.TRANSPARENCY_DISABLED:
		m.cull_mode = BaseMaterial3D.CULL_DISABLED


func light() -> void:
	var sky := Sky.new()
	var air := PhysicalSkyMaterial.new()
	air.turbidity = 6.0
	air.ground_color = Color(0.3, 0.26, 0.23)
	air.energy_multiplier = 3.2
	sky.sky_material = air
	sky.radiance_size = Sky.RADIANCE_SIZE_256
	sky.process_mode = Sky.PROCESS_MODE_QUALITY
	var e := Environment.new()
	e.background_mode = Environment.BG_SKY
	e.sky = sky
	e.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	e.tonemap_mode = Environment.TONE_MAPPER_AGX
	e.tonemap_exposure = 0.9
	e.ssao_enabled = true
	e.ssao_radius = 0.35
	e.ssao_intensity = 2.5
	e.ssil_enabled = true
	e.ssr_enabled = true
	e.glow_enabled = true
	e.glow_intensity = 0.25
	var world := WorldEnvironment.new()
	world.environment = e
	add_child(world)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-27, 28, 0)
	sun.light_color = Color(1.0, 0.89, 0.76)
	sun.light_energy = 1.25
	sun.light_angular_distance = 0.5
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 14.0
	add_child(sun)


func floor_() -> void:
	var noise := FastNoiseLite.new()
	noise.frequency = 0.09
	noise.fractal_octaves = 5
	var grain := NoiseTexture2D.new()
	grain.noise = noise
	grain.width = 1024
	grain.height = 1024
	grain.seamless = true
	grain.as_normal_map = true
	grain.bump_strength = 6.0
	var asphalt := StandardMaterial3D.new()
	asphalt.albedo_color = Color(0.34, 0.335, 0.33)
	asphalt.roughness = 0.88
	asphalt.normal_enabled = true
	asphalt.normal_texture = grain
	asphalt.uv1_scale = Vector3(160, 160, 160)
	var plane := PlaneMesh.new()
	plane.size = Vector2(240, 240)
	plane.material = asphalt
	var ground := MeshInstance3D.new()
	ground.mesh = plane
	add_child(ground)


func aim(view: String) -> void:
	var v: Array = VIEWS[view]
	camera.fov = v[2]
	camera.look_at_from_position(v[0], v[1])


func photograph() -> void:
	var wanted: PackedStringArray = args.get("only", ",".join(VIEWS.keys())).split(",")
	# Frames before each picture, for the sky and the filters to settle.
	var settle := int(args.get("settle", "24"))
	for view in wanted:
		aim(view)
		for i in settle:
			await get_tree().process_frame
		await RenderingServer.frame_post_draw
		var file := "%s/godot-%s.png" % [args["out"], view]
		var err := get_viewport().get_texture().get_image().save_png(file)
		print("%s  %s" % [file, error_string(err)])
	get_tree().quit()
