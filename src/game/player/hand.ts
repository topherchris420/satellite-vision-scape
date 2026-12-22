import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * A half-closed hand at the end of a forearm that hangs along −Y: palm inward, thumb
 * forward, fingers curled around a hollow that runs front to back. It rests naturally at
 * the side, and with the forearm raised the hollow stands upright, where a steering
 * wheel's rim goes through it (HOLLOW, and CharacterAnimator's grip).
 */
export const HOLLOW = { x: 0.02, y: 0.312 };

const curl = (points: [number, number, number][], sign: number, radius: number) => {
  const path = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x * sign, y, z)));
  const tip = new THREE.SphereGeometry(radius, 8, 6);
  tip.translate(points[points.length - 1][0] * sign, points[points.length - 1][1], points[points.length - 1][2]);
  return [new THREE.TubeGeometry(path, 14, radius, 8), tip];
};

/** `sign` is +1 for the left hand, −1 for the right. */
export function handParts(sign: 1 | -1): THREE.BufferGeometry[] {
  const palm = new RoundedBoxGeometry(0.027, 0.082, 0.078, 3, 0.012);
  palm.translate(0.007 * sign, -0.288, 0.002);
  const heel = new THREE.SphereGeometry(0.02, 10, 8);
  heel.scale(0.8, 1.35, 0.95);
  heel.translate(-0.004 * sign, -0.272, 0.028);
  const parts: THREE.BufferGeometry[] = [palm, heel];
  // Index to little finger: the middle one longest, all bending at two knuckles.
  const fingers: [z: number, radius: number, length: number][] = [
    [0.032, 0.0104, 0.97],
    [0.0115, 0.0108, 1.04],
    [-0.009, 0.0104, 1],
    [-0.0285, 0.0092, 0.86],
  ];
  for (const [z, radius, length] of fingers) {
    const at = (x: number, y: number): [number, number, number] => [x, -0.312 + (y + 0.312) * length, z];
    parts.push(
      ...curl([at(0.01, -0.3), at(0.012, -0.326), at(0.002, -0.348), at(-0.02, -0.354), at(-0.044, -0.341), at(-0.052, -0.318), at(-0.046, -0.3)], sign, radius),
    );
  }
  parts.push(
    ...curl([[0, -0.262, 0.03], [-0.003, -0.281, 0.046], [-0.014, -0.301, 0.053], [-0.032, -0.316, 0.05], [-0.044, -0.322, 0.044]], sign, 0.0116),
  );
  return parts;
}
