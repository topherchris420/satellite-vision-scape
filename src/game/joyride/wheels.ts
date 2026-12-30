import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SLOT, type MustangPiece } from "../vehicles/mustang/geometry";
import { entry, type Look } from "./catalog";
import { coat, loft, moved, turned, Workshop, type Shell, type V } from "./shapes";

/** Where the Mustang's own tyre meets its rim, and where it meets the road. */
const BEAD = 0.203;
const TREAD = 0.327;
/** What each step up in rim size takes off the tyre's side wall. */
const STEP = 0.0155;
/** Runs of the model's wheel that come off with the rim. */
const RIM = ["alloy", "black", "steel", "rubber"];

interface Spoke {
  /** Half widths at the hub and at the rim, then how far out the face stands at each. */
  wide: [number, number];
  face: [number, number];
  thick: number;
  /** How far round it has turned by the time it reaches the rim, radians. */
  sweep?: number;
  hub?: number;
}

/** One arm from the hub to the barrel, bevelled so that its edges catch the light. */
function spoke(at: number, reach: number, { wide, face, thick, sweep = 0, hub = 0.026 }: Spoke) {
  return loft(
    [0, 0.33, 0.67, 1].map((t): V[] => {
      const r = hub + (reach - hub) * t,
        a = at + sweep * t,
        w = wide[0] + (wide[1] - wide[0]) * t,
        x = face[0] + (face[1] - face[0]) * t * t;
      const p = (u: number, out: number): V => [
        out,
        r * Math.cos(a) - u * Math.sin(a),
        r * Math.sin(a) + u * Math.cos(a),
      ];
      return [p(-w, x - thick), p(-w, x - 0.005), p(-w * 0.72, x), p(w * 0.72, x), p(w, x - 0.005), p(w, x - thick)]; // prettier-ignore
    }),
  );
}
const ring = (n: number, turn: number, make: (a: number) => Shell) =>
  Array.from({ length: n }, (_, i) => make(turn + (i * 2 * Math.PI) / n));

/** The rim for the car's left side, facing +X, for a tyre whose bead is at `bead`. */
function rim(look: Look, bead: number, lite: boolean): Workshop {
  const w = new Workshop();
  const { rgb, rough, metal } = entry("rim", look.rim);
  const face = coat(rgb, rough, metal);
  const lip = ["five", "split", "mesh"].includes(look.wheel)
    ? coat([0.74, 0.75, 0.77], 0.13, 1)
    : face;
  const dark = coat([0.012, 0.012, 0.014], 0.5, 0.3);
  const sides = lite ? 24 : 40;
  const reach = bead - 0.014;
  w.add(
    lip,
    turned(
      [
        [bead + 0.004, 0.092], [bead + 0.001, 0.1], [bead - 0.006, 0.1], [bead - 0.012, 0.092], [bead - 0.017, 0.06],
        [bead - 0.024, -0.02], [bead - 0.014, -0.09], [bead + 0.003, -0.098], [bead + 0.003, 0],
      ],
      sides,
    ),
  ); // prettier-ignore
  const cap = (r: number, x: number, deep = 0.045) =>
    turned([[0, x - deep], [r, x - deep], [r, x - 0.006], [r * 0.86, x], [0, x]], lite ? 12 : 20); // prettier-ignore
  const nuts = (n: number, r: number, x: number) =>
    ring(n, 0.3, (a) =>
      moved(turned([[0, 0], [0.0072, 0], [0.006, 0.014], [0, 0.014]], 6), [x, r * Math.cos(a), r * Math.sin(a)]),
    ); // prettier-ignore
  switch (look.wheel) {
    case "five":
      w.add(face, ...ring(5, 0, (a) => spoke(a, reach, { wide: [0.03, 0.036], face: [0.028, 0.05], thick: 0.034 })));
      w.add(face, cap(0.062, 0.03));
      w.add(dark, cap(0.026, 0.038, 0.02));
      w.add(lip, ...nuts(5, 0.045, 0.028));
      break;
    case "split":
      for (const side of [-0.1, 0.1])
        w.add(face, ...ring(6, side, (a) => spoke(a, reach, { wide: [0.011, 0.012], face: [0.04, 0.066], thick: 0.03, hub: 0.045, sweep: side * 1.1 })));
      w.add(face, cap(0.064, 0.044));
      w.add(dark, cap(0.024, 0.052, 0.02));
      w.add(lip, ...nuts(6, 0.046, 0.042));
      break;
    case "mesh":
      for (const turn of [-0.42, 0.42])
        w.add(face, ...ring(14, 0, (a) => spoke(a, reach, { wide: [0.0062, 0.0075], face: [0.046 + turn * 0.004, 0.058 + turn * 0.004], thick: 0.022, sweep: turn, hub: 0.05 })));
      w.add(face, cap(0.066, 0.05));
      w.add(lip, cap(0.028, 0.062, 0.02), ...nuts(lite ? 14 : 28, reach + 0.004, 0.062));
      break;
    case "turbine":
      w.add(face, ...ring(15, 0, (a) => spoke(a, reach, { wide: [0.008, 0.019], face: [0.05, 0.088], thick: 0.02, sweep: 0.62, hub: 0.05 })));
      w.add(face, cap(0.062, 0.056));
      w.add(dark, cap(0.024, 0.062, 0.02));
      break;
    case "drag":
      w.add(
        face,
        turned(
          [[0.03, 0.034], [0.1, 0.03], [reach - 0.05, 0.004], [reach - 0.012, 0.012], [reach + 0.004, 0.012], [reach + 0.004, 0.002], [reach - 0.05, -0.006], [0.1, 0.02], [0.03, 0.024]],
          sides,
        ),
      );
      w.add(dark, ...ring(10, 0, (a) => {
        const r = reach - 0.036;
        return moved(turned([[0, 0], [0.0135, 0], [0.0135, 0.0065], [0, 0.0065]], 12), [0.006, r * Math.cos(a), r * Math.sin(a)]);
      }));
      w.add(coat([0.86, 0.87, 0.88], 0.07, 1), cap(0.052, 0.06, 0.04), ...nuts(5, 0.078, 0.03));
      break;
    default:
      // Ten blades that run right out over the edge of the barrel.
      w.add(face, ...ring(10, 0, (a) => spoke(a, bead - 0.004, { wide: [0.017, 0.0085], face: [0.062, 0.099], thick: 0.03, hub: 0.03 })));
      w.add(face, cap(0.05, 0.066));
      w.add(dark, cap(0.022, 0.072, 0.02));
  } // prettier-ignore
  return w;
}

