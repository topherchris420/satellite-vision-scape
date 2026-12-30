import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CivilianKind } from "./model";
import { COUPE_TIPS } from "./exhaust";
import { block, coat, loft, moved, tube, turned, Workshop, type Shell, type V } from "./shapes";

/**
 * The traffic: an ordinary sedan, a high-roofed van and a box truck, of no make
 * in particular. Metres, facing +Z, standing on the road at the origin.
 */

/** What the fleet's material does with a patch, carried in the last figure of its coat. */
export const PATCH = { plain: 0, paint: 1, head: 2, tail: 3, glass: 4, amber: 5 } as const;

const paint = coat([1, 1, 1], 0.42, 0, PATCH.paint);
const glass = coat([0.012, 0.017, 0.02], 0.06, 0, PATCH.glass);
const trim = coat([0.02, 0.021, 0.024], 0.6);
const chrome = coat([0.72, 0.73, 0.75], 0.16, 1);
const galvanised = coat([0.42, 0.43, 0.44], 0.46, 0.55);
const white = coat([0.62, 0.62, 0.6], 0.42);
const head = coat([1, 0.93, 0.78], 0.12, 0, PATCH.head);
const tail = coat([0.62, 0.012, 0.014], 0.2, 0, PATCH.tail);
const amber = coat([0.95, 0.36, 0.03], 0.25, 0, PATCH.amber);
const plate = coat([0.7, 0.69, 0.64], 0.5);
const tyre = coat([0.018, 0.018, 0.019], 0.86);
const alloy = coat([0.5, 0.51, 0.53], 0.3, 0.6);

/** A straight line through a list of [along, value]. */
const curve = (points: [number, number][]) => (z: number) => {
  const i = Math.max(
    1,
    points.findIndex(([q]) => q >= z),
  );
  const [[a, va], [b, vb]] = [points[i - 1], points[i] ?? points.at(-1)!];
  return b === a ? va : va + (vb - va) * Math.max(0, Math.min(1, (z - a) / (b - a)));
};

interface Hull {
  /** From the back of the car to its nose. */
  half: [number, number][];
  top: [number, number][];
  base: [number, number][];
  axles: number[];
  radius: number;
  /** How far the shoulder leans in, and how much crown the top has. */
  lean: number;
}

/** A body skin whose lower edge rises over each wheel. */
function hull({ half, top, base, axles, radius, lean }: Hull): Shell {
  const w = curve(half),
    y1 = curve(top),
    y0 = curve(base);
  const [from, to] = [half[0][0], half.at(-1)![0]];
  const stations = new Set<number>(half.map(([z]) => z).concat(top.map(([z]) => z)));
  const arch = radius + 0.075;
  for (const z of axles)
    for (let i = 0; i <= 10; i++) stations.add(z - arch * Math.cos((i * Math.PI) / 10));
  for (let z = from; z < to; z += 0.3) stations.add(z);
  const zs = [...stations].sort((a, b) => a - b).filter((z, i, all) => !i || z - all[i - 1] > 1e-4);
  return loft(
    zs.map((z): V[] => {
      let low = y0(z);
      for (const a of axles) {
        const d = Math.abs(z - a);
        if (d < arch) low = Math.max(low, radius + Math.sqrt(arch * arch - d * d));
      }
      const x = w(z),
        high = y1(z);
      const sill = Math.min(low + 0.09, high - 0.12),
        waist = Math.max(sill + 0.02, high - 0.24);
      const side: [number, number][] = [
        [x * 0.9, low], [x * 0.985, sill], [x, waist], [x - lean * 0.35, high - 0.08], [x - lean, high - 0.012], [x * 0.55, high + 0.012],
      ]; // prettier-ignore
      return [
        ...side.map(([a, y]): V => [a, y, z]),
        ...side.reverse().map(([a, y]): V => [-a, y, z]),
      ];
    }),
  );
}

