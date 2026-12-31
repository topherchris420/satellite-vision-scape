import * as T from "three";
import type { GroundLight } from "./light";
import type { Streak } from "./speed";
import { SUN } from "./sunset";

/** Something with a motion of its own: where it is, and the box it fills in its own frame. */
export interface Mover {
  root: T.Object3D;
  centre: T.Vector3;
  half: T.Vector3;
}

/** One exposure: what the film has to know beyond the scene itself. */
export interface Shot {
  /** Race time since the last frame, in seconds. 0 while it stands still. */
  dt: number;
  speed: number;
  streak: Streak;
  /** Rain, night and mist. */
  storm: T.Vector3;
  reduced: boolean;
  /** Metres to what the lens is focused on. 0 keeps everything sharp. */
  focus: number;
  /** Carry depth to the WebGPU compositor in the otherwise opaque alpha. */
  packDepth: boolean;
  movers: readonly Mover[];
  /** Where the headlights are and which way they point. */
  lamp: T.Vector3;
  lampAxis: T.Vector3;
}

const MOVERS = 8;
const LEVELS = 5;

const VERTEX = `varying vec2 st;
  void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`;

const DITHER = `float dither(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}`;

/** One pixel that is not a number would be spread by every blur after it. */
const CLEAN = `vec3 clean(vec3 c){return c.r+c.g+c.b<4e4?max(c,vec3(0.)):vec3(0.);}`;

/**
 * Half resolution. Alpha is how much of the sky each point can see. Colour is
 * light scattered towards the camera by the rain in between: sun that gets
 * past the scenery, the searchlight, the headlights and any explosion.
 */
