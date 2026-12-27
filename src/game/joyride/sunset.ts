import * as T from "three";
import { HALF_WIDTH, LENGTH, path } from "./course";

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
      dir: new T.Uniform(new T.Vector3(0.62, 0.125, -0.77).normalize()),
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
       vec3 c=mix(vec3(.96,.323,.2),vec3(.39,.105,.28),smoothstep(.01,.16,h));
       c=mix(c,vec3(.023,.06,.19),smoothstep(.115,.39,h));
       c=mix(c,vec3(.011,.034,.097),smoothstep(.34,.9,h));
       vec2 p=v.xz/max(.015,h+.025)*.008+vec2(.23,.41);
       float m=texture2D(noiseMap,p*.59).r+.48*texture2D(noiseMap,p*1.63).g+.205*texture2D(noiseMap,p*4.).b;
       float cloud=smoothstep(.78,1.13,m)*smoothstep(.02,.15,h);
       c=mix(c,vec3(.071,.049,.17)+vec3(.8,.28,.16)*exp(-h*8.),cloud*.7);
       c+=vec3(1.,.56,.16)*(.91*exp(-r*5.)+.84*exp(-r*17.)+3.9*(1.-smoothstep(.028,.031,r)));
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
  for (const [i, hue] of [0x9f5575, 0x713e63, 0x452f55].entries()) {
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
export function asphalt(tile: T.Texture, reflection: T.Texture | null) {
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const v = new T.Vector3();
  for (let s = -110; s <= LENGTH + 112; s += 2) {
    const index = positions.length / 3;
    for (const x of [-HALF_WIDTH - 0.32, HALF_WIDTH + 0.32]) {
      path(s, x, 0, v);
      positions.push(v.x, v.y, v.z);
      uv.push(x, s);
    }
    if (index) indices.push(index - 2, index - 1, index, index, index - 1, index + 1);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  const material = new T.ShaderMaterial({
    defines: reflection ? { PLANAR: 1 } : {},
    uniforms: {
      reflectionMap: new T.Uniform(reflection),
      noiseMap: new T.Uniform(tile),
      screen: new T.Uniform(new T.Vector2()),
    },
    vertexShader: `
     varying vec2 vRoad;
     varying float depth;
     void main(){
       vRoad=uv;
       vec4 p=modelViewMatrix*vec4(position,1.);
       depth=-p.z;
       gl_Position=projectionMatrix*p;
     }`,
    fragmentShader: `
     uniform vec2 screen;
     uniform sampler2D noiseMap,reflectionMap;
     varying vec2 vRoad;
     varying float depth;
     void main(){
       vec2 p=vRoad;
       float x=abs(p.x),s=p.y;
       vec4 n=texture2D(noiseMap,p*.38),b=texture2D(noiseMap,p*.0042),k=texture2D(noiseMap,p*.034);
       float grit=clamp(.7*n.r+.32*n.g+.17*b.a,.0,1.);
       vec3 base=vec3(.056,.051,.085)*(.50+grit*.8+b.g*.52);
       float aa=clamp(depth*.001,.007,.09);
       float edge=1.-smoothstep(.067,.072+aa,abs(x-7.2));
       float center=1.-smoothstep(.045,.055+aa,abs(x-.092));
       float lane=(1.-smoothstep(.053,.056+aa,abs(x-3.61)))*step(3.8,mod(s,7.5));
       vec3 col=mix(base,vec3(1.,.53,.066),center*(.60+.35*n.r));
       col=mix(col,vec3(.78,.72,.69),max(edge,lane)*(.52+.44*n.r));
       float tread=1.-smoothstep(.09,.32,abs(abs(mod(x,3.6)-1.8)-.79));
       col*=1.-tread*.19;
       float wet=(1.-smoothstep(.04,.8,cameraPosition.y/(depth+.01)))*(.35+.67*b.r+.51*grit-.25*k.g);
       #ifdef PLANAR
         vec2 st=gl_FragCoord.xy/screen;
         vec2 off=vec2(.007,.019)*((n.gb-.5)+(k.rr-.5)*.73+(b.ba-.5)*.86);
         col+=texture2D(reflectionMap,vec2(st.x,1.-st.y)+off).rgb*wet*.42;
       #else
         // Without a mirror pass, a grazing-angle pink sky tint and
         // pools beneath the rows of amber and cyan lamps retain depth.
         vec2 light=vec2(x-6.75,mod(s+14.,28.)-14.)*vec2(.54,.105);
         float pool=1.-smoothstep(.05,1.1,dot(light,light));
         vec3 lamp=p.x>0.?vec3(.03,.58,.81):vec3(.95,.36,.07);
         col+=(vec3(.088,.026,.052)+pool*lamp*.32)*wet;
       #endif
       col=mix(col,vec3(.64,.226,.235),1.-exp(-.000043*depth*depth));
       gl_FragColor=vec4(col,1.);
       #include <colorspace_fragment>
     }`,
  });
  return new T.Mesh(geo, material);
}

export function shoulders(tile: T.Texture) {
  // Large-scale variations at the shoulder are
  // generated locally. No external map downloads are needed.
  const material = new T.ShaderMaterial({
    uniforms: { noiseMap: new T.Uniform(tile) },
    vertexShader: `varying vec2 groundUV; varying float depth;
     void main(){
       vec4 world=modelMatrix*vec4(position,1.);
       groundUV=world.xz;
       vec4 eye=viewMatrix*world;
       depth=-eye.z;
       gl_Position=projectionMatrix*eye;
     }`,
    fragmentShader: `uniform sampler2D noiseMap;
     varying vec2 groundUV; varying float depth;
     void main(){
       vec2 p=groundUV;
       float soil=texture2D(noiseMap,p*.00045).r+.44*texture2D(noiseMap,p*.009).g+.58*texture2D(noiseMap,p*.12).b;
       vec3 color=mix(vec3(.089,.025,.026),vec3(.36,.142,.082),smoothstep(.02,2.,soil));
       gl_FragColor=vec4(mix(color,vec3(.682,.227,.25),1.-exp(-.000045*depth*depth)),1.);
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
