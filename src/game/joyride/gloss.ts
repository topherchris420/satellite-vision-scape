import * as T from "three";
import { GATES, heading, path, STREET } from "./course";
import type { Rider } from "./model";

const { lamp, fin, rib, rail } = STREET;
const f = (v: number) => v.toFixed(3);

/**
 * The street in the car's paint. A sky alone leaves enamel looking like
 * plastic: what tells the eye it is polished is the lights sliding over it.
 *
 * The lamps, the work lights and the ribs of the steel frames repeat at fixed steps
 * along the road, so a reflected ray can be carried to where each stands and
 * asked what is there. That costs a few sums a pixel. It needs no second look
 * at the world, and it moves as smoothly as the car does.
 */
const STREET_GLSL = /* glsl */ `
uniform vec4 street;
uniform vec3 streetAt;
uniform vec2 streetGate;
uniform vec3 streetHaze, streetStorm, streetNeon;
const vec3 JR_COOL=vec3(.58,.80,1.), JR_WORK=vec3(1.,.80,.52), JR_AMBER=vec3(1.,.42,.12);
// World to street: across to the right, up, and along.
vec3 jrTurn(vec3 v){return vec3(v.x*street.w+v.z*street.z,v.y,v.x*street.z-v.z*street.w);}
vec3 jrPlace(){
  vec3 w=cameraPosition-(vec4(vViewPosition,0.)*viewMatrix).xyz;
  return jrTurn(vec3(w.x-street.x,w.y,w.z-street.y))+vec3(streetAt.x,0.,streetAt.y);
}
// The share of a pixel, or of a rough patch, that a bar of light fills.
float jrBar(vec2 d, vec2 size, vec2 blur){
  vec2 e=1.-smoothstep(size-blur,size+blur,abs(d));
  vec2 k=min(vec2(1.),size/(blur+.0001));
  return e.x*e.y*k.x*k.y;
}
float jrStep(float s, float gap){return mod(s+gap*.5,gap)-gap*.5;}
vec3 jrMirror(vec3 p, vec3 r, float rough, vec3 was){
  float side=r.x<0.?-1.:1.;
  // Straight up to the height of the lamps, and straight out to the side.
  float up=(${f(lamp.y)}-p.y)/max(r.y,.02), out_=(${f(fin.x)}-side*p.x)/max(abs(r.x),.02);
  float in_=(${f(rib.x)}-side*p.x)/max(abs(r.x),.02);
  vec2 roof=p.xz+r.xz*up, wall=p.yz+r.yz*out_, tube=p.yz+r.yz*in_;
  float edge=p.y+r.y*(${f(rail.x)}-side*p.x)/max(abs(r.x),.02);
  vec2 roofPx=min(fwidth(roof),vec2(6.))+rough*.7*up, wallPx=min(fwidth(wall),vec2(4.))+rough*.7*out_;
  vec2 tubePx=min(fwidth(tube),vec2(3.))+rough*.7*in_;
  float edgePx=min(fwidth(edge),1.)+.03;
  vec3 c=was;
  // The crash rail and the wet road close off the bottom of the sky.
  c=mix(c,streetHaze*.20,1.-smoothstep(${f(rail.y)}-edgePx,${f(rail.y)}+edgePx,edge));
  c=mix(c,streetHaze*.055+vec3(.006,.008,.014),1.-smoothstep(-edgePx,edgePx,edge));
  vec3 tubeTint=side>0.?JR_WORK:JR_COOL;
  float above=smoothstep(.02,.06,r.y);
  vec2 d=vec2(abs(roof.x)-${f(lamp.x)},jrStep(roof.y,${f(lamp.gap)}));
  float lit=jrBar(d,vec2(${f(lamp.wide / 2)},${f(lamp.long / 2)}),roofPx)*15.+.55/(1.+dot(d,d)*1.4);
  c+=(roof.x>0.?JR_COOL:JR_AMBER)*lit*above*exp(-up*up*.0005);
  d=vec2(wall.x-${f(fin.y)},jrStep(wall.y-${f(fin.first)},${f(fin.gap)}));
  lit=jrBar(d,vec2(${f(fin.tall / 2)},${f(fin.long / 2)}),wallPx)*7.+.30/(1.+dot(d,d)*.9);
  c+=JR_WORK*lit*step(0.,wall.x)*exp(-out_*out_*.0006);
  // Ribs stand only where there is a tunnel.
  vec2 here=smoothstep(vec2(streetGate.x-1.),vec2(streetGate.x),vec2(roof.y,tube.y))
    *(1.-smoothstep(vec2(streetGate.y),vec2(streetGate.y+1.),vec2(roof.y,tube.y)));
  d=vec2(tube.x-${f(rib.y)},jrStep(tube.y-streetGate.x,${f(rib.gap)}));
  c+=tubeTint*jrBar(d,vec2(${f(rib.tall / 2)},${f(rib.long / 2)}),tubePx)*6.*here.y;
  d=vec2(roof.x,jrStep(roof.y-streetGate.x,${f(rib.gap)}));
  vec3 turn=mod(roof.y-streetGate.x+${f(rib.gap / 2)},${f(rib.gap * 2)})<${f(rib.gap)}?JR_WORK:JR_COOL;
  c+=turn*jrBar(d,vec2(${f(rib.wide / 2)},.17),roofPx)*6.*here.x*above;
  return c;
}
// What the same lights cast on a surface that only scatters.
vec3 jrCast(vec3 p, vec3 n){
  vec3 sum=vec3(0.);
  float ds=-jrStep(p.z,${f(lamp.gap)}), w=1.-ds*ds*${(4 / lamp.gap ** 2).toFixed(6)};
  float df=-jrStep(p.z-${f(fin.first)},${f(fin.gap)}), v=max(0.,1.-df*df*.0025);
  for(int i=0;i<2;i++){
    float side=i==0?-1.:1.;
    vec3 to=vec3(side*${f(lamp.x)}-p.x,${f(lamp.y)}-p.y,ds);
    float q=dot(to,to);
    sum+=(side>0.?JR_COOL:JR_AMBER)*max(0.,dot(n,to)*inversesqrt(q)+.12)*w*w*92./q;
    to=vec3(side*${f(fin.x)}-p.x,${f(fin.y)}-p.y,df); q=dot(to,to);
    sum+=JR_WORK*max(0.,dot(n,to)*inversesqrt(q)+.12)*v*v*44./q;
  }
  // Its own neon comes up at it off the road.
  sum+=streetNeon*max(0.,.62-n.y)*exp(-p.y*3.4)*1.5;
  float within=smoothstep(streetGate.x-5.,streetGate.x+1.,p.z)*(1.-smoothstep(streetGate.y-1.,streetGate.y+5.,p.z));
  float pass=.62+.38*cos((p.z-streetGate.x)*${f((Math.PI * 2) / rib.gap)});
  sum+=within*pass*(JR_WORK*max(0.,n.x+.1)+JR_COOL*max(0.,.1-n.x)+(JR_WORK+JR_COOL)*.22*max(0.,n.y))*1.5;
  return sum;
}
`;

