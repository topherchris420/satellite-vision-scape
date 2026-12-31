import * as fixed from "./deterministic";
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
  // Each gap asks for more than the last (see clearanceSpeed). The third is
  // beyond the car without nitrous.
  { s: 410, x: 0, width: 6.9, length: 16, height: 3.2, blockade: 463 },
  { s: 1230, x: -2.2, width: 6.6, length: 18, height: 3.8, blockade: 1294 },
  { s: 2110, x: 2.2, width: 6.6, length: 20, height: 4.4, blockade: 2201 },
] as const;
/** A roadblock is parked this share of the way to its ramp's own line. */
export const BLOCK_SHIFT = 0.32;
/** Three acts, each with its own stunt. */
export const SECTORS = [
  { from: 0, name: "Open country" },
  { from: 830, name: "Maintenance yard" },
  { from: 1660, name: "Storm front" },
] as const;
/** Slide through the first bend: metres count anywhere between the two lines. */
export const SWEEP = { start: 196, end: 345, target: 40 } as const;
/**
 * A fictional works yard inside the right-hand bend after the second jump.
 * It is a second lane of the same (s, x) strip, so a tighter radius is a
 * genuinely shorter drive. `nose` is the crash cushion that splits the lanes.
 */
export const YARD = {
  start: 1360,
  nose: 1412,
  split: 1428,
  rejoin: 1490,
  end: 1546,
  divider: 8.3,
  half: 1.8,
  outer: 16.6,
} as const;
/** Parked containers in the yard, as centres and half extents. */
export const CONTAINERS = [
  { s: 1450, x: 10.9, length: 3.1, width: 1.22 },
  { s: 1481, x: 15.8, length: 3.1, width: 1.22 },
] as const;
/** Standing water. It lies on the tempting line, and never closer than one per view. */
export const PUDDLES = [
  { s: 262, x: 3.3, width: 2.5, length: 13 },
  { s: 560, x: -2.6, width: 2.6, length: 11 },
  { s: 756, x: -3.4, width: 2.5, length: 14 },
  { s: 1074, x: 3.4, width: 2.5, length: 13 },
  { s: 1592, x: -3.4, width: 2.5, length: 13 },
  { s: 1786, x: -3.3, width: 2.6, length: 15 },
  { s: 1974, x: 3.2, width: 2.6, length: 12 },
  { s: 2312, x: 3.3, width: 2.6, length: 15 },
] as const;
/**
 * Where the street's lights stand, for whoever builds them and for whatever
 * shows them back. Metres: across from the centre line, up, and along the road.
 */
