import * as T from "three";
import { SLOT } from "../vehicles/mustang/geometry";
import { blades, stroke, wipePhase, wiperRig } from "./blades";

/** One pass on the actual glass. Invert the sinusoidal sweep at each
 * radius to find the last upstroke and downstroke through this point.
 * The quadratic fits the parked blade, including the bow at the ends.
 * No history texture to lose on resizing, a camera change or a seek. */
const film = /* glsl */ `
uniform vec3 screenRain; // seconds, phase, water flux
float cleared(vec2 q, vec2 spindle, float arc, vec2 radius, vec3 parked) {
  vec2 spoke=vec2(spindle.x-q.x,q.y-spindle.y);
  float r=length(spoke);
  if(r<radius.x || r>radius.y || spoke.y<=0.)return 1.;
  float angle=atan(spoke.y,spoke.x)-asin(clamp(dot(parked,vec3(r,1.,1./r)),0.,1.));
  float across=angle/arc;
  float up=acos(clamp(1.-2.*across,-1.,1.))*.15915494;
  float age=min(fract(screenRain.y-up),fract(screenRain.y+up));
  float inside=smoothstep(-.012,.006,min(across,1.-across))
    *smoothstep(0.,.008,min(r-radius.x,radius.y-r));
  return mix(1.,age,inside);
}
// Each cell has a different arrival, size, adhesion and lifetime. Large
// drops creep up the raked glass in the slipstream. The rim catches light.
float waterBead(vec2 q, float age, float clock, float px){
  vec2 cell=floor(q);
  float seed=muHash(vec3(cell,34.1));
  float cycle=clock*(.61+.79*seed)+muHash(vec3(cell,17.2));
  float t=fract(cycle);
  vec3 id=vec3(cell,floor(cycle)+7.);
  float size=muHash(id+5.);
  float wait=.035+.56*muHash(id+34.);
  float wet=age*screenRain.z;
  float appear=smoothstep(0.,.052,t)*(1.-smoothstep(.72,1.,t));
  float amount=smoothstep(wait-.035,wait+.03,wet)*appear;
  vec2 p=fract(q)-.5+.39*(vec2(muHash(id),muHash(id+17.))-.5);
  p.y-=size*(t*t-.5)*.22;
  p.y*=1.-.25*size*t;
  float r=(.054+.127*size)*sqrt(amount);
  float d=length(p);
  float edge=max(.022,.56*px);
  return (1.-smoothstep(r-edge,r+edge,d))*(.45+.55*max(0.,1.-d*d/max(.0001,r*r)))
    *min(1.,r/edge);
}
float screenDrops(vec3 p) {
  vec2 at=vec2(p.x,dot(p.yz-vec2(.962,.868),vec2(.491068,-.871121)));
  float age=min(cleared(at,vec2(${blades[0].x},${blades[0].y}),${blades[0].arc},vec2(.113,.528),vec3(.28594,-.20906,.12661)),
    cleared(at,vec2(${blades[1].x},${blades[1].y}),${blades[1].arc},vec2(.076,.542),vec3(.17056,.05739,.06882)));
  float px=length(fwidth(at));
  float bead=waterBead(at*46.,age,screenRain.x,px*46.);
  float mist=waterBead(at*107.+3.6,age,screenRain.x*1.91,px*107.);
  return max(bead,.56*mist);
}
`;

const gradient = /* glsl */ `
#include <normal_fragment_maps>
if(screenRain.z>0. && vRest.z>.16 && vRest.z<.9 && vRest.y+.55*vRest.z>1.27){
  float water=screenDrops(vRest);
  normal=muBump(normal,-vViewPosition,.0027*water);
  diffuseColor.a=mix(diffuseColor.a,.53,water);
  roughnessFactor=mix(roughnessFactor,.075,water);
}
`;

/** The one clear material also covers lights and dashboard instruments.
 * A plane above the gauges keeps drops on the outer glass. */
export function windscreen(car: T.Group) {
  const body = car.getObjectByName("body") as T.Mesh;
  const glass = body.children.find(
    (o) => o instanceof T.Mesh && Array.isArray(o.material) && o.material[SLOT.glass]?.visible,
  ) as T.Mesh;
  const pane = (glass.material as T.Material[])[SLOT.glass];
  const rain = new T.Uniform(new T.Vector3());
  const compile = pane.onBeforeCompile,
    key = pane.customProgramCacheKey.bind(pane);
  pane.onBeforeCompile = (shader, gl) => {
    compile.call(pane, shader, gl);
    shader.uniforms.screenRain = rain;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", film + "\nvoid main() {")
      .replace("#include <normal_fragment_maps>", gradient);
  };
  pane.customProgramCacheKey = () => key() + "|windscreen";
  pane.needsUpdate = true;
  const move = wiperRig(body.geometry);
  return (time: number, flux: number) => {
    const phase = wipePhase(time);
    rain.value.set(time, phase, flux);
    move(flux > 0 ? stroke(phase) : 0);
  };
}
