import * as T from "three";
import { HALF_WIDTH, LENGTH, heading, path, rightEdge } from "./course";

// One direction for the visible sun, vehicle highlights and cast shadows.
export const SUN = new T.Vector3(0.31, 0.18, -1).normalize();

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

export function sunsetSky(tile: T.Texture) {
  const material = new T.ShaderMaterial({
    uniforms: {
      dir: new T.Uniform(SUN),
      weather: new T.Uniform(new T.Vector3(0, 0.18, 0.05)),
      noiseMap: new T.Uniform(tile),
    },
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `
     varying vec3 vWorld;
     void main() {
       vWorld=position;
       gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
     }`,
    fragmentShader: `
     uniform vec3 dir,weather;
     uniform sampler2D noiseMap;
     varying vec3 vWorld;
     void main() {
       vec3 v=normalize(vWorld);
       float night=weather.z;
       float h=v.y, r=length(v-normalize(dir-vec3(0.,night*.24,0.)));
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
       gl_FragColor=vec4(c,1.);
       #include <colorspace_fragment>
     }`,
  });
  const sky = new T.Mesh(new T.SphereGeometry(1150, 24, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  return sky;
}

export function ranges() {
  const positions: number[] = [];
  const colors: number[] = [];
  const steps = 240;
  const { sin, cos, PI } = Math;
  for (const [i, hue] of [0xe5966c, 0xb46d51, 0x774552].entries()) {
    const phase = i * 0.63,
      color = new T.Color(hue),
      radius = 1030 - 115 * i;
    function point(j: number, height: number) {
      const angle = (j * 2 * PI) / steps;
      positions.push(radius * sin(angle), height, radius * cos(angle));
    }
    function elevation(j: number) {
      const t = ((j % steps) * 2 * PI) / steps;
      return (
        33 +
        9 * (3 - i) +
        25 * sin(3 * t + phase) +
        23 * cos(5 * t - phase) +
        9 * sin(12 * t) +
        8 * cos(67 * t + phase)
      );
    }
    for (let j = 0; j < steps; j++) {
      point(j, -14);
      point(j, elevation(j));
      point(j + 1, elevation(j + 1));
      point(j + 1, elevation(j + 1));
      point(j + 1, -14);
      point(j, -14);
      const value = 0.84 + 0.13 * sin(9.8 * j);
      for (const k of [0.72, 1, 0.98, 0.98, 0.72, 0.72])
        colors.push(color.r * k * value, color.g * k * value, color.b * k * value);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const mountains = new T.Mesh(
    g,
    new T.MeshBasicMaterial({ vertexColors: true, fog: false, side: T.DoubleSide }),
  );
  mountains.frustumCulled = false;
  return mountains;
}

// Use the same arclength coordinate as the cars. Dashed lines and tyre
// wear follow every curve without projected UVs swimming under the driver.
export function asphalt(tile: T.Texture, detail: T.Texture, reflection: T.Texture | null) {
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
    defines: reflection ? { PLANAR: 1 } : {},
    uniforms: {
      reflectionMap: new T.Uniform(reflection),
      storm: new T.Uniform(new T.Vector3()),
      haze: new T.Uniform(new T.Color()),
      chassis: new T.Uniform(new T.Vector3()),
      lamps: new T.Uniform(new T.Vector3()),
      detailMap: new T.Uniform(detail),
      sun: new T.Uniform(SUN),
      noiseMap: new T.Uniform(tile),
      screen: new T.Uniform(new T.Vector2()),
      // The nearest standing water: centre, then half extents.
      pool: new T.Uniform(new T.Vector4(0, -999, 1, 1)),
    },
    vertexShader: `
     varying vec2 vRoad, roadRight; varying vec3 toEye;
     varying float depth;
     uniform vec3 chassis,lamps;
     varying vec4 reflected;
     // Intersect the eye-to-virtual-lamp ray with the water film. Widen
     // along the ray to model rough asphalt and stretch on grazing views.
     vec2 projectLamp(vec2 point, float side){
       vec2 lamp=chassis.xz+vec2(-lamps.x,lamps.y)*2.15+vec2(lamps.y,lamps.x)*side*.62;
       vec2 diff=cameraPosition.xz-lamp;
       float height=chassis.y+.8;
       vec2 delta=point-lamp-diff*height/(max(.01,cameraPosition.y)+height);
       vec2 axis=diff/max(.001,length(diff));
       return vec2(dot(delta,vec2(-axis.y,axis.x)),dot(delta,axis));
     }
     attribute vec2 lateral;
     void main(){
       roadRight=lateral;
       // These coordinates are affine in the road plane. Project once
       // per ribbon vertex, rather than for every wet fragment.
       reflected=vec4(projectLamp(position.xz,-1.),projectLamp(position.xz,1.));
       vRoad=uv; toEye=cameraPosition-position;
       vec4 p=modelViewMatrix*vec4(position,1.);
       depth=-p.z;
       gl_Position=projectionMatrix*p;
     }`,
    fragmentShader: `
     uniform vec2 screen;
     uniform vec3 storm,haze,chassis,lamps;
     uniform vec4 pool;
     varying vec4 reflected;
     float tail(vec2 delta, vec2 jitter) {
       vec2 p=(delta+jitter)*vec2(4.65,.88);
       return 1./(1.+dot(p,p)*3.);
     }
     uniform sampler2D noiseMap,reflectionMap,detailMap; uniform vec3 sun;
     varying vec2 vRoad, roadRight; varying vec3 toEye;
     varying float depth;
     void main(){
       vec2 p=vRoad;
       float x=abs(p.x),s=p.y;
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
       float center=1.-smoothstep(.045,.055+aa,abs(x-.092));
       float lane=(1.-smoothstep(.053,.056+aa,abs(x-3.61)))*step(3.8,mod(s,7.5));
       vec3 col=mix(base,vec3(1.,.53,.066),center*(.60+.35*n.r));
       col=mix(col,vec3(.78,.72,.69),max(edge,lane)*(.52+.44*n.r));
       float groove=abs(abs(mod(x,3.6)-1.8)-.79+.07*(b.r-.5));
       float tread=1.-smoothstep(.10,.31+aa,groove);
       col*=1.-tread*.28;
       vec2 tilt=(relief.rg-.5)*.39+(seams.gr-.5)*.17;
       // The slope texture follows the curve. Rotate its two axes back
       // into world space before evaluating the reflected sunlight.
       vec2 across=normalize(roadRight);
       vec2 worldTilt=mat2(across,vec2(across.y,-across.x))*tilt;
       vec3 eye=normalize(toEye);
       vec3 normal=normalize(vec3(worldTilt.x,1.,worldTilt.y));
       float rough=clamp(relief.a-.21*tread+.28*dust,.27,.98);
       float shine=max(0.,dot(reflect(-sun,normal),eye));
       col+=vec3(1.,.54,.22)*pow(shine,mix(123.,16.,rough))*(1.-rough)*.7;
       float wet=clamp(.52+.33*storm.x+.43*b.r-.27*rough-.22*k.g+.22*tread,.18,1.);
       // Standing water is flat, dark and mirror-bright, with a wavering edge.
       vec2 shore=(p-pool.xy)/pool.zw;
       float water=1.-smoothstep(.62,.9,dot(shore,shore)+.3*(k.r-.5));
       wet=mix(wet,1.,water);
       float fresnel=1.-smoothstep(.03,.87,eye.y);
       col*=mix(vec3(.48,.53,.76),vec3(.18,.24,.48),storm.y)*(1.-.43*wet);
       vec2 jitter=((n.rg-.5)*.16+(k.gb-.5)*.25+tilt*.65)*(1.-.82*water);
       col=mix(col,mix(vec3(.13,.10,.14),vec3(.035,.06,.14),storm.y),water*.8);
       #ifdef PLANAR
         vec2 st=gl_FragCoord.xy/screen;
         vec2 off=vec2(.018,.056)*jitter;
         col+=texture2D(reflectionMap,vec2(st.x,1.-st.y)+off).rgb*wet*fresnel*.82;
       #else
         col+=mix(vec3(.135,.070,.074),vec3(.018,.037,.109),storm.y)*wet*fresnel;
       #endif
       // Analytic reflections remain available without a second scene draw.
       // Project the reflected ray to the height of the signs and luminaires.
       vec2 ray=vec2(dot(-eye.xz,across),dot(-eye.xz,vec2(across.y,-across.x)))/max(.034,eye.y);
       vec2 lit=p+ray*9.36+jitter*vec2(2.1,11.);
       vec2 d=vec2(abs(lit.x)-7.35,mod(lit.y+14.,28.)-14.)*vec2(.88,.103);
       vec3 lamp=lit.x>0.?vec3(.025,.56,1.):vec3(1.,.34,.085);
       vec2 signAt=p+ray*3.65+jitter*vec2(1.2,7.);
       vec2 sd=vec2(abs(signAt.x)-9.35,mod(signAt.y,56.)-14.)*vec2(.74,.087);
       vec3 signCol=signAt.x>0.?vec3(1.,.008,.11):vec3(.007,.68,1.);
       float energy=wet*fresnel*(.42+grit*.86);
       col+=energy*(lamp/(1.+dot(d,d)*3.5)+signCol*1.35/(1.+dot(sd,sd)*3.));
       float reds=tail(reflected.xy,jitter)+tail(reflected.zw,jitter);
       col+=vec3(1.,.012,.016)*reds*wet*(.45+grit)*(1.55+lamps.z*2.3)/(1.+chassis.y);
       float fog=1.-exp(-storm.z*storm.z*depth*depth);
       col=mix(col,haze,fog);
       gl_FragColor=vec4(col,1.);
       #include <colorspace_fragment>
     }`,
  });
  return new T.Mesh(geo, material);
}

export function shoulders(tile: T.Texture, detail: T.Texture) {
  // Large-scale variations at the shoulder are
  // generated locally. No external map downloads are needed.
  const material = new T.ShaderMaterial({
    uniforms: {
      noiseMap: new T.Uniform(tile),
      detailMap: new T.Uniform(detail),
      haze: new T.Uniform(new T.Color()),
      night: new T.Uniform(0),
    },
    vertexShader: `varying vec2 groundUV; varying float depth;
     void main(){
       vec4 world=modelMatrix*vec4(position,1.);
       groundUV=world.xz;
       vec4 eye=viewMatrix*world;
       depth=-eye.z;
       gl_Position=projectionMatrix*eye;
     }`,
    fragmentShader: `uniform sampler2D noiseMap,detailMap; uniform vec3 haze; uniform float night;
     varying vec2 groundUV; varying float depth;
     void main(){
       vec2 p=groundUV;
       float soil=texture2D(noiseMap,p*.00045).r+.44*texture2D(noiseMap,p*.009).g+.58*texture2D(noiseMap,p*.12).b;
       vec4 sand=texture2D(detailMap,p/7.);
       vec3 color=mix(vec3(.15,.047,.031),vec3(.52,.21,.079),smoothstep(.02,2.,soil));
       color*=.25+1.26*sand.b+.6*(sand.g-.5);
       gl_FragColor=vec4(mix(color*mix(vec3(.67,.68,.87),vec3(.09,.18,.41),night),haze,1.-exp(-.00009*depth*depth)),1.);
       #include <colorspace_fragment>
     }`,
  });
  // Subdivide so the depth of the near road is not interpolated over a
  // kilometre-wide triangle by software WebGL.
  const dirt = new T.Mesh(new T.PlaneGeometry(2600, 2600, 32, 32), material);
  dirt.rotation.x = -Math.PI / 2;
  dirt.position.set(0, -0.04, 0);
  return dirt;
}
