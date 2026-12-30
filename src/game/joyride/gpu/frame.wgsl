struct Frame {
  clip: mat4x4f,
  unproject: mat4x4f,
  eye: vec4f,     // camera position, simulation delta
  screen: vec4f,  // source and presentation dimensions
  weather: vec4f, // wetness, trail duration, sharpness, flash intensity
  motion: vec4f,  // camera velocity, simulation time
  lights: array<vec4f, 4>, // xyz and radius, negative for a cool source
}
struct Particle {
  p: vec4f, // position and lifetime
  v: vec4f, // velocity and age
  surface: vec4f, // material, radius, rotation speed, random phase
}
@group(0) @binding(0) var<uniform> frame: Frame;
