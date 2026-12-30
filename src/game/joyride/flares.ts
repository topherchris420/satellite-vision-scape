import * as T from "three";

/**
 * The glare of lamps seen head on, for as many cars as are in sight, in one
 * draw. Each is a soft disc and a long thin streak that face the lens, and
 * goes out as the lamp turns away.
 */
const WORDS = 12;

export function createFlares(capacity: number) {
  const data = new Float32Array(capacity * WORDS);
  const store = new T.InstancedInterleavedBuffer(data, WORDS).setUsage(T.DynamicDrawUsage);
  const g = new T.InstancedBufferGeometry();
  g.setAttribute(
    "position",
    new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [i, name] of ["aAt", "aOut", "aTint"].entries())
    g.setAttribute(name, new T.InterleavedBufferAttribute(store, 4, i * 4));
  g.instanceCount = 0;
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { mist: new T.Uniform(0.005) },
    vertexShader: `
      attribute vec4 aAt,aOut,aTint;
      uniform float mist;
      varying vec2 at; varying vec3 tint;
      void main(){
        vec4 eye=viewMatrix*vec4(aAt.xyz,1.);
        float away=length(eye.xyz);
        float facing=max(0.,dot(aOut.xyz,normalize(cameraPosition-aAt.xyz)));
        // A lamp is a point far off and a pool of light close to: never less than a few pixels.
        float size=aAt.w*(.55+.45*facing)+away*.0065;
        at=position.xy;
        tint=aTint.rgb*aTint.w*smoothstep(.0,.55,facing)*exp(-mist*mist*away*away*.55)*(.35+.65*smoothstep(2.,14.,away));
        eye.xyz*=1.-min(.4,.35/away);
        eye.xy+=position.xy*vec2(size*1.55,size);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      varying vec2 at; varying vec3 tint;
      void main(){
        float r=length(at*vec2(1.55,1.));
        float core=exp(-r*r*46.)*2.2, halo=pow(max(0.,1.-r),3.)*.42;
        float streak=exp(-abs(at.y)*42.)*pow(max(0.,1.-abs(at.x)),2.)*.55;
        gl_FragColor=vec4(tint*(core+halo+streak),1.);
      }`,
  });
  const mesh = new T.Mesh(g, material);
  mesh.name = "lamp-glare";
  mesh.frustumCulled = false;
  mesh.renderOrder = 109;
  let count = 0;
  return {
    mesh,
    material,
    begin() {
      count = 0;
    },
    add(
      at: T.Vector3,
      out: T.Vector3,
      size: number,
      r: number,
      g: number,
      b: number,
      power: number,
    ) {
      if (count === capacity) return;
      data.set([at.x, at.y, at.z, size, out.x, out.y, out.z, 0, r, g, b, power], count++ * WORDS);
    },
    end() {
      g.instanceCount = count;
      mesh.visible = count > 0;
      if (!count) return;
      store.clearUpdateRanges();
      store.addUpdateRange(0, count * WORDS);
      store.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      g.dispose();
      material.dispose();
    },
  };
}
export type Flares = ReturnType<typeof createFlares>;
