import * as T from "three";
import { RADOME, RADOME_SHELL_LIFT, RADOME_SHELL_SIN } from "@/lib/site-layout";
import { mulberry32 } from "@/lib/freeroam/rng";
import { beside, FACILITY, openRuns, type Spot, within } from "./facility";
import type { Point, SceneryBatch } from "./sceneryBatch";

/**
 * What stands at Pine Gap, as seen from outside: domes, dishes, long low
 * buildings, car parks and wire fences on red ground. Places and sizes come
 * from facility.ts. Doors, windows, lamps and parked cars are dressing.
 */
const { sin, cos, hypot, atan2 } = Math,
  TAU = 2 * Math.PI;
const steel = "#5b5f63",
  dark = "#23272b",
  concrete = "#a39c8e",
  galvanised = "#8d9293",
  warm = "#ffc98a",
  ruby = "#ff2b22";
/** Wire is lost in the haze well before this, metres from the road. */
const WIRE = 140;

/** Clip once in unit-sphere coordinates. Retain each original panel's
 * barycentric edges even when the base cuts a triangle into a trapezium. */
function shell(ico: SceneryBatch["ico"]) {
  const bottom = -RADOME_SHELL_LIFT;
  type Corner = { p: T.Vector3; edge: T.Vector3 };
  const panels: { corners: Corner[]; normal: T.Vector3 }[] = [];
  for (let i = 0; i < ico.count; i += 3) {
    // Local +Z is forward, so the basis reflects Three's triangle winding.
    const points = [i, i + 2, i + 1].map((k, j) => ({
      p: new T.Vector3().fromBufferAttribute(ico, k),
      edge: new T.Vector3().setComponent(j, 1),
    }));
    const corners: Corner[] = [];
    const normal = new T.Vector3();
    for (let j = 0; j < 3; j++) {
      const a = points[j],
        b = points[(j + 1) % 3];
      normal.add(a.p);
      if (a.p.y >= bottom) corners.push(a);
      if ((a.p.y - bottom) * (b.p.y - bottom) < 0) {
        const t = (bottom - a.p.y) / (b.p.y - a.p.y);
        const p = a.p.clone().lerp(b.p, t);
        // Fit the cut to the circular foot, without flattening whole panels.
        p.setY(0).setLength(RADOME_SHELL_SIN).setY(bottom);
        corners.push({ p, edge: a.edge.clone().lerp(b.edge, t) });
      }
    }
    if (corners.length >= 3) panels.push({ corners, normal: normal.normalize() });
  }
  return panels;
}

