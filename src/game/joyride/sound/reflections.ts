import { Vector3 } from "three";

const a = new Vector3();
const b = new Vector3();
const tangent = new Vector3();

/**
 * First-order specular reflection on a convex spherical shell. For a valid
 * reflection, the ray to each endpoint must leave the *outside* of the shell.
 * On that common visible arc the path length is convex. Find where its two
 * tangential derivatives cancel. Bisecting the directions to the centre gives
 * a large angular error for cars passing close to the skin.
 *
 * Returns spherical spreading relative to a flat mirror, or zero in shadow.
 * point and normal belong to the caller. No allocation on the mixing path.
 */
export function sphereImage(
  eye: Vector3,
  source: Vector3,
  centre: Vector3,
  radius: number,
  point: Vector3,
  normal: Vector3,
) {
  const d1 = a.subVectors(eye, centre).length(),
    d2 = b.subVectors(source, centre).length();
  if (Math.min(d1, d2) <= radius) return 0;
  a.divideScalar(d1);
  b.divideScalar(d2);
  const dot = Math.min(1, Math.max(-1, a.dot(b)));
  if (dot > 0.99999999) normal.copy(a);
  else {
    const arc = Math.acos(dot);
    let lo = Math.max(0, arc - Math.acos(radius / d2)),
      hi = Math.min(arc, Math.acos(radius / d1));
    if (hi <= lo) return 0;
    tangent.copy(b).addScaledVector(a, -dot).normalize();
    const sinArc = Math.sqrt(1 - dot * dot);
    const u = radius / d1,
      v = radius / d2;
    for (let i = 0; i < 14; i++) {
      const theta = 0.5 * (lo + hi);
      const ct = Math.cos(theta),
        st = Math.sin(theta);
      const left = st / Math.sqrt(1 + u * u - 2 * u * ct);
      const right =
        (sinArc * ct - dot * st) / Math.sqrt(1 + v * v - 2 * v * (dot * ct + sinArc * st));
      if (left > right) hi = theta;
      else lo = theta;
    }
    const theta = 0.5 * (lo + hi);
    normal.copy(a).multiplyScalar(Math.cos(theta)).addScaledVector(tangent, Math.sin(theta));
  }
  point.copy(centre).addScaledVector(normal, radius);
  const e = eye.distanceTo(point),
    s = source.distanceTo(point);
  const incidence = Math.max(0.001, (d1 * a.dot(normal) - radius) / e);
  const curvature = (2 * e * s) / (radius * (e + s));
  return 1 / Math.sqrt((1 + curvature * incidence) * (1 + curvature / incidence));
}