/** Glass from the belt line to the roof, then the roof and pillars laid over it. */
function cabin(
  w: Workshop,
  belt: [half: number, y: number],
  roof: [half: number, y: number],
  /** Rear window foot, its top, the windscreen's top and its foot. */
  [z0, z1, z2, z3]: [number, number, number, number],
  posts: number[],
) {
  const ring = (z: number, t: number, rise = 0): V[] => {
    const x = belt[0] + (roof[0] - belt[0]) * t,
      y = belt[1] + (roof[1] - belt[1]) * t + rise;
    return [[-belt[0], belt[1] - 0.06, z], [-x, y - 0.02, z], [-x * 0.6, y + 0.016 * t, z], [x * 0.6, y + 0.016 * t, z], [x, y - 0.02, z], [belt[0], belt[1] - 0.06, z]]; // prettier-ignore
  };
  w.add(glass, loft([ring(z0, 0.02), ring(z1, 1), ring((z1 + z2) / 2, 1, 0.018), ring(z2, 1), ring(z3, 0.02)])); // prettier-ignore
  const cap = (z: number, rise: number): V[] => {
    const [x, y] = [roof[0] + 0.012, roof[1] + rise];
    return [[-x, y - 0.03, z], [-x, y, z], [-x * 0.6, y + 0.03, z], [x * 0.6, y + 0.03, z], [x, y, z], [x, y - 0.03, z]]; // prettier-ignore
  };
  w.add(paint, loft([cap(z1 - 0.03, -0.004), cap((z1 + z2) / 2, 0.018), cap(z2 + 0.03, -0.004)]));
  const foot = (z: number): V => [belt[0] - 0.004, belt[1] - 0.02, z];
  const lid = (z: number): V => [roof[0] + 0.004, roof[1] - 0.012, z];
  w.both(paint, tube([foot(z3), lid(z2)], 0.034, 6), tube([foot(z0), lid(z1)], 0.055, 6));
  w.both(trim, ...posts.map((z) => tube([foot(z), lid(z)], 0.03, 5)));
}

/** One wheel, its mark, and where its axle is, so that it can turn or be torn off. */
function wheels(
  axles: number[],
  radius: number,
  track: number,
  wide: number,
  lite: boolean,
  sport = false,
) {
  const parts: T.BufferGeometry[] = [];
  const sides = lite ? 14 : 24;
  axles.forEach((z, i) => {
    for (const side of [1, -1]) {
      const w = new Workshop();
      const rim = radius * (sport ? 0.727 : 0.64);
      w.add(tyre, turned([[rim, wide / 2 - 0.012], [radius - 0.035, wide / 2], [radius, wide / 2 - 0.03], [radius, -wide / 2 + 0.03], [radius - 0.035, -wide / 2], [rim, -wide / 2]], sides)); // prettier-ignore
      w.add(trim, turned([[0, 0.01], [rim + 0.004, 0.01], [rim + 0.004, -0.02], [0, -0.02]], sides)); // prettier-ignore
      w.add(alloy, turned([[0.02, wide / 2 - 0.05], [0.07, wide / 2 - 0.05], [0.07, 0], [0.02, 0]], 10)); // prettier-ignore
      if (sport) {
        const x = wide / 2;
        w.add(chrome, turned([[rim - 0.014, x - 0.008], [rim, x - 0.004], [rim, x - 0.022], [rim - 0.014, x - 0.02]], sides)); // prettier-ignore
        w.add(galvanised, turned([[0.062, 0.02], [rim * 0.77, 0.02], [rim * 0.77, 0.01], [0.062, 0.01]], sides)); // prettier-ignore
      }
      const count = sport ? 10 : 5;
      for (let k = 0; k < count; k++) {
        const a = (k * 2 * Math.PI) / count;
        w.add(
          alloy,
          loft(
            [0.05, rim].map((r, j): V[] => {
              const u = sport ? 0.014 + j * 0.002 : 0.03 + 0.012 * j,
                x = wide / 2 - 0.05 + 0.02 * j;
              const p = (s: number, out: number): V => [
                out,
                r * Math.cos(a) - s * Math.sin(a),
                r * Math.sin(a) + s * Math.cos(a),
              ];
              return [p(-u, x - 0.03), p(-u, x), p(u, x), p(u, x - 0.03)];
            }),
          ),
        );
      }
      const g = joined(w, side);
      const n = g.getAttribute("position").count;
      const hub = new Float32Array(n * 3);
      // Counted from one, so that nought is no wheel at all.
      for (let v = 0; v < n; v++) hub.set([radius, z, 1 + (i * 2 + (side < 0 ? 1 : 0))], v * 3);
      g.setAttribute("hub", new T.BufferAttribute(hub, 3));
      g.translate(side * track, radius, z);
      parts.push(g);
    }
  });
  return parts;
}

