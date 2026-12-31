import * as fixed from "./deterministic";
import { HALF_WIDTH, LENGTH, RAMPS, YARD } from "./course";
import type { Crater, JoyrideState } from "./model";

/**
 * Holes in the road. One height function serves the tyres, the hole cut in the
 * asphalt and the mesh that lines it, so what you see is what you drive over.
 */

/** Thrown-up material reaches this many radii from the centre. */
export const SKIRT = 1.6;
type Terrain = Pick<JoyrideState, "craters"> & Partial<Pick<JoyrideState, "takedown">>;
type Geometry = Pick<Math, "sin" | "atan2" | "hypot">;
const terrainMath = (state: Terrain) => (state.takedown === null ? Math : fixed);
const RIM = 0.13;
/** No stack of blasts digs further than the road's own foundations. */
const FLOOR = -0.8;

/** Broken asphalt is never round. The lobes are fixed by where the hole is. */
export function ragged(c: Crater, angle: number, math: Geometry = fixed): number {
  const phase = c.s * 1.7 + c.x * 2.3;
  return (
    1 +
    0.09 * math.sin(3 * angle + phase) +
    0.05 * math.sin(5 * angle - 1.9 * phase) +
    0.03 * math.sin(11 * angle + 0.7 * phase)
  );
}

/** 0 at the centre, 1 on the broken edge, SKIRT where the road is whole again. */
export function craterReach(c: Crater, s: number, x: number, math: Geometry = fixed): number {
  const ds = s - c.s,
    dx = x - c.x;
  const d = math.hypot(ds, dx);
  if (d >= c.radius * SKIRT * 1.18) return SKIRT;
  return d / (c.radius * ragged(c, math.atan2(ds, dx), math));
}

export function craterHeight(c: Crater, s: number, x: number, math: Geometry = fixed): number {
  const u = craterReach(c, s, x, math);
  if (u >= SKIRT) return 0;
  const lip = c.depth * RIM;
  if (u >= 1) return lip * ((SKIRT - u) / (SKIRT - 1)) ** 2;
  const bowl = 1 - u * u;
  return (
    (math === Math ? lip * u ** 6 : lip * (u * u) * (u * u) * (u * u)) -
    c.depth * bowl * (1 - 0.25 * bowl)
  );
}

/** The road under a point, with every blast that reached it. Zero where it is whole. */
export function roadHeight(state: Terrain, s: number, x: number): number {
  let h = 0;
  for (const c of state.craters)
    if (Math.abs(c.s - s) < c.radius * SKIRT * 1.18) h += craterHeight(c, s, x, terrainMath(state));
  return Math.max(FLOOR, h);
}

export function roadSlope(state: Terrain, s: number, x: number) {
  // A tyre bridges anything shorter than its own contact patch.
  const e = 0.11;
  return {
    ds: (roadHeight(state, s + e, x) - roadHeight(state, s - e, x)) / (2 * e),
    dx: (roadHeight(state, s, x + e) - roadHeight(state, s, x - e)) / (2 * e),
  };
}

/** How broken the surface is: 1 inside a hole, fading over the rubble round it. */
export function rubble(state: Terrain, s: number, x: number): number {
  let most = 0;
  for (const c of state.craters) {
    if (Math.abs(c.s - s) >= c.radius * SKIRT * 1.18) continue;
    const u = craterReach(c, s, x, terrainMath(state));
    most = Math.max(most, Math.min(1, (SKIRT - u) / (SKIRT - 1)));
  }
  return most;
}

/** Ramps keep a clean run-up and landing, and the works yard has no room to go round a hole. */
export function breakable(s: number, before = 45, after = 8): boolean {
  return (
    s > 20 &&
    s < LENGTH - 25 &&
    !RAMPS.some((r) => s > r.s - r.length - before && s < r.blockade + after) &&
    !(s > YARD.start - 6 && s < YARD.end + 6)
  );
}

/** The faster it hits, the more road it moves. `share` is what a car did not take. */
export function addCrater(state: JoyrideState, s: number, x: number, speed: number, share = 1) {
  const energy = Math.max(0, Math.min(1, (speed - 35) / 60));
  const radius = (2 + 0.6 * energy) * (0.55 + 0.45 * share);
  const crater: Crater = {
    s,
    x: Math.max(-HALF_WIDTH + 0.9, Math.min(HALF_WIDTH - 0.9, x)),
    radius,
    depth: radius * 0.235 * (0.5 + 0.5 * share),
    t: state.elapsed,
  };
  state.craters.push(crater);
  return crater;
}

/** The next hole that reaches into your lane. */
export function holeAhead(state: JoyrideState, range = 95): Crater | undefined {
  const { s, x } = state.car;
  let next: Crater | undefined;
  for (const c of state.craters) {
    if (c.s < s + 4 || c.s > s + range || Math.abs(c.x - x) > c.radius + 1.6) continue;
    if (!next || c.s < next.s) next = c;
  }
  return next;
}
