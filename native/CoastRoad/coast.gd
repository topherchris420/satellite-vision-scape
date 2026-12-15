@tool
extends Path3D

# X west towards the bay, Z north. Each authored point has a symmetric
# Bezier handle in metres. The apron and suspension bridge stay level.
func _ready() -> void:
	curve = Curve3D.new()
	curve.bake_interval = 0.5
	knot(Vector3(0,0,0), Vector3(0,0,100))
	knot(Vector3(0,0,355), Vector3(0,0,88))
	knot(Vector3(-92,14,610), Vector3(-4,6,75))
	knot(Vector3(-38,30,837), Vector3(5,1,60))
	knot(Vector3(-176,36,996), Vector3(-83,6,5))
	knot(Vector3(-480,62,915), Vector3(-72,1,-7))
	knot(Vector3(-682,48,747), Vector3(-6,-6,-89))
	knot(Vector3(-630,39,419), Vector3(28,-3,-107))
	knot(Vector3(-580,22,72), Vector3(-4,-2,-90))
	knot(Vector3(-657,30,-171), Vector3(-4,2,-60))
	knot(Vector3(-572,27,-394), Vector3(76,-4,-40))
	knot(Vector3(-210,4,-506), Vector3(116,-4,5))
	knot(Vector3(0,0,-246), Vector3(0,0,102))
	knot(Vector3(0,0,0), Vector3(0,0,100))
	if not Engine.is_editor_hint():
		var length := curve.get_baked_length()
		var samples := []
		var count := roundi(length/6.0)
		for i in count:
			var v := curve.sample_baked(length * i / count, true)
			samples.append([snappedf(v.x,0.001), snappedf(v.y,0.001), snappedf(v.z,0.001)])
		var output := FileAccess.open("res://../../src/game/proving/coast.json", FileAccess.WRITE)
		if not output:
			get_tree().quit(1)
			return
		output.store_line(JSON.stringify(samples))
		output.close()
		print("Coast: ", length, " m, ",count," sections")
		get_tree().quit()

func knot(p: Vector3, tangent: Vector3) -> void:
	curve.add_point(p, -tangent, tangent)