const NONE = new T.MeshBasicMaterial();
/** Everything on the bench as one mesh, with only what the fleet's material reads. */
function joined(w: Workshop, wide = 1): T.BufferGeometry {
  const g = w.finish([NONE, NONE], wide)[0].geometry;
  for (const name of ["rest", "shade", "wear", "rub"]) g.deleteAttribute(name);
  g.clearGroups();
  if (!g.getAttribute("hub"))
    g.setAttribute(
      "hub",
      new T.BufferAttribute(new Float32Array(g.getAttribute("position").count * 3), 3),
    );
  return g;
}

function assembled(w: Workshop, rolling: T.BufferGeometry[]): T.BufferGeometry {
  const parts = [joined(w), ...rolling];
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return g;
}

function sedan(lite: boolean): T.BufferGeometry {
  const w = new Workshop();
  const axles = [1.37, -1.33];
  w.add(
    paint,
    hull({
      half: [[-2.25, 0.7], [-2.16, 0.82], [-1.9, 0.88], [-1.2, 0.915], [0.6, 0.915], [1.7, 0.885], [2.02, 0.82], [2.18, 0.7], [2.25, 0.52]],
      top: [[-2.25, 0.82], [-2.2, 0.95], [-1.6, 0.985], [-1.2, 0.97], [0.85, 0.95], [1.4, 0.9], [1.95, 0.78], [2.17, 0.66], [2.25, 0.56]],
      base: [[-2.25, 0.36], [-2.1, 0.27], [-1.8, 0.21], [1.8, 0.2], [2.1, 0.21], [2.25, 0.27]],
      axles,
      radius: 0.325,
      lean: 0.11,
    }),
  ); // prettier-ignore
  cabin(w, [0.8, 0.97], [0.585, 1.415], [-1.62, -0.92, 0.24, 1.02], [-0.3]);
  const lens = (what: typeof head, x: number, y: number, z: number, yaw: number, size: V) =>
    w.both(what, block(size, [x, y, z], [0, yaw, 0]));
  lens(head, 0.6, 0.655, 2.075, 0.42, [0.37, 0.115, 0.09]);
  lens(amber, 0.835, 0.66, 1.93, 1.0, [0.12, 0.1, 0.05]);
  lens(tail, 0.625, 0.82, -2.15, -0.32, [0.38, 0.15, 0.08]);
  w.add(trim, block([0.74, 0.1, 0.05], [0, 0.61, 2.205]), block([1.05, 0.13, 0.06], [0, 0.35, 2.21]));
  w.add(chrome, block([0.76, 0.016, 0.06], [0, 0.665, 2.2]), block([0.5, 0.02, 0.03], [0, 0.87, -2.235]));
  w.add(plate, block([0.37, 0.12, 0.02], [0, 0.47, 2.262]), block([0.37, 0.12, 0.02], [0, 0.72, -2.255]));
  w.add(trim, block([1.3, 0.12, 0.05], [0, 0.4, -2.215]));
  w.both(trim, block([0.02, 0.05, 2.3], [0.913, 0.56, 0.02]), block([0.012, 0.42, 0.012], [0.912, 0.76, -0.3]));
  w.both(paint, block([0.2, 0.13, 0.1], [0.96, 1.03, 0.72], [0, 0.2, 0]));
  w.both(chrome, block([0.02, 0.025, 0.16], [0.917, 0.82, 0.02]), block([0.02, 0.025, 0.16], [0.917, 0.82, -0.95]));
  w.add(chrome, moved(tube([[0.45, 0.26, -2.3], [0.45, 0.26, -1.9]], 0.035, 8), [0, 0, 0]));
  return assembled(w, wheels(axles, 0.325, 0.775, 0.215, lite));
} // prettier-ignore

