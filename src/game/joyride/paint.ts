import * as T from "three";
import { bodyColour, entry, SHOP, type Look, type Rgb } from "./catalog";

/**
 * Finishes and liveries, drawn in the Mustang's own paint shader. Everything is
 * placed by where a point sits on the undamaged car, so a stripe runs on from
 * panel to panel, over whatever is bolted to them, and bends with the metal.
 */
const LIVERY_GLSL = /* glsl */ `
uniform vec3 jlAccent, jlFlipTo;
// Ground metal, flake, colour shift, mirror.
uniform vec4 jlCoat;
uniform int jlLivery;
uniform float jlBeads;
float jlIn(float d){float w=max(fwidth(d),.0003);return smoothstep(-w,w,d);}
float jlHash(float n){return fract(sin(n*91.17)*4375.85);}
float jlTooth(float v){return abs(fract(v)-.5);}
// How much of the accent is here, and how hot it burns.
vec2 jlDraw(vec3 p, vec3 n){
  float side=smoothstep(.62,.74,abs(n.x));
  float a=abs(p.x);
  // The same pattern folded over the shoulder of the car.
  vec2 q=vec2(p.z,abs(n.x)>.68?p.y:.93+.913-a);
  if(jlLivery==1) return vec2(jlIn(min(a-.052,.232-a))*(1.-side),0.);
  if(jlLivery==2) return vec2(max(jlIn(min(p.x-.17,.45-p.x)),jlIn(min(p.x-.478,.494-p.x)))*(1.-side),0.);
  if(jlLivery==3) return vec2(max(jlIn(min(p.y-.31,.395-p.y)),jlIn(min(p.y-.408,.42-p.y)))*side,0.);
  if(jlLivery==4){
    float h=mix(.5,.76,smoothstep(1.7,-1.9,p.z))-p.y;
    return vec2(max(jlIn(h),jlIn(min(h+.036,-.022-h))),0.);
  }
  if(jlLivery==5){
    vec2 g=vec2(p.z,q.y)/.058; g.x+=.5*mod(floor(g.y),2.);
    float r=.76*smoothstep(1.35,-1.7,p.z+.5*(q.y-.6));
    return vec2(jlIn((r-length(fract(g)-.5))*.058)*step(.02,r),0.);
  }
  if(jlLivery==6){
    float one=jlTooth(q.x*.52+q.y*.93)-.25, two=jlTooth(q.x*-.83+q.y*1.37+.31)-.27, three=jlTooth(q.x*1.31+q.y*.38+.13)-.2;
    float d=one*two>0.?min(abs(one),abs(two)):-min(abs(one),abs(two));
    d=three>.0?min(d,three*.9+.02):-min(max(d,-.06),.06);
    return vec2(jlIn(d),0.);
  }
  if(jlLivery==7){
    float back=2.16-p.z;
    float v=q.y*4.6+.24*sin(back*3.9)+.10*sin(back*8.3+1.7);
    float cell=floor(v), t=1.-abs(fract(v)-.5)*2.;
    float reach=.42+(.55+1.15*jlHash(cell+3.))*pow(t,1.35);
    float d=(reach-back)*.35;
    return vec2(jlIn(d),smoothstep(.0,.55,d+.12)*jlIn(d-.018));
  }
  return vec2(0.);
}
float jlMask=0.;
`;

const COLOUR_GLSL = /* glsl */ `#include <map_fragment>
{
  float face=saturate(abs(dot(normalize(vNormal),normalize(vViewPosition))));
  diffuseColor.rgb=mix(diffuseColor.rgb,jlFlipTo,jlCoat.z*(1.-smoothstep(.22,.86,face)));
  if(jlLivery>0){
    vec2 on=jlDraw(vRest,vRestNormal);
    jlMask=on.x;
    vec3 ink=mix(jlAccent,min(jlAccent*1.35+vec3(.22,.13,.02),vec3(.95)),on.y);
    diffuseColor.rgb=mix(diffuseColor.rgb,ink,on.x);
  }
}`;

