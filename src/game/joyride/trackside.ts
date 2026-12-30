import {
  CONTAINERS,
  CURVES,
  GATES,
  HALF_WIDTH,
  LENGTH,
  RAMPS,
  STREET,
  SWEEP,
  YARD,
  curvature,
  rightEdge,
} from "./course";
import type { SceneryBatch } from "./sceneryBatch";

const metal = 0x32373d,
  silver = 0x7f868b,
  concrete = 0xb1a097,
  black = 0x151923;
const amber = 0xffad21,
  white = 0xfff3cf,
  acid = 0xc9ee3a,
  work = 0xffe6bd,
  cool = 0xcfe6ff,
  red = 0xff3020;

// Keep the sidewalls outside the lane even on the inside radius. The
// height of a frame's crossbar leaves room above every vehicle and camera.
export function trackside(kit: SceneryBatch, from: number, to: number) {
  const { site, box, pin, rod, castStrip } = kit;
  const { lamp, fin, rib } = STREET;
  const inside = (s: number) => s >= from && s < to;

  for (let s = Math.ceil(from / 4) * 4; s < to; s += 4) {
    site(s);
    const bend = curvature(s);
    // The right-hand rail follows the fence of the works yard.
    const right = rightEdge(s);
    const flare = Math.atan2(rightEdge(s + 2) - rightEdge(s - 2), 4);
    for (const a of [-1, 1]) {
      const edge = a > 0 ? right : HALF_WIDTH;
      const x = a * (edge + 0.28);
      if (a > 0 && flare) {
        const span = (4.1 * (1 - x * bend)) / Math.cos(flare);
        box(x, 0.51, 0, 0.35, 1.02, span, concrete, false, 0, -flare);
        box(x, 1.04, 0, 0.36, 0.053, span, s % 8 === 0 ? black : amber, false, 0, -flare);
        continue;
      }
      // Curved sections need different inside and outside rail lengths.
      const length = 4.035 * (1 - x * bend);
      if (s > SWEEP.start && s < SWEEP.end && s % 8 === 0)
        box(x - a * 0.21, 0.42, 0, 0.05, 0.2, 2.2, acid, true);
      if (bend !== 0 || s < 75 || RAMPS.some((r) => s > r.s - 43 && s < r.blockade + 32)) {
        const height = bend !== 0 ? 1.02 : 0.66;
        box(x, height / 2, 0, 0.35, height, length, concrete);
        box(x, height + 0.02, 0, 0.36, 0.053, length, s % 8 === 0 ? black : amber);
        if (s % 8 === 0)
          box(x - a * 0.2, height - 0.21, 0, 0.06, 0.07, 0.32, a === 1 ? red : amber, true);
      } else {
        box(x, 0.49, 0, 0.099, 0.89, 0.11, silver);
        box(x, 0.56, 0, 0.11, 0.25, length, silver);
        box(x, 0.7, 0, 0.123, 0.024, length, concrete);
        box(x - a * 0.064, 0.56, 0, 0.025, 0.092, 0.27, white, true);
      }
      if (s % lamp.gap === 0) {
        const side = a * (edge + 1.35);
        castStrip([side, 0, 0], [side, 9.8, 0], 0.51);
        box(side, 4.9, 0, 0.15, 9.8, 0.15, metal);
        box(side, 9.6, 0, 2.2, 0.125, 0.14, metal);
        box(side - a * 1.5, 9.5, 0, 1.49, 0.19, 0.38, black);
        box(side - a * 1.5, lamp.y, 0, lamp.wide, 0.07, lamp.long, a > 0 ? cool : 0xffb35c, true);
        pin(side - a * 1.5, 9.32, 0, a > 0 ? 0xbcdcff : 0xff9941, 2.45);
      }
    }
  }
  // Work lights on trailers, the sort any road crew tows out for a night. Their
  // spacing and height also place the long streaks in the road's own shader.
  for (
    let s = Math.ceil((from - fin.first) / fin.gap) * fin.gap + fin.first;
    s < to;
    s += fin.gap
  ) {
    if (s > LENGTH) break;
    site(s);
    for (const side of [-1, 1]) {
      if (side > 0 && s > YARD.start - 6 && s < YARD.end + 6) continue;
      const x = side * (fin.x + 0.35);
      box(x, 0.72, 0, 1.0, 0.8, 1.9, amber);
      box(x, 1.16, 0, 1.06, 0.1, 1.96, black);
      for (const z of [-0.55, 0.55]) box(x, 0.3, z, 1.16, 0.56, 0.56, black);
      box(x, 3.3, 0, 0.1, 4.3, 0.1, silver);
      box(x - side * 0.12, fin.y, 0, 0.18, fin.tall + 0.16, fin.long + 0.16, black);
      for (const z of [-0.45, 0.45])
        box(side * (fin.x + 0.12), fin.y, z, 0.05, fin.tall - 0.1, fin.long / 2 - 0.16, work, true);
      pin(side * fin.x, fin.y, 0, 0xffdca6, 3.4);
    }
  }
  for (const turn of CURVES) {
    const outside = -Math.sign(turn.angle);
    // Give the surveyed exteriors room above the guardrail. Smaller
    // retroreflective turn boards sit at the driver's eye level here.
    const bySite = turn.start >= 1380;
    for (let s = turn.start - 8; s < turn.end; s += bySite ? 15 : 10) {
      if (!inside(s) || (outside > 0 && s > YARD.start && s < YARD.end + 4)) continue;
      site(s, outside * (HALF_WIDTH + 1));
      const scale = bySite ? 0.52 : 0.8,
        y = 1.04 + 1.18 * scale;
      box(0, y / 2, 0, 0.12, y, 0.12, silver);
      box(-outside * 0.13, y, 0, 0.13, 2.54 * scale, 3.6 * scale, black);
      for (const a of [-1, 1])
        box(
          -outside * 0.24,
          y + 0.45 * a * scale,
          0,
          0.08,
          0.34 * scale,
          1.55 * scale,
          amber,
          true,
          -a * 0.68,
        );
    }
  }
  for (const [start, end] of GATES) {
    for (let s = start; s <= end; s += rib.gap) {
      if (!inside(s)) continue;
      site(s);
      for (const side of [-1, 1]) {
        const x = side * (HALF_WIDTH + 0.49);
        castStrip([x, 0, 0], [x, 9.6, 0], 1.25);
        box(x, 4.8, 0, 0.48, 9.6, 0.7, metal);
        box(side * rib.x, rib.y, 0, 0.075, rib.tall, rib.long, side > 0 ? work : cool, true);
      }
      castStrip([-8, 9.6, 0], [8, 9.6, 0], 1.5);
      box(0, 9.6, 0, 16.42, 0.51, 0.7, silver);
      box(0, rib.top, 0, rib.wide, 0.1, 0.34, (s - start) % 12 === 0 ? work : cool, true);
    }
  }
  buildYard(kit, inside);
  for (const ramp of RAMPS) if (inside(ramp.s)) buildRamp(kit, ramp);
  if (inside(LENGTH)) {
    site(LENGTH);
    for (const a of [-1, 1]) {
      box(a * 8.4, 5.42, 0, 1.02, 10.84, 1.8, black);
      box(a * 7.84, 5.36, 0, 0.14, 10.21, 1.72, cool, true);
      pin(a * 7.66, 9.48, 0, cool, 3.4);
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
      cool,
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
        cool,
        true,
        angle,
        -a * 0.47,
      );
    }
    for (let j = 0; j < 4; j++) {
      const along = -length - j * 5;
      const side = edge + a * 0.31;
      // Flush approach marks read as lane guides but aren't solid bollards.
      box(side, 0.014, along, 0.21, 0.028, 3.3, red, true);
    }
    pin(edge, height + 0.12, 0, cool, 1.3);
  }
}

