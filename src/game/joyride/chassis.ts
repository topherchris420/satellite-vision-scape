import { Vector3, type Object3D } from "three";
import { DROOP } from "./roadContact";
import { WHEEL } from "../vehicles/mustang/body";
import type { JoyrideState } from "./model";

/**
 * Suspension travel for the eye only. Sprung mass answers the forces the
 * simulation reports: it squats, dives, leans out of bends and is knocked by
 * blows. Nothing reads back from here.
 */
interface Spring {
  at: number;
  rate: number;
}
const spring = (): Spring => ({ at: 0, rate: 0 });
function settle(s: Spring, target: number, stiffness: number, damping: number, dt: number) {
  s.rate += ((target - s.at) * stiffness - s.rate * damping) * dt;
  s.at += s.rate * dt;
}
const TICK = 1 / 240;
const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));

export function chassis() {
  const pitch = spring(),
    roll = spring(),
    heave = spring();
  let seen = 0,
    last = -1,
    lateral = 0,
    sway = 0;
  const pose = { pitch: 0, roll: 0, heave: 0 };
  return {
    pose,
    update(state: JoyrideState, dt: number, reduced: boolean, drop = 0) {
      if (state.elapsed < last) {
        for (const s of [pitch, roll, heave]) s.at = s.rate = 0;
        seen = lateral = sway = 0;
      }
      const moved = Math.min(0.1, Math.max(0, state.elapsed - last));
      last = state.elapsed;
      for (; seen < state.impacts.length; seen++) {
        const i = state.impacts[seen];
        if (state.takedown && i.kind === "landing") continue;
        if (i.kind === "landing" || i.kind === "crater") {
          heave.rate -= 1.5 * i.force;
          pitch.rate -= 0.35 * i.force;
        } else {
          roll.rate += i.x * i.force * 0.95;
          pitch.rate -= i.z * i.force * 0.7;
          heave.rate += 0.3 * i.force;
        }
      }
      if (moved > 0) {
        const push = (state.lateral - lateral) / moved;
        lateral = state.lateral;
        sway += (clamp(push, 40) - sway) * Math.min(1, moved * 14);
      }
      const airborne = state.airtime > 0;
      const time = Math.min(dt, 0.1);
      for (let t = 0; t < time; t += TICK) {
        const h = Math.min(TICK, time - t);
        settle(pitch, airborne ? 0 : -state.transfer * 0.026, 170, 15, h);
        settle(roll, airborne ? 0 : -sway * 0.0011, 150, 13, h);
        settle(heave, airborne && !state.takedown ? 0.07 : state.water * -0.015, 190, 15, h);
      }
      // A car set on the floor has short, hard springs.
      const amount = (reduced ? 0.35 : 1) * (1 - 7 * drop);
      pose.pitch = clamp(pitch.at, 0.055) * amount;
      pose.roll = clamp(roll.at, 0.075) * amount;
      pose.heave = clamp(heave.at, 0.085) * amount;
      return pose;
    },
  };
}

/** Front left first, in the body's frame: +X is the driver's left and +Z is forward. */
const WHEELS = [WHEEL.frontX, WHEEL.rearX].flatMap((z) => [
  [WHEEL.track, z],
  [-WHEEL.track, z],
]);
/** How far a wheel can hang below its place in the body, and how far it can be pushed up. */

const SQUASH = 0.1;

/**
 * The body moves on its springs; the wheels stay on the road. Given the body
 * as it is drawn, returns how far each wheel has to stand above its place in
 * it. In the air there is no road, so the wheels hang.
 */
export function struts() {
  const travel = [0, 0, 0, 0];
  const at = new Vector3();
  return (state: JoyrideState, body: Object3D, dt: number, drop = 0): readonly number[] => {
    const { car, ride, ramp, airtime } = state;
    // Quick enough to follow a hole, slow enough that a wheel drops rather than jumps.
    const follow = 1 - Math.exp(-45 * dt);
    for (const [i, [x, z]] of WHEELS.entries()) {
      at.set(x, 0, z).applyQuaternion(body.quaternion).add(body.position);
      const road = ramp >= 0 ? car.y + z * Math.sin(car.pitch) : ride.hub[i];
      const want = airtime > 0 ? -DROOP : Math.max(-DROOP, Math.min(SQUASH + drop, road - at.y));
      travel[i] += (want - travel[i]) * follow;
    }
    return travel;
  };
}
