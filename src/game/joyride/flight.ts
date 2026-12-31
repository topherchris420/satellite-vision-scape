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
    car.pitch = Math.atan2(f.vertical, Math.max(car.speed, 10));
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
  car.pitch = Math.atan(slope) * Math.max(0, Math.min(run / 1.8, 1));
  const offEdge = Math.abs(car.x - r.x) > r.width / 2;
  if (car.s >= r.s || offEdge) {
    f.vertical = offEdge ? 0 : (slope * (car.s - previous)) / dt;
    // In combat events the suspension takes up the excess kick at the lip.
    // Limit takeoff, never the ballistic arc or the speed of the fall.
    if (combat) f.vertical = Math.min(f.vertical, 6.5);
    f.airtime = dt;
  }
  return 0;
}

export function land(car: Rider, f: Flight, speed: number) {
  const drop = Math.max(0, Math.min(1, (speed - 7) / 12));
  car.speed *= 1 - 0.07 * drop;
  car.pitch = car.y = f.vertical = f.airtime = 0;
  f.ramp = -1;
  return drop;
}
