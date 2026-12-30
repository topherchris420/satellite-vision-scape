import { BufferGeometry, Float32BufferAttribute, PlaneGeometry } from "three";
import { beside, FACILITY, openRuns, type Spot } from "./facility";

/** Ground and wear share a draw call, texture coordinates, haze and lighting.
 * The large base plane follows the camera. The narrower strips use the
 * fixed world positions from the exterior layout. */
export function shoulderGeometry() {
  // Subdivision keeps depth interpolation local on software WebGL.
  const plane = new PlaneGeometry(2600, 2600, 32, 32);
  const xyz = Array.from(plane.getAttribute("position").array);
  const index = Array.from(plane.index!.array);
  // Signed distance in half-widths, metres to each end, material.
  const wear = Array<number>((xyz.length / 3) * 4).fill(0);
  plane.dispose();

  function lay(line: Spot[], half: number, kind: number, margin = half + 2) {
    for (const run of openRuns(line, margin)) {
      const last = run.length - 1;
      // A paved junction continues into the next segment. Only fade
      // ends clipped near the race. Keep all joins off the driveable road.
      const joinStart = kind === 3 && beside(run[0]).clear > 12;
      const joinEnd = kind === 3 && beside(run[last]).clear > 12;
      if (kind === 1) {
        // Soften sharp polyline bends in the dry wash.
        const points = run.slice();
        for (let i = 1; i < last; i++) {
          const [a, b] = [points[i - 1], points[i + 1]];
          run[i] = [(a[0] + 2 * points[i][0] + b[0]) / 4, (a[1] + 2 * points[i][1] + b[1]) / 4];
        }
      }
      const distance = [0];
      const normal: Spot[] = [];
      for (let i = 1; i < run.length; i++) {
        const dx = run[i][0] - run[i - 1][0],
          dz = run[i][1] - run[i - 1][1];
        const length = Math.hypot(dx, dz);
        normal.push([dz / length, -dx / length]);
        distance.push(distance[i - 1] + length);
      }
      const total = distance[distance.length - 1];
      for (const [i, [x, z]] of run.entries()) {
        // Join consecutive edges with a bounded miter. The outer 30% is
        // reserved for the irregular fade into the undisturbed ground.
        const [ax, az] = normal[Math.max(0, i - 1)];
        const [bx, bz] = normal[Math.min(i, normal.length - 1)];
        const radius = half / Math.max(1.25, 1 + ax * bx + az * bz);
        const n = xyz.length / 3;
        const cap = i === 0 && joinStart ? -half : i === last && joinEnd ? half : 0;
        // A shallow crown lets the centre win the depth test wherever
        // strips meet, instead of drawing coplanar overlapping shoulders.
        for (const side of [1.3, 0, -1.3]) {
          xyz.push(
            x - az * cap + (ax + bx) * radius * side,
            0.021 * kind - Math.abs(side) * 0.011,
            z + ax * cap + (az + bz) * radius * side,
          );
          wear.push(
            side,
            distance[i] + (joinStart ? 6 : 0),
            total - distance[i] + (joinEnd ? 6 : 0),
            kind,
          );
        }
        if (i)
          for (const v of [n - 3, n - 2]) {
            index.push(v, v + 1, v + 4, v, v + 4, v + 3);
          }
      }
    }
  }
  lay(FACILITY.creek, 6.5, 1, 9);
  for (const track of FACILITY.tracks) lay(track, 1.8, 2);
  for (const [i, road] of FACILITY.roads.entries()) lay(road, i ? 2.8 : 3.5, 3);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(xyz, 3));
  geometry.setAttribute("wear", new Float32BufferAttribute(wear, 4));
  geometry.setIndex(index);
  return geometry;
}
