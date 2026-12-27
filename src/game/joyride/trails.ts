import * as THREE from "three";
import { mulberry32 } from "@/lib/freeroam/rng";
import { DustSystem } from "../effects/DustSystem";
import { SkidMarks } from "../effects/SkidMarks";
import { WHEEL } from "../vehicles/mustang/body";
import { groundHeight, heading, path } from "./course";
import type { JoyrideState } from "./model";
import type { RaceArt } from "./vehicleLights";

/** One bounded batch per kind of trail. No object allocation when a wheel slips. */
export function createTrails(art: RaceArt, lite: boolean) {
  const smoke = art.keep(new DustSystem(lite ? 64 : 160, art.soft));
  const marks = art.keep(new SkidMarks(lite ? 480 : 1152));
  art.root.add(smoke.points, marks.mesh);
  const wheels = [-1, 1].map((side) => ({
    side,
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
  }));
  const up = new THREE.Vector3();
  const at = new THREE.Vector3();
  const edge = new THREE.Vector3();
  const bursts = sparks(art, lite);
  let lastTime = -1,
    laying = false;
  let rng = mulberry32(71418);

  return (state: JoyrideState, dt: number, reducedMotion: boolean) => {
    const { elapsed, car, braking, drifting } = state;
    if (elapsed < lastTime) {
      marks.clear();
      smoke.clear();
      bursts.reset();
      laying = false;
      rng = mulberry32(71418);
    }
    const moved = elapsed > lastTime && dt > 0;
    lastTime = elapsed;
    if (moved) {
      const landed = state.lastLanding >= 0 && elapsed - state.lastLanding < 0.35;
      const ground = groundHeight(car.s, car.x);
      const slip =
        car.y - ground < 0.12 &&
        car.speed > 4 &&
        (drifting || (braking && car.speed > 16) || landed);
      // Loose material at the lane edge lifts even without a skid.
      const dusty = Math.abs(car.x) > 5.65 && car.speed > 12 && car.y - ground < 0.12;
      if (slip || (dusty && !reducedMotion)) {
        const angle = heading(car.s) + car.yaw;
        const c = Math.cos(angle),
          s = Math.sin(angle);
        path(car.s, car.x, ground, up);
        smoke.setTint(landed || dusty ? 0xffbb78 : 0xffe6cf);
        for (const wheel of wheels) {
          const x = wheel.side * WHEEL.track;
          at.set(up.x + c * x + s * WHEEL.rearX, ground, up.z + s * x - c * WHEEL.rearX);
          const width = 0.128;
          edge.set(c * width, 0, s * width);
          const ax = at.x - edge.x,
            az = at.z - edge.z,
            bx = at.x + edge.x,
            bz = at.z + edge.z;
          const { a, b } = wheel;
          // Cut the ribbon across pauses and teleports. Never join two separate drifts.
          if (slip && laying && Math.hypot(ax - a.x, az - a.z) < 7) {
            marks.add(
              a.x,
              a.y,
              a.z,
              b.x,
              b.y,
              b.z,
              ax,
              ground,
              az,
              bx,
              ground,
              bz,
              0.006,
              0.005,
              0.014,
              0.75,
              0.75,
              elapsed,
            );
          }
          a.set(ax, ground, az);
          b.set(bx, ground, bz);
          const spread = (rng() - 0.5) * 3.6;
          smoke.emit(
            at.x,
            ground + 0.23,
            at.z,
            s * 5 + c * spread,
            1.25 + rng(),
            -c * 5 + s * spread,
            0.62 + rng() * 0.48,
            0.83,
            Math.min(slip ? 0.37 : 0.15, dt * (slip ? 12 : 5)) * (reducedMotion ? 0.33 : 1),
          );
        }
      }
      laying = slip;
      smoke.update(dt);
      marks.update(elapsed);
    }
    bursts.update(state, reducedMotion);
  };
}

/** One instanced impact fan in road coordinates, frozen to the place of contact. */
function sparks(art: RaceArt, lite: boolean) {
  const count = lite ? 36 : 112;
  const chips = art.keep(
    new THREE.InstancedMesh(
      art.keep(new THREE.BoxGeometry(0.047, 0.047, 0.65)),
      art.keep(new THREE.MeshBasicMaterial({ toneMapped: false })),
      count,
    ),
  );
  chips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  chips.frustumCulled = false;
  art.root.add(chips);
  const chip = new THREE.Object3D();
  const rng = mulberry32(92314);
  const rays = Array.from({ length: count }, (_, i) => {
    chips.setColorAt(i, new THREE.Color(i % 3 ? 0xffad27 : 0xfff5c4));
    return { x: (rng() - 0.5) * 20, y: 2 + rng() * 5, z: rng() * 13 + 3, delay: rng() * 0.074 };
  });
  let start = -1;
  return {
    reset() {
      start = -1;
    },
    update(state: JoyrideState, reducedMotion: boolean) {
      const { car, lastImpact, lastLanding, elapsed } = state;
      const hit = Math.max(lastImpact, lastLanding);
      chips.visible = hit >= 0 && elapsed - hit < 0.72 && !reducedMotion;
      if (!chips.visible) return;
      if (start !== hit) {
        start = hit;
        const s = car.s + (hit === lastLanding ? -1.44 : 1.86);
        path(s, car.x, car.y, chips.position);
        chips.rotation.y = Math.PI - heading(s);
      }
      let n = 0;
      for (const ray of rays) {
        const t = elapsed - start - ray.delay;
        if (t < 0 || t > 0.65) continue;
        const y = 0.16 + t * ray.y - 5.9 * t * t;
        if (y < 0) continue;
        chip.position.set(Math.sign(ray.x) * 0.69 + t * ray.x, y, t * ray.z);
        chip.rotation.set(-Math.atan2(ray.y - 11.8 * t, ray.z), Math.atan2(ray.x, ray.z), 0, "YXZ");
        chip.scale.setScalar(1 - 0.9 * t);
        chip.updateMatrix();
        chips.setMatrixAt(n++, chip.matrix);
      }
      chips.count = n;
      chips.instanceMatrix.needsUpdate = true;
    },
  };
}
