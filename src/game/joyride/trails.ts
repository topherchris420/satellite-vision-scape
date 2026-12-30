import * as THREE from "three";
import { mulberry32 } from "@/lib/freeroam/rng";
import { DustSystem } from "../effects/DustSystem";
import { SkidMarks } from "../effects/SkidMarks";
import { WHEEL } from "../vehicles/mustang/body";
import { groundHeight, heading, path, railSide } from "./course";
import { roadHeight } from "./craters";
import type { JoyrideState } from "./model";
import type { RaceArt } from "./vehicleLights";

/** One bounded batch per kind of trail. No object allocation when a wheel slips. */
export function createTrails(art: RaceArt, lite: boolean) {
  const smoke = art.keep(new DustSystem(lite ? 64 : 160, art.soft));
  const marks = art.keep(new SkidMarks(lite ? 480 : 1152));
  // Pressed in, with tread, lip and wet sheen. Light devices keep flat marks.
  marks.setRelief(!lite);
  art.root.add(smoke.points, marks.mesh);
  const wheels = [-1, 1].map((side) => ({
    side,
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
    whole: true,
  }));
  const up = new THREE.Vector3();
  const at = new THREE.Vector3();
  const edge = new THREE.Vector3();
  const bursts = sparks(art, lite);
  let lastTime = -1,
    laying: "none" | "rubber" | "soil" = "none",
    travel = 0,
    mud = 0;
  let rng = mulberry32(71418);
  let vent = 0;

  /** A tired radiator. The first sign that the bodywork is most of the way gone. */
  function steam(state: JoyrideState, dt: number, reducedMotion: boolean) {
    const { car, damage, elapsed } = state;
    if (damage < 0.55 || elapsed < vent) return;
    vent = elapsed + (lite ? 0.12 : 0.07);
    const angle = heading(car.s) + car.yaw;
    path(car.s, car.x, car.y + 0.95, at);
    const reach = 1.55 + car.speed * dt;
    smoke.setTint(0xd8dfe8);
    smoke.emit(
      at.x + Math.sin(angle) * reach,
      at.y,
      at.z - Math.cos(angle) * reach,
      Math.sin(angle) * car.speed * 0.72,
      1.5,
      -Math.cos(angle) * car.speed * 0.72,
      0.28 + 0.3 * damage,
      0.55,
      (reducedMotion ? 0.05 : 0.13) * damage,
    );
  }

  return (state: JoyrideState, dt: number, reducedMotion: boolean) => {
    const { elapsed, car, braking, drifting } = state;
    if (elapsed < lastTime) {
      marks.clear();
      smoke.clear();
      bursts.reset();
      laying = "none";
      vent = travel = mud = 0;
      rng = mulberry32(71418);
    }
    const moved = elapsed > lastTime && dt > 0;
    lastTime = elapsed;
    if (moved) {
      steam(state, dt, reducedMotion);
      const landed = state.lastLanding >= 0 && elapsed - state.lastLanding < 0.35;
      const ground = groundHeight(car.s, car.x);
      const slip =
        car.y - ground < 0.12 &&
        car.speed > 4 &&
        (drifting || (braking && car.speed > 16) || landed || state.lock > 0.4);
      // Standing water goes up in sheets from under the arches.
      const spray = state.water > 0.12 && car.speed > 9;
      // Loose material at the lane edge lifts even without a skid.
      const down = car.y - ground < 0.12;
      const dusty = (Math.abs(car.x) > 5.65 || state.roughRoad > 0.2) && car.speed > 12 && down;
      // Red earth from the verge and the craters stays in the tread for a while.
      const step = car.speed * dt;
      mud = Math.max(mud - step / 45, state.roughRoad > 0.3 || state.yard === "in" ? 1 : 0);
      if (Math.abs(car.x) > 6.1) mud = Math.max(mud, 0.75);
      const kind = slip ? "rubber" : mud > 0.04 && down && car.speed > 2 ? "soil" : "none";
      if (slip || spray || (dusty && !reducedMotion) || kind !== "none") {
        const angle = heading(car.s) + car.yaw;
        const c = Math.cos(angle),
          s = Math.sin(angle);
        path(car.s, car.x, ground, up);
        smoke.setTint(spray ? 0xbfdcff : landed || dusty ? 0xffbb78 : 0xffe6cf);
        for (const wheel of wheels) {
          const x = wheel.side * WHEEL.track;
          at.set(up.x + c * x + s * WHEEL.rearX, ground, up.z + s * x - c * WHEEL.rearX);
          const width = kind === "soil" ? 0.145 : 0.128;
          // Nothing is printed on air: a wheel over a hole lifts the ribbon.
          const whole = roadHeight(state, car.s + WHEEL.rearX, car.x + x) > -0.05;
          edge.set(c * width, 0, s * width);
          const ax = at.x - edge.x,
            az = at.z - edge.z,
            bx = at.x + edge.x,
            bz = at.z + edge.z;
          const { a, b } = wheel;
          // Cut the ribbon across pauses and teleports. Never join two separate drifts.
          const length = Math.hypot(ax - a.x, az - a.z);
          if (kind !== "none" && laying === kind && whole && wheel.whole && length < 7) {
            const soil = kind === "soil";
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
              soil ? 0.115 : 0.006,
              soil ? 0.046 : 0.005,
              soil ? 0.022 : 0.014,
              soil ? 0.85 * mud : 0.75,
              soil ? 0.85 * mud : 0.75,
              elapsed,
              soil,
              travel,
              length,
            );
          }
          a.set(ax, ground, az);
          b.set(bx, ground, bz);
          wheel.whole = whole;
          if (!slip && !spray && !dusty) continue;
          const spread = spray ? wheel.side * (3 + 3 * rng()) : (rng() - 0.5) * 3.6;
          smoke.emit(
            at.x,
            ground + 0.23,
            at.z,
            s * 5 + c * spread,
            (spray ? 3.4 : 1.25) + rng(),
            -c * 5 + s * spread,
            0.62 + rng() * 0.48,
            0.83,
            Math.min(spray ? 0.5 : slip ? 0.37 : 0.15, dt * (spray ? 20 : slip ? 12 : 5)) *
              (reducedMotion ? 0.33 : 1),
          );
        }
      }
      laying = kind;
      travel += step;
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
  let start = -1,
    side = 0,
    amount = 1;
  return {
    reset() {
      start = -1;
    },
    update(state: JoyrideState, reducedMotion: boolean) {
      const { car, elapsed, impacts } = state;
      const impact = impacts.at(-1);
      let hit = impact?.t ?? -1;
      // A rail keeps throwing them for as long as you lean on it.
      if (state.scraping && elapsed - Math.max(start, hit) > 0.16) hit = elapsed;
      else hit = Math.max(hit, start);
      // Takedown strikes its own, by the hundred (sparks.ts).
      chips.visible = hit >= 0 && elapsed - hit < 0.72 && !reducedMotion && !state.takedown;
      if (!chips.visible) return;
      if (start !== hit) {
        start = hit;
        const fresh = impact?.t === hit;
        side = fresh ? impact!.x : state.scraping ? railSide(car) : 0;
        amount = fresh ? Math.min(1, 0.25 + impact!.force) : 0.3;
        const s =
          car.s +
          (fresh
            ? impact!.kind === "landing" || impact!.kind === "crater"
              ? -1.44
              : 1.86 * impact!.z
            : 0.6);
        path(s, car.x + side * 0.25, car.y, chips.position);
        chips.rotation.y = Math.PI - heading(s);
      }
      let n = 0;
      for (const [i, ray] of rays.entries()) {
        if (i > count * amount) break;
        const t = elapsed - start - ray.delay;
        if (t < 0 || t > 0.65) continue;
        const y = 0.16 + t * ray.y - 5.9 * t * t;
        if (y < 0) continue;
        // Off the side that touched. The driver's right is -X here.
        const x = side ? -Math.sign(side) * Math.abs(ray.x) * 0.35 : ray.x;
        chip.position.set(Math.sign(x) * 0.69 + t * x, y, t * ray.z);
        chip.rotation.set(-Math.atan2(ray.y - 11.8 * t, ray.z), Math.atan2(x, ray.z), 0, "YXZ");
        chip.scale.setScalar(1 - 0.9 * t);
        chip.updateMatrix();
        chips.setMatrixAt(n++, chip.matrix);
      }
      chips.count = n;
      chips.instanceMatrix.needsUpdate = true;
    },
  };
}
