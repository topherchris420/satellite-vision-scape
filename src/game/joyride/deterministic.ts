import type { Quaternion, Vector3 } from "three";

/**
 * A 720 Hz lattice can amplify a one-bit difference in a contact normal
 * enough to change the next collision. JS guarantees the same binary64
 * arithmetic and square root but not the last bits of the platform maths
 * library. Keep these few functions reproducible at the simulation boundary.
 * Inputs here are finite game quantities (metres, m/s, radians), not a
 * general-purpose replacement for Math. Rendering and sound use native Math.
 */
export const hypot = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z);

// Reduce into one octant, retaining the low bits of pi/2. Evaluate the
// sine and cosine series on [-pi/4, pi/4] up to powers 17 and 16.
function wave(x: number, offset: number) {
  const turns = Math.round(x / (Math.PI * 0.5));
  const a = x - turns * 1.5707963267341256 - turns * 6.077100506506192e-11;
  const z = -a * a;
  const quadrant = (turns + offset) & 3;
  const sign = quadrant < 2 ? 1 : -1;
  if (quadrant & 1) {
    let c = 1 + z / 240;
    c = 1 + (z * c) / 182;
    c = 1 + (z * c) / 132;
    c = 1 + (z * c) / 90;
    c = 1 + (z * c) / 56;
    c = 1 + (z * c) / 30;
    c = 1 + (z * c) / 12;
    return sign * (1 + (z * c) / 2);
  }
  let s = 1 + z / 272;
  s = 1 + (z * s) / 210;
  s = 1 + (z * s) / 156;
  s = 1 + (z * s) / 110;
  s = 1 + (z * s) / 72;
  s = 1 + (z * s) / 42;
  s = 1 + (z * s) / 20;
  return sign * a * (1 + (z * s) / 6);
}
export const sin = (x: number) => wave(x, 0);
export const cos = (x: number) => wave(x, 1);

// By symmetry the slope is at most one. Two half angles bring it
// below .199. The next omitted term is < 2e-17 radians.
export function atan2(y: number, x: number) {
  const a = Math.abs(y),
    b = Math.abs(x);
  if (a === 0) return x < 0 || Object.is(x, -0) ? (Object.is(y, -0) ? -Math.PI : Math.PI) : y;
  let t = a > b ? b / a : a / b;
  t /= 1 + Math.sqrt(1 + t * t);
  t /= 1 + Math.sqrt(1 + t * t);
  const z = -t * t;
  let p = 1 / 23;
  for (let i = 21; i > 0; i -= 2) p = 1 / i + z * p;
  let theta = 4 * t * p;
  if (a > b) theta = Math.PI * 0.5 - theta;
  if (x < 0) theta = Math.PI - theta;
  return y < 0 ? -theta : theta;
}

export const asin = (x: number) => atan2(x, Math.sqrt((1 - x) * (1 + x)));

// Damping and pressure kernels have non-positive exponents. Halve the
// argument into [-1/2,0] and undo those halvings with exact powers of two.
export function exp(x: number) {
  if (x < -745) return 0;
  let n = 0;
  while (x < -0.5) {
    x *= 0.5;
    n++;
  }
  let p = 1;
  for (let i = 15; i > 0; i--) p = 1 + (x * p) / i;
  while (n-- > 0) p *= p;
  return p;
}

/** Local YXZ rotation, identical order to the vehicle meshes. */
export function orient(q: Quaternion, x: number, y: number, z: number) {
  const a = cos(x * 0.5),
    b = cos(y * 0.5),
    c = cos(z * 0.5);
  const d = sin(x * 0.5),
    e = sin(y * 0.5),
    f = sin(z * 0.5);
  return q.set(
    d * b * c + a * e * f,
    a * e * c - d * b * f,
    a * b * f - d * e * c,
    a * b * c + d * e * f,
  );
}

export function axisAngle(q: Quaternion, axis: Vector3, angle: number) {
  const s = sin(angle * 0.5);
  return q.set(axis.x * s, axis.y * s, axis.z * s, cos(angle * 0.5));
}
