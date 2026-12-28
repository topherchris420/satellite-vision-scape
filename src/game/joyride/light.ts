import * as T from "three";
import { heading, path } from "./course";
import { SKIRT } from "./craters";
import type { JoyrideState } from "./model";

/** The most holes one view can cut. Craters are dug a hundred metres apart. */
const PITS = 8;

/**
 * Light and damage that every ground shader reads: where the road is gone,
 * what stands between it and the sun, and what is burning nearby. One set of
 * uniforms is shared by reference, so the road, the dirt and the crater walls
 * can never disagree.
 */
export function groundLight() {
  const uniforms = {
    /** x, s, radius and the phase of its ragged edge. */
    pits: new T.Uniform(Array.from({ length: PITS }, () => new T.Vector4())),
    /** World x and z, then the sine and cosine of the road's heading there. */
    pitAt: new T.Uniform(Array.from({ length: PITS }, () => new T.Vector4())),
    pitCount: new T.Uniform(0),
    /** Blurred depths of what the sun sees: the mean, then the spread. */
    shadowMap: new T.Uniform<T.Texture | null>(null),
    shadowMatrix: new T.Uniform(new T.Matrix4()),
    /** How much direct sun is left to block. 0 also stands for no shadow map. */
    shadowPower: new T.Uniform(0),
    /** A blast: where it is, and how bright. */
    flash: new T.Uniform(new T.Vector4()),
    /** The searchlight's lamp and power, then the unit vector it points along. */
    beam: new T.Uniform(new T.Vector4()),
    beamAxis: new T.Uniform(new T.Vector3(0, -1, 0)),
  };
  const at = new T.Vector3();
  return {
    uniforms,
    /** Cut the holes nearest the car. */
    dig(state: JoyrideState) {
      const { s } = state.car;
      let n = 0;
      for (let i = state.craters.length - 1; i >= 0 && n < PITS; i--) {
        const c = state.craters[i];
        if (c.s < s - 90 || c.s > s + 330) continue;
        const a = heading(c.s);
        path(c.s, c.x, 0, at);
        uniforms.pits.value[n].set(c.x, c.s, c.radius, c.s * 1.7 + c.x * 2.3);
        uniforms.pitAt.value[n].set(at.x, at.z, Math.sin(a), Math.cos(a));
        n++;
      }
      uniforms.pitCount.value = n;
    },
  };
}
export type GroundLight = ReturnType<typeof groundLight>;

/** craterReach() from craters.ts, for the fragment shader. A test holds the two together. */
export const REACH_GLSL = `
  float craterReach(vec4 pit, float ds, float dx){
    float d=length(vec2(ds,dx));
    if(d>=pit.z*${(SKIRT * 1.18).toFixed(4)}) return ${SKIRT.toFixed(2)};
    float a=atan(ds,dx), w=pit.w;
    return d/(pit.z*(1.+.09*sin(3.*a+w)+.05*sin(5.*a-1.9*w)+.03*sin(11.*a+.7*w)));
  }`;

export const GROUND_GLSL = `
  uniform vec4 pits[${PITS}],pitAt[${PITS}];
  uniform int pitCount;
  uniform sampler2D shadowMap;
  uniform mat4 shadowMatrix;
  uniform float shadowPower;
  uniform vec4 flash,beam;
  uniform vec3 beamAxis;
  ${REACH_GLSL}
  float dither(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
  // How much of the sun's disc is visible. Search for what blocks it first:
  // the further off the blocker, the wider the soft edge of its shadow.
  float sunlight(vec3 world){
    #ifdef SOFT_SHADOW
      if(shadowPower<=0.) return 1.;
      vec4 c=shadowMatrix*vec4(world,1.);
      vec3 p=c.xyz/c.w;
      vec2 rim=smoothstep(vec2(.5),vec2(.44),abs(p.xy-.5));
      float inside=rim.x*rim.y;
      if(inside<=0.||p.z>=1.) return 1.;
      float turn=dither(gl_FragCoord.xy)*6.2831853;
      vec2 wide=vec2(SHADOW_ASPECT,1.);
      float found=0.,gap=0.;
      for(int i=0;i<7;i++){
        float k=float(i)+.5, r=sqrt(k/7.)*.020, a=k*2.3999632+turn;
        float z=texture2D(shadowMap,p.xy+vec2(cos(a),sin(a))*r*wide).r;
        if(z<p.z-.0012){found+=1.;gap+=p.z-z;}
      }
      if(found<1.) return 1.;
      float soft=clamp(gap/found*.085,.0006,.020);
      float lit=0.;
      for(int i=0;i<13;i++){
        float k=float(i)+.5, r=sqrt(k/13.)*soft, a=k*2.3999632+turn;
        // Mean depth and its spread: how likely is it that the sun gets past?
        vec2 m=texture2D(shadowMap,p.xy+vec2(cos(a),sin(a))*r*wide).rg;
        float d=max(0.,p.z-.0012-m.x), v=max(m.y*m.y,1.5e-6);
        lit+=smoothstep(.28,1.,v/(v+d*d));
      }
      return mix(1.,lit/13.,inside);
    #else
      return 1.;
    #endif
  }
  // What a blast and the searchlight add to a surface.
  vec3 flares(vec3 world, vec3 n, float bump){
    vec3 sum=vec3(0.);
    if(flash.w>0.){
      vec3 d=flash.xyz-world; float q=dot(d,d);
      sum+=vec3(1.,.47,.14)*flash.w*(.25+.75*max(0.,dot(n,d)*inversesqrt(q)))/(1.+q*.055);
    }
    if(beam.w>0.){
      vec3 d=world-beam.xyz; float q=length(d);
      float edge=dot(d/q,beamAxis);
      float spot=smoothstep(.9905,.9965,edge)+.10*smoothstep(.93,.995,edge);
      sum+=vec3(.80,.92,1.)*beam.w*spot*(.4+.6*max(0.,-dot(n,d)/q))*bump;
    }
    return sum;
  }`;

/** Shared by the road, the dirt and the crater walls. `aspect` is the shadow map's height over its width in metres. */
export const shadowDefines = (soft: boolean, aspect: number) =>
  soft ? { SOFT_SHADOW: 1, SHADOW_ASPECT: aspect.toFixed(4) } : {};