const AIR = `
  varying vec2 st;
  uniform sampler2D depthMap,shadowMap;
  uniform mat4 unproject,cameraWorld,shadowMatrix;
  uniform vec2 pixel;
  uniform vec3 storm,sun,beamAxis,lamp,lampAxis;
  uniform vec4 flash,beam;
  uniform float zoom,shadowPower,frame;
  ${DITHER}
  vec3 at(vec2 p){
    // The middle of a depth sample. Half-resolution centres sit exactly on a
    // seam between two, so lean to one side before rounding.
    p=(floor(p/pixel+.25)+.5)*pixel;
    vec4 v=unproject*vec4(vec3(p,texture2D(depthMap,p).x)*2.-1.,1.);
    return v.xyz/v.w;
  }
  // Light from a narrow beam, seen side on. The nearest approach of two
  // lines stands in for a march, so a thin beam cannot fall between steps.
  float shaft(vec3 eye, vec3 ray, float reach, vec3 from, vec3 axis, float spread, float range){
    vec3 w=eye-from;
    float b=dot(ray,axis), d=dot(ray,w), e=dot(axis,w), k=max(1e-3,1.-b*b);
    float t=clamp((b*e-d)/k,0.,reach);
    float u=clamp(dot(axis,w+ray*t),0.,range);
    float width=.12+spread*u;
    float off=length(w+ray*t-axis*u)/width;
    return exp(-off*off)*(1.-smoothstep(range*.35,range,u))/(width*max(.22,sqrt(k)))
      *smoothstep(-width,width,reach-t+width*.5);
  }
  void main(){
    vec3 p=at(st);
    float depth=-p.z;
    float turn=dither(gl_FragCoord.xy+frame*5.588238);
    float open=1.;
    if(depth<110.){
      vec3 r=at(st+vec2(pixel.x,0.))-p, l=p-at(st-vec2(pixel.x,0.));
      vec3 u=at(st+vec2(0.,pixel.y))-p, d=p-at(st-vec2(0.,pixel.y));
      vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(d.z)?u:d));
      float reach=min(.5*zoom*1.5/depth,.16), sum=0.;
      for(int i=0;i<11;i++){
        float k=(float(i)+turn)/11., a=float(i)*2.3999632+turn*6.2831853;
        vec3 q=at(st+vec2(cos(a)*pixel.x/pixel.y,sin(a))*k*k*reach)-p;
        float s=dot(q,q);
        // What is close and above the surface hides sky. Leave out grazing hits.
        sum+=max(0.,dot(n,q)*inversesqrt(s+1e-5)-.10)*max(0.,1.-s/2.25);
      }
      open=mix(clamp(1.-sum*.235,.12,1.),1.,smoothstep(55.,110.,depth));
    }
    vec3 eye=cameraWorld[3].xyz, ray=(cameraWorld*vec4(p,0.)).xyz;
    float reach=length(ray);
    ray/=reach;
    float day=(1.-storm.y)*(1.-storm.y), thick=.35+.65*storm.x;
    vec3 glow=vec3(0.);
    if(shadowPower>0.&&day>.01){
      float along=min(reach,95.), lit=0.;
      const float STEPS=16.;
      for(float i=0.;i<STEPS;i++){
        float t=(i+turn)/STEPS;
        vec3 q=eye+ray*t*along;
        vec3 c=(shadowMatrix*vec4(q,1.)).xyz;
        vec2 rim=abs(c.xy-.5);
        float past=max(rim.x,rim.y)<.5&&texture2D(shadowMap,c.xy).r<c.z-.002?0.:1.;
        lit+=past*exp(-max(0.,q.y)*.05);
      }
      float face=dot(ray,sun);
      // Drops throw most of the light onwards.
      float phase=.035+.62*pow(max(0.,.5+.5*face),14.)+1.3*pow(max(0.,face),90.);
      glow+=vec3(1.,.56,.27)*day*phase*lit/STEPS*(1.-exp(-along*.012*thick))*1.5;
    }
    if(beam.w>0.) glow+=vec3(.72,.86,1.)*beam.w*thick*.20*shaft(eye,ray,reach,beam.xyz,beamAxis,.085,120.);
    float dark=smoothstep(.25,.9,storm.y);
    if(dark>0.) glow+=vec3(1.,.88,.7)*dark*thick*.030*shaft(eye,ray,reach,lamp,lampAxis,.16,34.);
    if(flash.w>0.){
      // The integral of inverse-square light along the line of sight.
      vec3 w=flash.xyz-eye; float b=dot(w,ray), h=sqrt(max(.6,dot(w,w)-b*b));
      glow+=vec3(1.,.44,.13)*flash.w*thick*.34*(atan((reach-b)/h)+atan(b/h))/h;
    }
    gl_FragColor=vec4(glow,open);
  }`;

/** Take the dither out of the half-resolution pass without smearing across edges. */
const SETTLE = `
  varying vec2 st;
  uniform sampler2D source,depthMap;
  uniform vec2 pixel,plane;
  float far(vec2 p){return plane.x*plane.y/(plane.y-texture2D(depthMap,p).x*(plane.y-plane.x));}
  void main(){
    float here=far(st), total=0.; vec4 sum=vec4(0.);
    for(int y=0;y<4;y++) for(int x=0;x<4;x++){
      vec2 p=st+(vec2(float(x),float(y))-1.5)*pixel;
      float w=max(1e-3,1.-abs(far(p)-here)*6./(1.+here*.35));
      sum+=texture2D(source,p)*w; total+=w;
    }
    gl_FragColor=sum/total;
  }`;