function van(lite: boolean): T.BufferGeometry {
  const w = new Workshop();
  const axles = [1.75, -1.45];
  w.add(
    paint,
    hull({
      half: [[-2.6, 0.9], [-2.52, 0.96], [-1, 0.99], [1.9, 0.985], [2.35, 0.94], [2.54, 0.84], [2.6, 0.7]],
      top: [[-2.6, 1.86], [-2.5, 1.97], [0.9, 2.02], [1.35, 1.97], [2.1, 1.22], [2.4, 1.05], [2.55, 0.92], [2.6, 0.8]],
      base: [[-2.6, 0.38], [-2.3, 0.27], [2.2, 0.25], [2.6, 0.32]],
      axles,
      radius: 0.335,
      lean: 0.09,
    }),
  );
  // Glass lies on the skin: windscreen, cab doors, sides and back.
  w.add(glass, loft([[[-0.76, 1.24, 2.1], [0.76, 1.24, 2.1], [0.76, 1.225, 2.06], [-0.76, 1.225, 2.06]], [[-0.7, 1.935, 1.405], [0.7, 1.935, 1.405], [0.7, 1.915, 1.38], [-0.7, 1.915, 1.38]]]));
  const pane = (z0: number, z1: number, lean = 0): Shell =>
    loft([0.955, 0.998].map((x): V[] => [[x, 1.2, z0], [x, 1.2, z1], [x - 0.035, 1.66, z1 - lean], [x - 0.035, 1.66, z0]]));
  w.both(glass, pane(0.72, 1.92, 0.42), pane(-0.72, 0.58), pane(-2.2, -0.86));
  w.add(glass, block([1.42, 0.5, 0.02], [0, 1.46, -2.602]));
  w.both(head, block([0.3, 0.2, 0.08], [0.7, 0.8, 2.52], [0, 0.4, 0]));
  w.both(amber, block([0.1, 0.18, 0.06], [0.89, 0.8, 2.4], [0, 1, 0]));
  w.both(tail, block([0.13, 0.46, 0.05], [0.85, 0.95, -2.6]));
  w.add(trim, block([0.96, 0.14, 0.05], [0, 0.82, 2.575]), block([1.6, 0.2, 0.09], [0, 0.42, 2.58]), block([1.72, 0.18, 0.1], [0, 0.45, -2.62]));
  w.add(plate, block([0.37, 0.12, 0.02], [0, 0.45, 2.635]), block([0.37, 0.12, 0.02], [0, 0.46, -2.68]));
  w.both(trim, block([0.17, 0.27, 0.1], [1.06, 1.36, 1.86]), block([0.016, 0.04, 2.9], [0.997, 1.08, -0.7]));
  // A working van: racks, pipe and a ladder on the roof.
  for (const z of [0.5, -0.7, -1.9]) w.add(galvanised, tube([[-0.86, 1.95, z], [-0.84, 2.14, z], [0.84, 2.14, z], [0.86, 1.95, z]], 0.018, 5));
  w.add(galvanised, tube([[0.35, 2.18, 0.85], [0.35, 2.18, -2.4]], 0.028, 6), tube([[0.72, 2.18, 0.85], [0.72, 2.18, -2.4]], 0.028, 6));
  for (let z = 0.6; z > -2.3; z -= 0.42) w.add(galvanised, tube([[0.35, 2.18, z], [0.72, 2.18, z]], 0.016, 4));
  w.add(coat([0.6, 0.62, 0.6], 0.5), tube([[-0.5, 2.21, 0.7], [-0.5, 2.21, -2.3]], 0.055, 8), tube([[-0.36, 2.21, 0.7], [-0.36, 2.21, -2.3]], 0.055, 8));
  return assembled(w, wheels(axles, 0.335, 0.84, 0.215, lite));
} // prettier-ignore

