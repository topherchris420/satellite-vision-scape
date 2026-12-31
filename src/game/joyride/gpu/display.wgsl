@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var bilinear: sampler;
@group(0) @binding(3) var<storage,read> pool: array<Particle>;
@group(0) @binding(4) var<storage,read> visible: array<u32>;

// Camera-space metres, from the logarithmic depth in the WebGL resolve.
// Never interpolate depth across the edge of a car.
fn depthAt(uv: vec2f) -> f32 {
  let coord=clamp(vec2i(uv*frame.screen.xy),vec2i(0),vec2i(frame.screen.xy)-1);
  return exp2((textureLoad(picture,coord,0).a-0.25)*(7.0/0.75))-1.0;
}
fn worldAt(uv: vec2f, depth: f32) -> vec3f {
  let ndc=vec2f(uv.x*2.0-1.0,1.0-uv.y*2.0);
  // Rescale a homogeneous ray so its camera depth is exactly one metre.
  let ray=frame.unproject*vec4f(ndc,0.0,1.0);
  return frame.eye.xyz+ray.xyz*depth;
}
fn tex(uv: vec2f) -> vec3f { return textureSampleLevel(picture,bilinear,uv,0.0).rgb; }

@vertex
fn fullscreen(@builtin(vertex_index) i:u32) -> @builtin(position) vec4f {
  let xy=vec2f(f32(i&1u)*4.0-1.0,f32(i>>1u)*4.0-1.0);
  return vec4f(xy,0.0,1.0);
}

@fragment
fn resolve(@builtin(position) xy: vec4f) -> @location(0) vec4f {
  let uv=xy.xy/frame.screen.zw;
  let px=1.0/frame.screen.xy;
  let centre=tex(uv);
  let w=tex(uv-vec2f(px.x,0.0));
  let e=tex(uv+vec2f(px.x,0.0));
  let n=tex(uv-vec2f(0.0,px.y));
  let s=tex(uv+vec2f(0.0,px.y));
  // Resolve diagonal stair-steps along the edge. Recover fine detail only
  // in low-contrast areas, clamping to the native neighbourhood.
  let low=min(centre,min(min(w,e),min(n,s)));
  let high=max(centre,max(max(w,e),max(n,s)));
  let luma=vec3f(0.25,0.65,0.10);
  let contrast=dot(high-low,luma);
  let edge=vec2f(dot(n-s,luma),dot(e-w,luma));
  let axis=edge*px*0.67*inverseSqrt(max(0.0001,dot(edge,edge)));
  let along=(tex(uv+axis)+tex(uv-axis))*0.5;
  let unsharp=centre-0.25*(w+e+n+s);
  let fine=clamp(centre+frame.weather.z*unsharp,low,high);
  var colour=mix(fine,along,0.44*smoothstep(0.12,0.52,contrast));
  // Finite radius lights only touch real surfaces in the depth buffer.
  if(frame.weather.w>0.0){
    let depth=depthAt(uv);
    let point=worldAt(uv,depth);
    var light=vec3f(0.0);
    for(var i=0u;i<4u;i++){
      let lamp=frame.lights[i];
      let ray=point-lamp.xyz;
      let strength=max(0.0,1.0-dot(ray,ray)/max(0.001,lamp.w*lamp.w));
      let hue=select(vec3f(1.0,0.38,0.085),vec3f(0.16,0.78,1.0),lamp.w<0.0);
      light+=strength*strength*hue;
    }
    // A ram, collision and blast can all light the same panel. Roll them
    // off together so their combined tint cannot clip it to white.
    light/=1.0+max(light.r,max(light.g,light.b));
    colour+=light*(1.0-colour)*(0.14+colour*0.86)*frame.weather.w;
  }
  return vec4f(colour,1.0);
}

struct Vertex {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) tint: vec4f,
  @location(2) mode: vec3f, // kind, reflected, depth
}
const corners=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),
                            vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));