const SHRINK = `
  varying vec2 st;
  uniform sampler2D source;
  uniform vec2 pixel;
  uniform float first;
  ${CLEAN}
  vec3 take(vec2 p){
    vec3 c=min(clean(texture2D(source,p).rgb),vec3(24.));
    if(first>0.){
      float v=max(c.r,max(c.g,c.b));
      // Leave the lamp itself intact. Only its spill rolls off here, before
      // the five additive levels can turn a cluster of lamps into one patch.
      c*=.45*smoothstep(1.,2.,v)/(1.+v*.48);
    }
    return c;
  }
  void main(){
    vec3 c=take(st)*.25;
    c+=(take(st+pixel)+take(st-pixel)+take(st+vec2(pixel.x,-pixel.y))+take(st+vec2(-pixel.x,pixel.y)))*.125;
    c+=(take(st+vec2(pixel.x*2.,0.))+take(st-vec2(pixel.x*2.,0.))+take(st+vec2(0.,pixel.y*2.))+take(st-vec2(0.,pixel.y*2.)))*.0625;
    gl_FragColor=vec4(c,1.);
  }`;

const GROW = `
  varying vec2 st;
  uniform sampler2D source;
  uniform vec2 pixel;
  uniform float gain;
  void main(){
    vec3 c=texture2D(source,st).rgb*.25;
    for(int i=0;i<4;i++){
      float a=float(i)*1.5707963;
      vec2 d=vec2(cos(a),sin(a));
      c+=texture2D(source,st+d*pixel).rgb*.125+texture2D(source,st+vec2(d.x-d.y,d.x+d.y)*pixel).rgb*.0625;
    }
    gl_FragColor=vec4(c*gain,1.);
  }`;

/**
 * The grade, shared with the light path. Colours up to a bright midtone pass
 * unchanged and the rest rolls off like film, so a lamp goes to white through
 * its own hue. Shadows lean to blue and highlights to amber. The result is the
 * square root of the light, the scale the contrast curve works on.
 */
export const GRADE_GLSL = `
  vec3 grade(vec3 c, float night){
    vec3 hot=max(vec3(0.),c-.50);
    c=min(c,vec3(.50))+.50*(1.-exp(-hot*1.55));
    float l=dot(c,vec3(.2126,.7152,.0722));
    vec3 deep=mix(vec3(.90,1.,1.10),vec3(.72,1.03,1.14),night);
    c*=mix(deep,vec3(1.05,1.,.93),smoothstep(.015,.42,l));
    c=mix(vec3(l),c,1.14-.04*night);
    vec3 g=sqrt(clamp(c,0.,1.));
    return mix(g,g*g*(3.-2.*g),.34+.14*night);
  }`;

/** Quantise logarithmic view depth over the first 127 m. Keeping alpha above
 * 1/4 preserves colour precision in browsers with a premultiplied backing store. */
export const LOG_DEPTH = `
  uniform float packDepth;
  float viewAlpha(float metres) {
    return mix(1.,.25+.75*min(1.,log2(1.+metres)/7.),packDepth);
  }`;

