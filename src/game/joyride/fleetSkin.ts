import * as T from "three";
import { anchor } from "../vehicles/softbody/lattice";
import type { WreckKind } from "./model";
import { CARS, hubShift, newFrame, SHELL, SECTORS, type Frame } from "./structure";

/** A row of the vertex texture holds one car. After the shell offsets,
 * each spindle gets a position and angle, alignment and pressure, then
 * a strip of rim and tread measurements in rotating coordinates. */
const STRIDE = 2 + SECTORS;
const WIDTH = SHELL + 6 * STRIDE;
const shell = Array.from({ length: SHELL }, (_, i) => i);
const hub = new T.Vector3();
export function frameTexture(rows: number) {
  const data = new Float32Array(rows * WIDTH * 4);
  const map = new T.DataTexture(data, WIDTH, rows, T.RGBAFormat, T.FloatType);
  map.needsUpdate = true;
  function write(row: number, f: Frame) {
    let index = row * WIDTH * 4;
    for (let i = 0; i < SHELL; i++) {
      data[index++] = f.offset[i * 3];
      data[index++] = f.offset[i * 3 + 1];
      data[index++] = f.offset[i * 3 + 2];
      data[index++] = f.net.damage[i];
    }
    for (const w of f.wheels) {
      hubShift(f, w, hub);
      data[index++] = hub.x;
      data[index++] = hub.y;
      data[index++] = hub.z;
      data[index++] = w.angle;
      data[index++] = w.toe;
      data[index++] = w.camber;
      data[index++] = w.pressure;
      data[index++] = CARS[f.kind].track * w.side;
      for (let k = 0; k < SECTORS; k++) {
        data[index++] = w.radial[k];
        data[index++] = w.lateral[k];
        data[index++] = w.rubber[k];
        data[index++] = w.shear[k];
      }
    }
  }
  return { map, write };
}

/** Four nearest neighbours in one vec4 to fit within WebGL 2's sixteen
 * guaranteed vertex attributes, including the instance matrix and colour. */
export function bindFrame(g: T.BufferGeometry, kind: WreckKind) {
  const p = g.getAttribute("position");
  const points = Float32Array.from(p.array);
  for (let i = 1; i < points.length; i += 3) points[i] -= CARS[kind].lift;
  const { node, weight } = anchor(points, newFrame(kind).net, shell, 4);
  const pairs = Float32Array.from(node, (k, i) => k + weight[i] * 0.5);
  g.setAttribute("supports", new T.BufferAttribute(pairs, 4));
}

export const FRAME_GLSL = /* glsl */ `
attribute vec4 supports;
uniform highp sampler2D frameMap;
vec4 partAt(int i) {
  return texelFetch(frameMap,ivec2(i,int(iState.y)-1),0);
}
vec4 surfaceLoad(){
  vec4 response=vec4(0.);
  for(int k=0;k<4;k++) response+=partAt(int(supports[k]))*(2.*fract(supports[k]));
  return response;
}
int bearing(){ return ${SHELL}+(int(hub.z)-1)*${STRIDE}; }
vec2 swing(vec2 p,float a){
  float co=cos(a),si=sin(a);
  return vec2(co*p.x-si*p.y,si*p.x+co*p.y);
}
vec3 alignWheel(vec3 d,float spin,vec2 lean){
  d.yz=swing(d.yz,spin);
  d.xy=swing(d.xy,lean.y);
  d.xz=swing(d.xz,-lean.x);
  return d;
}
vec3 wheelNormal(vec3 n){
  if(iState.y<1.) return alignWheel(n,iState.w,vec2(0.));
  int k=bearing();
  return alignWheel(n,partAt(k).w,partAt(k+1).xy);
}
vec3 wheelPoint(vec3 p){
  if(iState.y<1.) return vec3(p.x,hub.xy+swing(p.yz-hub.xy,iState.w));
  float gone=mod(floor(iFate.y/exp2(hub.z-1.)),2.);
  if(gone>.5) return vec3(0.);
  int k=bearing();
  vec4 centre=partAt(k), alignment=partAt(k+1);
  vec3 pivot=vec3(alignment.w,hub.xy);
  vec3 d=p-pivot;
  float r=length(d.yz);
  if(r>.01){
    float angle=fract(1.+atan(d.z,d.y)/6.28318530718)*${SECTORS}.;
    int u=int(angle)%${SECTORS},v=(u+1)%${SECTORS};
    vec4 profile=mix(partAt(k+2+u),partAt(k+2+v),fract(angle));
    float rim=smoothstep(.29,.64,r/hub.x), tread=smoothstep(.66,1.,r/hub.x);
    float loss=profile.x*rim*(1.-.32*tread)+tread*profile.z;
    d.yz*=max(.42,1.-loss/r);
    d.x+=profile.y*rim+tread*(profile.w+sign(d.x)*profile.z*.27);
  }
  return pivot+centre.xyz+alignWheel(d,centre.w,alignment.xy);
}
`;
