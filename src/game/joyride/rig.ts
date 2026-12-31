import type { JoyrideState } from "./model";

/**
 * How the camera answers the drive: it is left behind under power, catches up
 * under brakes, trails a lane change, sinks on a landing and is knocked the
 * way a blow travels. All of it is switched off by reduced motion.
 */
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const TICK = 1 / 240;

/** Turn toward a shoulder, then centre the view when the control is released.
 * This is display time, independent of the driver's steering and impact clock. */
export function glanceRig() {
  let target = 0,
    position = 0;
  return {
    aim(fraction: number) {
      target = clamp(fraction, -1, 1);
    },
    reset() {
      target = position = 0;
    },
    update(dt: number, allowed: boolean, reduced: boolean) {
      if (!allowed) return (position = 0);
      const rate = target ? 13 : 19;
      position += (target - position) * (reduced ? 1 : 1 - Math.exp(-dt * rate));
      if (Math.abs(position - target) < 0.002) position = target;
      return position;
    },
  };
}

export function cameraRig() {
  const pose = { back: 0, side: 0, up: 0, roll: 0, shake: 0 };
  let sideRate = 0,
    upRate = 0,
    kick = 0,
    kickRate = 0,
    lag = 0,
    seen = 0,
    last = -1;
  function reset() {
    pose.back = pose.side = pose.up = pose.roll = pose.shake = 0;
    sideRate = upRate = kick = kickRate = lag = seen = 0;
  }
  return {
    pose,
    reset,
    update(state: JoyrideState, dt: number, reduced: boolean) {
      if (state.elapsed < last) reset();
      last = state.elapsed;
      const { car, impacts } = state;
      if (reduced) {
        reset();
        seen = impacts.length;
        return pose;
      }
      for (; seen < impacts.length; seen++) {
        const { kind, force, x } = impacts[seen];
        if (kind === "landing" || kind === "crater") upRate -= 6.5 * force;
        else {
          kickRate += x * force * 1.5;
          sideRate -= x * force * 6;
        }
      }
      const time = Math.min(dt, 0.1);
      for (let t = 0; t < time; t += TICK) {
        const h = Math.min(TICK, time - t);
        sideRate += (-pose.side * 90 - sideRate * 13) * h;
        pose.side += sideRate * h;
        upRate += (-pose.up * 130 - upRate * 14) * h;
        pose.up += upRate * h;
        kickRate += (-kick * 140 - kickRate * 14) * h;
        kick += kickRate * h;
      }
      const follow = 1 - Math.exp(-time * 4);
      // Short fore-aft motion as the driver loads the belt, then the seat.
      const box = state.transmission;
      const belt =
        box.age < 0.24 && !state.takedown?.crash
          ? -0.095 * Math.sin((Math.PI * 2 * box.age) / 0.24) * Math.exp(-box.age * 3)
          : 0;
      pose.back += (clamp(state.acceleration * 0.06 + belt, -0.85, 1.15) - pose.back) * follow;
      lag += (clamp(-state.lateral * 0.075, -0.75, 0.75) - lag) * follow;
      pose.side = clamp(pose.side, -0.5, 0.5);
      pose.up = clamp(pose.up, -0.5, 0.25);
      pose.roll = clamp(kick, -0.07, 0.07) + state.driftAngle * 0.035;
      // The size of a blow sets the shake. It never exceeds what the mounted views allow for.
      const hit = impacts.at(-1);
      pose.shake = hit
        ? Math.max(0, 0.125 * Math.min(1, 0.3 + hit.force) - (state.elapsed - hit.t) * 0.45)
        : 0;
      if (state.scraping && car.speed > 6) pose.shake = Math.max(pose.shake, 0.022);
      return pose;
    },
    /** Trails the car across the road. Separate from the knock, which the mounted views share. */
    get lag() {
      return lag;
    },
  };
}
