import * as T from "three";

/**
 * Hot metal. Each spark is written once, when it is struck, and the shader
 * works out its flight, its bounce and its trail from the race clock, so slow
 * motion stretches it and a pause holds it still.
 */
const WORDS = 8;

export function createSparks(capacity: number) {
  const data = new Float32Array(capacity * WORDS);
  const store = new T.InstancedInterleavedBuffer(data, WORDS).setUsage(T.DynamicDrawUsage);
  const g = new T.InstancedBufferGeometry();
  // Along the trail, then across it.
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("aStart", new T.InterleavedBufferAttribute(store, 4, 0));
  g.setAttribute("aMove", new T.InterleavedBufferAttribute(store, 4, 4));
  g.instanceCount = 0;
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    uniforms: { clock: new T.Uniform(0) },
    vertexShader: `
      attribute vec4 aStart,aMove;
      uniform float clock;
      varying float warm, across;
      vec3 flight(float t){
        t=max(t,0.);
        float k=1.1, e=(1.-exp(-k*t))/k;
        vec3 p=aStart.xyz+aMove.xyz*e;
        p.y=aStart.y+aMove.y*t-4.9*t*t;
        // One bounce off the road, at a third of the speed it came down with.
        float land=(aMove.y+sqrt(max(0.,aMove.y*aMove.y+19.6*max(0.,aStart.y-.02))))/9.8;
        if(t>land){float u=t-land, v=.34*(9.8*land-aMove.y);p.y=max(.02,.02+v*u-4.9*u*u);}
        return p;
      }
      void main(){
        float t=clock-aStart.w, life=aMove.w, age=t/life;
        if(t<0.||age>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
        vec4 a=viewMatrix*vec4(flight(t),1.), b=viewMatrix*vec4(flight(t-.026-.02*(1.-age)),1.);
        vec2 way=a.xy-b.xy; way=length(way)>1e-4?normalize(way):vec2(0.,1.);
        vec4 eye=mix(b,a,position.x);
        eye.xy+=vec2(-way.y,way.x)*position.y*(.009+.0012*-eye.z)*(1.-.6*age);
        warm=(1.-age)*(.35+.65*position.x);
        across=position.y;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      varying float warm, across;
      void main(){
        // A thin trail is shaded past its own edges, where these run below nothing.
        float core=max(0.,1.-across*across), heat=max(0.,warm);
        gl_FragColor=vec4((vec3(4.2,1.35,.26)*heat+vec3(2.6,2.2,1.4)*heat*heat*heat)*core,1.);
      }`,
  });
  const mesh = new T.Mesh(g, material);
  mesh.name = "sparks";
  mesh.frustumCulled = false;
  mesh.renderOrder = 110;
  let cursor = 0,
    written = 0,
    last = -9;
  return {
    mesh,
    emit(at: { x: number; y: number; z: number }, v: number[], born: number, life: number) {
      data.set([at.x, at.y, at.z, born, v[0], v[1], v[2], life], cursor * WORDS);
      cursor = (cursor + 1) % capacity;
      written = Math.min(capacity, written + 1);
      last = Math.max(last, born + life);
      store.needsUpdate = true;
    },
    update(clock: number) {
      material.uniforms.clock.value = clock;
      g.instanceCount = written;
      mesh.visible = clock < last;
    },
    clear() {
      cursor = written = 0;
      last = -9;
    },
    dispose() {
      mesh.removeFromParent();
      g.dispose();
      material.dispose();
    },
  };
}
