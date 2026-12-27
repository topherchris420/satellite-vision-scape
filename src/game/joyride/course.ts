import { Vector3 } from "three";

// Road coordinates in metres. This fictional circuit is independent of the site survey.
export const LENGTH = 2490;
export const HALF_WIDTH = 7.5;
export const CURVES = [
  { start: 205, end: 310, angle: 1.18 },
  { start: 690, end: 818, angle: -1.32 },
  { start: 886, end: 995, angle: -0.88 },
  { start: 1015, end: 1128, angle: 1.12 },
  { start: 1380, end: 1505, angle: 1.24 },
  { start: 1538, end: 1660, angle: -1.28 },
  { start: 1710, end: 1855, angle: -1.37 },
  { start: 1930, end: 2020, angle: 0.95 },
  { start: 2250, end: 2370, angle: 1.05 },
] as const;
export const RAMPS = [
  { s: 410, x: 0, width: 6.9, length: 16, height: 3.2, blockade: 449 },
  { s: 1230, x: -2.2, width: 6.6, length: 18, height: 3.8, blockade: 1274 },
  { s: 2110, x: 2.2, width: 6.6, length: 20, height: 4.4, blockade: 2158 },
] as const;
export const GATES: readonly [number, number][] = [
  [605, 685],
  [1322, 1380],
  [1872, 1920],
  [2380, 2470],
];

export function heading(s: number): number {
  let a = 0;
  for (const { start, end, angle } of CURVES) {
    if (s <= start) break;
    a += angle * Math.min(1, (s - start) / (end - start));
  }
  return a;
}

export function curvature(s: number): number {
  for (const { start, end, angle } of CURVES) {
    if (s < start) break;
    if (s < end) return angle / (end - start);
  }
  return 0;
}

export function path(s: number, x = 0, y = 0, out = new Vector3()): Vector3 {
  // Integrate constant-curvature arcs analytically to keep lane offsets normal
  // to the road, including at the joins between straights and bends.
  let px = 0,
    pz = 0,
    a = 0,
    cursor = 0;
  for (const { start, end, angle } of CURVES) {
    if (s <= start) break;
    px += (start - cursor) * Math.sin(a);
    pz -= (start - cursor) * Math.cos(a);
    const radius = (end - start) / angle;
    cursor = Math.min(s, end);
    const next = a + (cursor - start) / radius;
    px += (Math.cos(a) - Math.cos(next)) * radius;
    pz += (Math.sin(a) - Math.sin(next)) * radius;
    a = next;
  }
  return out.set(
    px + (s - cursor) * Math.sin(a) + x * Math.cos(a),
    y,
    pz - (s - cursor) * Math.cos(a) + x * Math.sin(a),
  );
}

export function groundHeight(s: number, x: number): number {
  for (const ramp of RAMPS) {
    const run = s - (ramp.s - ramp.length);
    if (run >= 0 && s <= ramp.s && Math.abs(x - ramp.x) <= ramp.width / 2) {
      return (ramp.height * run) / ramp.length;
    }
  }
  return 0;
}
