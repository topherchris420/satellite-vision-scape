import * as T from "three";
import { mulberry32 } from "@/lib/freeroam/rng";

/** A camera-relative volume snapped to a world-space lattice. Two vertices
 * per drop, one draw, no simulation RNG, respawn loop or per-frame upload. */
export function rainfall(lite: boolean) {
  const rng = mulberry32(2409);
  const count = lite ? 2900 : 6200;
  const vertices = new Float32Array(count * 6);
  const ends = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = rng() * 38,
      y = rng() * 17,
      z = rng() * 38;
    vertices.set([x, y, z, x, y, z], i * 6);
    ends[i * 2 + 1] = 1;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(vertices, 3));
  geometry.setAttribute("end", new T.BufferAttribute(ends, 1));
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: {
      clock: new T.Uniform(0),
      density: new T.Uniform(0),
      velocity: new T.Uniform(new T.Vector3()),
    },
    vertexShader: `
      attribute float end;
      uniform float clock,density;
      uniform vec3 velocity;
      varying float alpha;
      void main(){
        vec3 fall=vec3(2.8,-14.-fract(position.x)*7.,1.6);
        vec3 p=position+clock*fall;
        p.xz=mod(p.xz-cameraPosition.xz+19.,38.)-19.;
        p.y=mod(p.y,17.)-cameraPosition.y;
        float d=length(p);
        alpha=(.055+.135*density)*(.32+.68*end)*smoothstep(1.5,4.,d)*(1.-smoothstep(11.,19.,d));
        p+=(fall-velocity)*(end-.5)*(.008+.01*fract(position.z));
        gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+p,1.);
      }`,
    fragmentShader: `varying float alpha;
      void main(){gl_FragColor=vec4(.65,.84,1.,alpha);}`,
  });
  const lines = new T.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 110;
  return {
    lines,
    update(t: number, rain: number, speed: number, angle: number, reduced: boolean) {
      const density = reduced ? rain * 0.18 : rain;
      geometry.setDrawRange(0, 2 * Math.floor(count * density));
      material.uniforms.clock.value = reduced ? t * 0.35 : t;
      material.uniforms.density.value = density;
      const v = reduced ? 0 : speed;
      material.uniforms.velocity.value.set(Math.sin(angle) * v, 0, -Math.cos(angle) * v);
    },
    dispose() {
      lines.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

/** Resolve luminous edges and a short radial exposure in one pass. Only the
 * world is sampled. The native-resolution instruments never enter this pass. */
export function lens(lite: boolean) {
  const target = new T.WebGLRenderTarget(1, 1);
  target.texture.colorSpace = T.SRGBColorSpace;
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      frame: new T.Uniform(target.texture),
      pixel: new T.Uniform(new T.Vector2()),
      blur: new T.Uniform(0),
    },
    vertexShader: `varying vec2 st;
      void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      varying vec2 st;
      uniform sampler2D frame;
      uniform vec2 pixel;
      uniform float blur;
      vec3 light(vec2 p){
        vec3 v=texture2D(frame,p).rgb;
        return v*smoothstep(.66,.99,max(v.r,max(v.g,v.b)));
      }
      void main(){
        vec3 c=texture2D(frame,st).rgb;
        vec2 axis=st-vec2(.5,.56);
        vec2 dr=axis*blur*smoothstep(.13,.56,length(axis));
        if(blur>0.) c=.5*c+.25*(texture2D(frame,st+dr).rgb+texture2D(frame,st-dr).rgb);
        vec2 q=pixel*vec2(2.4,1.6);
        c+=.055*(light(st+q)+light(st-q)+light(st+vec2(q.x,-q.y))+light(st+vec2(-q.x,q.y)));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const plane = new T.PlaneGeometry(2, 2);
  scene.add(new T.Mesh(plane, material));
  return {
    draw(renderer: T.WebGLRenderer, world: T.Scene, eye: T.Camera, size: T.Vector2, speed: number) {
      const blur = T.MathUtils.smoothstep(speed, lite ? 41 : 34, 57) * 0.009;
      // On portable systems the lamp sprites provide local glow at low speed.
      if (lite && !blur) {
        renderer.render(world, eye);
        return;
      }
      target.setSize(size.x, size.y);
      material.uniforms.pixel.value.set(1 / size.x, 1 / size.y);
      material.uniforms.blur.value = blur;
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      try {
        renderer.render(world, eye);
      } finally {
        renderer.setRenderTarget(previous);
      }
      renderer.render(scene, camera);
    },
    dispose() {
      plane.dispose();
      material.dispose();
      target.dispose();
    },
  };
}
