import * as T from "three";
import type { Point, SceneryBatch } from "./sceneryBatch";
import { LENGTH, YARD } from "./course";

const SECTOR = LENGTH / 3;
const { sin, cos } = Math,
  TAU = 2 * Math.PI;
const V = () => new T.Vector3();
const clamp = (v: number) => Math.max(0, Math.min(1, v));
// Distances and offsets are fictional art direction for the Joyride course.
// Domes use radius, dishes add turn and elevation, hangars use W/D/H.
const domes = [
  [-42, 29, 13],
  [-14, -25, 10],
  [4, 25, 12],
  [39, -31, 13.4],
  [78, -24, 9.1],
  [113, 24, 11],
  [151, 30, 14],
  [183, -36, 9.3],
  [211, -27, 12.6],
  [247, -33, 15.3],
  [284, -26, 12],
  [320, 27, 11],
  [373, 23, 10],
  [404, 29, 13],
  [474, -32, 13],
  [508, -24, 9.5],
  [563, -33, 16],
  [606, 27, 12.2],
  [639, 24, 10.2],
  [688, -29, 12],
  [710, 28, 11],
  [746, -30, 14.5],
  [780, -24, 10.6],
  [804, 28, 13.6],
  [843, -32, 15],
  [880, 23, 10.4],
] as const;
const dishes = [
  [-47, -25, 10.1, -0.72, 0.57],
  [43, 24, 9, 0.33, 0.44],
  [118, -30, 11.5, -0.48, 0.47],
  [204, 27, 10, 0.63, 0.52],
  [272, 27, 11, -0.33, 0.48],
  [358, -24, 9.2, 0.92, 0.53],
  [432, -26, 9.6, -0.5, 0.56],
  [523, 29, 12, 0.56, 0.49],
  [605, -24, 8, -0.42, 0.55],
  [667, 27, 9.2, -0.92, 0.59],
  [748, 27.5, 13.3, 0.57, 0.43],
  [821, -24, 9, -0.6, 0.49],
] as const;
const hangars = [
  [-70, 28, 21, 21, 6],
  [81, 28, 22, 29, 6],
  [146, -28, 18, 25, 6.5],
  [240, 26, 19, 26, 5.35],
  [317, -34, 24, 22, 8],
  [446, 30, 26, 29, 7],
  [485, 28, 22, 28, 7],
  [568, 28, 20, 34, 6],
  [648, -29, 23, 32, 7],
  [782, 30, 21, 23, 6.2],
  [847, 29, 22, 27, 7],
] as const;
const towers = [
  [16, -54, 29],
  [91, 46, 35],
  [174, 18, 29],
  [244, -59, 34],
  [338, -19, 27],
  [393, -32, 24],
  [480, 51, 34],
  [592, -21, 25],
  [675, -54, 42],
  [730, 46, 31],
  [805, -41, 25],
] as const;

