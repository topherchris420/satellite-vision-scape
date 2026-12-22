/** Plain-array mesh building for the Mustang: no three.js, so it runs in tests and workers. */
export { clamp, lerp } from "../../core/math";

export type Vec3 = [number, number, number];

export interface MeshData {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

export const normalize = (a: ArrayLike<number>): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const vec = (a: ArrayLike<number>, i: number): Vec3 => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function computeNormals(positions: ArrayLike<number>, indices: ArrayLike<number>): number[] {
  const n = new Array<number>(positions.length).fill(0);
  for (let i = 0; i < indices.length; i += 3) {
    const a = vec(positions, indices[i]);
    const c = cross(
      sub(vec(positions, indices[i + 1]), a),
      sub(vec(positions, indices[i + 2]), a),
    );
    for (let k = 0; k < 3; k++) for (let x = 0; x < 3; x++) n[indices[i + k] * 3 + x] += c[x];
  }
  for (let i = 0; i < n.length; i += 3) {
    const v = normalize([n[i], n[i + 1], n[i + 2]]);
    n[i] = v[0];
    n[i + 1] = v[1];
    n[i + 2] = v[2];
  }
  return n;
}

/** Surface of revolution about y. `profile` runs from bottom to top as [radius, y]. */
export function lathe(profile: [number, number][], centre: Vec3, segments = 40): MeshData {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let run = 0;
  const maxR = Math.max(...profile.map((p) => p[0]));
  profile.forEach(([r, y], j) => {
    if (j) run += Math.hypot(r - profile[j - 1][0], y - profile[j - 1][1]);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      positions.push(centre[0] + Math.cos(a) * r, centre[1] + y, centre[2] + Math.sin(a) * r);
      uvs.push((i / segments) * maxR * 2 * Math.PI, run);
    }
  });
  const w = segments + 1;
  for (let j = 0; j < profile.length - 1; j++)
    for (let i = 0; i < segments; i++) {
      const a = j * w + i;
      indices.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  const normals = computeNormals(positions, indices);
  // Weld the seam so it does not show as a crease.
  for (let j = 0; j < profile.length; j++) {
    const a = j * w * 3;
    const b = (j * w + segments) * 3;
    const v = normalize([
      normals[a] + normals[b],
      normals[a + 1] + normals[b + 1],
      normals[a + 2] + normals[b + 2],
    ]);
    for (let k = 0; k < 3; k++) normals[a + k] = normals[b + k] = v[k];
  }
  return { positions, normals, uvs, indices };
}
