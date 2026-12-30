struct Burst {
  origin: vec4f, // world position and strength
  drift: vec4f,  // initial velocity and type
  span: vec4f,   // first in ring, count, seed, time since impact
}
struct Draw {
  vertices: u32,
  instances: atomic<u32>,
  firstVertex: u32,
  firstInstance: u32,
}
@group(0) @binding(1) var<storage,read> bursts: array<Burst>;
@group(0) @binding(2) var<storage,read_write> pool: array<Particle>;
@group(0) @binding(3) var<storage,read_write> visible: array<u32>;
@group(0) @binding(4) var<storage,read_write> draw: Draw;

fn noise(seed: u32) -> f32 {
  var x = seed * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) * (1.0 / 4294967296.0);
}

// One workgroup per impact. The CPU caps the total to prevent overlapping writes.
@compute @workgroup_size(64)
fn eject(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) local: u32) {
  let b = bursts[group.x];
  for (var i=local; i<u32(b.span.y); i+=64u) {
    let index = (u32(b.span.x)+i)%arrayLength(&pool);
    let seed = u32(b.span.z)*5077u + 8u*i;
    let a = 6.2831853*noise(seed);
    let elevation = noise(seed+1u)*1.23 - 0.23;
    let r = sqrt(max(0.0,1.0-elevation*elevation));
    let unit = vec3f(cos(a)*r,elevation,sin(a)*r);
    let spread = noise(seed+2u);
    let size = noise(seed+3u);
    let power = b.origin.w;
    var kind = b.drift.w;
    var speed = (2.7 + 27.0*power*spread)*vec3f(1.0,0.58,1.0);
    var radius = 0.004 + 0.013*size;
    var life = 0.21 + 1.28*size*power;
    if (kind==1.0) {
      speed = speed*1.6;
      life += 0.8*spread;
    } else if(kind==2.0) {
      speed = vec3f(3.6,4.8,3.6)*(0.25+0.75*spread);
      radius = 0.018+0.028*size;
      life = 0.19+0.39*spread;
    } else if(kind==3.0) {
      speed *= 0.43;
      life = 0.15+0.39*size;
    } else if(kind>=4.0) {
      speed *= 0.62;
      radius = 0.01+0.058*size;
    }
    if(kind<2.0 && noise(seed+4u) < 0.34*power) {
      // Fractured safety glass and paint chips tumble much longer than a spark glows.
      kind = 6.0;
      radius = 0.014 + 0.072*size;
      life = 0.63 + 1.68*spread;
      speed *= 0.66;
    }
    let position = b.origin.xyz+unit*(0.08+0.24*spread);
    let velocity = b.drift.xyz + speed*unit;
    pool[index] = Particle(vec4f(position,life),vec4f(velocity,-b.span.w),
                          vec4f(kind,radius,15.0+noise(seed+5u)*34.0,noise(seed+6u)));
  }
}

// Advance in race time, bound the step through slow frames, bounce and
// compact visible indices directly into an indirect draw. No CPU readback.
@compute @workgroup_size(64)
fn advance(@builtin(global_invocation_id) id: vec3u) {
  if(id.x>=arrayLength(&pool)) { return; }
  let particle=pool[id.x];
  if(particle.p.w<=0.0) { return; }
  var p=particle.p.xyz;
  var v=particle.v.xyz;
  let dt=select(frame.eye.w,-particle.v.w,particle.v.w<0.0);
  let age=max(particle.v.w,0.0)+dt;
  if(age>=particle.p.w){
    pool[id.x].p.w=0.0;
    return;
  }
  let kind=particle.surface.x;
  let air=select(1.18,0.41,kind>=4.0);
  let radius=particle.surface.y;
  let steps=max(1u,u32(ceil(dt*60.0)));
  let stepTime=dt/f32(steps);
  for(var s=0u;s<steps;s++){
    v.y-=9.81*stepTime;
    v*=1.0/(1.0+air*stepTime);
    p+=stepTime*v;
    if(p.y<radius){
      p.y=radius;
      v*=vec3f(0.76,-0.42,0.76);
      v.y=abs(v.y);
      if(kind==2.0 || dot(v,v)<0.18){
        pool[id.x].p.w=0.0;
        return;
      }
    }
  }
  pool[id.x].p=vec4f(p,particle.p.w);
  pool[id.x].v=vec4f(v,age);
  let projected=frame.clip*vec4f(p,1.0);
  if(projected.w>0.26 && projected.w<126.0 && all(abs(projected.xy)<vec2f(projected.w*1.15+0.6))){
    visible[atomicAdd(&draw.instances,1u)]=id.x;
  }
}
