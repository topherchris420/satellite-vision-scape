import * as T from "three";
import { HALF_WIDTH, LENGTH, heading, path } from "./course";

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
     uniform vec3 dir;
     uniform sampler2D noiseMap;
     varying vec3 vWorld;
     void main() {
       vec3 v=normalize(vWorld);
       float h=v.y, r=length(v-dir);
       vec3 c=mix(vec3(1.,.54,.29),vec3(.59,.285,.225),smoothstep(.01,.24,h));
       c=mix(c,vec3(.075,.16,.33),smoothstep(.19,.49,h));
       c=mix(c,vec3(.011,.034,.097),smoothstep(.34,.9,h));
       vec2 p=v.xz/max(.015,h+.025)*.008+vec2(.23,.41);
       float m=texture2D(noiseMap,p*.59).r+.48*texture2D(noiseMap,p*1.63).g+.205*texture2D(noiseMap,p*4.).b;
       float cloud=smoothstep(.78,1.13,m)*smoothstep(.02,.15,h);
       c=mix(c,vec3(.14,.125,.22)+vec3(.96,.44,.2)*exp(-h*6.),cloud*.54);
       // Soft forward scattering, broken by the distant cloud bank.
       float aureole = exp(-r*4.) * (1.-.35*cloud);
       c+=vec3(1.,.54,.17)*(.93*aureole+1.6*exp(-r*15.));
       c+=vec3(3.9,3.,2.)*(1.-smoothstep(.027,.032,r));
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
    for (const x of [-HALF_WIDTH - 0.32, HALF_WIDTH + 0.32]) {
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
      detailMap: new T.Uniform(detail),
      sun: new T.Uniform(SUN),
      noiseMap: new T.Uniform(tile),
      screen: new T.Uniform(new T.Vector2()),
    },
    vertexShader: `
     varying vec2 vRoad, roadRight; varying vec3 toEye;
     varying float depth;
     attribute vec2 lateral;
     void main(){
       roadRight=lateral;
       vRoad=uv; toEye=cameraPosition-position;
       vec4 p=modelViewMatrix*vec4(position,1.);
       depth=-p.z;
       gl_Position=projectionMatrix*p;
     }`,
    fragmentShader: `
     uniform vec2 screen;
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
       float wet=(1.-smoothstep(.04,.8,cameraPosition.y/(depth+.01)))*(.35+.67*b.r+.51*grit-.25*k.g);
       wet*=clamp(1.29-rough+.46*tread,.18,1.);
       #ifdef PLANAR
         vec2 st=gl_FragCoord.xy/screen;
         vec2 off=tilt*.064+vec2(.007,.019)*((n.gb-.5)+(k.rr-.5)*.73+(b.ba-.5)*.86);
         col+=texture2D(reflectionMap,vec2(st.x,1.-st.y)+off).rgb*wet*.60;
       #else
         // Without a mirror pass, a grazing-angle amber sky tint and
         // pools beneath the rows of amber and cyan lamps retain depth.
         vec2 light=vec2(x-6.75,mod(s+14.,28.)-14.)*vec2(.54,.105);
         float pool=1.-smoothstep(.05,1.1,dot(light,light));
         vec3 lamp=p.x>0.?vec3(.03,.58,.81):vec3(.95,.36,.07);
         col+=(vec3(.118,.057,.037)+pool*lamp*.32)*wet;
       #endif
       float haze=1.-exp(-.000049*depth*depth);
       col=mix(col,vec3(.82,.343,.184)+vec3(.31,.18,.055)*pow(max(0.,dot(-eye,sun)),8.),haze);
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
    uniforms: { noiseMap: new T.Uniform(tile), detailMap: new T.Uniform(detail) },
    vertexShader: `varying vec2 groundUV; varying float depth;
     void main(){
       vec4 world=modelMatrix*vec4(position,1.);
       groundUV=world.xz;
       vec4 eye=viewMatrix*world;
       depth=-eye.z;
       gl_Position=projectionMatrix*eye;
     }`,
    fragmentShader: `uniform sampler2D noiseMap,detailMap;
     varying vec2 groundUV; varying float depth;
     void main(){
       vec2 p=groundUV;
       float soil=texture2D(noiseMap,p*.00045).r+.44*texture2D(noiseMap,p*.009).g+.58*texture2D(noiseMap,p*.12).b;
       vec4 sand=texture2D(detailMap,p/7.);
       vec3 color=mix(vec3(.15,.047,.031),vec3(.52,.21,.079),smoothstep(.02,2.,soil));
       color*=.25+1.26*sand.b+.6*(sand.g-.5);
       gl_FragColor=vec4(mix(color,vec3(.82,.343,.184),1.-exp(-.000045*depth*depth)),1.);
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