const PRINT = `
  varying vec2 st;
  uniform sampler2D scene,depthMap,air,bloom;
  uniform mat4 backWorld,before,into[${MOVERS}],onto[${MOVERS}];
  uniform int movers;
  uniform vec2 pixel,plane;
  uniform float shutter,rush,fringe,most,airy,frame,night,aspect,focus;
  ${DITHER}
  ${CLEAN}
  ${LOG_DEPTH}
  ${GRADE_GLSL}
  float far(vec2 p){return plane.x*plane.y/(plane.y-texture2D(depthMap,p).x*(plane.y-plane.x));}
  /** How far out of focus something this far away is, as a share of the picture's height. */
  float circle(float away){return min(.0135,.0195*abs(1.-focus/away));}
  void main(){
    float z=texture2D(depthMap,st).x, here=far(st);
    float grain=dither(gl_FragCoord.xy+frame*5.588238);
    // A glint can overflow the film. It is only ever as bright as the sun.
    vec3 c=min(clean(texture2D(scene,st).rgb),vec3(90.));
    if(shutter>0.){
      // Where was this point one frame ago? Cars carry theirs along with them.
      vec4 w=backWorld*vec4(vec3(st,z)*2.-1.,1.);
      w/=w.w;
      vec4 old=before*w;
      float open=shutter;
      for(int i=0;i<${MOVERS};i++){
        if(i>=movers) break;
        vec3 q=(into[i]*w).xyz;
        if(all(lessThan(abs(q),vec3(1.)))){
          // Vehicles stay readable however fast the road goes by under them.
          old=onto[i]*vec4(q,1.); open=min(open,.5); break;
        }
      }
      vec2 path=old.w>0.?(st-(old.xy/old.w*.5+.5))*open:vec2(0.);
      float size=length(path);
      path*=min(1.,(.045+.035*min(1.,rush))/max(1e-5,size));
      if(size>length(pixel)*.5){
        // As many samples as the streak is long. The far end of the road,
        // where nothing moves, costs less than it did at a fixed count.
        float taps=clamp(ceil(length(path/pixel)/4.),4.,most);
        // Cheap glass bends red and blue apart, but only near its rim. Along a
        // streak that reads as one end warm and the other cold.
        float split=fringe*smoothstep(.30,.62,length((st-.5)*vec2(min(aspect,1.8)/1.8,1.)));
        vec3 sum=c, total=vec3(1.);
        for(float i=0.;i<taps;i++){
          float k=(i+grain)/taps-.5;
          vec2 p=st+path*k;
          // A car in front keeps its edge: it is not on the road's film.
          vec3 keep=smoothstep(.80,.93,far(p)/here)*(1.+split*vec3(1.7,-.3,-1.7)*k);
          sum+=clean(texture2D(scene,p).rgb)*keep; total+=keep;
        }
        c=sum/total;
      }
    }
    if(focus>0.){
      // Bright points open into discs. What is sharp does not leak into them.
      float own=circle(here);
      vec3 sum=c; float total=1.;
      for(int i=0;i<26;i++){
        float r=sqrt((float(i)+.5)/26.), a=(float(i)+grain)*2.3999632;
        vec2 p=st+vec2(cos(a)/aspect,sin(a))*r*.0135;
        float away=far(p), size=away<here?circle(away):min(circle(away),own);
        float w=smoothstep(0.,.0022,size-r*.0135+.0011);
        vec3 s=clean(texture2D(scene,p).rgb);
        w*=1.+min(3.,max(s.r,max(s.g,s.b)));
        sum+=min(s,vec3(9.))*w; total+=w;
      }
      c=mix(c,sum/total,smoothstep(.0006,.0022,max(own,total>8.?.0022:0.)));
    }
    if(airy>0.){
      vec4 sum=vec4(0.); float total=0.;
      for(int i=0;i<4;i++){
        vec2 p=st+(vec2(mod(float(i),2.),floor(float(i)*.5))-.5)*pixel*2.;
        float weight=1./(.02+abs(far(p)-here)/here);
        sum+=texture2D(air,p)*weight; total+=weight;
      }
      sum/=total;
      // Lamps and signs make their own light. Corners do not darken them.
      float own=smoothstep(.55,1.5,max(c.r,max(c.g,c.b)));
      c*=mix(sum.a,1.,own);
      c+=sum.rgb;
    }
    c+=texture2D(bloom,st).rgb;
    vec2 axis=(st-.5)*vec2(min(aspect,1.8)/1.8,1.);
    c*=1.-(.42+.13*min(1.,rush))*smoothstep(.22,.78,length(axis));
    c=grade(c,night);
    c*=c;
    float l=dot(c,vec3(.2126,.7152,.0722));
    c+=(grain-.5)*.022*sqrt(l+.004)*(1.-.7*l);
    gl_FragColor=vec4(max(c,vec3(0.)),viewAlpha(here));
    #include <colorspace_fragment>
  }`;

