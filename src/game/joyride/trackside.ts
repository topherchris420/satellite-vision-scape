import { CURVES, GATES, HALF_WIDTH, LENGTH, RAMPS, curvature } from "./course";
import type { SceneryBatch } from "./sceneryBatch";

const metal = 0x283449,
  silver = 0x56627c,
  concrete = 0xb1a097,
  black = 0x151923;
const amber = 0xffad21,
  white = 0xfff3cf,
  cyan = 0x28e7ff,
  coral = 0xff2847;

// Keep the sidewalls outside the lane even on the inside radius. The
// height of a neon crossbar leaves room above every vehicle and camera.
export function trackside(kit: SceneryBatch, from: number, to: number) {
  const { site, box, pin, rod, castStrip } = kit;
  const inside = (s: number) => s >= from && s < to;

  for (let s = Math.ceil(from / 4) * 4; s < to; s += 4) {
    site(s);
    const bend = curvature(s);
    for (const a of [-1, 1]) {
      const x = a * (HALF_WIDTH + 0.28);
      // Curved sections need different inside and outside rail lengths.
      const length = 4.035 * (1 - x * bend);
      if (bend !== 0 || s < 75 || RAMPS.some((r) => s > r.s - 43 && s < r.blockade + 32)) {
        const height = bend !== 0 ? 1.02 : 0.66;
        box(x, height / 2, 0, 0.35, height, length, concrete);
        box(x, height + 0.02, 0, 0.36, 0.053, length, s % 8 === 0 ? black : amber);
        if (s % 8 === 0)
          box(x - a * 0.2, height - 0.21, 0, 0.06, 0.07, 0.32, a === 1 ? coral : cyan, true);
      } else {
        box(x, 0.49, 0, 0.099, 0.89, 0.11, silver);
        box(x, 0.56, 0, 0.11, 0.25, length, silver);
        box(x, 0.7, 0, 0.123, 0.024, length, concrete);
        box(x - a * 0.064, 0.56, 0, 0.025, 0.092, 0.27, white, true);
      }
      if (s % 28 === 0) {
        const side = a * (HALF_WIDTH + 1.35);
        castStrip([side, 0, 0], [side, 9.8, 0], 0.51);
        box(side, 4.9, 0, 0.15, 9.8, 0.15, metal);
        box(side, 9.6, 0, 2.2, 0.125, 0.14, metal);
        box(side - a * 1.5, 9.5, 0, 1.49, 0.19, 0.38, black);
        box(side - a * 1.5, 9.39, 0, 1.31, 0.07, 0.34, a > 0 ? cyan : white, true);
        pin(side - a * 1.5, 9.32, 0, a > 0 ? 0x3edaff : 0xff9941, 2.45);
      }
    }
  }
  // Neon fins sit beyond the impact rails. Their spacing and optical centre
  // also locate the low-cost specular streaks in the road shader.
  for (let s = Math.ceil((from - 14) / 56) * 56 + 14; s < to; s += 56) {
    if (s > LENGTH) break;
    site(s);
    for (const side of [-1, 1]) {
      const x = side * 9.35,
        tint = side > 0 ? coral : cyan;
      box(x, 2.9, 0, 0.3, 5.8, 0.25, metal);
      box(x, 3.65, 0, 1.84, 4.82, 0.32, black);
      for (const edge of [-1, 1]) {
        box(x + edge * 0.87, 3.65, 0, 0.065, 4.75, 0.35, tint, true);
        box(x, 3.65 + edge * 2.34, 0, 1.76, 0.068, 0.35, tint, true);
      }
      for (let j = -1; j <= 1; j++) {
        const y = 3.53 + j * 1.25;
        for (const dir of [-1, 1])
          rod([x + dir * 0.58, y - 0.21, -0.2], [x, y + 0.25, -0.2], 0.096, tint, 5, 1, true);
        pin(x, y + 0.18, -0.35, tint, 1.85);
      }
      pin(x, 3.65, -0.41, tint, 4.6);
    }
  }
  for (const turn of CURVES) {
    const outside = -Math.sign(turn.angle);
    for (let s = turn.start - 8; s < turn.end; s += 8) {
      if (!inside(s)) continue;
      site(s, outside * (HALF_WIDTH + 1));
      box(0, 1.7, 0, 0.22, 3.4, 0.21, silver);
      box(-outside * 0.13, 2.24, 0, 0.19, 2.54, 3.6, black);
      for (const a of [-1, 1])
        box(-outside * 0.34, 2.24 + 0.45 * a, 0, 0.09, 0.31, 1.55, amber, true, -a * 0.68);
    }
  }
  for (const [start, end] of GATES) {
    for (let s = start; s <= end; s += 6) {
      if (!inside(s)) continue;
      site(s);
      for (const side of [-1, 1]) {
        const x = side * (HALF_WIDTH + 0.49);
        castStrip([x, 0, 0], [x, 9.6, 0], 1.25);
        box(x, 4.8, 0, 0.48, 9.6, 0.7, metal);
        box(x - side * 0.27, 4.98, 0, 0.075, 7.95, 0.51, side > 0 ? coral : cyan, true);
      }
      castStrip([-8, 9.6, 0], [8, 9.6, 0], 1.5);
      box(0, 9.6, 0, 16.42, 0.51, 0.7, silver);
      box(0, 9.28, 0, 12.8, 0.1, 0.34, (s - start) % 12 === 0 ? coral : cyan, true);
    }
  }
  for (const ramp of RAMPS) if (inside(ramp.s)) buildRamp(kit, ramp);
  if (inside(LENGTH)) {
    site(LENGTH);
    for (const a of [-1, 1]) {
      box(a * 8.4, 5.42, 0, 1.02, 10.84, 1.8, black);
      box(a * 7.84, 5.36, 0, 0.14, 10.21, 1.72, cyan, true);
      pin(a * 7.66, 9.48, 0, cyan, 3.4);
    }
    box(0, 10.48, 0, 18.24, 2.32, 1.81, metal);
    box(0, 9.25, 0, 18.24, 0.17, 1.81, amber, true);
    // Both faces of the finish gantry have a readable chequerboard.
    for (let y = 0; y < 3; y++)
      for (let i = 0; i < 26; i++) {
        box((i - 12.5) * 0.7, 9.78 + y * 0.7, 0, 0.7, 0.7, 1.91, (i + y) % 2 ? black : white, true);
      }
    for (let r = 0; r < 2; r++)
      for (let j = 0; j < 24; j++) {
        const width = (HALF_WIDTH * 2) / 24;
        box(
          (j - 11.5) * width,
          0.012,
          (r - 0.5) * width,
          width,
          0.024,
          width,
          (r + j) % 2 ? black : white,
          true,
        );
      }
  }
}