export function facility(kit: SceneryBatch, lite: boolean) {
  const { stand, contact, post, box, rod, pin, local, triangle, ico } = kit;
  const rand = mulberry32(86671);
  const panels = shell(ico);

  function dome(at: Spot, r: number, lift: number) {
    stand(at[0], at[1], 0, lift);
    const plinth = lift ? 0.4 : RADOME.plinthHeight,
      base = r * RADOME_SHELL_SIN,
      h = plinth + r * RADOME_SHELL_LIFT;
    if (!lift) {
      contact(0, 0, r * 3.2, r * 3.2);
      post(0, 0, -0.03, 0.05, r + 3, "#8d6a4e", 28);
    }
    post(0, 0, -0.2, plinth + 0.2, base + 0.3, concrete, 28);
    post(0, 0, plinth - 0.12, 0.16, base + 0.12, galvanised, 28);
    const b = kit.panel,
      v = new T.Vector3();
    for (const { corners, normal } of panels) {
      const shade = 0.94 + 0.06 * rand();
      for (let j = 2; j < corners.length; j++) {
        for (const { p: c, edge } of [corners[0], corners[j - 1], corners[j]]) {
          const p = local(r * c.x, h + r * c.y, r * c.z);
          const n = kit.direction(v.copy(c).lerp(normal, 0.18).normalize());
          b.p.push(p.x, p.y, p.z);
          b.n.push(n.x, n.y, n.z);
          b.extra.push(edge.x, edge.y, edge.z);
          // Windblown red dust and a darker weather strip by the plinth.
          const dust = Math.max(0, 1 - p.y / 7) * 0.32;
          const cloth = p.y > lift + plinth + 0.01 ? shade : 0.81 * shade;
          b.c.push(
            0.74 * cloth * (1 - 0.35 * dust),
            0.735 * cloth * (1 - 0.95 * dust),
            0.71 * cloth * (1 - 1.3 * dust),
          );
        }
      }
    }
    if (r < 6) return;
    // One small door, and floodlights at the foot.
    stand(at[0], at[1], rand() * TAU);
    box(0, 1.35, -base - 0.9, 2.3, 2.7, 2.6, "#cfcabb");
    box(0, 1.1, -base - 2.23, 1.1, 2.1, 0.08, dark);
    box(0, 2.76, -base - 0.9, 2.7, 0.14, 3, steel);
    for (let k = 0; k < 4; k++) {
      const a = (k + 0.5) * (TAU / 4),
        x = sin(a) * (r + 2.1),
        z = cos(a) * (r + 2.1);
      post(x, z, 0, 0.7, 0.05, steel, 5);
      box(x, 0.8, z, 0.42, 0.3, 0.42, dark);
      pin(x, 0.9, z, warm, 0.9);
    }
    if (r > 14) {
      post(0, 0, h + r - 0.05, 0.5, 0.05, steel, 5);
      pin(0, h + r + 0.5, 0, ruby, 1.3);
    }
  }

  /** The bowl, its ribs and its receiver share one frame, so they stay joined at any angle. */
  function dish(at: Spot, r: number, turn: number, angle: number) {
    stand(at[0], at[1], turn);
    contact(0, 0, 1.9 * r, 1.9 * r);
    const h = r * 1.02 + 1.2,
      ca = cos(angle),
      sa = sin(angle);
    post(0, 0, -0.2, 0.9, r * 0.42, concrete, 14);
    post(0, 0, 0.6, h - 0.6, r * 0.17, "#b9bbb8", 12, 0.7);
    const v = (a: number, b: number, c: number): Point => [a, h + ca * b + sa * c, ca * c - sa * b];
    const rad = (u: number, t: number) => v(cos(t) * u * r, sin(t) * u * r, 0.225 * r * u * u);
    const N = lite ? 16 : 26;
    for (let j = 0; j < N; j++) {
      const t = (j * TAU) / N,
        tt = t + TAU / N,
        panel = j % 2 ? "#cfd2cf" : "#c4c8c6";
      for (let k = 0; k < 4; k++) {
        const [a, b, c, d] = [
          rad(k / 4, t),
          rad((k + 1) / 4, t),
          rad((k + 1) / 4, tt),
          rad(k / 4, tt),
        ];
        triangle(a, b, c, panel);
        if (k) triangle(a, c, d, panel);
      }
      // Rolled rim, radial spars and an opaque rear hub.
      rod(rad(1, t), rad(1, tt), r * 0.012, galvanised, 4);
      if (!(j % 2)) rod(v(0, 0, -r * 0.14), rad(1, t), r * 0.012, steel, 4);
    }
    rod(v(0, 0, -r * 0.2), v(0, 0, 0), r * 0.16, steel, 8, 1.25);
    for (const side of [-1, 1]) {
      rod([0, h - r * 0.48, 0], v(side * r * 0.19, 0, -r * 0.11), r * 0.05, galvanised, 5);
    }
    for (let j = 0; j < 3; j++)
      rod(rad(0.92, (j * TAU) / 3), v(0, 0, r * 0.7), r * 0.014, galvanised, 4);
    rod(v(0, 0, r * 0.62), v(0, 0, r * 0.78), r * 0.07, steel, 8, 0.7);
  }

  function building(b: (typeof FACILITY.buildings)[number]) {
    const [w, d] = b.size,
      h = b.height;
    stand(b.at[0], b.at[1], b.yaw);
    contact(0, 0, w * 1.35, d * 1.35);
    box(0, 0.06, 0, w + 1, 0.18, d + 1, concrete);
    box(0, h / 2, 0, w, h, d, b.color ?? "#ccc8b8");
    const cap = b.roofColor ?? "#e5e2d4";
    if (b.roof === "gable") {
      const rise = b.roofRise ?? 1,
        e = 0.6,
        [hw, hd] = [w / 2 + e, d / 2 + e];
      for (const s of [-1, 1]) {
        triangle([s * hw, h - 0.1, hd], [s * hw, h - 0.1, -hd], [0, h + rise, -hd], cap);
        triangle([s * hw, h - 0.1, hd], [0, h + rise, -hd], [0, h + rise, hd], cap);
        triangle(
          [-w / 2, h, s * (d / 2)],
          [w / 2, h, s * (d / 2)],
          [0, h + rise, s * (d / 2)],
          "#bdb8a6",
        );
      }
    } else {
      box(0, h + 0.12, 0, w + 0.5, 0.34, d + 0.5, cap);
      // Plant on the bigger roofs: air conditioning, and plenty of it.
      if (w * d > 500)
        for (let i = 0; i < (lite ? 3 : 7); i++) {
          const x = (rand() - 0.5) * w * 0.8,
            z = (rand() - 0.5) * d * 0.8;
          box(x, h + 0.85, z, 1.6 + 2 * rand(), 1.1, 1.6 + 2 * rand(), "#9da1a0");
        }
    }
    // Windows down the long sides, most of them dark.
    const long = d > w;
    const reach = long ? d : w,
      off = (long ? w : d) / 2 + 0.03;
    const count = Math.min(lite ? 8 : 18, Math.floor((reach - 2) / 3.6));
    for (const s of [-1, 1])
      for (let i = 0; i < count; i++) {
        const t = ((i + 0.5) / count - 0.5) * (reach - 1.6);
        const lit = rand() < 0.22;
        const [x, z] = long ? [s * off, t] : [t, s * off];
        const size = [1.5, h > 5 ? 1.5 : 1.0] as const;
        box(
          x,
          h > 5 ? h * 0.62 : h * 0.55,
          z,
          long ? 0.06 : size[0],
          size[1],
          long ? size[0] : 0.06,
          lit ? "#c98f4a" : "#1b242b",
          lit,
        );
      }
    const [dx, dz] = long ? [off, d * 0.3] : [w * 0.3, off];
    box(dx, 1.1, dz, long ? 0.1 : 1.1, 2.2, long ? 1.1 : 0.1, "#4e5a5c");
    pin(dx * 1.02, 2.6, dz * 1.02, warm, 1.1);
  }

  /** A white four-wheel drive or ute, nose in. */
  function parked(x: number, z: number, tray: boolean, colour: string) {
    box(x, 0.82, z, 1.8, 0.62, 4.6, colour);
    box(x, 1.4, z + (tray ? 0.75 : -0.2), 1.62, 0.62, tray ? 1.7 : 3, "#20282e");
    box(x, 1.72, z + (tray ? 0.75 : -0.2), 1.6, 0.06, tray ? 1.6 : 2.8, colour);
    contact(x, z, 3.3, 7.2);
    if (lite) {
      for (const b of [-1.4, 1.4]) box(x, 0.37, z + b, 1.81, 0.72, 0.68, "#1a1a1c");
      return;
    }
    for (const a of [-1, 1]) {
      for (const b of [-1.4, 1.4])
        rod([x + a * 0.69, 0.37, z + b], [x + a * 0.94, 0.37, z + b], 0.36, "#19191a", 8);
      box(x + a * 0.7, 0.89, z + 2.3, 0.32, 0.17, 0.05, "#e2dcbf");
      box(x + a * 0.7, 0.85, z - 2.3, 0.22, 0.26, 0.05, "#97241a");
    }
    if (tray) box(x, 1.14, z - 1.05, 1.57, 0.04, 2, "#484347");
  }

  function ribbon(line: Spot[], width: number, colour: string, y: number) {
    stand(0, 0);
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]],
        long = hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = ((b[1] - a[1]) / long) * (width / 2),
        nz = (-(b[0] - a[0]) / long) * (width / 2);
      // `stand` leaves local forward at -Z.
      const at = (p: Spot, s: number): Point => [p[0] + nx * s, y, -(p[1] + nz * s)];
      triangle(at(a, 1), at(a, -1), at(b, -1), colour);
      triangle(at(a, 1), at(b, -1), at(b, 1), colour);
    }
  }

  function fence(line: Spot[]) {
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      if (beside(a).clear > WIRE) continue;
      const long = hypot(b[0] - a[0], b[1] - a[1]);
      stand(a[0], a[1], atan2(-(b[0] - a[0]), -(b[1] - a[1])));
      if (lite) {
        // From the road it is a row of posts and three bright lines.
        const gap = long / Math.ceil(long / 6);
        for (let z = 0; z < long - 0.1; z += gap) box(0, 1.35, z, 0.07, 2.7, 0.07, galvanised);
        for (const y of [0.85, 1.6, 2.5]) {
          triangle([0, y, 0], [0, y + 0.04, 0], [0, y + 0.04, long], galvanised);
          triangle([0, y, 0], [0, y + 0.04, long], [0, y, long], galvanised);
        }
        continue;
      }
      for (let z = 0; z < long - 0.1; z += long / Math.ceil(long / 3)) {
        box(0, 1.2, z, 0.06, 2.4, 0.06, galvanised);
        rod([0, 2.4, z], [0.28, 2.72, z], 0.025, galvanised, 3);
      }
      for (const [x, y] of [
        [0, 0.1],
        [0, 0.85],
        [0, 1.6],
        [0, 2.36],
        [0.14, 2.56],
        [0.28, 2.72],
      ])
        box(x, y, long / 2, 0.022, 0.022, long, galvanised);
    }
  }

  const lay = (line: Spot[], width: number, colour: string, y: number) => {
    for (const run of openRuns(line, width / 2 + 2)) ribbon(run, width, colour, y);
  };
  // A wash of ochre sand inside the darker, stonier creek banks.
  for (const run of openRuns(FACILITY.creek, 9)) {
    ribbon(run, 13, "#83492e", 0.012);
    ribbon(run, 8.5, "#b97e4b", 0.025);
  }
  for (const [i, road] of FACILITY.roads.entries()) lay(road, i ? 5.6 : 7, "#3d3a3a", 0.07);
  for (const track of FACILITY.tracks) lay(track, 3.6, "#9a5836", 0.05);
  for (const { at, radius, roof } of FACILITY.domes) {
    const under = roof ? FACILITY.buildings.find((b) => within(at, b)) : undefined;
    dome(at, radius, under?.height ?? 0);
  }
  for (const [i, { at, radius }] of FACILITY.dishes.entries())
    dish(at, radius, 0.6 + 0.9 * i, 0.5 + 0.12 * (i % 4));
  for (const b of FACILITY.buildings) building(b);
  for (const { at, radius, height } of FACILITY.tanks) {
    stand(at[0], at[1]);
    contact(0, 0, radius * 2.8, radius * 2.8);
    post(0, 0, 0, height, radius, "#a9ad9c", 22);
    post(0, 0, height, 0.35, radius + 0.05, "#8f9484", 22, 0.2);
  }
  for (const { at, size, yaw, rows = 2 } of FACILITY.parking) {
    stand(at[0], at[1], yaw);
    box(0, -0.02, 0, size[0], 0.05, size[1], "#454143");
    const count = Math.floor((size[0] - 3) / 2.8);
    for (let row = 0; row < rows; row++) {
      const z = size[1] * ((row + 0.5) / rows - 0.5);
      for (let bay = 0; bay < count; bay++) {
        const x = (bay + 0.5 - count / 2) * 2.8;
        if (!lite) box(x - 1.4, 0.01, z, 0.09, 0.006, 5.25, "#b1afa4");
        if (rand() < 0.45) continue;
        const colour = ["#d8d8d4", "#d8d8d4", "#cfcac0", "#7b8085", "#6f2a20"][
          Math.floor(rand() * 5)
        ];
        parked(x, z, rand() < 0.4, colour);
      }
    }
  }
  for (const line of FACILITY.fences) for (const run of openRuns(line, 3)) fence(run);
}

/** Loose red rock beside the road. Everything that grows is in bush.ts. */
export function rubble(kit: SceneryBatch, from: number, to: number, lite: boolean) {
  const rand = mulberry32(5501 + from);
  for (let i = 0; i < (to - from) * (lite ? 0.12 : 0.3); i++) {
    const s = from + rand() * (to - from),
      side = rand() < 0.5 ? -1 : 1;
    const x = side * (12 + 46 * rand() ** 1.7);
    if (x > 0 && x < 22 && s > 1345 && s < 1560) continue;
    kit.site(s, x);
    const w = 0.12 + 0.75 * rand() ** 3;
    kit.rock(
      0,
      0.2 * w,
      0,
      w,
      w * 0.62,
      w * 0.86,
      ["#7a3c25", "#8d4a2d", "#63311f", "#a0613f"][i % 4],
    );
  }
}