@vertex
fn shard(@builtin(vertex_index) i:u32, @builtin(instance_index) index:u32) -> Vertex {
  let particle=pool[visible[index]];
  let kind=particle.surface.x;
  let age=particle.v.w;
  let phase=age/particle.p.w;
  let turn=age*particle.surface.z+6.28*particle.surface.w;
  let radius=particle.surface.y;
  let reflectY=select(1.0,-1.0,i>=6u);
  let reflected=i>=6u;
  let mirror=vec3f(1.0,reflectY,1.0);
  let centre=frame.clip*vec4f(particle.p.xyz*mirror,1.0);
  let size=frame.screen.zw;
  var offset=vec2f(0.0);
  var tint=vec4f(0.0);
  let corner=corners[i%6u];
  let radiusPx=clamp(size.y*radius/max(0.24,centre.w),0.63,21.0);
  let fade=(1.0-smoothstep(0.45,1.0,phase))*(1.0-smoothstep(60.0,120.0,centre.w));
  if(kind>=4.0) {
    // Rotating shard with a narrow sky catch.
    let u=vec2f(cos(turn),sin(turn));
    let v=vec2f(-u.y,u.x);
    let glint=pow(abs(cos(0.7*turn)),20.0);
    offset=radiusPx*(corner.x*u*1.4+v*(corner.y*(0.18+0.60*abs(sin(turn*0.61)))+corner.x*0.32));
    let wood=vec3f(0.71,0.36,0.12);
    let stone=vec3f(0.42,0.24,0.14);
    let glass=vec3f(0.23,0.38,0.49)+glint*vec3f(0.88,0.95,1.0);
    let hue=select(select(wood,stone,kind==5.0),glass,kind==6.0);
    tint=vec4f(hue,(0.55+0.3*glint)*fade);
  } else {
    let shutter=min(frame.weather.y,age);
    let trail=(particle.v.xyz*mirror-frame.motion.xyz)*shutter;
    let tail=frame.clip*vec4f(particle.p.xyz*mirror-trail,1.0);
    let axis=(centre.xy/centre.w-tail.xy/max(0.2,tail.w))*size*0.5;
    let dist=length(axis);
    let tangent=select(vec2f(0.0,1.0),axis/max(0.001,dist),dist>0.001);
    let normal=vec2f(-tangent.y,tangent.x);
    let width=radiusPx*(1.45-0.56*phase);
    let extent=min(dist,0.09*size.y);
    offset=normal*width*corner.y+tangent*(corner.x*width+0.5*(corner.x-1.0)*extent);
    var hue=vec3f(1.0,0.37,0.035)+vec3f(0.0,0.53,0.48)*pow(1.0-phase,4.0);
    var alpha=0.89;
    if(kind==2.0){hue=vec3f(0.77,0.88,0.95);alpha=0.17;}
    if(kind==3.0){hue=vec3f(0.36,0.90,1.0);alpha=0.69;}
    tint=vec4f(hue,alpha*fade);
  }
  var clip=vec4f(centre.xy+2.0*offset*centre.w/size,0.5*centre.w,centre.w);
  if(reflected) {
    tint.a*=0.35*frame.weather.x;
    if(kind>=2.0 && kind!=3.0){clip=vec4f(2.0,2.0,1.0,1.0);}
  }
  return Vertex(clip,corner,tint,vec3f(kind,select(0.0,1.0,reflected),centre.w));
}

@fragment
fn debris(v: Vertex) -> @location(0) vec4f {
  let uv=v.clip.xy/frame.screen.zw;
  let z=depthAt(uv);
  let depth=v.mode.z;
  let allowance=0.07+depth*0.019;
  var alpha=v.tint.a;
  if(v.mode.y>0.5) {
    // A mirrored point only belongs on a visible patch of the wet road.
    let hit=worldAt(uv,z);
    if(abs(hit.y)>0.11 || z>depth+allowance){discard;}
  } else {
    if(z<depth-allowance){discard;}
    alpha*=smoothstep(-allowance,0.0,z-depth);
  }
  if(v.mode.x<4.0){
    alpha*=max(0.0,1.0-v.uv.y*v.uv.y)*(0.72+0.28*v.uv.x);
  } else if(v.mode.x==6.0 && v.uv.x+0.55*v.uv.y>0.74){ discard; }
  return vec4f(v.tint.rgb,alpha);
}
