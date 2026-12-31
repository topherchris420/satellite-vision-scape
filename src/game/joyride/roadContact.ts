import { roadSlope } from "./craters";
import type { JoyrideState } from "./model";
import { buckle, shorten } from "./runningGear";
import { CARS, SECTORS } from "./structure";
import type { Tally } from "./ride";

const { track, axles, radius, mass } = CARS.mustang;
export const ARM = (axles[0] - axles[1]) * 0.5;
export const INERTIA = 1.75;
export const DROOP = 0.09;
const ROLL = 0.45;
const G = 9.81;
const HUB = 42;
const BODY = mass - 4 * HUB;
const SPRING = BODY * 0.25 * (Math.PI * 3.2) ** 2;
const PRELOAD = BODY * 0.25 * G;
const BASE = 1 / BODY;
const HEAVE = BASE * (1 + (ARM * ARM) / INERTIA + (track * track) / ROLL);
const INV = HEAVE + 1 / HUB;
const BAR = 13500;
const FRONT = 2.22,
  REAR = -2.2;
const LIMIT = 0.105;
type Height = (state: JoyrideState, s: number, x: number) => number;

/** The seven ride coordinates while the car is under power. Each
 * upright has its own unsprung mass and tyre. Impulses in N s and
 * velocities in m/s are solved together, not as a prescribed wheel
 * motion. Contact cannot pull a tyre down after it leaves the road. */
export function rideStep(
  state: JoyrideState,
  at: number,
  h: number,
  sum: Tally,
  previous: number,
  ground: Height,
) {
  const { ride, car } = state;
  const frame = state.takedown!.rig;
  ride.vy -= G * h;
  const corners = ride.hub.map((hub, i) => {
    const w = frame?.wheels[i];
    const a = i < 2 ? ARM : -ARM,
      b = i % 2 ? track : -track;
    const s = at + a,
      x = car.x + b;
    const loss = w ? w.loss + (w.previousLoss - w.loss) * previous : 0;
    const road = ground(state, s, x) - loss;
    const speed = ride.drop[i] - G * h;
    const body = ride.y + ride.pitch * a - ride.roll * b + (w?.seat ?? 0);
    const close = speed - ride.vy - ride.vp * a + ride.vr * b;
    // The upper stop progressively closes, then the piston bottoms.
    const d = hub - body;
    const bump = Math.max(0, d - 0.05);
    const rebound = Math.min(0, d + DROOP);
    const jam = Math.max(0, d - LIMIT);
    const valve = close > 0 ? 2400 : 3400;
    const damping =
      valve +
      (bump > 0 ? 5000 : 0) +
      (jam > 0 ? 11000 : 0) +
      (rebound < 0 ? 4400 : 0) +
      6000 * Math.max(0, 1 - 3.8 / Math.max(0.1, close));
    const k = SPRING + 2 * 9100000 * bump + (jam > 0 ? 2300000 : 0) + (rebound < 0 ? 520000 : 0);
    const load = PRELOAD + SPRING * d + 9100000 * bump * bump + jam * 2300000 + rebound * 520000;
    // Backward Euler for each force law, linearised about current travel.
    const softness = 1 / (h * (damping + h * k));
    const penetration = road - hub;
    const bead = Math.max(0, penetration - 0.069);
    const air = 41000 + 180000 * (w?.pressure ?? 1);
    const tyreK = air + (bead > 0 ? 3100000 : 0);
    const tyreD = 1450 + (bead > 0 ? 7100 : 0);
    const tyreSoft = 1 / (h * (tyreD + h * tyreK));
    const bias = (air * penetration + 3100000 * bead) / (tyreD + h * tyreK);
    const contact = penetration >= 0 || penetration > h * speed;
    return {
      a,
      b,
      s,
      x,
      w,
      road,
      hub,
      speed,
      d,
      close,
      load,
      softness,
      tyreSoft,
      bias,
      contact,
      bead,
      target: 0,
      j: 0,
      normal: 0,
      impact: Math.max(0, -speed),
    };
  });
  for (let i = 0; i < 4; i++) {
    const c = corners[i];
    c.target = (c.load + BAR * (c.d - corners[i ^ 1].d)) * c.softness * h;
  }
  for (let pass = 0; pass < 9; pass++) {
    for (const c of corners) {
      const { a, b } = c;
      const relative = c.speed - ride.vy - a * ride.vp + b * ride.vr;
      const j = (c.target + relative - c.j * c.softness) / (INV + c.softness);
      c.j += j;
      ride.vy += j * BASE;
      ride.vp += (j * BASE * a) / INERTIA;
      ride.vr -= (j * BASE * b) / ROLL;
      c.speed -= j / HUB;
      if (c.contact) {
        const normal = Math.max(
          -c.normal,
          (c.bias - c.speed - c.normal * c.tyreSoft) / (1 / HUB + c.tyreSoft),
        );
        c.normal += normal;
        c.speed += normal / HUB;
      }
    }
  }
  for (const [i, c] of corners.entries()) {
    const { a, b, w, s, x, normal } = c;
    const push = normal / mass;
    ride.hub[i] += h * c.speed;
    ride.drop[i] = c.speed;
    if (w) {
      // Limit pressure-induced oscillations at wheel-hop frequencies.
      w.roadLoad += (normal / h - w.roadLoad) * Math.min(1, h * 48);
      if (c.j > 0 && c.close > 0) {
        // The wishbones, progressive stop and damper share the load.
        // Only the component carried by the rod can shorten the strut.
        const force = c.j / h;
        const shaft = Math.min(12000, force) + 0.33 * Math.max(0, force - 12000);
        shorten(w, h, c.close, shaft, c.j * c.close * 0.5);
      }
      if (c.bead > 0 && normal > 0) {
        const sector = ((1.5 - w.angle / (Math.PI * 2)) * SECTORS) % SECTORS;
        buckle(w, radius, sector, c.bead * 0.7, 0, 0.5 * c.impact * normal);
      }
    }
    if (normal > 0) {
      sum.lift += push;
      const slope = roadSlope(state, s, x);
      sum.back += push * slope.ds;
      sum.aside += push * slope.dx;
      const strike = Math.max(
        0,
        Math.min(normal / HUB, c.impact + Math.max(0, car.speed * slope.ds)),
      );
      sum.worst = Math.max(sum.worst, strike);
      sum.hits += strike;
      sum.front += strike * Math.sign(a);
      sum.right += strike * Math.sign(b);
    }
  }
  // A short overhang can ground before the opposite tyres touch.
  // The rail reacts at its actual lever arm and skids along the surface.
  for (const arm of [FRONT, REAR]) {
    const gap = ride.y + ride.pitch * arm + 0.187;
    if (gap > 0.18) continue;
    const room = gap - ground(state, at + arm, car.x);
    const closing = -(ride.vy + arm * ride.vp);
    // Compress the skid plate before the rail bears directly. Solve a
    // one-sided velocity constraint at full stroke without restitution.
    if (room >= 0.066 || closing <= 0) continue;
    const target = Math.min(
      Math.max(0, room / h),
      closing / (1 + (h * 470 * (0.066 - room)) / Math.max(0.001, room)),
    );
    const push = (closing - target) / (1 + (arm * arm) / INERTIA);
    ride.vy += push;
    ride.vp += (push * arm) / INERTIA;
    sum.back += (push * 0.42 * BODY) / mass;
  }
  ride.y += ride.vy * h;
  ride.pitch += ride.vp * h;
  ride.roll += ride.vr * h;
}