export const STREET = {
  lamp: { gap: 28, x: HALF_WIDTH - 0.15, y: 9.39, wide: 1.31, long: 0.34 },
  fin: { gap: 56, first: 14, x: 9.35, y: 5.4, tall: 0.62, long: 1.7 },
  rib: { gap: 6, x: HALF_WIDTH + 0.22, y: 4.98, tall: 7.95, long: 0.51, top: 9.28, wide: 12.8 },
  rail: { x: HALF_WIDTH + 0.1, y: 0.8 },
};
export const GATES: readonly [number, number][] = [
  [605, 685],
  [1322, 1352],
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

export function path(
  s: number,
  x = 0,
  y = 0,
  out = new Vector3(),
  math: Pick<Math, "sin" | "cos"> = fixed,
): Vector3 {
  // Integrate constant-curvature arcs analytically to keep lane offsets normal
  // to the road, including at the joins between straights and bends.
  let px = 0,
    pz = 0,
    a = 0,
    cursor = 0;
  for (const { start, end, angle } of CURVES) {
    if (s <= start) break;
    px += (start - cursor) * math.sin(a);
    pz -= (start - cursor) * math.cos(a);
    const radius = (end - start) / angle;
    cursor = Math.min(s, end);
    const next = a + (cursor - start) / radius;
    px += (math.cos(a) - math.cos(next)) * radius;
    pz += (math.sin(a) - math.sin(next)) * radius;
    a = next;
  }
  return out.set(
    px + (s - cursor) * math.sin(a) + x * math.cos(a),
    y,
    pz - (s - cursor) * math.cos(a) + x * math.sin(a),
  );
}

const middle = new Vector3();
/** The road coordinate of a point in the world. `hint` is any place within a bend of it. */
export function locate(
  p: { x: number; z: number },
  hint: number,
  math: Pick<Math, "sin" | "cos"> = fixed,
): { s: number; x: number } {
  let s = hint,
    x = 0;
  for (let i = 0; i < 12; i++) {
    path(s, 0, 0, middle, math);
    const a = heading(s);
    const dx = p.x - middle.x,
      dz = p.z - middle.z;
    const along = dx * math.sin(a) - dz * math.cos(a);
    x = dx * math.cos(a) + dz * math.sin(a);
    s += Math.max(-40, Math.min(along / Math.max(0.4, 1 - x * curvature(s)), 40));
    if (Math.abs(along) < 1e-7) break;
  }
  return { s, x };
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

/** Rise per metre along the road: the ramps, and nothing else. */
export function groundSlope(s: number, x: number): number {
  for (const r of RAMPS)
    if (s >= r.s - r.length && s <= r.s && Math.abs(x - r.x) <= r.width / 2)
      return r.height / r.length;
  return 0;
}

const EDGE = HALF_WIDTH - 1;
const ease = (from: number, to: number, s: number) =>
  Math.max(0, Math.min(1, (s - from) / (to - from)));

/** Where the centre of a car can be. Taper the yard's walls, never step them. */
export function corridor(s: number, x: number): [number, number] {
  if (s <= YARD.start || s >= YARD.end) return [-EDGE, EDGE];
  const opening = Math.min(ease(YARD.start, YARD.start + 20, s), 1 - ease(1500, YARD.end, s));
  const right = EDGE + (YARD.outer - EDGE) * opening;
  const wedge =
    YARD.half * Math.min(ease(YARD.nose, YARD.split, s), 1 - ease(YARD.rejoin, 1500, s));
  if (wedge <= 0) return [-EDGE, right];
  return x < YARD.divider ? [-EDGE, YARD.divider - wedge] : [YARD.divider + wedge, right];
}

/** Side of the closest barrier in the current lane. A driver taking the
 * right-hand bypass can rub the divider with the left side of the car. */
export function railSide({ s, x }: { s: number; x: number }) {
  const [left, right] = corridor(s, x);
  return x - left < right - x ? -1 : 1;
}

/** The road's right-hand edge, which bulges round the yard. */
export function rightEdge(s: number): number {
  return corridor(s, 100)[1] + HALF_WIDTH - EDGE;
}

export const inYard = (s: number, x: number) => s > YARD.start && s < YARD.end && x > YARD.divider;

/** Depth of standing water under a point, 0 to 1. */
export function waterAt(s: number, x: number): number {
  for (const p of PUDDLES) {
    const u = (s - p.s) / p.length;
    if (u < -1) break;
    if (u > 1) continue;
    return Math.max(0, 1 - u * u - ((x - p.x) / p.width) ** 2);
  }
  return 0;
}

export const sectorAt = (s: number) => (s >= SECTORS[2].from ? 2 : s >= SECTORS[1].from ? 1 : 0);

/** Height of a car's wheels that clears a parked cruiser, and half a cruiser plus half a car. */
export const CLEARANCE = 2.22;
export const REACH = 3.05;

/** Speed at the lip that carries the rear wheels over the far side of the roadblock. */
export function clearanceSpeed(ramp: (typeof RAMPS)[number]): number {
  const gap = ramp.blockade + REACH - ramp.s;
  const drop = ramp.height - CLEARANCE + (ramp.height / ramp.length) * gap;
  return gap / Math.sqrt(drop / 4.905);
}
