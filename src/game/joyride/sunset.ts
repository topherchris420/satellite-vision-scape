import * as T from "three";
import { terrainHeight } from "@/lib/terrain";
import { HALF_WIDTH, LENGTH, STREET, heading, path, rightEdge } from "./course";
import { SKIRT } from "./craters";
import { GROUND_GLSL, groundLight, shadowDefines, type GroundLight } from "./light";
import { onSite, PLACEMENT } from "./facility";
import { shoulderGeometry } from "./shoulderGeometry";
import { DECODE_SKY } from "./skylight";

// One direction for the visible sun, vehicle highlights and cast shadows.
export const SUN = new T.Vector3(0.31, 0.18, -1).normalize();

// The creek, tracks and red sand recede through the same dust as what stands on them.
export const GROUND_HAZE = `float groundHaze(float depth, float mist) {
  return 1. - exp(-mist * mist * depth * depth);
}`;

/** Four random numbers for a cell of the ground. */
const LOT = `vec4 lot(vec2 p){
       vec4 q=fract(p.xyxy*vec4(.1031,.1030,.0973,.1099));
       q+=dot(q,q.wzxy+33.33);
       return fract((q.xxyz+q.yzzw)*q.zywx);
     }`;

/**
 * Open desert, close enough to touch. Wind sorts it: pale sand in long drifts
 * with ripples across the wind, a dark crust between them, and stones where the
 * sand has blown away. It sets the colour and the slope, and says how much of
 * the sun small stones keep off the ground behind them. Light graphics leave out
 * the stones and the swells.
 */
const DESERT = `
     #ifdef SOFT_SHADOW
     ${LOT}
     // Stones: slope in xy, tone in z, cover in w. \`shade\` is what they cast.
     vec4 pebbles(vec2 p, vec2 away, float most, float few, out float shade){
       vec2 cell=floor(p), f=p-cell; vec4 top=vec4(0.,0.,.5,0.); shade=0.;
       for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
         vec2 g=vec2(float(x),float(y));
         vec4 h=lot(cell+g);
         if(h.z>few) continue;
         vec2 r=(f-g-h.xy)/(most*(.28+.72*h.w*h.w));
         float a=atan(r.y,r.x);
         float d=dot(r,r)*(1.+.24*sin(a*3.+h.x*40.)+.14*sin(a*5.+h.y*30.));
         if(1.-d>top.w) top=vec4(r*sqrt(clamp(d,0.,1.)),fract(h.z*57.),1.-d);
         float u=dot(r,away), v=abs(dot(r,vec2(-away.y,away.x)));
         shade=max(shade,(1.-smoothstep(.5,1.05,v+.16*max(u,0.)))*smoothstep(-.3,.4,u)*(1.-smoothstep(1.2,3.2,u)));
       }
       return top;
     }
     #endif
     void desert(vec2 p, vec4 sand, out vec3 color, out vec2 slope, out float shade, out float grit){
       const vec2 wind=vec2(.438,-.899);
       vec2 q=vec2(dot(p,wind),dot(p,vec2(-wind.y,wind.x)));
       vec4 far=texture2D(noiseMap,q*vec2(.00007,.00019)+.23);
       vec2 bent=q+(far.rg-.5)*17.;
       vec4 mid=texture2D(noiseMap,bent*vec2(.00031,.00083));
       vec4 near=texture2D(noiseMap,bent*vec2(.0013,.0029)+.41);
       vec4 fine=texture2D(noiseMap,p*.0093);
       float drift=.40*far.b+.34*mid.r+.18*near.g+.08*fine.r;
       grit=(near.r-.5)*1.5+(mid.a-.5)*.6;
       vec2 tilt=vec2(0.);
       #ifdef SOFT_SHADOW
       // Low swells. Their sides catch the sun or lose it.
       const vec2 e=vec2(.0021,0.);
       vec2 at=p*.00071+.13;
       vec2 swell=vec2(texture2D(noiseMap,at-e.xy).b-texture2D(noiseMap,at+e.xy).b,
         texture2D(noiseMap,at-e.yx).b-texture2D(noiseMap,at+e.yx).b);
       tilt=swell*.62;
       #endif
       float loose=smoothstep(.40,.58,drift);
       vec3 c=mix(vec3(.33,.112,.052),vec3(.60,.290,.158),smoothstep(.34,.55,drift));
       c=mix(c,vec3(.84,.545,.350),.78*smoothstep(.50,.66,drift+.10*(near.b-.5)));
       c*=(.66+.50*sand.b)*(.84+.32*fine.g)*(.90+.20*near.r);
       tilt+=(sand.rg-.5)*mix(1.05,.42,loose);
       // Ripples stand across the wind. Noise in the phase makes them fork and stop.
       float phase=q.x*21.+7.*mid.g+5.*near.r+1.7*fine.b;
       float blur=fwidth(phase);
       float crest=sin(phase+.55*sin(phase));
       float combed=loose*smoothstep(.36,.60,near.b*.6+mid.b*.4)*(1.-smoothstep(.7,2.4,blur));
       tilt+=wind*cos(phase+.55*sin(phase))*combed*.30;
       c*=1.+.13*crest*combed;
       shade=0.;
       #ifdef SOFT_SHADOW
       float close=1.-smoothstep(26.,64.,depth);
       if(close>0.){
         vec2 away=-normalize(sun.xz);
         float s1,s2, bare=1.-.80*loose;
         vec4 big=pebbles(p*1.15,away,.17,.10+.42*bare*mid.a,s1);
         vec4 small=pebbles(p*5.1+7.3,away,.25,.16+.62*bare*near.a,s2);
         vec2 w=fwidth(p);
         float seen=max(w.x,w.y);
         float k1=close*(1.-smoothstep(.10,.34,seen)), k2=close*(1.-smoothstep(.030,.095,seen));
         float o1=smoothstep(.0,.16,big.w)*k1, o2=smoothstep(.0,.22,small.w)*k2;
         vec3 t1=mix(vec3(.21,.088,.052),vec3(.66,.42,.285),big.z*big.z), t2=mix(vec3(.17,.082,.056),vec3(.74,.50,.36),small.z*small.z);
         c=mix(c,t2*(.7+.6*sand.b),o2); tilt=mix(tilt,small.xy*.95,o2);
         c=mix(c,t1*(.7+.6*sand.b),o1); tilt=mix(tilt,big.xy*1.15,o1);
         shade=max(s1*k1*(1.-o1),s2*k2*(1.-max(o1,o2))*.8);
       }
       #endif
       color=c; slope=tilt;
     }`;