/** Null when this device cannot render to floating point. The plain lens takes over. */
export function film(renderer: T.WebGLRenderer, light: GroundLight) {
  if (!renderer.extensions.has("EXT_color_buffer_float")) return null;
  const half = { type: T.HalfFloatType, depthBuffer: false } as const;
  const scene = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    samples: 4,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  const air = new T.WebGLRenderTarget(1, 1, half),
    calm = new T.WebGLRenderTarget(1, 1, half);
  const glow = Array.from({ length: LEVELS }, () => new T.WebGLRenderTarget(1, 1, half));
  const pass = (fragmentShader: string, uniforms: Record<string, unknown>, blend = false) =>
    new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: VERTEX,
      fragmentShader,
      transparent: blend,
      blending: blend ? T.AdditiveBlending : T.NoBlending,
      uniforms: Object.fromEntries(
        Object.entries(uniforms).map(([k, v]) => [
          k,
          v instanceof T.Uniform ? v : new T.Uniform(v),
        ]),
      ),
    });
  const depth = new T.Uniform(scene.depthTexture),
    frame = new T.Uniform(0),
    plane = new T.Uniform(new T.Vector2()),
    pixel = new T.Uniform(new T.Vector2());
  const { shadowMap, shadowMatrix, shadowPower, flash, beam, beamAxis } = light.uniforms;
  const airPass = pass(AIR, {
    depthMap: depth,
    shadowMap,
    shadowMatrix,
    shadowPower,
    flash,
    beam,
    beamAxis,
    unproject: new T.Matrix4(),
    cameraWorld: new T.Matrix4(),
    pixel,
    storm: new T.Vector3(),
    sun: SUN,
    lamp: new T.Vector3(),
    lampAxis: new T.Vector3(),
    zoom: 1,
    frame,
  });
  const settle = pass(SETTLE, {
    source: air.texture,
    depthMap: depth,
    pixel: new T.Vector2(),
    plane,
  });
  const shrink = pass(SHRINK, { source: null, pixel: new T.Vector2(), first: 0 });
  const grow = pass(GROW, { source: null, pixel: new T.Vector2(), gain: 1 }, true);
  const matrices = () => Array.from({ length: MOVERS }, () => new T.Matrix4());
  const print = pass(PRINT, {
    scene: scene.texture,
    depthMap: depth,
    air: calm.texture,
    bloom: glow[0].texture,
    backWorld: new T.Matrix4(),
    before: new T.Matrix4(),
    into: matrices(),
    onto: matrices(),
    movers: 0,
    pixel,
    plane,
    shutter: 0,
    rush: 0,
    fringe: 0,
    most: 24,
    airy: 1,
    frame,
    night: 0,
    aspect: 1,
    focus: 0,
    packDepth: 0,
  });
  const stage = new T.Scene();
  const eye = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), print);
  quad.frustumCulled = false;
  stage.add(quad);

  function run(material: T.ShaderMaterial, to: T.WebGLRenderTarget | null) {
    quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(stage, eye);
  }

  const width = { x: 0, y: 0 };
  const now = new T.Matrix4(),
    past = new T.Matrix4(),
    box = new T.Matrix4(),
    size = new T.Matrix4();
  const lastAt = new T.Vector3(),
    nowAt = new T.Vector3();
  /** Where each mover's box was on the last frame it was seen. */
  const was = new Map<Mover, { box: T.Matrix4; frame: number }>();
  let count = 0,
    detail = true;

  return {
    /** What the world is drawn to. Its shaders have to be compiled for this. */
    target: scene,
    /** Drop the occlusion and light-shaft pass when the machine is struggling. */
    set airy(on: boolean) {
      detail = on;
    },
    draw(world: T.Scene, camera: T.PerspectiveCamera, area: T.Vector2, shot: Shot) {
      const w = area.x,
        h = area.y;
      if (width.x !== w || width.y !== h) {
        width.x = w;
        width.y = h;
        scene.setSize(w, h);
        const hw = Math.max(1, Math.ceil(w / 2)),
          hh = Math.max(1, Math.ceil(h / 2));
        air.setSize(hw, hh);
        calm.setSize(hw, hh);
        for (const [i, g] of glow.entries())
          g.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)));
        pixel.value.set(1 / w, 1 / h);
        settle.uniforms.pixel.value.set(1 / hw, 1 / hh);
      }
      const output = renderer.getRenderTarget();
      const auto = renderer.autoClear;
      count++;
      // Still film grain does not crawl.
      frame.value = shot.reduced ? 0 : count % 61;
      plane.value.set(camera.near, camera.far);
      try {
        renderer.setRenderTarget(scene);
        renderer.render(world, camera);

        if (detail) {
          const u = airPass.uniforms;
          u.unproject.value.copy(camera.projectionMatrixInverse);
          u.cameraWorld.value.copy(camera.matrixWorld);
          u.storm.value.copy(shot.storm);
          u.lamp.value.copy(shot.lamp);
          u.lampAxis.value.copy(shot.lampAxis);
          u.zoom.value = camera.projectionMatrix.elements[5];
          run(airPass, air);
          run(settle, calm);
        }

        let from: T.WebGLRenderTarget = scene;
        for (const [i, g] of glow.entries()) {
          shrink.uniforms.source.value = from.texture;
          shrink.uniforms.pixel.value.set(1 / from.width, 1 / from.height);
          shrink.uniforms.first.value = i ? 0 : 1;
          run(shrink, g);
          from = g;
        }
        renderer.autoClear = false;
        for (let i = LEVELS - 1; i > 0; i--) {
          grow.uniforms.source.value = glow[i].texture;
          grow.uniforms.pixel.value.set(1 / glow[i].width, 1 / glow[i].height);
          grow.uniforms.gain.value = 0.46;
          run(grow, glow[i - 1]);
        }
        renderer.autoClear = auto;

        const u = print.uniforms;
        now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        u.backWorld.value.copy(now).invert();
        u.before.value.copy(past);
        nowAt.setFromMatrixPosition(camera.matrixWorld);
        // A change of camera is a cut, not a movement.
        const cut = count < 3 || nowAt.distanceTo(lastAt) > 4 + shot.speed * shot.dt * 1.6;
        let n = 0;
        for (const m of shot.movers) {
          if (!m.root.visible || n === MOVERS) continue;
          box
            .makeTranslation(m.centre.x, m.centre.y, m.centre.z)
            .multiply(size.makeScale(m.half.x, m.half.y, m.half.z))
            .premultiply(m.root.matrixWorld);
          let old = was.get(m);
          if (!old) was.set(m, (old = { box: box.clone(), frame: count }));
          u.into.value[n].copy(box).invert();
          u.onto.value[n].multiplyMatrices(past, old.frame === count - 1 ? old.box : box);
          old.box.copy(box);
          old.frame = count;
          n++;
        }
        u.movers.value = n;
        // A share of a frame at 60 Hz, however long this frame really took:
        // half of one at rest, and more than a whole one flat out.
        const { shutter, rush, fringe } = shot.streak;
        u.shutter.value =
          shot.reduced || cut || shot.dt <= 0 ? 0 : shutter * Math.min(1, 1 / 60 / shot.dt);
        u.rush.value = rush;
        u.fringe.value = fringe;
        u.most.value = detail ? 24 : 10;
        u.airy.value = detail ? 1 : 0;
        u.packDepth.value = +shot.packDepth;
        u.night.value = shot.storm.y;
        u.aspect.value = w / h;
        u.focus.value = shot.focus;
        past.copy(now);
        lastAt.copy(nowAt);
        run(print, output);
      } finally {
        renderer.autoClear = auto;
        renderer.setRenderTarget(output);
      }
    },
    dispose() {
      for (const t of [scene, air, calm, ...glow]) t.dispose();
      scene.depthTexture?.dispose();
      for (const m of [airPass, settle, shrink, grow, print]) m.dispose();
      quad.geometry.dispose();
      was.clear();
    },
  };
}
export type Film = NonNullable<ReturnType<typeof film>>;
