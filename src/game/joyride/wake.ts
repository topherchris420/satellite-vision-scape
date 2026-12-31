import * as T from "three";
import { WHEEL } from "../vehicles/mustang/body";
import type { Scene } from "./scene";
import { rushAt } from "./speed";
import type { RaceArt } from "./vehicleLights";

/** Metres from the tyre to the last of the mist. */
const LONG = 8.5;
/** How much of the car's speed the mist loses at once. The rest it is dragged along at. */
const SLIP = 0.7;

/**
 * The water a car drags off a wet road: a cone of mist behind each rear tyre.
 * It rides with the car, and the noise in it runs back down the road, so it
 * holds together at any frame rate. Puffs left behind at 66 m/s would stand a
 * metre apart and be through the camera in six frames.
 */
export function wake(art: RaceArt, road: T.Group, ground: Scene["ground"], lite: boolean) {
  const geometry = art.keep(
    new T.CylinderGeometry(1, 1, 1, lite ? 10 : 18, lite ? 5 : 10, true)
      .translate(0, 0.5, 0)
      .rotateX(-Math.PI / 2),
  );
  const material = art.keep(
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        noiseMap: new T.Uniform(ground.tile),
        travel: new T.Uniform(0),
        power: new T.Uniform(0),
        night: new T.Uniform(0),
        flame: new T.Uniform(new T.Color(0)),
      },
      vertexShader: `
        varying float around,l,high,depth; varying vec3 facing,eye,along;
        void main(){
          l=-position.z;
          // Thrown wide as it leaves the tyre, then hanging as the air slows it.
          float wide=mix(.13,1.05,pow(l,.72));
          vec3 p=vec3(position.x*wide+.45*l,position.y*wide*.72+.1+.34*l,-l*${LONG.toFixed(1)});
          around=atan(position.y,position.x)*.159;
          high=p.y;
          facing=normalMatrix*vec3(position.xy,.12);
          along=normalMatrix*vec3(.05,.04,-1.);
          vec4 v=modelViewMatrix*vec4(p,1.);
          eye=-v.xyz; depth=-v.z;
          gl_Position=projectionMatrix*v;
        }`,
      fragmentShader: `
        uniform sampler2D noiseMap;
        uniform float travel,power,night;
        uniform vec3 flame;
        varying float around,l,high,depth; varying vec3 facing,eye,along;
        void main(){
          // Thick through the middle, nothing at the outline, soft where it meets the
          // road. Looking down the length of it, there is far more of it in the way.
          vec3 v=normalize(eye);
          float across=length(cross(v,normalize(along)));
          float deep=clamp(dot(normalize(facing),v)/max(.24,across),0.,1.);
          float back=l*${LONG.toFixed(1)}-travel*${SLIP.toFixed(1)};
          float n=.6*texture2D(noiseMap,vec2(around*.05,back*.0021)).r
                 +.4*texture2D(noiseMap,vec2(around*.12+.3,back*.0062)).g;
          float a=power*deep*deep*smoothstep(.24,.72,n+.1-.2*l)*smoothstep(0.,.05,l)
            *(1.-l*l)*smoothstep(-.02,.24,high)*smoothstep(1.2,3.4,depth);
          if(a<.004) discard;
          gl_FragColor=vec4(mix(vec3(1.02,.95,.90),vec3(.30,.36,.47),night)+flame*(1.-l),a);
          #include <colorspace_fragment>
        }`,
    }),
  );
  const cones = [-1, 1].map((side) => {
    const cone = new T.Mesh(geometry, material);
    cone.scale.x = side;
    cone.position.set(side * WHEEL.track, 0, WHEEL.rearX);
    // Over the road and its glow, under the smoke.
    cone.renderOrder = 4;
    cone.frustumCulled = false;
    road.add(cone);
    return cone;
  });
  return {
    /** `flame` lights the mist from in front while the nitrous burns. */
    update(s: number, speed: number, flame: T.Color | null, reduced: boolean) {
      const u = material.uniforms;
      const power = ground.storm.x * Math.pow(rushAt(speed), 0.7);
      for (const cone of cones) cone.visible = power > 0.02;
      u.power.value = Math.min(1, power) * (reduced ? 0.35 : 0.9);
      u.travel.value = reduced ? 0 : s;
      u.night.value = ground.storm.y;
      if (flame) u.flame.value.copy(flame).multiplyScalar(0.5);
      else u.flame.value.setScalar(0);
    },
  };
}