function truck(lite: boolean): T.BufferGeometry {
  const w = new Workshop();
  const axles = [2.85, -1.75, -2.9];
  // The cab, then the box it pulls about.
  w.add(
    paint,
    hull({
      half: [[1.95, 1.12], [2.1, 1.16], [3.5, 1.15], [3.8, 1.06], [3.88, 0.95]],
      top: [[1.95, 2.72], [2.2, 2.8], [3.2, 2.78], [3.42, 2.62], [3.74, 1.5], [3.88, 1.32]],
      base: [[1.95, 0.62], [3.6, 0.55], [3.88, 0.6]],
      axles: [axles[0]],
      radius: 0.48,
      lean: 0.08,
    }),
  );
  w.add(glass, loft([[[-0.92, 1.6, 3.735], [0.92, 1.6, 3.735], [0.92, 1.58, 3.69], [-0.92, 1.58, 3.69]], [[-0.86, 2.5, 3.475], [0.86, 2.5, 3.475], [0.86, 2.48, 3.43], [-0.86, 2.48, 3.43]]]));
  w.both(glass, loft([1.1, 1.168].map((x): V[] => [[x, 1.55, 2.35], [x, 1.55, 3.52], [x - 0.04, 2.35, 3.32], [x - 0.04, 2.35, 2.35]])));
  w.add(white, block([2.38, 2.14, 5.68], [0, 2.02, -1.03]));
  for (const z of [1.83, -3.89]) w.add(galvanised, block([2.42, 0.09, 0.09], [0, 3.09, z]), block([2.42, 0.09, 0.09], [0, 0.97, z]));
  w.both(galvanised, block([0.06, 0.09, 5.76], [1.19, 3.09, -1.03]), block([0.06, 0.13, 5.76], [1.19, 0.97, -1.03]));
  if (!lite) for (let i = 0; i < 12; i++) w.both(white, block([0.03, 1.94, 0.05], [1.2, 2.03, 1.55 - i * 0.47]));
  w.add(trim, block([0.86, 0.26, 5.7], [0, 0.76, -1.0]), block([2.1, 0.14, 0.1], [0, 0.66, -3.86]));
  w.both(trim, block([0.05, 0.5, 2.3], [1.08, 0.6, 0.55]), block([0.6, 0.5, 0.03], [0.86, 0.5, -3.6]));
  w.add(plate, block([0.37, 0.12, 0.02], [0, 0.68, -3.925]));
  // A bar across the front for whatever is standing in the road at night.
  const bar = (y: number) => tube([[-1.12, y, 3.7], [-1.0, y, 4.0], [1.0, y, 4.0], [1.12, y, 3.7]], 0.045, 8);
  w.add(chrome, bar(0.62), bar(0.95), bar(1.24));
  w.both(chrome, tube([[0.42, 0.5, 3.98], [0.42, 1.36, 3.98]], 0.045, 8));
  w.both(chrome, tube([[1.02, 1.0, 1.86], [1.02, 3.35, 1.86]], 0.075, 10));
  w.both(head, block([0.32, 0.2, 0.06], [0.78, 0.96, 3.885]));
  w.both(amber, block([0.16, 0.1, 0.06], [1.0, 0.96, 3.82], [0, 0.5, 0]), block([0.12, 0.05, 0.05], [0.7, 2.84, 3.1]));
  w.add(amber, block([0.12, 0.05, 0.05], [0, 2.84, 3.1]));
  w.both(tail, block([0.36, 0.13, 0.05], [0.88, 0.8, -3.9]), block([0.08, 0.05, 0.03], [1.1, 3.09, -3.945]));
  w.both(trim, block([0.2, 0.46, 0.1], [1.3, 1.95, 3.5]));
  w.both(coat([0.75, 0.3, 0.01], 0.5), block([0.5, 0.12, 0.02], [0.9, 1.06, -3.94]));
  return assembled(w, wheels(axles, 0.48, 0.98, 0.3, lite));
} // prettier-ignore

/** Low two-door silhouette, fastback glass, double slashes on the flanks
 * and a fixed wing. The same shell gets thrown by the collision solver. */
