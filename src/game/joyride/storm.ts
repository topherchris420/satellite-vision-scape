import * as T from "three";
import { mulberry32 } from "@/lib/freeroam/rng";
import { heading, path } from "./course";
import type { JoyrideState } from "./model";
import { flash, RAIN, strikeClock } from "./presentation";
import { STILL, type Streak } from "./speed";
import { GRADE_GLSL, LOG_DEPTH } from "./film";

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
      rush: new T.Uniform(0),
      grit: new T.Uniform(0),
    },
    vertexShader: `
      attribute float end;
      uniform float clock,density,rush,grit;
      uniform vec3 velocity;
      varying float alpha;
      void main(){
        // Rain falls. Grit hangs over the road, and only shows itself at speed.
        vec3 fall=mix(vec3(${RAIN.x},-${RAIN.low}.-fract(position.x)*${RAIN.span}.,${RAIN.z}),vec3(1.5,.0,.9),grit);
        vec3 p=position+clock*fall;
        p.xz=mod(p.xz-cameraPosition.xz+19.,38.)-19.;
        p.y=mod(p.y,mix(17.,2.3,grit))-cameraPosition.y;
        float d=length(p);
        alpha=mix(.055+.135*density,.20*rush,grit)*(.32+.68*end)*(1.+.5*rush)
          *smoothstep(1.5,4.,d)*(1.-smoothstep(11.,19.,d))
          *mix(1.,1.-smoothstep(.9,1.7,p.y+cameraPosition.y),grit);
        p+=(fall-velocity)*(end-.5)*(.008+.01*fract(position.z))*(1.+rush);
        gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+p,1.);
      }`,
    fragmentShader: `uniform float grit; varying float alpha;
      void main(){gl_FragColor=vec4(mix(vec3(.65,.84,1.),vec3(1.,.83,.62),grit),alpha);}`,
  });
  const lines = new T.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 110;
  return {
    lines,
    update(
      t: number,
      rain: number,
      speed: number,
      angle: number,
      reduced: boolean,
      rush = 0,
      dry = false,
    ) {
      const density = reduced ? rain * 0.18 : rain;
      const dust = dry && !reduced && rush > 0.12 ? 0.16 : 0;
      geometry.setDrawRange(0, 2 * Math.floor(count * (dry ? dust : density)));
      material.uniforms.rush.value = rush;
      material.uniforms.grit.value = +dry;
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

/** One forked bolt, far ahead and off to a side. Drawn only for the half second it lasts. */
export function lightning() {
  const rng = mulberry32(60611);
  const vertices: number[] = [];
  function fork(x: number, y: number, floor: number, width: number, branches: number) {
    while (y > floor) {
      const nx = x + (rng() - 0.5) * 30,
        ny = Math.max(floor, y - 14 - rng() * 20);
      vertices.push(x - width, y, 0, x + width, y, 0, nx - width, ny, 0);
      vertices.push(x + width, y, 0, nx + width, ny, 0, nx - width, ny, 0);
      if (branches && rng() < 0.32) fork(nx, ny, ny - 60, width * 0.5, 0);
      x = nx;
      y = ny;
    }
  }
  fork(0, 330, 0, 1.5, 1);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  const material = new T.MeshBasicMaterial({
    color: 0xdfe6ff,
    fog: false,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.visible = false;
  mesh.frustumCulled = false;
  const clock = strikeClock();
  let placed = -1,
    warm = false;
  return {
    mesh,
    update(state: JoyrideState, flashing: boolean) {
      const { index, age } = clock(state);
      const power = flash(age);
      mesh.visible = power > 0;
      if (!mesh.visible) {
        // Compile behind the menu, not at the first strike.
        mesh.visible = !warm;
        warm = true;
        material.opacity = 0;
        return 0;
      }
      if (placed !== index) {
        placed = index;
        const { s } = state.car;
        // Square to the line of sight, on alternate sides of the road.
        path(s, 0, 0, mesh.position);
        const angle = heading(s) + (index % 2 ? 0.34 : -0.42);
        mesh.position.x += Math.sin(angle) * 620;
        mesh.position.z -= Math.cos(angle) * 620;
        mesh.rotation.y = -angle;
      }
      material.opacity = flashing ? Math.min(1, power * 1.6) : 0.4 * Math.min(1, power * 2);
      return flashing ? power : 0;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

/** Resolve luminous edges, a short radial exposure and the colour grade in one
 * pass. Only the world is sampled. The native-resolution instruments never
 * enter this pass. It stands in for the full film (film.ts) on light devices. */
export function lens(lite: boolean) {
  const target = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  target.texture.colorSpace = T.SRGBColorSpace;
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new T.ShaderMaterial({
    defines: lite ? { LITE: 1 } : {},
    depthTest: false,
    depthWrite: false,
    uniforms: {
      frame: new T.Uniform(target.texture),
      depthMap: new T.Uniform(target.depthTexture),
      plane: new T.Uniform(new T.Vector2()),
      packDepth: new T.Uniform(0),
      pixel: new T.Uniform(new T.Vector2()),
      blur: new T.Uniform(0),
      car: new T.Uniform(new T.Vector4()),
      night: new T.Uniform(0),
    },
    vertexShader: `varying vec2 st;
      void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      varying vec2 st;
      uniform sampler2D frame, depthMap;
      uniform vec2 plane;
      ${LOG_DEPTH}
      uniform vec2 pixel;
      uniform float blur,night;
      // The player's car on the screen: its middle, and half its size.
      uniform vec4 car;
      ${GRADE_GLSL}
      vec3 light(vec2 p){
        vec3 v=texture2D(frame,p).rgb;
        return v*smoothstep(.66,.99,max(v.r,max(v.g,v.b)));
      }
      void main(){
        vec3 c=texture2D(frame,st).rgb;
        vec2 axis=st-vec2(.5,.54);
        vec2 dr=axis*blur*smoothstep(.10,.56,length(axis));
        if(car.z>0.) dr*=smoothstep(.75,1.35,length((st-car.xy)/car.zw));
        if(blur>0.){
          // Spread the taps by a different share at each pixel, or they show as echoes.
          float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          vec3 sum=c;
          for(float i=0.;i<6.;i++) sum+=texture2D(frame,st+dr*((i+grain)/3.-1.)).rgb;
          c=sum/7.;
        }
        #ifdef LITE
        // At low speed the lamp sprites are glow enough on portable systems.
        if(blur>0.)
        #endif
        {
          vec2 q=pixel*vec2(2.4,1.6);
          c+=.03*(light(st+q)+light(st-q)+light(st+vec2(q.x,-q.y))+light(st+vec2(-q.x,q.y)));
        }
        c*=1.-.62*smoothstep(.2,.9,length(axis));
        c=grade(c,night);
        // sRGB from a square root, to within a hundredth and without three powers.
        float z=texture2D(depthMap,st).r;
        float metres=plane.x*plane.y/(plane.y-z*(plane.y-plane.x));
        gl_FragColor=vec4(c+.15*c*(1.-c),viewAlpha(metres));
      }`,
  });
  const plane = new T.PlaneGeometry(2, 2);
  const at = new T.Vector3();
  scene.add(new T.Mesh(plane, material));
  return {
    /** What the world is drawn to. Its shaders have to be compiled for this. */
    target,
    draw(
      renderer: T.WebGLRenderer,
      world: T.Scene,
      eye: T.PerspectiveCamera,
      size: T.Vector2,
      speed: number,
      night: number,
      packDepth = false,
      streak: Streak = STILL,
      car?: T.Vector3,
    ) {
      material.uniforms.plane.value.set(eye.near, eye.far);
      material.uniforms.packDepth.value = +packDepth;
      const blur =
        T.MathUtils.smoothstep(speed, lite ? 41 : 34, 57) * 0.009 +
        0.022 * Math.max(0, streak.rush - 0.2) +
        0.03 * Math.max(0, streak.shutter - 0.9);
      const box = material.uniforms.car.value as T.Vector4;
      box.set(0, 0, 0, 0);
      if (car && streak.rush > 0) {
        at.copy(car)
          .setY(car.y + 0.66)
          .applyMatrix4(eye.matrixWorldInverse);
        const away = -at.z;
        // From the driver's seat or the bonnet there is no car to keep sharp.
        if (away > 3) {
          const tall = eye.projectionMatrix.elements[5] / away;
          at.applyMatrix4(eye.projectionMatrix);
          box.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5, (tall * 0.72) / eye.aspect, tall * 0.62);
        }
      }
      material.uniforms.night.value = night;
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
      target.depthTexture?.dispose();
      target.dispose();
    },
  };
}