/**
 * A wheel to this look, from the model's own tyre and disc. `piece` is the
 * wheel every Mustang shares, so nothing here writes to it.
 */
export function wheel(
  look: Look,
  piece: MustangPiece,
  left: boolean,
  materials: readonly T.Material[],
  lite: boolean,
): T.BufferGeometry {
  const source = piece.geometry;
  const bead = BEAD + STEP * look.stance.size;
  const wide = 1 + 0.018 * look.stance.poke;
  const own = look.wheel !== "stock";
  const at = source.getAttribute("position");
  const drop = new Uint8Array(at.count);
  const position = new Float32Array(at.array);
  let v = 0;
  for (const { material, count } of piece.runs) {
    const gone = own && RIM.includes(material);
    for (const end = v + count; v < end; v++) {
      if (gone) drop[v] = 1;
      const r = Math.hypot(at.getY(v), at.getZ(v));
      const to =
        material === "tyre"
          ? bead + ((r - BEAD) * (TREAD - bead)) / (TREAD - BEAD)
          : (r * bead) / BEAD;
      const k = r > 1e-6 ? to / r : 1;
      position[v * 3] *= material === "disc" ? 1 : wide;
      position[v * 3 + 1] *= k;
      position[v * 3 + 2] *= k;
    }
  }
  const base = new T.BufferGeometry();
  for (const name of Object.keys(source.attributes))
    base.setAttribute(
      name,
      name === "position" ? new T.BufferAttribute(position, 3) : source.attributes[name],
    );
  const index = source.index!.array;
  const kept: number[] = [];
  for (let i = 0; i < index.length; i += 3)
    if (!drop[index[i]]) kept.push(index[i], index[i + 1], index[i + 2]);
  base.setIndex(kept);
  if (own) {
    const [made] = rim(look, bead, lite).finish(materials, left ? wide : -wide);
    const g = made.geometry;
    g.clearGroups();
    g.setIndex(Array.from({ length: g.getAttribute("position").count }, (_, i) => i));
    const whole = mergeGeometries([base, g])!;
    g.dispose();
    whole.addGroup(0, whole.index!.count, SLOT.solid);
    whole.computeBoundingSphere();
    return whole;
  }
  base.addGroup(0, kept.length, SLOT.solid);
  base.computeBoundingSphere();
  return base;
}
