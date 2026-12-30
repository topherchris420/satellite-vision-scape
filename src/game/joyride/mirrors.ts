import * as T from "three";
import { cockpitEye } from "./mounted";
import type { RaceArt } from "./vehicleLights";

/** One rear camera supplies all three mirrors. Slopes in the camera plane. */
export const REAR_SPAN = new T.Vector2(1.65, 1.65 / 4);
export type RearView = {
  camera: T.PerspectiveCamera;
  target: T.WebGLRenderTarget;
  car: T.Group;
};

/** In the car's own frame +X points to the driver's left and +Z forwards.
 * Aim the centre of each lens down its lane. Convex curvature across the
 * small glasses buys enough horizontal coverage for a car changing lanes. */
export function lensFrame(side: -1 | 0 | 1) {
  const centre = side
    ? new T.Vector3(side * 0.8985, 0.9655, 0.3362)
    : new T.Vector3(0, 1.206, 0.2715);
  const direction = new T.Vector3(side * 0.56, side ? -0.098 : -0.046, -1).normalize();
  const normal = cockpitEye.clone().sub(centre).normalize().add(direction).normalize();
  const curvature = side ? 1.51 : 1.55;
  return { centre, normal, curvature };
}

/** Only the silvered faces, on both levels of the original mesh. Share
 * the position attribute so a side impact moves the glass and its bezel
 * together. Bodywork and the reflection in the wet road keep their own
 * material and do not sample the rear target. */
export function lensTriangles(source: T.BufferGeometry) {
  const surface = source.getAttribute("surface");
  const original = source.index!;
  const indices: number[] = [];
  const silver = (i: number) => Math.abs(surface.getX(i) - 0.015) < 0.0001 && surface.getY(i) === 1;
  for (let j = 0; j < original.count; j += 3) {
    const a = original.getX(j),
      b = original.getX(j + 1),
      c = original.getX(j + 2);
    if (silver(a) && silver(b) && silver(c)) indices.push(a, b, c);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("rest", source.getAttribute("rest"));
  g.setAttribute("position", source.getAttribute("position"));
  g.setIndex(indices);
  return g;
}

export function rearMirrors(car: T.Group, art: RaceArt, lite: boolean) {
  const width = lite ? 384 : 832;
  const target = art.keep(
    new T.WebGLRenderTarget(width, width / 4, {
      depthBuffer: true,
      stencilBuffer: false,
    }),
  );
  target.texture.name = "Joyride rear view";
  const camera = new T.PerspectiveCamera(
    T.MathUtils.radToDeg(2 * Math.atan(REAR_SPAN.y)),
    4,
    0.09,
    1450,
  );
  const rear: RearView = { camera, target, car };
  const eye = new T.Vector3();
  const inverse = new T.Quaternion();
  const lenses: T.Mesh[] = [];
  for (const part of car.children) {
    if (!(part instanceof T.Mesh) || !["body", "door-left", "door-right"].includes(part.name))
      continue;
    const g = art.keep(lensTriangles(part.geometry));
    if (!g.index?.count) continue;
    const side = part.name === "body" ? 0 : part.name === "door-left" ? 1 : -1;
    const { centre, normal, curvature } = lensFrame(side);
    const material = art.keep(
      new T.ShaderMaterial({
        uniforms: {
          glass: new T.Uniform(target.texture),
          centre: new T.Uniform(centre),
          aim: new T.Uniform(normal),
          curve: new T.Uniform(curvature),
          span: new T.Uniform(REAR_SPAN),
          eye: new T.Uniform(eye),
        },
        vertexShader: `
        attribute vec3 rest;
        uniform vec3 centre, aim, eye;
        uniform float curve;
        varying vec3 ray;
        void main(){
          vec3 n=normalize(aim+vec3((rest.xy-centre.xy)*curve,0.));
          ray=reflect(normalize(rest-eye),n);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
        fragmentShader: `
        uniform sampler2D glass;
        uniform vec2 span;
        varying vec3 ray;
        void main(){
          vec2 slope=ray.xy/(max(.04,-ray.z)*span);
          vec3 reflected=texture2D(glass,.5+.5*slope).rgb;
          float edge=1.-smoothstep(.95,1.,max(abs(slope.x),abs(slope.y)));
          gl_FragColor=vec4(vec3(.006,.01,.016)+vec3(.81,.87,.91)*reflected*edge,1.);
          #include <colorspace_fragment>
        }
      `,
        side: T.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      }),
    );
    const lens = new T.Mesh(g, material);
    lens.name = "Rear view " + part.name;
    lens.renderOrder = -1;
    lens.frustumCulled = false;
    lens.visible = false;
    part.add(lens);
    lenses.push(lens);
  }

  const interval = 1 / (lite ? 18 : 30);
  let elapsed = 0,
    active = false;
  function mount(inside: boolean) {
    if (inside !== active) {
      active = inside;
      elapsed = interval;
      for (const lens of lenses) lens.visible = active;
    }
  }
  function draw(view: T.PerspectiveCamera, dt: number) {
    if (!active || !lenses.length) return;
    // A glance changes the reflection even between rear camera frames.
    inverse.copy(car.quaternion).invert();
    eye.subVectors(view.position, car.position).applyQuaternion(inverse);
    elapsed += dt;
    if (dt > 0 && elapsed + 1e-7 < interval) return;
    elapsed = Math.max(0, elapsed - interval) % interval;
    camera.quaternion.copy(car.quaternion);
    camera.position.set(0, 1.29, -1.6).applyQuaternion(car.quaternion).add(car.position);
    return rear;
  }
  return { mount, draw };
}