// A shared tile gives the asphalt three physical scales of variation and
// breaks up the distant cloud banks. No image requests or per-frame noise.
export function noiseTile() {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 27118;
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  const noise = new T.DataTexture(pixels, size, size);
  noise.wrapS = noise.wrapT = T.RepeatWrapping;
  noise.minFilter = T.LinearMipmapLinearFilter;
  noise.magFilter = T.LinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}

/** A length as GLSL writes it. */
const metres = (v: number) => v.toFixed(3);

/** `photo` is the HDRI. Without it the sky is drawn from the noise tile alone. */
export function sunsetSky(tile: T.Texture, photo: T.Texture | null = null, lite = false) {
  const material = new T.ShaderMaterial({
    defines: { ...(photo && { PHOTO: 1 }), FIBRES: lite ? 2 : 5 },
    uniforms: {
      photoMap: new T.Uniform(photo),
      haze: new T.Uniform(new T.Color(0xee9f78)),
      dir: new T.Uniform(SUN),
      weather: new T.Uniform(new T.Vector3(0, 0.18, 0.05)),
      /** How far the sun has gone. Lightning lifts the night, but does not bring it back. */
      gone: new T.Uniform(0.05),
      noiseMap: new T.Uniform(tile),
    },
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `
     varying vec3 vWorld;
     void main() {
       vWorld=position;
       gl_Position=(projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.)).xyww;
     }`,
    fragmentShader: `
     uniform vec3 dir,weather,haze;
     uniform float gone;
     uniform sampler2D noiseMap,photoMap;
     varying vec3 vWorld;
     ${DECODE_SKY}
     // High blue sky through a warm layer of dust. The sun has a visible
     // diameter of just over half a degree. Keep the forward scattering
     // separate so the disc and cast shadows agree on the light direction.
     vec3 clearSky(vec3 v){
       float y=max(0.,v.y), mu=dot(v,dir), r=length(v-dir);
       vec3 zenith=vec3(.034,.148,.46);
       float air=exp(-y*6.1);
       vec3 horizon=mix(vec3(.56,.71,.82),vec3(1.05,.80,.55),pow(max(mu,0.),7.));
       vec3 light=mix(zenith,horizon,air)*(.8+.2*mu*mu);
       // Ice high up, combed out by the wind: broad banks decide where, and
       // ever finer fibres along the wind decide how much.
       vec2 q=v.xz/(y+.13)+weather.x*vec2(.0021,.0012);
       q=vec2(dot(q,vec2(.88,.47)),dot(q,vec2(-.47,.88)));
       vec2 bend=texture2D(noiseMap,q*.0035+.31).rg-.5;
       q+=bend*vec2(.5,1.1);
       float bank=texture2D(noiseMap,q*vec2(.0021,.0043)+.17).b*.62+texture2D(noiseMap,q*vec2(.0052,.0110)).r*.38;
       float fibre=0., part=.5;
       vec2 comb=q*vec2(.0062,.0310);
       for(int i=0;i<FIBRES;i++){
         fibre+=part*texture2D(noiseMap,comb).g;
         comb=comb*vec2(1.83,2.07)+vec2(.37,.11)+bend*.004;
         part*=.56;
       }
       // Light graphics stop early. Add what the rest would average.
       fibre+=.5*(part/.44-.0626);
       float cirrus=smoothstep(.43,.76,bank)*smoothstep(.34,.86,fibre+.34*(bank-.5));
       cirrus*=smoothstep(.03,.22,y);
       light=mix(light,mix(vec3(.80,.86,.93),vec3(1.06,.90,.72),pow(max(mu,0.),3.)),cirrus*.54);
       float scatter=.009/pow(.019+max(0.,1.-mu),1.12);
       light+=vec3(1.,.72,.40)*(scatter+2.66*exp(-r*58.));
       float edge=max(.0006,fwidth(r)*.62);
       light+=vec3(46.,38.,25.)*(1.-smoothstep(.0047-edge,.0047+edge,r));
       light=mix(light,haze,.77*exp(-y*29.));
       return mix(vec3(.118,.053,.027),light,smoothstep(-.095,.0,v.y));
     }
     void main() {
       vec3 v=normalize(vWorld);
       float night=weather.z;
       float h=v.y;
       #ifdef PHOTO
         float r=length(v-dir);
         // The sun is in the middle of the picture.
         float east=atan(v.x*-dir.z+v.z*dir.x,v.x*dir.x+v.z*dir.z);
         vec2 at=vec2(east*.15915494+.5,asin(clamp(h,0.,1.))*.63661977);
         vec3 c=decodeSky(texture2D(photoMap,at).rgb)*.52;
         c=min(c,vec3(mix(90.,.5,smoothstep(.2,.62,gone))));
         float l=dot(c,vec3(.2126,.7152,.0722));
         // Grade it to this evening: embers low down, bruised violet, then ink.
         vec3 tint=mix(vec3(1.75,.86,.44),vec3(1.55,.86,.62),smoothstep(.01,.2,h));
         tint=mix(tint,vec3(.72,1.02,1.26),smoothstep(.12,.42,h));
         tint=mix(tint,vec3(.52,1.02,1.5),smoothstep(.34,.9,h));
         tint=mix(tint,vec3(1.52,.90,.44),.85*exp(-r*3.));
         c=mix(l*tint,c,.34);
         // The cloud deck drifts, thickens with the rain and catches the last light.
         vec2 p=v.xz/max(.03,h+.05)*.008+weather.x*vec2(.00084,.00034);
         float m=texture2D(noiseMap,p*.59).r+.48*texture2D(noiseMap,p*1.63).g+.205*texture2D(noiseMap,p*4.).b;
         float cloud=smoothstep(.80,1.2,m)*smoothstep(.03,.2,h);
         vec3 bank=l*vec3(.19,.25,.31)+vec3(.42,.15,.09)*exp(-max(h,0.)*6.)*(.35+l);
         c=mix(c,bank,cloud*(.16+.62*weather.y));
         c*=mix(vec3(1.),vec3(.50,.55,.72),weather.y);
         vec3 dark=mix(vec3(.055,.115,.155),vec3(.006,.026,.05),smoothstep(.0,.42,h));
         dark=dark*(.55+min(l,.9)*1.5)*(1.-.45*cloud);
         c=mix(c,dark,smoothstep(.0,1.,night));
         c+=vec3(9.,6.4,3.6)*(1.-smoothstep(.024,.031,r))*(1.-smoothstep(.2,.7,gone));
         // The air between here and the horizon.
         c=mix(c,haze,.80*exp(-max(h,0.)*22.));
         if(h<0.)c=mix(vec3(.028,.027,.043),haze,smoothstep(-.10,.0,h));
       #else
       float r=length(v-normalize(dir-vec3(0.,night*.24,0.)));
       vec3 c=mix(vec3(1.,.54,.29),vec3(.59,.285,.225),smoothstep(.01,.24,h));
       c=mix(c,vec3(.075,.16,.33),smoothstep(.19,.49,h));
       c=mix(c,vec3(.011,.034,.097),smoothstep(.34,.9,h));
       vec3 late=mix(vec3(.115,.096,.24),vec3(.009,.017,.07),smoothstep(.02,.38,h));
       c=mix(c,late,night);
       vec2 p=v.xz/max(.015,h+.025)*.008+vec2(.23,.41)+weather.x*vec2(.00084,.00034);
       float m=texture2D(noiseMap,p*.59).r+.48*texture2D(noiseMap,p*1.63).g+.205*texture2D(noiseMap,p*4.).b;
       float cloud=smoothstep(.78,1.13,m)*smoothstep(.02,.15,h);
       vec3 bank=vec3(.022,.045,.132)+vec3(.92,.27,.24)*exp(-max(h,0.)*5.5)*(1.-night);
       c=mix(c,bank,cloud*(.52+.42*weather.y));
       c*=mix(vec3(1.),vec3(.42,.54,.86),weather.y);
       // Soft forward scattering, broken by the distant cloud bank.
       float aureole = exp(-r*4.) * (1.-.35*cloud);
       c+=vec3(1.,.54,.17)*(.93*aureole+1.6*exp(-r*15.))*(1.-night);
       c+=vec3(3.9,3.,2.)*(1.-smoothstep(.027,.032,r))*(1.-night);
       if(h<0.)c=mix(vec3(.028,.027,.043),c,smoothstep(-.08,.0,h));
       #endif
       if(weather.y==0.) c=clearSky(v);
       gl_FragColor=vec4(c,1.);
       #include <colorspace_fragment>
     }`,
  });
  const sky = new T.Mesh(new T.SphereGeometry(1150, 24, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  return sky;
}

/**
 * The ridges round the basin, seen from among the domes: steep to the east,
 * west and north, open to the south. They are the reconstruction's own relief
 * (synthetic, not a survey), each point drawn at its true bearing and height
 * above the horizon. The ring travels with the camera, like the sky.
 */
export function ranges(tile: T.Texture, lite = false) {
  const spokes = lite ? 180 : 360,
    rings = lite ? 26 : 48;
  const [east, south] = PLACEMENT.about;
  const base = terrainHeight(east, south) + 2;
  const { sin, cos, PI } = Math;
  const positions: number[] = [],
    normals: number[] = [],
    place: number[] = [],
    index: number[] = [];
  const n = new T.Vector3();
  const height = (x: number, z: number) => {
    // Quartzite breaks in ledges. Crags stand only where the ground is steep and high.
    const h = terrainHeight(x, z) - base,
      crag = Math.max(0, h - 22) / 90;
    const f = (k: number, u: number) =>
      Math.abs(sin(x * k + 1.7 * sin(z * k * 0.61 + u)) * cos(z * k * 0.83 + u));
    return h + crag * (15 * f(0.021, 0.3) + 8 * f(0.053, 1.9) + 4 * f(0.131, 4.2));
  };
  for (let i = 0; i <= rings; i++) {
    const far = 330 * (3400 / 330) ** (i / rings);
    // Squeezed into a thin shell so that nothing on the course is ever behind it.
    const scale = (1000 + 40 * (i / rings)) / far;
    for (let j = 0; j <= spokes; j++) {
      const a = (j * 2 * PI) / spokes;
      const [x, z] = [sin(a), cos(a)];
      const [e, s] = onSite([x * far, z * far], true);
      const h = height(east + e, south + s),
        d = 14;
      const [ex, sx] = onSite([d, 0], true),
        [ez, sz] = onSite([0, d], true);
      n.set(
        h - height(east + e + ex, south + s + sx),
        d,
        h - height(east + e + ez, south + s + sz),
      ).normalize();
      positions.push(x * far * scale, h * scale, z * far * scale);
      normals.push(n.x, n.y, n.z);
      place.push(east + e, h, south + s, far);
      if (i && j) {
        const k = i * (spokes + 1) + j;
        index.push(k, k - 1, k - spokes - 1, k - 1, k - spokes - 2, k - spokes - 1);
      }
    }
  }
  // Painted from the back, so the near slopes cover the far ones without a depth buffer.
  const strip = spokes * 6;
  const back: number[] = [];
  for (let i = rings - 1; i >= 0; i--)
    for (const k of index.slice(i * strip, (i + 1) * strip)) back.push(k);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  g.setAttribute("place", new T.Float32BufferAttribute(place, 4));
  g.setIndex(back);
  const material = new T.ShaderMaterial({
    defines: lite ? {} : { GULLIES: 1 },
    side: T.DoubleSide,
    depthWrite: false,
    uniforms: {
      noiseMap: new T.Uniform(tile),
      sun: new T.Uniform(SUN),
      haze: new T.Uniform(new T.Color()),
      night: new T.Uniform(0),
    },
    vertexShader: `attribute vec4 place; varying vec4 at; varying vec3 face;
     void main(){
       at=place; face=normal;
       // As far off as the sky: behind everything that is really there.
       gl_Position=(projectionMatrix*modelViewMatrix*vec4(position,1.)).xyww;
       gl_Position.z*=.999999;
     }`,
    fragmentShader: `uniform sampler2D noiseMap; uniform vec3 sun,haze; uniform float night;
     varying vec4 at; varying vec3 face;
     void main(){
       vec3 n=normalize(face);
       float steep=1.-n.y;
       vec2 p=at.xz;
       #ifdef GULLIES
       // Gullies too fine for the mesh. Water runs down the face, so they do too.
       vec2 fall=normalize(face.xz+vec2(1e-4)), along=vec2(-fall.y,fall.x);
       vec2 g=p*.00009+vec2(0.,at.y*.00012);
       float e=.0011;
       float cut=texture2D(noiseMap,g+vec2(e,0.)).r-texture2D(noiseMap,g-vec2(e,0.)).r
         +.6*(texture2D(noiseMap,g*2.7+vec2(e,.4)).g-texture2D(noiseMap,g*2.7-vec2(e,-.4)).g);
       n=normalize(n+vec3(along.x,0.,along.y)*cut*smoothstep(.02,.22,steep)*.62);
       #endif
       float broad=texture2D(noiseMap,p*.00031).r, patchy=texture2D(noiseMap,p*.0017).g, fine=texture2D(noiseMap,p*.011).b;
       // Red scree and quartzite, with spinifex and mulga wherever soil has caught.
       vec3 rock=mix(vec3(.30,.105,.055),vec3(.55,.25,.14),.55*patchy+.45*fine);
       float ledge=texture2D(noiseMap,vec2(p.x*.0006+p.y*.0004,at.y*.021)).r;
       rock*=.72+.5*ledge;
       vec3 scrub=mix(vec3(.17,.16,.085),vec3(.30,.255,.14),fine);
       float cover=smoothstep(.62,.34,steep+.55*(patchy-.5)+.3*(fine-.5));
       vec3 c=mix(rock,scrub,cover*.8);
       c*=.82+.36*broad;
       float day=1.-night;
       float direct=max(0.,dot(n,sun));
       c*=vec3(.36,.36,.47)*(.35+.65*day)+vec3(2.7,1.45,.70)*direct*day*day;
       // Air gathers with distance, and lies thickest on the plain.
       float air=1.-exp(-at.w*.00045-1.9*exp(-max(at.y,0.)*.045));
       c=mix(c,haze*mix(vec3(.74,.78,.95),vec3(.5,.6,.75),night)*(1.-exp(-max(at.y,0.)*.06))+haze*exp(-max(at.y,0.)*.06),clamp(air,0.,.95));
       gl_FragColor=vec4(c,1.);
       #include <colorspace_fragment>
     }`,
  });
  const mountains = new T.Mesh(g, material);
  mountains.frustumCulled = false;
  mountains.renderOrder = 103;
  return mountains;
}

// Use the same arclength coordinate as the cars. Dashed lines and tyre
// wear follow every curve without projected UVs swimming under the driver.
//
// The same shader lines the craters (`broken`): there the surface has a slope
// of its own, and its colour comes from how far down through the road it is.
export function asphalt(
  tile: T.Texture,
  detail: T.Texture,
  reflection: T.Texture | null,
  light: GroundLight = groundLight(),
  soft = false,
  aspect = 1,
) {
  const positions: number[] = [],
    uv: number[] = [],
    lateral: number[] = [],
    indices: number[] = [];
  const v = new T.Vector3();
  for (let s = -110; s <= LENGTH + 112; s += 2) {
    const index = positions.length / 3;
    const angle = heading(s);
    for (const x of [-HALF_WIDTH - 0.32, rightEdge(s) + 0.32]) {
      path(s, x, 0, v);
      positions.push(v.x, v.y, v.z);
      uv.push(x, s);
      lateral.push(Math.cos(angle), Math.sin(angle));
    }
    if (index) indices.push(index - 2, index - 1, index, index, index - 1, index + 1);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute("lateral", new T.Float32BufferAttribute(lateral, 2));
  geo.setIndex(indices);
  const material = new T.ShaderMaterial({
    defines: { ...(reflection ? { PLANAR: 1 } : {}), ...shadowDefines(soft, aspect) },
    uniforms: {
      ...light.uniforms,
      reflectionMap: new T.Uniform(reflection),
      storm: new T.Uniform(new T.Vector3()),
      haze: new T.Uniform(new T.Color()),
      chassis: new T.Uniform(new T.Vector3()),
      lamps: new T.Uniform(new T.Vector3()),
      /** How far the headlights are turned up. */
      dip: new T.Uniform(1),
      headTint: new T.Uniform(new T.Color(1, 0.94, 0.8)),
      detailMap: new T.Uniform(detail),
      sun: new T.Uniform(SUN),
      noiseMap: new T.Uniform(tile),
      screen: new T.Uniform(new T.Vector2()),
      // The nearest standing water: centre, then half extents.
      pool: new T.Uniform(new T.Vector4(0, -999, 1, 1)),
    },
    vertexShader: `
     varying vec2 vRoad, roadRight; varying vec3 toEye,ground;
     varying float depth;
     #ifdef BROKEN
       varying vec3 wall;
     #endif
     uniform vec3 chassis,lamps;
     varying vec4 reflected;
     // How squarely the eye stands behind the car, or below zero in front of it.
     varying float astern;
     // Intersect the eye-to-virtual-lamp ray with the water film. Widen
     // along the ray to model rough asphalt and stretch on grazing views.
     vec2 projectLamp(vec2 point, float side){
       vec2 lamp=chassis.xz+vec2(-lamps.x,lamps.y)*(astern<0.?-2.2:2.15)+vec2(lamps.y,lamps.x)*side*.62;
       vec2 diff=cameraPosition.xz-lamp;
       float height=chassis.y+.8;
       vec2 delta=point-lamp-diff*height/(max(.01,cameraPosition.y)+height);
       vec2 axis=diff/max(.001,length(diff));
       return vec2(dot(delta,vec2(-axis.y,axis.x)),dot(delta,axis));
     }
     attribute vec2 lateral;
     void main(){
       roadRight=lateral;
       astern=dot(normalize(cameraPosition.xz-chassis.xz),vec2(-lamps.x,lamps.y));
       // These coordinates are affine in the road plane. Project once
       // per ribbon vertex, rather than for every wet fragment.
       reflected=vec4(projectLamp(position.xz,-1.),projectLamp(position.xz,1.));
       vRoad=uv; toEye=cameraPosition-position; ground=position;
       #ifdef BROKEN
         wall=normal;
       #endif
       vec4 p=modelViewMatrix*vec4(position,1.);
       depth=-p.z;
       gl_Position=projectionMatrix*p;
     }`,
    fragmentShader: `
     uniform vec2 screen;
     uniform vec3 storm,haze,chassis,lamps,headTint;
     uniform float dip;
     varying float astern;
     uniform vec4 pool;
     varying vec4 reflected;
     float tail(vec2 delta, vec2 jitter) {
       vec2 p=(delta+jitter)*vec2(4.65,.88);
       return 1./(1.+dot(p,p)*3.);
     }
     uniform sampler2D noiseMap,reflectionMap,detailMap; uniform vec3 sun;
     varying vec2 vRoad, roadRight; varying vec3 toEye,ground;
     varying float depth;
     #ifdef BROKEN
       varying vec3 wall;
     #endif
     ${GROUND_GLSL}
     ${LOT}
     // Loose stones of every size, the highest on top: its slope, its shade and
     // how far it stands up. Too far off to tell apart, they blend to an average.
     vec4 stones(vec2 p, float most){
       vec2 cell=floor(p), f=p-cell; vec4 top=vec4(0.,0.,.5,0.);
       for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
         vec2 g=vec2(float(x),float(y));
         vec4 h=lot(cell+g);
         float size=most*(.22+.78*h.w*h.w);
         vec2 r=(f-g-h.xy)/size;
         // Chipped, not round.
         float a=atan(r.y,r.x);
         float d=dot(r,r)*(1.+.28*sin(a*3.+h.z*40.)+.16*sin(a*5.+h.x*30.));
         float up=(1.-d)*(.35+.65*size/most);
         if(up>top.w) top=vec4(r*sqrt(clamp(d,0.,1.)),h.z,up);
       }
       vec2 w=fwidth(p);
       return mix(top,vec4(0.,0.,.5,.3),smoothstep(.22,.75,max(w.x,w.y)));
     }
     void main(){
       vec2 p=vRoad;
       float x=abs(p.x),s=p.y;
       #ifdef HOLES
       // Loose earth lies past the skirt of every hole. Nearest wins.
       float reach=${(SKIRT * 1.9).toFixed(2)};
       vec2 spray=vec2(0.);
       for(int i=0;i<${8};i++){
         if(i>=pitCount) break;
         vec2 d=p-pits[i].xy;
         float far=length(d)/pits[i].z;
         if(far>${(SKIRT * 2.4).toFixed(2)}) continue;
         float u=craterReach(pits[i],d.y,d.x);
         #ifndef BROKEN
           if(u<${(SKIRT * 0.985).toFixed(3)}) discard;
         #endif
         u=mix(u,far,smoothstep(1.4,1.85,far));
         if(u<reach){reach=u;spray=d/pits[i].z;}
       }
       #endif
       vec4 n=texture2D(noiseMap,p*.38),b=texture2D(noiseMap,p*.0042),k=texture2D(noiseMap,p*.034);
       float grit=clamp(.7*n.r+.32*n.g+.17*b.a,.0,1.);
       vec4 relief=texture2D(detailMap,p/5.7);
       vec4 seams=texture2D(detailMap,p.yx/17.);
       float aggregate=(.33+relief.b*1.12)*(.5+.84*seams.b);
       vec3 base=vec3(.071,.064,.075)*(.46+grit*.89+b.g*.49)*aggregate;
       float dust=smoothstep(5.8,7.9,x+.55*(b.b-.5));
       base=mix(base,vec3(.42,.176,.064)*aggregate,dust*(.45+.45*k.g));
       float aa=clamp(depth*.001,.007,.09);
       float edge=1.-smoothstep(.067,.072+aa,abs(x-7.2));
       float center=1.-smoothstep(.047,.056+aa,abs(x-.118));
       float lane=(1.-smoothstep(.053,.056+aa,abs(x-3.61)))*step(3.8,mod(s,7.5));
       // Double unbroken white centrelines and worn, reflective lane dashes.
       vec3 col=mix(base,vec3(.95,.93,.88),center*(.58+.34*n.r));
       col=mix(col,vec3(.78,.72,.69),max(edge,lane)*(.52+.44*n.r));
       float groove=abs(abs(mod(x,3.6)-1.8)-.79+.07*(b.r-.5));
       float tread=1.-smoothstep(.10,.31+aa,groove);
       col*=1.-tread*.28;
       vec2 tilt=(relief.rg-.5)*.39+(seams.gr-.5)*.17;
       // Years of lorries have pressed two shallow ruts into each lane.
       float rut=mod(x,3.6)-1.8;
       float press=abs(rut)-.79;
       tilt.x+=sign(p.x)*sign(rut)*press*exp(-press*press*9.)*.16;
       float thrown=0.;
       #ifdef HOLES
       // Ejecta: a skirt of thrown earth, streaked away from the hole, over
       // cracks that run out through the road from its broken edge.
       if(reach<${(SKIRT * 1.9).toFixed(2)}){
       float ring=atan(spray.y,spray.x);
       float streak=texture2D(noiseMap,vec2(ring*.63,reach*.06)).r;
       float grain=texture2D(noiseMap,p*.19).g;
       thrown=(1.-smoothstep(1.02,1.5+2.1*streak,reach))*(.5+.5*grain);
       float split=abs(fract(ring*1.7507+.35*b.r+.09*sin(reach*9.))-.5);
       float crack=(1.-smoothstep(.012,.035+aa*.3,split*reach*.5))*(1.-smoothstep(1.25,2.5,reach))*step(1.,reach);
       // Dust and clods first, then loose stones that thin out with distance.
       vec4 gravel=vec4(0.);
       float lies=0.;
       if(thrown>.02){
         vec4 pebbles=stones(p*8.3,.62);
         gravel=stones(p*2.9+7.1,.44);
         if(pebbles.w*.4>gravel.w) gravel=pebbles;
         lies=smoothstep(.0,.12,gravel.w)*smoothstep(gravel.z*.8,gravel.z*.8+.12,thrown);
       }
       float clods=smoothstep(.18,.75,thrown*(.55+.9*grit));
       vec3 earth=vec3(.30,.125,.055)*(.35+1.1*grit)*(.5+.7*relief.b);
       col=mix(col,earth,clods*.88);
       vec3 chip=mix(vec3(.10,.095,.10),mix(vec3(.31,.27,.235),vec3(.33,.15,.075),step(.78,gravel.z)),step(.38,gravel.z));
       col=mix(col,chip*(.45+.75*gravel.w),lies);
       col*=1.-.8*crack;
       tilt+=gravel.xy*.85*lies;
       tilt+=(texture2D(detailMap,p/1.9).rg-.5)*.9*thrown*(1.-lies);
       }
       #endif
       float bury=0.;
       #ifdef BROKEN
         // Down through the road: asphalt, crushed rock, then red clay.
         vec4 rubble=texture2D(detailMap,p/1.35),chunk=texture2D(noiseMap,p*.021);
         vec4 big=stones(p*2.3+chunk.rg*.8,.62), small=stones(p*7.7+3.7,.78);
         float down=-ground.y+.13*(chunk.b-.5)+.06*(grit-.5)-.3*smoothstep(.96,1.1,reach);
         float bed=smoothstep(.0,.03,down), deep=smoothstep(.12,.30,down);
         // The wearing course snaps off clean: a dark edge over crushed rock.
         float snapped=smoothstep(-.075,-.01,down)*(1.-bed);
         col=mix(col,vec3(.026,.024,.03)*(.6+.8*rubble.b),snapped);
         vec3 fines=mix(vec3(.25,.205,.17),vec3(.31,.115,.048),deep)*(.35+1.1*grit)*(.45+.8*rubble.b);
         vec4 loose=small;
         // Crushed rock is packed tight. Further down, only some of it is left in the clay.
         float shown=smoothstep(.02,.16,small.w)*step(small.z,1.-.72*deep);
         float boulder=smoothstep(.02,.1,big.w)*step(.45,big.z);
         loose=mix(loose,big,boulder); shown=max(shown,boulder);
         vec3 stone=mix(vec3(.17,.16,.165),vec3(.42,.36,.31),loose.z)*(.35+.85*loose.w)*(.6+.6*rubble.b);
         stone=mix(stone,stone*vec3(1.15,.62,.42),deep*.65);
         col=mix(col,mix(fines,stone,shown),bed);
         // The blast leaves soot where it was hottest.
         col*=mix(1.,.34+.42*chunk.g,(1.-smoothstep(.10,.85,reach))*.8);
         // The sky cannot see all the way in.
         col*=1.-.5*smoothstep(.05,.6,-ground.y);
         tilt+=bed*((rubble.rg-.5)*1.1+loose.xy*.95*shown);
         bury=smoothstep(.0,.05,-ground.y);
       #endif
       // The slope texture follows the curve. Rotate its two axes back
       // into world space before evaluating the reflected sunlight.
       vec2 across=normalize(roadRight);
       vec2 worldTilt=mat2(across,vec2(across.y,-across.x))*tilt;
       vec3 eye=normalize(toEye);
       vec3 normal=normalize(vec3(worldTilt.x,1.,worldTilt.y));
       #ifdef BROKEN
         normal=normalize(wall+vec3(worldTilt.x,0.,worldTilt.y));
       #endif
       float sunny=sunlight(ground);
       float day=1.-storm.y;
       // Low sun rakes the surface: every stone and rut has a bright side.
       float rake=(dot(normal,sun)-sun.y)*2.6;
       col*=1.+day*clamp(rake,-.72,2.4)*sunny;
       // Out of the sun the sky still has a bright side, so relief never goes flat.
       float open=dot(normal,vec3(-.36,.80,.48))-.80;
       col*=1.+clamp(open*1.5,-.6,.9)*(1.-.6*day*sunny);
       vec3 warm=vec3(0.);
       #ifdef SOFT_SHADOW
         col*=mix(vec3(1.),vec3(.43,.42,.56),(1.-sunny)*shadowPower);
         warm=col*vec3(1.15,.56,.2)*day*sunny*shadowPower;
       #endif
       float rough=clamp(relief.a-.21*tread+.28*dust+.5*max(thrown,bury),.27,.98);
       float shine=max(0.,dot(reflect(-sun,normal),eye));
       if(storm.x==0.){
         // Dust settles along the shoulders. The wheel paths polish the
         // bitumen just enough for a broad glint, never a second wet image.
         float edgeDust=smoothstep(5.7,8.3,x+.7*(n.r-.5));
         float gritSun=(.12+.88*grit)*sunny;
         col*=vec3(.82,.84,.91);
         col+=warm*.58+vec3(1.,.68,.42)*gritSun*pow(shine,19.)*(.135-.088*rough);
         col+=vec3(.12,.043,.012)*edgeDust*(.22+.78*k.b);
         col+=col*flares(ground,normal,.53+.53*grit);
       } else {
       col+=vec3(1.,.54,.22)*pow(shine,mix(123.,16.,rough))*(1.-rough)*.7*sunny;
       #ifdef SOFT_SHADOW
         // Low sun on a wet road: a long broken track of gold towards the light.
         col+=vec3(1.,.50,.19)*pow(shine,9.)*(.10+.5*grit*(1.-rough))*day*sunny*shadowPower;
       #endif
       float wet=clamp(.52+.33*storm.x+.43*b.r-.27*rough-.22*k.g+.22*tread,.18,1.);
       wet*=1.-.8*max(thrown,bury);
       // Standing water is flat, dark and mirror-bright, with a wavering edge.
       vec2 shore=(p-pool.xy)/pool.zw;
       float water=1.-smoothstep(.62,.9,dot(shore,shore)+.3*(k.r-.5));
       wet=mix(wet,1.,water);
       float fresnel=1.-smoothstep(.03,.87,eye.y);
       vec3 albedo=col;
       col*=mix(vec3(.48,.53,.76),vec3(.155,.245,.41),storm.y)*(1.-.43*wet);
       col+=warm+albedo*flares(ground,normal,.6+grit);
       if(flash.w>0.){
         vec3 to=normalize(flash.xyz-ground);
         col+=vec3(1.,.42,.1)*flash.w*.12*wet*pow(max(0.,dot(reflect(-to,normal),eye)),22.);
       }
       vec2 jitter=((n.rg-.5)*.16+(k.gb-.5)*.25+tilt*.65)*(1.-.82*water);
       col=mix(col,mix(vec3(.13,.10,.14),vec3(.035,.06,.14),storm.y),water*.8);
       #ifdef PLANAR
         vec2 st=gl_FragCoord.xy/screen;
         vec2 off=vec2(.018,.056)*jitter;
         // Wet stone smears a light towards you far more than it does sideways.
         // Look along that line, and let what is bright on it carry.
         float dry=1.-water, smear=(.035+.15*rough)*dry;
         float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
         vec3 mirror=vec3(0.); float heft=0.;
         for(int i=0;i<10;i++){
           float v=(float(i)+grain)/10.-.5;
           // The jitter would throw off the level the hardware picks.
           vec3 m=textureLod(reflectionMap,vec2(st.x,1.-st.y+v*smear)+off,(.9+1.5*rough)*dry).rgb;
           float w=(1.1-2.*abs(v))*(.3+min(5.,2.4*max(m.r,max(m.g,m.b))));
           mirror+=min(m,vec3(14.))*w; heft+=w;
         }
         col+=mirror/heft*wet*fresnel*mix(.84,1.2,storm.y);
       #else
         col+=mix(vec3(.135,.070,.074),vec3(.018,.037,.109),storm.y)*wet*fresnel;
       #endif
       // Analytic reflections remain available without a second scene draw.
       // Project the reflected ray to the height of the signs and luminaires.
       vec2 ray=vec2(dot(-eye.xz,across),dot(-eye.xz,vec2(across.y,-across.x)))/max(.034,eye.y);
       vec2 lit=p+ray*${metres(STREET.lamp.y)}+jitter*vec2(2.1,11.);
       vec2 d=vec2(abs(lit.x)-${metres(STREET.lamp.x)},mod(lit.y+${metres(STREET.lamp.gap / 2)},${metres(STREET.lamp.gap)})-${metres(STREET.lamp.gap / 2)})*vec2(.88,.103);
       vec3 lamp=lit.x>0.?vec3(.62,.80,1.):vec3(1.,.42,.12);
       vec2 signAt=p+ray*${metres(STREET.fin.y)}+jitter*vec2(1.2,7.);
       vec2 sd=vec2(abs(signAt.x)-${metres(STREET.fin.x)},mod(signAt.y+${metres(STREET.fin.gap / 2 - STREET.fin.first)},${metres(STREET.fin.gap)})-${metres(STREET.fin.gap / 2)})*vec2(.74,.087);
       vec3 signCol=vec3(1.,.80,.52);
       float energy=wet*fresnel*(.42+grit*.86);
       col+=energy*(lamp/(1.+dot(d,d)*3.5)+signCol*1.35/(1.+dot(sd,sd)*3.));
       float reds=tail(reflected.xy,jitter)+tail(reflected.zw,jitter);
       #ifdef BROKEN
         reds*=1.-bury;
       #endif
       vec3 glow=astern<0.?headTint*1.2*dip:vec3(1.,.012,.016)*(.45+.4*storm.y+lamps.z*1.35);
       col+=glow*smoothstep(.12,.5,abs(astern))*reds*wet*(.45+grit)/(1.+max(0.,chassis.y));
       }
       float fog=1.-exp(-storm.z*storm.z*depth*depth);
       col=mix(col,haze,fog);
       gl_FragColor=vec4(col,1.);
       #include <colorspace_fragment>
     }`,
  });
  return new T.Mesh(geo, material);
}

/**
 * The same ground with holes cut in it. Looking for them costs time at every
 * pixel, and `discard` costs the depth test its head start, so the whole road
 * is drawn without either until something hits it. Both share one set of uniforms.
 */
export function holed(ground: T.ShaderMaterial): T.ShaderMaterial {
  const { uniforms, vertexShader, fragmentShader, defines } = ground;
  return new T.ShaderMaterial({
    defines: { ...defines, HOLES: 1 },
    uniforms,
    vertexShader,
    fragmentShader,
  });
}

/** The road's own material for the inside of a crater. */
export function brokenAsphalt(road: T.ShaderMaterial): T.ShaderMaterial {
  const material = holed(road);
  material.defines.BROKEN = 1;
  // The shadow map draws front faces by default, and here those are the sunlit side.
  material.shadowSide = T.BackSide;
  return material;
}

export function shoulders(
  tile: T.Texture,
  detail: T.Texture,
  light: GroundLight = groundLight(),
  soft = false,
  aspect = 1,
) {
  // Large-scale variations at the shoulder are
  // generated locally. No external map downloads are needed.
  const material = new T.ShaderMaterial({
    defines: shadowDefines(soft, aspect),
    uniforms: {
      ...light.uniforms,
      sun: new T.Uniform(SUN),
      noiseMap: new T.Uniform(tile),
      detailMap: new T.Uniform(detail),
      haze: new T.Uniform(new T.Color()),
      night: new T.Uniform(0),
      mist: new T.Uniform(0.006),
      /** 1 under a clear sky, where the ground is the brightest thing in view. */
      clear: new T.Uniform(0),
    },
    vertexShader: `varying vec2 groundUV; varying vec3 ground; varying float depth;
     attribute vec4 wear; varying vec4 strip;
     void main(){
       strip=wear;
       vec4 world=wear.w>0. ? vec4(position,1.) : modelMatrix*vec4(position,1.);
       groundUV=world.xz; ground=world.xyz;
       vec4 eye=viewMatrix*world;
       depth=-eye.z;
       gl_Position=projectionMatrix*eye;
     }`,
    fragmentShader: `uniform sampler2D noiseMap,detailMap; uniform vec3 haze,sun; uniform float night,mist,clear;
     ${GROUND_HAZE}
     varying vec2 groundUV; varying vec3 ground; varying float depth;
     varying vec4 strip;
     ${GROUND_GLSL}
     ${DESERT}
     void main(){
       vec2 p=groundUV;
       #ifdef HOLES
       for(int i=0;i<8;i++){
         if(i>=pitCount) break;
         vec2 d=p-pitAt[i].xy;
         if(dot(d,d)>pits[i].z*pits[i].z*5.) continue;
         if(craterReach(pits[i],dot(d,vec2(pitAt[i].z,-pitAt[i].w)),dot(d,pitAt[i].wz))<${(SKIRT * 0.9).toFixed(2)}) discard;
       }
       #endif
       vec4 sand=texture2D(detailMap,p/7.);
       vec3 color; vec2 slope; float stony,grit;
       desert(p,sand,color,slope,stony,grit);
       // Rain turns sand dark and red.
       color*=mix(vec3(.80,.55,.42),vec3(1.),clear);
       if(strip.w>.5){
         // The gravel, cut banks and tyre ruts pick up the surrounding
         // sand. Fade a clipped track away before the fictional barrier.
         float tip=smoothstep(0.,5.5,min(strip.y,strip.z));
         grit=clamp(grit+.18*(sand.b-.5),-.72,.72);
         float d=abs(strip.x+.09*grit);
         float bed=tip*(1.-smoothstep(.79,1.19,d+.12*slope.x));
         if(strip.w<1.5){
           float wash=1.-smoothstep(.52,.82,d+.36*grit+.11*slope.y);
           color*=mix(vec3(1.),mix(vec3(.67,.63,.59),vec3(1.38,1.73,2.1),wash),bed);
           slope*=1.+bed*(.55-.85*wash);
         }else if(strip.w<2.5){
           float rut=1.-smoothstep(.053,.165,abs(d-.49+.04*slope.y));
           color*=mix(vec3(1.),vec3(1.18,1.34,1.4)*(1.-.44*rut),bed);
           slope*=1.-bed*(.22+.55*rut);
         }else{
           float seal=tip*(1.-smoothstep(.88,1.09,d+.09*grit));
           float lane=smoothstep(.045,.20,abs(d-.32));
           vec3 tar=vec3(.086,.076,.076)*(.42+.91*sand.b+.25*grit+.13*lane);
           color=mix(color,tar,seal*(1.-.17*smoothstep(.72,1.,d)));
           slope*=1.-.86*seal;
         }
       }
       vec3 normal=normalize(vec3(slope.x,1.,slope.y));
       float lit=sunlight(ground)*(1.-.8*stony);
       color*=1.+(1.-night)*lit*clamp((dot(normal,sun)-sun.y)*2.2,-.7,2.2);
       #ifdef SOFT_SHADOW
         color*=mix(vec3(1.),vec3(.44,.43,.58),(1.-lit)*shadowPower);
       #endif
       vec3 fire=color*flares(ground,normal,1.);
       gl_FragColor=vec4(mix(color*mix(mix(vec3(.67,.68,.87),vec3(1.06,.99,.93),clear),vec3(.075,.20,.32),night)+fire,haze,groundHaze(depth,mist)),1.);
       #include <colorspace_fragment>
     }`,
  });
  const dirt = new T.Mesh(shoulderGeometry(), material);
  // Only the base plane follows the camera. Its bounds always contain the eye.
  dirt.frustumCulled = false;
  dirt.rotation.x = -Math.PI / 2;
  dirt.position.set(0, -0.04, 0);
  return dirt;
}