function buildRamp(kit: SceneryBatch, ramp: (typeof RAMPS)[number]) {
  const { length, height, s, width, x } = ramp;
  const { triangle, site, box, pin } = kit;
  const half = width / 2,
    angle = Math.atan2(height, length),
    slope = height / length;
  site(s, x);
  // Solid wedge. The top lies exactly on groundHeight(s,x).
  triangle([-half, 0, -length], [half, 0, -length], [half, height, 0], silver);
  triangle([-half, 0, -length], [half, height, 0], [-half, height, 0], silver);
  triangle([-half, 0, 0], [half, height, 0], [half, 0, 0], metal);
  triangle([-half, 0, 0], [-half, height, 0], [half, height, 0], metal);
  for (const a of [-1, 1]) {
    const edge = a * half;
    triangle([edge, 0, -length], [edge, 0, 0], [edge, height, 0], metal);
    box(
      edge * 0.96,
      height * 0.5 + 0.023,
      -length * 0.5,
      0.19,
      0.04,
      Math.hypot(length, height),
      cyan,
      true,
      angle,
    );
    for (let z = 2; z < length; z += 3.4) {
      box(
        half * 0.45 * a,
        height - z * slope + 0.035,
        -z,
        half * 0.97,
        0.046,
        0.58,
        cyan,
        true,
        angle,
        -a * 0.47,
      );
    }
    for (let j = 0; j < 4; j++) {
      const along = -length - j * 5;
      const side = edge + a * 0.31;
      // Flush approach marks read as lane guides but aren't solid bollards.
      box(side, 0.014, along, 0.21, 0.028, 3.3, coral, true);
    }
    pin(edge, height + 0.12, 0, cyan, 1.3);
  }
}
