import { Quaternion, Vector3 } from "three";
import type { Ray } from "./acoustics";
import type { Chassis } from "./screens";

/** The visual's coordinates (+X to the driver's left, +Z forward).
 * Plane fits to native/Mustang/trim.py screen(), _P, EAVE, ARCHED and
 * PANE. Dimensions in metres. The transmission losses are estimates. */
function plane(x: number, y: number, z: number, offset: number) {
  const n = new Vector3(x, y, z);
  const h = offset / n.length();
  return { n: n.normalize(), h };
}
const panels = [
  plane(1, 0.56, 0.026, 1.311),
  plane(-1, 0.56, 0.026, 1.311),
  plane(0, 1.79, 1, 2.6),
  plane(0, 1.89, -1, 3.56),
  plane(0, 1, 0, 1.37),
  plane(0, -1, 0, -0.27),
  plane(1, 0, 0, 0.8),
  plane(-1, 0, 0, 0.8),
  plane(0, 0, 1, 0.868),
  plane(0, 0, -1, 1.49),
  // The windscreen wraps back by over ten centimetres at its ends.
  plane(0.486, 1.826, 1, 2.784),
  plane(-0.486, 1.826, 1, 2.784),
];

function edge(margin: number, width = 0.03) {
  const t = Math.max(0, Math.min(1, 0.5 + margin / (2 * width)));
  return t * t * (3 - 2 * t);
}

/** How much of a window covers the crossing? Soften the edges of
 * the pillars and seals over the width of a pinna. */
function windowAt(index: number, q: Vector3) {
  const x = Math.abs(q.x),
    y = q.y,
    z = q.z;
  if (index < 2) {
    const post = Math.abs(z + 0.64) - 0.021;
    const front = 0.24 - 1.88 * (y - 1.15) - z;
    const high = 1.276 + 0.77 * Math.min(0, z + 0.65);
    const low = z < -0.64 ? 0.972 : 0.942;
    return edge(Math.min(post, front * 0.49, z + 0.974, high - y, y - low));
  }
  if (index === 2 || index >= 10) {
    const width = 0.92 * (0.768 - 0.56 * (y - 0.962));
    return edge(Math.min(width - x, y - 0.974 + 0.082 * x * x, 1.319 - y - 0.06 * x * x));
  }
  if (index === 3) return edge(Math.min(0.55 - x, y - 1.113, 1.31 - y - 0.66 * x ** 4));
  return 0;
}

const span = new Vector3(),
  hit = new Vector3();
/** Last crossing into the car, traced backwards. A mirror receiver may
 * start outside the panel on which the path bounces. */
function opening(ear: Vector3, source: Vector3) {
  span.subVectors(source, ear);
  let exit = 1,
    side = -1;
  for (let i = 0; i < panels.length; i++) {
    const { n, h } = panels[i];
    const speed = n.dot(span);
    if (speed <= 1e-8) continue;
    const t = (h - n.dot(ear)) / speed;
    if (t > 0 && t < exit) {
      exit = t;
      side = i;
    }
  }
  if (side === -1) return 2;
  hit.copy(ear).addScaledVector(span, exit);
  const window = windowAt(side, hit);
  const incidence = Math.abs(span.dot(panels[side].n)) / span.length();
  const top = edge(hit.y - 1.27, 0.088);
  const cloth = Math.max(top, edge(-hit.z - 0.892, 0.14) * edge(hit.y - 1, 0.055));
  // Both door windows are down on the packaged Mustang. The small rear
  // quarters have glass. A glancing ray crosses more glass at an angle.
  const through = side < 2 && hit.z > -0.64 ? 2 : 0.69 + 0.31 * incidence;
  return 0.48 * cloth * (1 - window) + through * window;
}

function pass(ray: Ray, left: number, right: number, own: boolean) {
  // The powertrain, tyres and wind also excite the body directly.
  const base = own ? 0.845 : 0.385,
    extra = own ? 0.11 : 0.32;
  const hz = own ? 3650 : 1120,
    rise = own ? 3220 : 3070;
  const level = (t: number) =>
    base + extra * Math.min(1, t) + (1 - base - extra) * Math.max(0, t - 1);
  const cutoff = (t: number) =>
    hz + rise * Math.min(1, t) + (20500 - hz - rise) * Math.max(0, t - 1) ** 2;
  ray.transmit(level(left), level(right), cutoff(left), cutoff(right));
}

export class Cabin {
  private readonly origin = new Vector3();
  private readonly speed = new Vector3();
  private readonly inverse = new Quaternion();
  private readonly centre = new Vector3();
  private readonly left = new Vector3();
  private readonly right = new Vector3();
  private readonly source = new Vector3();

  private local(out: Vector3, p: Vector3, age = 0) {
    return out
      .subVectors(p, this.origin)
      .addScaledVector(this.speed, age)
      .applyQuaternion(this.inverse);
  }

  begin(car: Chassis, eye: Vector3, velocity: Vector3, left: Vector3, right: Vector3) {
    this.origin.copy(car.position);
    this.speed.copy(velocity);
    this.inverse.copy(car.quaternion).invert();
    this.local(this.centre, eye);
    // A crash or a rear camera can be outside even with Cockpit selected.
    for (const { n, h } of panels) if (n.dot(this.centre) >= h) return false;
    this.local(this.left, left);
    this.local(this.right, right);
    return true;
  }

  transmit(ray: Ray, p: Vector3, seconds: number, own: boolean) {
    // Transform the emission point at emission time. The shell travels
    // with the driver even during a glance, a slide or a jump.
    const s = this.local(this.source, p, seconds);
    pass(ray, opening(this.left, s), opening(this.right, s), own);
  }
}
