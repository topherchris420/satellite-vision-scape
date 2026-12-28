import * as T from "three";
import type { JoyrideState, Rider } from "./model";
import type { RaceArt } from "./vehicleLights";

/**
 * Your best run as a figure of light: the Mustang's own painted panels, one
 * draw, no lighting, no shadow and no reflection. It fades out as you drive
 * through it so it never hides the road.
 */
export function rival(art: RaceArt, car: T.Group, lite: boolean) {
  const body = car.children.find((o) => o.name === "body") as T.Mesh;
  const source = body.geometry;
  const g = art.keep(new T.BufferGeometry());
  // Its own copy: yours gets dented.
  g.setAttribute("position", source.getAttribute("position").clone());
  g.setAttribute("normal", source.getAttribute("normal").clone());
  const paint = source.groups.find((p) => p.materialIndex === 0)!;
  g.setIndex(
    new T.BufferAttribute(source.index!.array.slice(paint.start, paint.start + paint.count), 1),
  );
  const material = art.keep(
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { strength: new T.Uniform(0) },
      vertexShader: `varying float rim;
        void main(){
          vec4 eye=modelViewMatrix*vec4(position,1.);
          rim=1.-abs(dot(normalize(normalMatrix*normal),normalize(eye.xyz)));
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader: `varying float rim; uniform float strength;
        void main(){
          gl_FragColor=vec4(vec3(.16,.82,1.)*(.1+.9*rim*rim),strength);
        }`,
    }),
  );
  const mesh = new T.Mesh(g, material);
  const root = new T.Group();
  root.add(mesh);
  root.visible = false;
  root.name = "best-run";
  art.root.add(root);
  const range = lite ? 70 : 130;
  let warm = false;
  return (state: JoyrideState, ghost: Rider | null, place: (g: T.Group, r: Rider) => void) => {
    const gap = ghost ? Math.abs(ghost.s - state.car.s) : Infinity;
    const near = ghost ? Math.hypot(gap, ghost.x - state.car.x) : Infinity;
    const strength =
      T.MathUtils.smoothstep(near, 3, 8) * (1 - T.MathUtils.smoothstep(gap, range * 0.6, range));
    if (!warm) {
      // Compile behind the menu, not the first time it comes alongside.
      warm = root.visible = true;
      place(root, state.car);
      return;
    }
    root.visible = !!ghost?.active && strength > 0.01;
    if (!root.visible) return;
    material.uniforms.strength.value = 0.62 * strength;
    place(root, ghost!);
  };
}