export const GOLD = 0xffb519;
function coupe(lite: boolean): T.BufferGeometry {
  const w = new Workshop();
  const axles = [1.4, -1.34];
  const carbon = coat([0.012, 0.014, 0.018], 0.31, 0.33);
  const stripe = coat([0.98, 0.62, 0.052], 0.28, 0.42);
  const ice = coat([0.68, 0.92, 1], 0.1, 0, PATCH.head);
  const top: [number, number][] = [[-2.28, 0.82], [-2.22, 0.94], [-1.83, 0.986],
    [-1.31, 0.976], [-0.7, 0.915], [0.83, 0.872], [1.4, 0.846],
    [1.88, 0.753], [2.2, 0.585], [2.29, 0.49]];
  w.add(paint, hull({
    half: [[-2.28, 0.7], [-2.17, 0.89], [-1.66, 0.997], [-1.2, 0.995], [-0.66, 0.958],
      [0.9, 0.948], [1.44, 0.98], [1.91, 0.936], [2.17, 0.804], [2.29, 0.61]],
    top, base: [[-2.28, 0.265], [-2, 0.15], [1.68, 0.128], [2.29, 0.14]],
    axles, radius: 0.337, lean: 0.125,
  }));
  cabin(w, [0.805, 0.91], [0.599, 1.265], [-1.81, -0.68, 0.135, 1.165], [-0.52]);
  // A matched pair of carbon stripes follows the curved bonnet and boot.
  for (const stretch of [top.slice(0, 3), top.slice(4)]) {
    w.both(carbon, loft(stretch.map(([z, y]): V[] => [
      [0.047, y + 0.009, z], [0.047, y + 0.017, z],
      [0.266, y + 0.017, z], [0.266, y + 0.009, z],
    ])));
  }
  w.both(carbon, block([0.22, 0.016, 0.775], [0.157, 1.308, -0.262]));
  // Headlamps set back under an eyebrow with a thin ice-blue running light.
  w.both(carbon, block([0.485, 0.145, 0.11], [0.635, 0.534, 2.147], [0, 0.405, 0]));
  w.both(ice, block([0.432, 0.043, 0.084], [0.664, 0.566, 2.187], [0, 0.405, 0]));
  w.both(amber, block([0.096, 0.052, 0.083], [0.877, 0.561, 2.064], [0, 0.88, 0]));
  w.add(carbon, block([1.26, 0.27, 0.075], [0, 0.317, 2.275]),
    block([1.79, 0.052, 0.412], [0, 0.127, 2.1]));
  w.both(carbon, block([0.241, 0.198, 0.067], [0.748, 0.313, 2.192], [0, 0.42, 0]));
  for (let i = 0; i < 4; i++) {
    w.add(alloy, block([1, 0.011, 0.018], [0, 0.238 + i * 0.044, 2.315]));
    w.both(trim, block([0.182, 0.016, 0.05], [0.533, 0.865 - i * 0.006, 1.076 + i * 0.089], [0.06, 0.13, 0]));
  }
  // Skirts, mirrors and two flashes of black at each rear quarter.
  w.both(carbon, block([0.133, 0.088, 1.98], [0.916, 0.139, 0.02]),
    block([0.196, 0.094, 0.12], [0.997, 0.942, 0.697], [0, 0.3, 0]));
  w.both(chrome, block([0.014, 0.036, 0.198], [0.937, 0.769, -0.419]));
  w.both(carbon, block([0.037, 0.538, 0.193], [0.946, 0.47, -0.517], [-0.382, 0, 0]),
    block([0.036, 0.538, 0.101], [0.941, 0.47, -0.254], [-0.382, 0, 0]));
  // Full-width rear mask with staggered slashes and a narrow central stop lamp.
  w.add(carbon, block([1.595, 0.192, 0.103], [0, 0.766, -2.252]),
    block([1.61, 0.187, 0.18], [0, 0.266, -2.156]));
  for (let i = 0; i < 3; i++)
    w.both(tail, block([0.068, 0.129, 0.037], [0.702 - i * 0.111, 0.765, -2.306], [0, 0, -0.46]));
  w.add(tail, block([0.76, 0.024, 0.023], [0, 0.803, -2.307]));
  // The bumper wraps around recessed reflectors and a framed DUEL plate.
  w.add(paint, block([1.48, 0.047, 0.068], [0, 0.622, -2.276], [0.2, 0, 0]));
  w.add(carbon, block([0.525, 0.19, 0.072], [0, 0.512, -2.251]),
    block([1.58, 0.106, 0.116], [0, 0.329, -2.245]),
    block([0.404, 0.141, 0.018], [0, 0.517, -2.302]));
  w.both(carbon, block([0.366, 0.066, 0.034], [0.62, 0.51, -2.276], [0, -0.123, -0.1]));
  w.both(tail, block([0.274, 0.022, 0.032], [0.634, 0.507, -2.293], [0, -0.123, -0.1]));
  w.add(plate, block([0.369, 0.116, 0.015], [0, 0.517, -2.315]));
  const glyph = (x: number, points: [number, number][]) =>
    w.add(trim, tube(points.map(([u, v]): V => [x - u * 0.044, 0.48 + v * 0.073, -2.325]), 0.006, 5));
  glyph(0.12, [[0, 0], [0, 1], [0.72, 1], [1, 0.76], [1, 0.22], [0.72, 0], [0, 0]]);
  glyph(0.054, [[0, 1], [0, 0.16], [0.2, 0], [0.8, 0], [1, 0.16], [1, 1]]);
  glyph(-0.011, [[1, 1], [0, 1], [0, 0], [1, 0]]);
  glyph(-0.011, [[0, 0.5], [0.88, 0.5]]);
  glyph(-0.076, [[0, 1], [0, 0], [1, 0]]);
  w.both(trim, block([0.013, 0.013, 0.012], [0.157, 0.517, -2.324]));
  // The underside, visible during a roll. Twin exhausts run down the tunnel
  // between chassis rails, over the rear crossmember and into the silencers.
  w.add(trim, block([1.301, 0.194, 3.987], [0, 0.218, -0.023]),
    block([1.74, 0.11, 1.836], [0, 0.173, 0.01]));
  for (const z of axles) {
    w.add(carbon, block([1.448, 0.148, 0.316], [0, 0.215, z]));
    w.add(galvanised, tube([[-0.786, 0.305, z], [0.786, 0.305, z]], 0.053, 7));
    w.both(trim, tube([[0.473, 0.131, z - 0.218], [0.737, 0.171, z], [0.472, 0.131, z + 0.218]], 0.035, 6));
  }
  w.add(galvanised, block([0.528, 0.108, 0.521], [0, 0.171, 1.164]));
  w.both(carbon, block([0.166, 0.081, 3.424], [0.525, 0.135, 0]));
  w.both(galvanised, tube([[0.345, 0.151, 1.209], [0.198, 0.113, 0.75],
    [0.155, 0.103, 0.29], [0.169, 0.106, -1.312], [0.535, 0.131, -1.796]], 0.043, 8),
    block([0.381, 0.166, 0.417], [0.566, 0.178, -1.884]));
  for (const x of [0.07, 0.238, 0.405])
    w.both(carbon, block([0.026, 0.148, 0.44], [x, 0.184, -2.13], [-0.18, 0, 0]));
  for (const [x,y,z] of COUPE_TIPS) {
    w.both(chrome, tube([[x, y, z + 0.004], [x, y, -2]], 0.077, 12));
    w.both(trim, tube([[x, y, z], [x, y, z + 0.051]], 0.061, 12));
  }
  w.both(carbon, block([0.039, 0.346, 0.098], [0.529, 1.085, -1.984], [0.32, 0, 0]),
    block([0.035, 0.161, 0.377], [0.968, 1.262, -2.051], [0.15, 0, 0]));
  w.add(carbon, block([1.94, 0.052, 0.282], [0, 1.258, -2.047], [0.128, 0, 0]));
  w.add(stripe, block([1.917, 0.023, 0.035], [0, 1.283, -2.19]));
  return assembled(w, wheels(axles, 0.337, 0.83, 0.265, lite, true));
} // prettier-ignore

export const FLEET: Record<CivilianKind | "coupe", (lite: boolean) => T.BufferGeometry> = {
  sedan,
  coupe,
  van,
  truck,
};
/** Where the headlamps and tail lamps shine from: across, up and along. */
export const LAMPS: Record<CivilianKind | "coupe", { head: V; tail: V }> = {
  coupe: { head: [0.664, 0.566, 2.241], tail: [0.59, 0.765, -2.345] },
  sedan: { head: [0.6, 0.655, 2.16], tail: [0.64, 0.82, -2.24] },
  van: { head: [0.7, 0.8, 2.6], tail: [0.85, 0.95, -2.66] },
  truck: { head: [0.78, 0.96, 4.02], tail: [0.88, 0.8, -3.96] },
};
