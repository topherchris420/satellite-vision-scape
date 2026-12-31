import * as fixed from "./deterministic";
import { ARM, INERTIA, DROOP } from "./roadContact";
import { RAMPS } from "./course";
import type { Flight, Rider } from "./model";

const GRAVITY = 9.81;

/** Follow the actual ramp surface and launch with the vertical component of
 * the distance covered this step. A car that drives off the side just drops.
 * Returns the downward speed on touchdown, otherwise zero. */
export function flight(car: Rider, f: Flight, previous: number, dt: number, combat = false) {
  if (f.airtime > 0) {
    f.airtime += dt;
    car.y += f.vertical * dt - 0.5 * GRAVITY * dt * dt;
    f.vertical -= GRAVITY * dt;
    // Gravity acts through the centre of mass. It curves the trajectory
    // without rotating the car. Keep the pitch momentum imparted at takeoff.
    if (combat) {
      car.pitch += (f.pitchRate ?? 0) * dt;
      if ("ride" in f && f.vertical < 0) {
        // An 11 m/s return can traverse nearly the entire droop in
        // one tick. Rewind to first tyre contact on the same flight
        // parabola and give only the remainder to the strut solver.
        const overlap = DROOP + ARM * Math.abs(car.pitch) - car.y;
        if (overlap < 0) return 0;
        const rate = f.pitchRate ?? 0;
        const closing = -f.vertical + Math.sign(car.pitch) * rate * ARM;
        const back = Math.min(
          dt,
          (2 * overlap) /
            Math.max(
              0.001,
              closing + Math.sqrt(Math.max(0, closing * closing - 2 * GRAVITY * overlap)),
            ),
        );
        car.y -= f.vertical * back + 0.5 * GRAVITY * back * back;
        car.pitch -= rate * back;
        f.vertical += GRAVITY * back;
        f.airtime -= back;
        f.groundTime = back;
        return -f.vertical;
      }
    } else car.pitch = fixed.atan2(f.vertical, Math.max(car.speed, 10));
    return car.y <= 0 ? -f.vertical : 0;
  }
  for (const [i, r] of RAMPS.entries()) {
    const foot = r.s - r.length;
    if (previous < foot && car.s >= foot && Math.abs(car.x - r.x) <= r.width / 2) f.ramp = i;
  }
  if (f.ramp < 0) return 0;
  const r = RAMPS[f.ramp];
  const slope = r.height / r.length;
  const run = car.s - (r.s - r.length);
  car.y = Math.min(r.height, run * slope);
  car.pitch = fixed.atan2(slope, 1) * Math.max(0, Math.min(run / 1.8, 1));
  const offEdge = Math.abs(car.x - r.x) > r.width / 2;
  if (car.s >= r.s || offEdge) {
    f.vertical = offEdge ? 0 : (slope * (car.s - previous)) / dt;
    // In combat events the suspension takes up the excess kick at the lip.
    // Limit takeoff, never the ballistic arc or the speed of the fall.
    if (combat) {
      f.vertical = Math.min(f.vertical, 6.5);
      // After the front axle clears the lip the rear pair still exert
      // half the static load, until they leave too or reach full droop.
      // Angular impulse / pitch inertia, both per kilogram.
      const rear = Math.min(0.09, (2 * ARM) / Math.max(1, car.speed));
      f.pitchRate = offEdge ? 0 : (-0.5 * GRAVITY * ARM * rear) / INERTIA;
    }
    if (combat && !offEdge) {
      // Split the lip crossing as well. Never count a complete airborne
      // tick when only a fraction of the step extended beyond the ramp.
      const air = dt * Math.min(1, (car.s - r.s) / Math.max(0.001, car.s - previous));
      car.y += f.vertical * air - 0.5 * GRAVITY * air * air;
      f.vertical -= GRAVITY * air;
      car.pitch += (f.pitchRate ?? 0) * air;
      f.airtime = Math.max(1e-10, air);
    } else f.airtime = dt;
  }
  return 0;
}

export function land(car: Rider, f: Flight, speed: number) {
  const drop = Math.max(0, Math.min(1, (speed - 7) / 12));
  car.speed *= 1 - 0.07 * drop;
  car.pitch = car.y = f.vertical = f.airtime = 0;
  f.ramp = -1;
  f.pitchRate = 0;
  return drop;
}
