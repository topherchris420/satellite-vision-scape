import * as T from "three";
import { shells } from "../vehicles/mustang/geometry";

/** Plan view of the glass in metres. Local X points to the driver's left.
 * Project the curved sheet onto the central tangent of trim.py screen().
 * The two spindles and the blade centres are from cowl() in the same file. */
export const blades = [
  {
    x: 0.6,
    y: -0.015,
    arc: 1.26,
    centre: new T.Vector3(0.333, 0.985, 0.795),
    spindle: new T.Vector3(0.6, 0.936, 0.883),
  },
  {
    x: -0.03,
    y: -0.027,
    arc: 1.39,
    centre: new T.Vector3(-0.302, 0.987, 0.799),
    spindle: new T.Vector3(-0.03, 0.975, 0.897),
  },
] as const;

type Blade = (typeof blades)[number];
const up = 0.491068263,
  back = 0.871121094;
const axis = new T.Vector3(0, -back, -up);
const tau = 2 * Math.PI;

/** Integral of 36–61 complete cycles/minute over the 20 second rain
 * cycle. A seek, slow motion or camera cut always gives the same pose. */
export function wipePhase(t: number) {
  const cycles = 0.81 * t - (0.21 * Math.sin((t * tau) / 20) * 20) / tau;
  return cycles - Math.floor(cycles);
}
export function stroke(phase: number) {
  return 0.5 - 0.5 * Math.cos(tau * phase);
}

/** Least squares fit of the bow of screen(t,h) over the glass. Lifting
 * a planar sweep back onto this surface keeps rubber on the curved ends. */
export function bow(x: number, v: number) {
  const u = x * x;
  return (
    0.000779 +
    0.066016 * v -
    0.087118 * v * v +
    u * (-0.191127 + 0.025475 * v - 0.035488 * v * v - u * (0.027206 + 0.144215 * v))
  );
}

/** Move a point on the blade. Preserve its clearance above the glass. */
function sweep(p: T.Vector3, b: Blade, c: number, s: number) {
  const x = p.x,
    v = up * (p.y - 0.962) - back * (p.z - 0.868);
  const u = b.x + (x - b.x) * c + (v - b.y) * s;
  const w = b.y + (b.x - x) * s + (v - b.y) * c;
  const d = bow(u, w) - bow(x, v);
  return p.set(u, p.y + up * (w - v) + back * d, p.z - back * (w - v) + up * d);
}
export function bladeCentre(out: T.Vector3, blade: Blade, amount: number) {
  const a = blade.arc * amount;
  return sweep(out.copy(blade.centre), blade, Math.cos(a), Math.sin(a));
}

/** The arms and blades are baked into the car. Find the connected
 * rubber strips, spines and arms locally, without depending on vertex
 * numbers or reprocessing the rest of the car. */
export function bladeParts(g: T.BufferGeometry) {
  const rest = g.getAttribute("rest"),
    surf = g.getAttribute("surface");
  const local = new Int32Array(rest.count).fill(-1);
  const vertices: number[] = [],
    points: number[] = [],
    corners: number[] = [];
  for (let i = 0; i < rest.count; i++) {
    const x = rest.getX(i),
      y = rest.getY(i),
      z = rest.getZ(i);
    if (x < -0.57 || x > 0.62 || y < 0.92 || y > 1.04 || z < 0.72 || z > 0.91) continue;
    const rough = surf.getX(i);
    if (Math.abs(rough - 0.46) > 0.001 && Math.abs(rough - 0.62) > 0.001) continue;
    local[i] = vertices.length;
    vertices.push(i);
    points.push(x, y, z);
  }
  const index = g.index!.array;
  for (let i = 0; i < index.length; i += 3) {
    const a = local[index[i]],
      b = local[index[i + 1]],
      c = local[index[i + 2]];
    if (a >= 0 && b >= 0 && c >= 0) corners.push(a, b, c);
  }
  const boxes = shells({ position: Float32Array.from(points), index: Uint32Array.from(corners) });
  const parts = blades.map((blade) => ({ blade, arm: [] as number[], rubber: [] as number[] }));
  for (let i = 0; i < boxes.length; i++) {
    const [a, b, , top] = boxes[i];
    const width = b - a;
    if (width < 0.24 || top < 0.99 || a * b <= 0) continue;
    const part = parts[b < 0 ? 1 : 0];
    (width > 0.45 ? part.rubber : part.arm).push(vertices[i]);
  }
  return parts;
}

export function wiperRig(g: T.BufferGeometry) {
  const position = g.getAttribute("position") as T.BufferAttribute;
  const normal = g.getAttribute("normal") as T.BufferAttribute;
  const p = new T.Vector3(),
    n = new T.Vector3();
  const rotation = new T.Quaternion(),
    line = new T.Vector3(),
    shift = new T.Vector3();
  const ranges: { start: number; count: number }[] = [];
  const parts = bladeParts(g).map(({ blade, arm, rubber }) => {
    // Keep rest normals as well as positions. Each frame starts here,
    // including the trip back down and a return to a dry run.
    const indices = [...arm, ...rubber].sort((a, b) => a - b);
    for (const i of indices) {
      const last = ranges.at(-1);
      if (last && last.start + last.count === i * 3) last.count += 3;
      else ranges.push({ start: i * 3, count: 3 });
    }
    const pin = blade.spindle;
    const link = blade.centre.clone().sub(pin);
    const vertex = (i: number) => ({
      i,
      at: new T.Vector3().fromBufferAttribute(position, i),
      normal: new T.Vector3().fromBufferAttribute(normal, i),
      along: p.fromBufferAttribute(position, i).sub(pin).dot(link) / link.lengthSq(),
    });
    return { blade, rubber: rubber.map(vertex), arm: arm.map(vertex), link };
  });
  let revision = position.version,
    last = 0;
  return (amount: number) => {
    const intact = revision === position.version;
    if (amount === last && (intact || amount === 0)) return;
    for (const { blade, arm, rubber, link } of parts) {
      const angle = amount * blade.arc,
        c = Math.cos(angle),
        s = Math.sin(angle);
      rotation.setFromAxisAngle(axis, angle);
      const pin = blade.spindle;
      // The arm stays on the fixed spindle while its far end follows
      // the centre of the blade over the bowed screen.
      sweep(shift.copy(blade.centre), blade, c, s)
        .sub(pin)
        .sub(line.copy(link).applyQuaternion(rotation));
      for (const { i, at, normal: original, along } of arm) {
        p.copy(at).sub(pin).applyQuaternion(rotation).add(pin).addScaledVector(shift, along);
        n.copy(original).applyQuaternion(rotation);
        position.setXYZ(i, p.x, p.y, p.z);
        normal.setXYZ(i, n.x, n.y, n.z);
      }
      for (const { i, at, normal: original } of rubber) {
        sweep(p.copy(at), blade, c, s);
        n.copy(original).applyQuaternion(rotation);
        position.setXYZ(i, p.x, p.y, p.z);
        normal.setXYZ(i, n.x, n.y, n.z);
      }
    }
    for (const attribute of [position, normal]) {
      // Bodywork may have dented a different part in this same frame.
      // Leave a full upload in that case. Otherwise send a few strips.
      attribute.clearUpdateRanges();
      if (intact) for (const { start, count } of ranges) attribute.addUpdateRange(start, count);
      attribute.needsUpdate = true;
    }
    last = amount;
    revision = position.version;
  };
}