/** The way in is signed before the bend, split by a cushion, and lit like a night shift. */
function buildYard(kit: SceneryBatch, inside: (s: number) => boolean) {
  const { site, box, pin, rod, contact, castStrip } = kit;
  const { divider, half, nose, split, rejoin, start, end } = YARD;
  const wide = half - 1;
  // Arrow boards over the shoulder. Legible in the wet from the tunnel mouth.
  for (const [s, x] of [
    [start - 2, 9.1],
    [start + 22, 13.4],
  ]) {
    if (!inside(s)) continue;
    site(s, x);
    for (const a of [-1, 1]) box(a * 1.7, 2.6, 0, 0.16, 5.2, 0.16, metal);
    box(0, 4.5, 0, 4.3, 1.5, 0.2, black);
    for (let i = -1; i <= 1; i++)
      for (const dir of [-1, 1])
        rod(
          [i * 1.2 - 0.3, 4.5 + dir * 0.5, -0.16],
          [i * 1.2 + 0.3, 4.5, -0.16],
          0.1,
          acid,
          5,
          1,
          true,
        );
    pin(0, 4.5, -0.4, acid, 3.4);
  }
  for (let s = nose; s < rejoin + 10; s += 4) {
    if (!inside(s)) continue;
    const taper = Math.min(1, (s - nose + 2) / (split - nose), (rejoin + 11 - s) / 10);
    site(s, divider);
    const w = Math.max(0.3, wide * 2 * taper);
    box(0, 0.46, 0, w, 0.92, 3.7, concrete);
    box(0, 0.94, 0, w, 0.06, 3.7, (s / 4) % 2 ? amber : black);
    if (s % 8 === 0) for (const a of [-1, 1]) box((a * w) / 2, 0.7, 0, 0.05, 0.12, 0.5, red, true);
  }
  if (inside(nose)) {
    // Water barrels take the sting out of the point where the lanes part.
    site(nose - 3, divider);
    for (let i = 0; i < 3; i++) {
      kit.post(0, -i * 1.05, 0, 1.05, 0.44, i % 2 ? white : amber, 10);
      pin(0, 1.2, -i * 1.05, amber, 1.5);
    }
  }
  for (const [i, c] of CONTAINERS.entries()) {
    if (!inside(c.s)) continue;
    site(c.s, c.x);
    const color = i ? 0x8f3b2b : 0x24606b;
    contact(0, 0, c.width * 3.2, c.length * 2.9);
    castStrip([0, 0, 0], [0, 2.6, 0], c.width * 2.4);
    box(0, 1.3, 0, c.width * 2, 2.6, c.length * 2, color);
    for (let z = -2.6; z <= 2.6; z += 0.65)
      for (const a of [-1, 1]) box(a * c.width, 1.3, z, 0.07, 2.36, 0.2, color);
    // The face you meet first says which way to go round.
    const way = i ? -1 : 1;
    for (let k = -1; k <= 1; k++)
      for (const dir of [-1, 1])
        rod(
          [k * 0.7 - way * 0.2, 1.5 + dir * 0.42, -c.length - 0.04],
          [k * 0.7 + way * 0.2, 1.5, -c.length - 0.04],
          0.07,
          amber,
          5,
          1,
          true,
        );
    pin(0, 1.5, -c.length - 0.3, amber, 2.2);
  }
  for (let s = start + 36; s < end; s += 32) {
    if (!inside(s)) continue;
    site(s, rightEdge(s) + 1.1);
    box(0, 4, 0, 0.18, 8, 0.18, metal);
    box(-0.9, 7.9, 0, 1.9, 0.2, 0.5, black);
    box(-0.9, 7.78, 0, 1.7, 0.06, 0.4, white, true);
    pin(-0.9, 7.7, 0, 0xffd9a0, 3.2);
  }
}