const SHADE_GLSL = /* glsl */ `#include <lights_fragment_maps>
#if defined( RE_IndirectSpecular )
{
  vec3 jrAt=jrPlace();
  #ifdef USE_CLEARCOAT
    vec3 jrFace=geometryClearcoatNormal;
    float jrRough=material.clearcoatRoughness;
  #else
    vec3 jrFace=geometryNormal;
    float jrRough=material.roughness;
  #endif
  vec3 jrOut=jrTurn(transformDirectionByInverseViewMatrix(reflect(-geometryViewDir,jrFace),viewMatrix));
  // Leather and carpet have a roof over them; so does anything too rough to show a shape.
  float jrOpen=smoothstep(.25,.85,vShade);
  float jrKeen=jrOpen*(1.-smoothstep(.22,.5,jrRough));
  #ifdef USE_CLEARCOAT
    // Waxed for the occasion: one coat of lacquer alone gives back too little to see at speed.
    clearcoatRadiance=mix(clearcoatRadiance,jrMirror(jrAt,jrOut,jrRough,clearcoatRadiance)*1.7,jrKeen);
  #else
    radiance=mix(radiance,jrMirror(jrAt,jrOut,jrRough,radiance),jrKeen);
  #endif
  // Ground metal under lacquer scatters lamplight much as pigment does. Polished metal does not.
  reflectedLight.directDiffuse+=diffuseColor.rgb*(1.-metalnessFactor*(1.-.72*smoothstep(.2,.34,roughnessFactor)))*RECIPROCAL_PI*jrOpen
    *jrCast(jrAt,jrTurn(transformDirectionByInverseViewMatrix(geometryNormal,viewMatrix)))*(.4+.6*streetStorm.y);
}
#endif`;

/** The tunnel ahead of the car, or the one it is in. */
export const nextGate = (s: number) => GATES.find(([, end]) => end > s - 12) ?? GATES.at(-1)!;

/**
 * Teaches a car's own materials about the street. Returns what to call when the
 * car has moved. Its `teach` shows other cars' paint the same street.
 */
export function gloss(
  car: T.Object3D,
  air: { haze: T.Color; storm: T.Vector3 },
  neon = new T.Color(0),
) {
  const uniforms = {
    /** Where the car is, then the sine and cosine of the road's heading there. */
    street: new T.Uniform(new T.Vector4(0, 0, 0, 1)),
    /** The same place as metres across and along. */
    streetAt: new T.Uniform(new T.Vector3()),
    streetGate: new T.Uniform(new T.Vector2(-99, -98)),
    streetHaze: new T.Uniform(air.haze),
    streetStorm: new T.Uniform(air.storm),
    streetNeon: new T.Uniform(neon),
  };
  /** `own` is the car that wears the neon. */
  function teach(material: T.MeshStandardMaterial, own = false) {
    const before = material.onBeforeCompile;
    const key = material.customProgramCacheKey.bind(material);
    material.onBeforeCompile = (shader, gl) => {
      before.call(material, shader, gl);
      Object.assign(shader.uniforms, uniforms);
      if (!own) shader.uniforms.streetNeon = new T.Uniform(new T.Color(0));
      shader.fragmentShader = shader.fragmentShader
        // After the car's own declarations, which it reads.
        .replace("void main() {", `${STREET_GLSL}\nvoid main() {`)
        .replace("#include <lights_fragment_maps>", SHADE_GLSL);
    };
    material.customProgramCacheKey = () => key() + "|street";
    material.needsUpdate = true;
  }
  const found = new Set<T.MeshStandardMaterial>();
  car.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [])
      if (m instanceof T.MeshStandardMaterial) found.add(m);
  });
  for (const material of found) teach(material, true);
  const at = new T.Vector3();
  const move = (r: Rider) => {
    path(r.s, r.x, 0, at);
    const a = heading(r.s);
    uniforms.street.value.set(at.x, at.z, Math.sin(a), Math.cos(a));
    uniforms.streetAt.value.set(r.x, r.s, 0);
    uniforms.streetGate.value.fromArray(nextGate(r.s));
  };
  return Object.assign(move, { teach });
}
