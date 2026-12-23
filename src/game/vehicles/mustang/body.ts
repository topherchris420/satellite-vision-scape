/**
 * The outline of a 1994-95 Mustang convertible: what the soft body weighs, bends and
 * hits things with, and where the driver's controls are. What you see is the Blender
 * model (native/Mustang, loaded by model.ts); these curves are fitted to it, and
 * tests/mustang.test.ts holds the two together.
 * Car space: x forward, y up, z to the right, origin on the ground between the axles.
 */
export type Vec3 = [number, number, number];

/** 2,573 mm between the axles, 205/65 tyres on 15-inch wheels. */
export const WHEEL = { radius: 0.327, width: 0.21, frontX: 1.31, rearX: -1.263, track: 0.757 };
export const DRIVER_EYE: Vec3 = [-0.22, 1.13, -0.36];
export const STEERING = { hub: [0.225, 0.9, -0.36] as Vec3, tilt: 0.42, radius: 0.183 };
/** Rev counter and speedometer: the middle of each face, and how far they lean back. */
export const DIALS = { x: 0.505, y: 0.918, tach: -0.321, speed: -0.427, tilt: -0.15 };
/** A door: its hinge edge and its latch edge. */
export const DOOR = { front: 0.745, back: -0.652 };

type Field = (x: number, y: number, z: number) => number;
const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};
/** Cubic through the points, straight on past the ends. */
const curve = (pts: [number, number][]) => {
  const slope = pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (x: number) => {
    const n = pts.length - 1;
    if (x <= pts[0][0]) return pts[0][1] + slope[0] * (x - pts[0][0]);
    if (x >= pts[n][0]) return pts[n][1] + slope[n] * (x - pts[n][0]);
    let i = 1;
    while (x > pts[i][0]) i++;
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const h = x1 - x0;
    const t = (x - x0) / h;
    const u = 1 - t;
    return y0 * (1 + 2 * t) * u * u + slope[i - 1] * h * t * u * u + y1 * t * t * (3 - 2 * t) - slope[i] * h * t * t * u;
  };
};

/** Half-width at the widest height, height of the deck, and of the floor, along the car. */
const plan = curve([[-2.26, 0.79], [-2.1, 0.835], [-1.9, 0.868], [-1.6, 0.908], [-1.2, 0.914], [-0.9, 0.911], [-0.3, 0.892], [0.6, 0.88], [1.3, 0.889], [1.7, 0.884], [2.0, 0.846], [2.2, 0.795], [2.34, 0.74]]); // prettier-ignore
const top = curve([[-2.2, 1.0], [-1.9, 1.02], [-1.5, 1.01], [-1.1, 0.975], [-0.6, 0.945], [0.2, 0.925], [0.7, 0.93], [0.9, 0.968], [1.1, 0.972], [1.3, 0.956], [1.6, 0.914], [1.9, 0.845], [2.1, 0.772], [2.2, 0.719]]); // prettier-ignore
const floorLine = curve([[-2.26, 0.33], [-1.7, 0.31], [-0.9, 0.25], [-0.75, 0.212], [0.9, 0.212], [1.7, 0.241], [2.34, 0.25]]); // prettier-ignore
/** How far the nose and the tail reach, by height. */
const nose = curve([[0.2, 2.27], [0.32, 2.3], [0.42, 2.34], [0.5, 2.345], [0.56, 2.311], [0.62, 2.267], [0.68, 2.213], [0.74, 2.162], [0.84, 2.08]]); // prettier-ignore
const tail = curve([[0.3, 2.19], [0.38, 2.254], [0.5, 2.265], [0.62, 2.267], [0.68, 2.245], [0.74, 2.202], [0.84, 2.165], [1.0, 2.15]]); // prettier-ignore

/** Distance outside the shell, near it: what the other car, a wall or a person touches. */
export const shellField: Field = (x, y, z) => {
  const a = Math.abs(z);
  const across = a / 0.8;
  const up = Math.max(0, y - 0.6);
  const down = Math.max(0, 0.45 - y);
  const flank = a - (plan(x) - 0.34 * up * up - 0.6 * down * down);
  const deck = y - top(x) + 0.026 * across * across;
  const front = x - nose(y) + 0.17 * across ** 3.4;
  const back = -x - tail(y) + 0.085 * across ** 4;
  return Math.max(smax(smax(flank, deck, 0.075), smax(front, back, 0.01), 0.07), floorLine(x) - y);
};
export const bodyProfile = (x: number) => ({ top: top(x), bottom: floorLine(x), half: plan(x) - 0.03 });

/** The windscreen's top rail and the two bows of the roof behind it, across the car. */
const RAILS: Vec3[] = [
  [0.18, 1.347, 0], [0.09, 1.32, 0.54], [0.09, 1.32, -0.54], [0.52, 1.15, 0.64], [0.52, 1.15, -0.64],
  [-0.61, 1.4, 0], [-0.61, 1.36, 0.46], [-0.61, 1.36, -0.46], [-1.04, 1.34, 0.42], [-1.04, 1.34, -0.42],
]; // prettier-ignore

/**
 * Points spread over the shell and the roof rails that stand for the hull in a
 * collision. The corners that hit things first are always among them.
 */
export function hullPoints(spacing = 0.24): number[] {
  const half: Vec3 = [2.35, 0.42, 0.92];
  const middle = 0.6;
  const all: Vec3[] = [...RAILS];
  // From the middle of the car out through a grid on the faces of a box, to the shell.
  for (let axis = 0; axis < 3; axis++) {
    const [b, c] = [(axis + 1) % 3, (axis + 2) % 3];
    const steps = (k: number) => Math.round((2 * half[k]) / 0.11);
    for (const s of [-1, 1])
      for (let i = 0; i <= steps(b); i++)
        for (let j = 0; j <= steps(c); j++) {
          const d: Vec3 = [0, 0, 0];
          d[axis] = s * half[axis];
          d[b] = half[b] * ((2 * i) / steps(b) - 1);
          d[c] = half[c] * ((2 * j) / steps(c) - 1);
          let [near, far] = [0, 1.3];
          for (let k = 0; k < 24; k++) {
            const t = (near + far) / 2;
            if (shellField(d[0] * t, middle + d[1] * t, d[2] * t) < 0) near = t;
            else far = t;
          }
          all.push([d[0] * near, middle + d[1] * near, d[2] * near]);
        }
  }
  const reach = (p: Vec3) => (p[1] > 1.05 ? 99 : Math.floor(Math.max(Math.abs(p[0]) / 2.35, Math.abs(p[2]) / 0.91) * 8));
  const picked: number[] = [];
  for (const p of all.map((q, i) => ({ q, i, r: reach(q) })).sort((a, b) => b.r - a.r || a.i - b.i)) {
    let clear = true;
    for (let i = 0; i < picked.length && clear; i += 3)
      clear = Math.hypot(picked[i] - p.q[0], picked[i + 1] - p.q[1], picked[i + 2] - p.q[2]) > spacing;
    if (clear) picked.push(...p.q);
  }
  return picked;
}