const COAT_GLSL = /* glsl */ `
{
  float clean=(1.-muDust)*(1.-.85*jlMask);
  metalnessFactor=max(metalnessFactor,jlCoat.x*clean);
  // Each flake lies at its own angle. Too far off to see one, they add up to the metal alone.
  float px=length(fwidth(vRest));
  vec3 lie=(muHash3(floor(vRest*820.))-.5)*(1.-smoothstep(.4,1.2,px*820.))
    +.7*(muHash3(floor(vRest*310.))-.5)*(1.-smoothstep(.4,1.3,px*310.));
  normal=normalize(normal+lie*jlCoat.y*clean);
  #if defined(USE_CLEARCOAT) && defined(JL_BEADS)
    // Rain stands on wax.
    float bead=max(muDrops(vRest*74.,.62,px*74.),.6*muDrops(vRest.yzx*151.+3.,.8,px*151.));
    clearcoatNormal=muBump(clearcoatNormal,-vViewPosition,bead*jlBeads*.0021*(1.-smoothstep(3.,8.5,vViewPosition.z)));
  #endif
}
#include <lights_physical_fragment>`;

const MIRROR_GLSL = /* glsl */ `
#if defined(USE_CLEARCOAT) && defined(RE_IndirectSpecular)
  // Plated panels show the street itself, not a tint of it.
  radiance=mix(radiance,clearcoatRadiance,jlCoat.w*(1.-jlMask)*(1.-muDust));
#endif
#include <lights_fragment_end>`;

const linear = ([r, g, b]: Rgb) => new T.Color().setRGB(r, g, b, T.LinearSRGBColorSpace);

/** The colour a flip paint turns to at its edges: a third of the way round the wheel. */
export function flipped(rgb: Rgb): T.Color {
  const hsl = { h: 0, s: 0, l: 0 };
  linear(rgb).getHSL(hsl);
  // White and black have no hue of their own to turn from.
  const grey = hsl.s < 0.12;
  return new T.Color().setHSL(
    grey ? 0.58 : (hsl.h + 0.3) % 1,
    Math.max(0.78, hsl.s),
    Math.min(0.62, Math.max(0.34, hsl.l)),
  );
}

/** Patches a car's paint. Returns what to call with a new look, and with the rain. */
export function paintwork(material: T.MeshPhysicalMaterial, lite: boolean) {
  const uniforms = {
    jlAccent: new T.Uniform(new T.Color()),
    jlFlipTo: new T.Uniform(new T.Color()),
    jlCoat: new T.Uniform(new T.Vector4()),
    jlLivery: new T.Uniform(0),
    jlBeads: new T.Uniform(0),
  };
  if (!lite) material.defines = { ...material.defines, JL_BEADS: 1 };
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, gl) => {
    before.call(material, shader, gl);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `${LIVERY_GLSL}\nvoid main() {`)
      .replace("#include <map_fragment>", COLOUR_GLSL)
      .replace("#include <lights_physical_fragment>", COAT_GLSL)
      .replace("#include <lights_fragment_end>", MIRROR_GLSL);
  };
  material.customProgramCacheKey = () => key() + "|livery";
  material.needsUpdate = true;
  return {
    dress(look: Look) {
      const rgb = bodyColour(look);
      const f = entry("finish", look.finish);
      material.color.copy(linear(rgb));
      material.roughness = f.rough;
      material.clearcoatRoughness = f.coat;
      uniforms.jlAccent.value.copy(linear(entry("accent", look.accent).rgb));
      uniforms.jlFlipTo.value.copy(flipped(rgb));
      uniforms.jlCoat.value.set(f.metal, f.flake, f.flip, f.mirror);
      uniforms.jlLivery.value = SHOP.livery.findIndex((l) => l.id === look.livery);
    },
    rain(amount: number) {
      uniforms.jlBeads.value = amount;
    },
  };
}