export function landscape(kit: SceneryBatch, from: number, to: number, lite: boolean) {
  const { site, contact, post, box, rod, pin, rock, local, ico: iso } = kit;
  const amber = "#ffb561",
    ruby = "#ff2b22",
    ice = "#a1e6ff",
    steel = "#47485c",
    iron = "#333749",
    trim = "#a3a7b3";
  const zones: [number, number, number, number][] = [];
  function reserve(s: number, x: number, w: number, d: number) {
    zones.push([s, x, w, d]);
    site(s, x);
  }
  let seed = 86671 + from;
  const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) | 0) >>> 0) / 4294967296;
  function dome(s: number, x: number, r: number) {
    reserve(s, x, r + 2, r + 3);
    const b = kit.panel,
      h = 0.71 * r + 1.3,
      base = 0.733 * r,
      sign = -Math.sign(x);
    contact(0, 0, r * 3.3, r * 3.3);
    post(0, 0, -0.2, 1.6, base + 0.22, "#89858a", 26);
    post(0, 0, 1.05, 0.31, base + 0.32, "#404353", 26);
    post(0, 0, 1.37, 0.12, base + 0.32, trim, 26);
    const col = new T.Color("#f7f6ef");
    for (let i = 0; i < iso.count; i += 3) {
      // Local forward points down -Z. Reverse the source winding once.
      const vs = [i, i + 2, i + 1].map((k) => V().fromBufferAttribute(iso, k));
      if (vs.every((v) => v.y < -0.7)) continue;
      const norm = V().add(vs[0]).add(vs[1]).add(vs[2]).normalize(),
        shade = 0.89 + 0.105 * rand();
      for (let j = 0; j < 3; j++) {
        const v = vs[j],
          pt = local(r * v.x, h + r * v.y, r * v.z);
        const nn = kit.direction(v.clone().lerp(norm, 0.22).normalize());
        b.p.push(pt.x, pt.y, pt.z);
        b.n.push(nn.x, nn.y, nn.z);
        b.extra.push(+(j === 0), +(j === 1), +(j === 2));
        const value = shade * (0.76 + 0.24 * clamp(v.y + 0.78));
        b.c.push(col.r * value, col.g * value, col.b * value);
      }
    }
    const a = r * 0.91 * sign;
    box(a, 1.3, 0, 3.15, 2.6, 3.0, "#d8d6ce");
    box(a, 2.72, 0, 3.63, 0.2, 3.5, steel);
    box(a + 1.59 * sign, 1.04, 0, 0.08, 2.1, 1.3, iron);
    box(a + 1.65 * sign, 2.36, 0, 0.1, 0.18, 1.94, amber, true);
    pin(a + 1.76 * sign, 2.45, 0, amber, 1.9);
    for (let j = -1; j <= 1; j += 2) {
      const z = r * j * 0.75,
        xx = sign * r * 0.66;
      post(xx, z, 0, 2.5, 0.073, steel, 5);
      box(xx, 2.57, z, 0.38, 0.36, 0.52, iron);
      box(xx + sign * 0.21, 2.58, z, 0.06, 0.24, 0.46, ice, true);
      pin(xx + sign * 0.3, 2.56, z, ice);
    }
    post(0, 0, h + r - 0.17, 0.63, 0.08, iron, 6);
    rock(0, h + r + 0.55, 0, 0.19, 0.21, 0.19, ruby, true);
    pin(0, h + r + 0.55, 0, ruby, 1.42);
  }

  // Servo pedestals. The concave bowl, ribs and offset receiver share the
  // same pointing basis, so the struts remain seated at every inclination.
  function dish(s: number, x: number, r: number, turn: number, angle: number) {
    reserve(s, x, r + 1, r + 1);
    contact(0, 0, 1.8 * r, 1.8 * r);
    const side = -Math.sign(x),
      dx = side * cos(turn),
      dz = sin(turn);
    const h = r * 0.96 + 2.1,
      ca = cos(angle),
      sa = sin(angle);
    post(0, 0, -0.2, 1.45, r * 0.43, "#797774", 14, 0.86);
    post(0, 0, 1, h - 1, r * 0.21, trim, 10, 0.58);
    post(0, 0, h - 1.5, 0.7, r * 0.27, iron, 12);
    post(0, 0, h - 1.42, 0.18, r * 0.28, "#ec7545", 12, 1, true);
    const v = (a: number, b: number, c: number): Point => [
      dx * (ca * c - sa * b) + dz * a,
      h + ca * b + sa * c,
      dz * (ca * c - sa * b) - dx * a,
    ];
    const rad = (u: number, t: number) => v(cos(t) * u * r, sin(t) * u * r, 0.225 * r * u * u);
    const N = lite ? 14 : 22,
      panels = ["#d6dce2", "#bfcccf", "#e7e3dd"];
    function tri(a: Point, b: Point, c: Point) {
      kit.triangle(a, b, c, panels[Math.floor(rand() * 3)]);
    }
    for (let j = 0; j < N; j++) {
      const t = (j * TAU) / N,
        tt = t + TAU / N;
      for (let k = 0; k < 4; k++) {
        const a = rad(k / 4, t),
          b = rad((k + 1) / 4, t),
          c = rad((k + 1) / 4, tt),
          d = rad(k / 4, tt);
        tri(a, b, c);
        if (k) tri(a, c, d);
      }
      rod(rad(1, t), rad(1, tt), r * 0.014, steel, 4);
      if (!(j % 2)) rod(v(0, 0, -r * 0.14), rad(1, t), r * 0.011, steel, 4);
    }
    for (let j = 0; j < 3; j++) rod(rad(0.9, (j * TAU) / 3), v(0, 0, r * 0.68), r * 0.015, iron, 4);
    rod(v(0, 0, r * 0.58), v(0, 0, r * 0.8), r * 0.075, steel, 8, 0.68);
    const tip = v(0, 0, r * 0.81);
    pin(...tip, amber, 0.91);
  }

  function hangar(s: number, x: number, w: number, d: number, h: number) {
    reserve(s, x, w / 2 + 1, d / 2 + 1);
    const a = -Math.sign(x),
      front = w * 0.5 * a;
    contact(0, 0, w * 1.71, d * 1.54);
    box(0, h * 0.5 - 0.05, 0, w, h + 0.1, d, steel);
    box(0, h - 0.08, 0, w + 0.9, 0.47, d + 0.86, "#888a95");
    box(front + a * 0.04, h * 0.68, 0, 0.28, h * 0.55, d, "#c0bab2");
    for (let i = 0; i < 4; i++) {
      const z = ((i - 1.5) * d) / 4;
      box(front + 0.22 * a, h * 0.35, z, 0.12, h * 0.75, d * 0.223, "#151e2b");
      const warm = rand() > 0.33,
        col = warm ? amber : ice;
      if (i % 2 === 0) box(front + 0.4 * a, h * 0.31, z, 0.4, h * 0.62, d * 0.19, "#59616d");
      box(front + 0.35 * a, h * 0.83, z, 0.12, h * 0.082, d * 0.208, col, true);
      box(front + 0.8 * a, h * 0.77, z, 1.7, 0.15, d * 0.231, iron);
      pin(front + 1.66 * a, h * 0.72, z, col, 1.33);
    }
    for (let i = -1; i <= 1; i += 2) {
      box(0, h * 0.83, i * (d * 0.5 + 0.02), w * 0.8, h * 0.084, 0.08, amber, true);
      box(w * 0.2 * i, h + 0.48, 0, 2.44, 0.99, 3.4, iron);
      post(w * 0.2 * i, 0, h + 0.95, 0.49, 0.68, steel, 10);
    }
  }

  function tower(s: number, x: number, height: number) {
    reserve(s, x, 2.5, 2.5);
    const count = 8;
    const joint = (j: number, k: number): Point => [
      cos((j * TAU) / 3) * (1.85 - (1.25 * k) / count),
      (height * k) / count,
      sin((j * TAU) / 3) * (1.85 - (1.25 * k) / count),
    ];
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < count; k++) {
        const c = k % 2 ? "#a63329" : "#d9d9dc",
          a = joint(j, k);
        rod(a, joint(j, k + 1), 0.115, c, 4);
        rod(a, joint(j + 1, k + 1), 0.082, c, 3);
        rod(a, joint(j + 1, k), 0.062, c, 3);
      }
    for (const y of [0.6, 0.82, 0.96]) {
      box(0, height * y, 0, 2.99, 0.29, 2.94, steel);
      box(0, height * y + 0.21, 0, 3, 0.14, 2.98, ruby, true);
      box(1.54, height * y + 1.6, 0, 0.37, 2.3, 0.83, trim);
    }
    post(0, 0, height - 1, 5, 0.105, steel, 5);
    rock(0, height + 4, 0, 0.22, 0.35, 0.22, ruby, true);
    pin(0, height + 4, 0, ruby, 2.1);
  }

  for (let i = 0; i < 3; i++) {
    // Retain the same silhouettes but swap the side or reverse the layout
    // between sectors. The first and last chunks extend past the course.
    function position(d: number, x: number): [number, number] | null {
      if ((d < 0 && i !== 0) || (d >= SECTOR && i !== 2)) return null;
      const s = (i === 1 ? SECTOR - d : d) + i * SECTOR;
      if (s < from || s >= to) return null;
      return [s, i === 1 ? -x : x];
    }
    /** Step back from the works yard. Everything else stays where it was. */
    const beside = (s: number, x: number, reach: number) =>
      x > 0 && s > YARD.start - 14 && s < YARD.end + 14 ? Math.max(x, 20.5 + reach) : x;
    for (const [d, a, r] of domes) {
      const at = position(d, a);
      if (at) dome(at[0], beside(at[0], at[1], r), r);
    }
    for (const [d, a, r, yaw, elevation] of dishes) {
      const at = position(d, a);
      if (at) dish(at[0], beside(at[0], at[1], r), r, yaw, elevation);
    }
    for (const [d, a, w, depth, h] of hangars) {
      const at = position(d, a);
      if (at) hangar(at[0], beside(at[0], at[1], w / 2 + 2), w, depth, h);
    }
    for (const [d, a, h] of towers) {
      const at = position(d, a);
      if (at) tower(at[0], beside(at[0], at[1], 3), h);
    }
  }
  for (let i = 0; i < (to - from) * (lite ? 0.25 : 0.46); i++) {
    const s = from + rand() * (to - from),
      sign = rand() > 0.5 ? -1 : 1,
      x = (12.8 + rand() ** 1.68 * 42) * sign;
    if (x > 0 && x < 21 && s > YARD.start - 8 && s < YARD.end + 8) continue;
    if (zones.some(([z, q, w, d]) => Math.abs(z - s) < d + 1 && Math.abs(q - x) < w + 1)) continue;
    site(s, x);
    if (i % 5 === 0) {
      const h = 2.6 + rand() * 4.3,
        w = h * 0.25,
        lean = rand() - 0.5;
      const wood = "#433e42";
      rod([0, -0.06, 0], [lean, h * 0.72, 0], 0.16, wood, 5, 0.5);
      for (let j = 0; j < 3; j++) {
        const ang = (j * TAU) / 3,
          xx = cos(ang) * w + lean,
          zz = sin(ang) * w,
          yy = h * (0.77 + rand() * 0.2);
        rod([lean * 0.72, h * 0.52, 0], [xx, yy, zz], 0.09, wood, 4, 0.41);
        rock(xx, yy, zz, w * 1.28, w * 0.84, w * 1.2, ["#354449", "#4a5045", "#68634b"][j]);
      }
      contact(0, 0, 5, 4);
    } else {
      const w = rand() * 0.75 + 0.38;
      rock(
        0,
        0.3 * w,
        0,
        w,
        w * 0.88,
        w * 0.95,
        ["#616054", "#67553b", "#49463c", "#847346"][i % 4],
      );
      rock(0.69 * w, 0.25 * w, 0.3 * w, w * 0.8, w * 0.5, w * 0.61, "#655442");
    }
  }
}
