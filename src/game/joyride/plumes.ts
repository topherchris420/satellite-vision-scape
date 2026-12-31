import * as T from "three";

/**
 * Smoke, dust and fire on the graphics card. Each puff is written once, when
 * it is born, and the shader works out where it has got to from the race
 * clock: pausing or slowing the race needs no special case. Smoke covers and
 * fire adds, in the same draw, by using premultiplied colour.
 */
export interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  born: number;
  life: number;
  /** Metres across, at birth and at the end. */
  from: number;
  to: number;
  /** 0 is cold smoke, 1 is the heart of a fireball. */
  heat: number;
  alpha: number;
  /** How quickly the air stops it, and how fast it rises (or falls). */
  drag: number;
  lift: number;
  tint: number;
}

const WORDS = 16;
const WIND = "vec3(1.5,.1,.9)";

export function plumes(capacity: number, noise: T.Texture, sun: T.Vector3) {
  const data = new Float32Array(capacity * WORDS);
  const store = new T.InstancedInterleavedBuffer(data, WORDS).setUsage(T.DynamicDrawUsage);
  const g = new T.InstancedBufferGeometry();
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [i, name] of ["aStart", "aMove", "aSize", "aLook"].entries())
    g.setAttribute(name, new T.InterleavedBufferAttribute(store, 4, i * 4));
  g.instanceCount = 0;
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
    uniforms: {
      clock: new T.Uniform(0),
      noiseMap: new T.Uniform(noise),
      sun: new T.Uniform(sun),
      night: new T.Uniform(0),
      haze: new T.Uniform(new T.Color()),
      mist: new T.Uniform(0.007),
      flash: new T.Uniform(new T.Vector4()),
    },
    vertexShader: `
      attribute vec4 aStart,aMove,aSize,aLook;
      uniform float clock;
      varying vec2 at;
      varying vec4 look;
      varying vec3 world,tint;
      varying float age,seed,depth;
      void main(){
        float t=clock-aStart.w;
        age=t/aSize.x;
        look=vec4(aLook.x,aLook.y,0.,0.);
        seed=fract(aStart.w*7.13+aStart.x*.37+aStart.z*.71);
        at=position.xy;
        if(t<0.||age>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
        float drag=max(.01,aLook.z);
        vec3 p=aStart.xyz+aMove.xyz*(1.-exp(-drag*t))/drag;
        p.y+=aMove.w*(t-(1.-exp(-1.4*t))/1.4);
        p+=${WIND}*t*smoothstep(0.,2.2,t)*step(-4.,aMove.w);
        float size=mix(aSize.y,aSize.z,1.-exp(-3.2*age));
        p.y=max(p.y,size*.22);
        float spin=(seed-.5)*(2.4+t*1.1)+seed*6.283;
        vec2 q=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*position.xy*size*.5;
        vec4 eye=viewMatrix*vec4(p,1.);
        eye.xy+=q;
        // Never let a puff wrap itself round the lens.
        look.w=smoothstep(.4,2.6,-eye.z);
        depth=-eye.z;
        world=p+vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0])*q.x
              +vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1])*q.y;
        float c=aLook.w;
        tint=vec3(floor(c/65536.),mod(floor(c/256.),256.),mod(c,256.))/255.;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      uniform sampler2D noiseMap;
      uniform vec3 sun,haze;
      uniform vec4 flash;
      uniform float clock,night,mist;
      varying vec2 at;
      varying vec4 look;
      varying vec3 world,tint;
      varying float age,seed,depth;
      void main(){
        float r=length(at);
        if(r>1.) discard;
        vec2 p=at*.017+vec2(seed*3.7,seed*9.1);
        float n=.58*texture2D(noiseMap,p-vec2(0.,age*.012)).r
               +.29*texture2D(noiseMap,p*2.3+age*.02).g
               +.13*texture2D(noiseMap,p*5.1).b;
        // Billows: a round body eaten away by noise, more of it as it ages.
        float body=1.-r*r;
        float density=smoothstep(.20+.34*age,.52+.38*age,body*.72+n*.62-.12);
        // Meet the road softly instead of slicing through it.
        density*=smoothstep(-.02,.34,world.y)*look.w;
        float fade=(1.-smoothstep(.45,1.,age))*smoothstep(0.,.03,age);
        float a=density*look.y*fade;
        if(a<.003) discard;
        // Light it as a ball: bright towards the sun, and glowing at the thin
        // edge when the sun is behind it.
        vec3 eye=normalize(cameraPosition-world);
        vec3 side=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
        vec3 up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
        vec3 normal=normalize(side*at.x+up*at.y+eye*sqrt(max(.02,1.-r*r))+(n-.5)*.9);
        // The same billows a little nearer the sun. Where they are thicker than
        // here, this side of the smoke lies in their shadow.
        vec2 to=vec2(dot(sun,side),dot(sun,up))*.0062;
        float m=.62*texture2D(noiseMap,p+to-vec2(0.,age*.012)).r+.38*texture2D(noiseMap,p*2.3+to*2.+age*.02).g;
        float fold=clamp(1.+(n-m)*2.7,.34,1.75);
        float day=1.-night;
        float lit=.5+.5*dot(normal,sun);
        float through=pow(max(0.,dot(-eye,sun)),5.)*(1.-density*.82);
        vec3 c=tint*fold*(mix(vec3(.30,.31,.36),vec3(.05,.065,.12),night)*(.72+.28*normal.y)
              +vec3(1.,.60,.32)*day*(.52*lit*lit+1.5*through));
        if(flash.w>0.){vec3 d=flash.xyz-world;c+=tint*vec3(1.,.42,.12)*flash.w*.55/(1.+dot(d,d)*.05);}
        c=mix(c,haze,1.-exp(-mist*mist*depth*depth));
        // Fire cools from the outside in: white, yellow, orange, then soot.
        float heat=look.x*(1.-smoothstep(.04,.72,age+.30*(1.-density)-.2*n));
        vec3 glow=vec3(3.1,.92,.16)*heat*heat+vec3(1.9,1.5,.8)*pow(heat,5.);
        gl_FragColor=vec4(c*a*(1.-.85*heat)+glow*a,a*(1.-.35*heat));
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(g, material);
  mesh.name = "plumes";
  mesh.frustumCulled = false;
  mesh.renderOrder = 108;
  let cursor = 0,
    written = 0,
    from = Infinity,
    to = -1;
  return {
    mesh,
    material,
    get count() {
      return written;
    },
    emit(p: Puff) {
      const i = cursor * WORDS;
      data.set([p.x, p.y, p.z, p.born, p.vx, p.vy, p.vz, p.lift], i);
      data.set([p.life, p.from, p.to, 0, p.heat, p.alpha, p.drag, p.tint], i + 8);
      from = Math.min(from, cursor);
      to = Math.max(to, cursor);
      cursor = (cursor + 1) % capacity;
      written = Math.min(capacity, written + 1);
    },
    update(clock: number) {
      material.uniforms.clock.value = clock;
      g.instanceCount = written;
      if (to < 0) return;
      store.clearUpdateRanges();
      store.addUpdateRange(from * WORDS, (to - from + 1) * WORDS);
      store.needsUpdate = true;
      from = Infinity;
      to = -1;
    },
    clear() {
      cursor = written = 0;
      from = Infinity;
      to = -1;
      g.instanceCount = 0;
    },
    dispose() {
      mesh.removeFromParent();
      g.dispose();
      material.dispose();
    },
  };
}
export type Plumes = ReturnType<typeof plumes>;
