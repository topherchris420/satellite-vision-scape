/**
 * The Mustang as the path tracer sees it: the Blender model the game drives, with every
 * triangle kept and every part given a physically measured surface. Plain arrays only.
 */
import { WHEEL } from "@/game/vehicles/mustang/body";
import type { MustangModel } from "@/game/vehicles/mustang/model";
import { buildBvh } from "./bvh";
import type { Rgb } from "./sky";

/** Surface kinds, as the shader reads them. */
export const KIND = { standard: 0, paint: 1, glass: 2 } as const;
/** Grain too fine to model, for standard surfaces; the shader keeps it where paint keeps its flake. */
export const GRAIN = { none: 0, leather: 1, vinyl: 2, cloth: 3, carpet: 4 } as const;

export interface PhotonMaterial {
  /** Linear albedo; for metals the reflectance at normal incidence; for glass what gets through. */
  base: Rgb;
  kind: number;
  roughness: number;
  metalness: number;
  /** Clear coat weight (0 or 1) and its roughness. */
  coat: number;
  coatRoughness: number;
  /** Radiance when the lamps are lit. */
  emission: Rgb;
  /** Paint: share of the base coat that is metallic flake. Otherwise: which GRAIN it has. */
  flake: number;
}

export interface Paint {
  name: string;
  base: Rgb;
  flake: number;
  /** Roughness of the flakes' own reflection. */
  flakeRoughness: number;
}

/** The car's own white, and two finishes that show what the paint model does. */
export const PAINTS: Record<string, Paint> = {
  white: { name: "White", base: [0.8, 0.805, 0.79], flake: 0, flakeRoughness: 0.3 },
  black: { name: "Black", base: [0.012, 0.012, 0.013], flake: 0, flakeRoughness: 0.3 },
  red: {
    name: "Red metallic (not a period colour)",
    base: [0.42, 0.012, 0.016],
    flake: 0.35,
    flakeRoughness: 0.28,
  },
};

const plain = (
  base: Rgb,
  roughness: number,
  extra: Partial<PhotonMaterial> = {},
): PhotonMaterial => ({
  base,
  kind: KIND.standard,
  roughness,
  metalness: 0,
  coat: 0,
  coatRoughness: 0,
  emission: [0, 0, 0],
  flake: 0,
  ...extra,
});

/** A thin clear sheet, by what gets straight through it. */
const sheet = (base: Rgb) => plain(base, 0, { kind: KIND.glass });

/** Every surface but the paint, by the name the model gives it. */
const SURFACES: Record<string, PhotonMaterial> = {
  // Outside. The top is vinyl-coated cloth.
  vinyl: plain([0.7, 0.695, 0.67], 0.55, { flake: GRAIN.cloth }),
  seal: plain([0.012, 0.012, 0.013], 0.55),
  rubber: plain([0.016, 0.016, 0.017], 0.6),
  void: plain([0.005, 0.005, 0.006], 0.9),
  // Chromium plate reflects about 55% at normal incidence, nearly flat across the spectrum.
  chrome: plain([0.55, 0.556, 0.554], 0.05, { metalness: 1 }),
  badge: plain([0.012, 0.035, 0.22], 0.25, { coat: 1, coatRoughness: 0.03 }),
  tail_red: plain([0.55, 0.02, 0.02], 0.3, { coat: 1, coatRoughness: 0.03 }),
  plate: plain([0.74, 0.735, 0.7], 0.4),
  // Bare where the plate is cut into: the same colour, a little duller.
  etch: plain([0.56, 0.555, 0.525], 0.55),
  mirror: plain([0.88, 0.89, 0.9], 0.01, { metalness: 1 }),
  // Cast aluminium, painted silver and clear coated.
  alloy: plain([0.6, 0.61, 0.63], 0.34, { metalness: 0.9, coat: 1, coatRoughness: 0.08 }),
  tyre: plain([0.021, 0.021, 0.022], 0.74),
  disc: plain([0.42, 0.41, 0.4], 0.3, { metalness: 1 }),
  steel: plain([0.5, 0.49, 0.48], 0.34, { metalness: 1 }),
  // Inside.
  seat: plain([0.215, 0.007, 0.011], 0.4, { flake: GRAIN.leather }),
  trim: plain([0.155, 0.006, 0.009], 0.5, { flake: GRAIN.vinyl }),
  pad: plain([0.02, 0.02, 0.021], 0.5, { flake: GRAIN.vinyl }),
  black: plain([0.018, 0.018, 0.0195], 0.42, { flake: GRAIN.vinyl }),
  steel_grey: plain([0.06, 0.062, 0.066], 0.42),
  boot: plain([0.02, 0.02, 0.022], 0.9, { flake: GRAIN.cloth }),
  carpet: plain([0.02, 0.02, 0.022], 0.98, { flake: GRAIN.carpet }),
  white: plain([0.85, 0.85, 0.83], 0.5),
  dial: plain([0.02, 0.02, 0.022], 0.5),
  needle: plain([0.95, 0.16, 0.03], 0.4),
  // Lamps: aluminised bowls behind real lenses. The light they throw is in presets.ts.
  reflector: plain([0.86, 0.87, 0.88], 0.14, { metalness: 1, emission: [9_000, 8_100, 6_400] }),
  bulb: plain([0.9, 0.9, 0.88], 0.1, { emission: [90_000, 81_000, 64_000] }),
  reverse: plain([0.86, 0.87, 0.88], 0.14, { metalness: 1 }),
  reflector_red: plain([0.62, 0.035, 0.028], 0.2, { metalness: 0.75, emission: [260, 4, 3] }),
  stop: plain([0.62, 0.035, 0.028], 0.2, { metalness: 0.75 }),
  amber: plain([0.95, 0.27, 0.015], 0.25, { metalness: 0.35, emission: [380, 110, 6] }),
  amber_bulb: plain([0.95, 0.38, 0.05], 0.2, { emission: [4_000, 1_450, 110] }),
  // Laminated windscreen glass with its green edge, and the plastics of the lamps.
  glass: sheet([0.88, 0.93, 0.905]),
  lens: sheet([0.955, 0.96, 0.955]),
  flute: sheet([0.84, 0.845, 0.84]),
  lens_rim: sheet([0.5, 0.5, 0.485]),
  lens_red: sheet([0.5, 0.018, 0.014]),
  lens_smoke: sheet([0.42, 0.41, 0.4]),
};

/** Material order; index 0 is always the paint. */
export const PARTS: string[] = ["paint", ...Object.keys(SURFACES)];

export function materialsFor(paint: Paint): PhotonMaterial[] {
  // Enamel under a clear coat about 50 microns thick.
  const enamel = plain(paint.base, paint.flakeRoughness, {
    kind: KIND.paint,
    coat: 1,
    coatRoughness: 0.035,
    flake: paint.flake,
  });
  return [enamel, ...Object.values(SURFACES)];
}

/** Three vec4 per material, as the shader reads them. */
export function packMaterials(list: PhotonMaterial[]): Float32Array {
  const out = new Float32Array(list.length * 12);
  list.forEach((m, i) => {
    out.set(
      [
        ...m.base,
        m.kind,
        m.roughness,
        m.metalness,
        m.coat,
        m.coatRoughness,
        ...m.emission,
        m.flake,
      ],
      i * 12,
    );
  });
  return out;
}

export interface PackedCar {
  /** Two vec4 per BVH node. */
  nodes: Float32Array;
  /** Three vec4 per triangle: v0 + material, edge 1, edge 2. */
  geo: Float32Array;
  /** Three vec4 per triangle: the vertex normals. */
  shade: Float32Array;
  triangles: number;
  nodeCount: number;
  depth: number;
  milliseconds: { mesh: number; bvh: number };
}

/** Lights only when it is asked to: the reversing lamps, and the stop lamp on the boot. */
const lampAt = (material: string, x: number, y: number) =>
  material === "reflector" && x < 0 ? "reverse"
  : material === "reflector_red" && y > 0.95 ? "stop"
  : material; // prettier-ignore

/** Every triangle of the car standing on its wheels: three points and three normals each, and its material. */
export function standing(model: MustangModel): {
  points: Float32Array;
  normals: Float32Array;
  material: Uint8Array;
} {
  const wheels = [WHEEL.frontX, WHEEL.rearX].flatMap((x) => [-1, 1].map((side) => ({ x, side })));
  const placed = model.flatMap((part) => {
    if (part.owner !== "wheel") return [{ part, s: 1, at: [0, 0, 0] }];
    // The model's wheel is a right-hand one; turned round it is a left-hand one.
    return wheels.map(({ x, side }) => ({
      part,
      s: side,
      at: [x, WHEEL.radius, side * WHEEL.track],
    }));
  });
  const corners = placed.reduce((n, { part }) => n + part.index.length, 0);
  const points = new Float32Array(corners * 3);
  const normals = new Float32Array(corners * 3);
  const material = new Uint8Array(corners / 3);
  let o = 0;
  for (const { part, s, at } of placed) {
    const known = PARTS.indexOf(part.material);
    if (known < 0) throw new Error(`Photon has no surface for "${part.material}".`);
    for (let k = 0; k < part.index.length; k++, o++) {
      const v = part.index[k] * 3;
      points[o * 3] = s * part.position[v] + at[0];
      points[o * 3 + 1] = part.position[v + 1] + at[1];
      points[o * 3 + 2] = s * part.position[v + 2] + at[2];
      normals[o * 3] = s * part.normal[v];
      normals[o * 3 + 1] = part.normal[v + 1];
      normals[o * 3 + 2] = s * part.normal[v + 2];
      if (k % 3 === 0) {
        const lamp = lampAt(part.material, points[o * 3], points[o * 3 + 1]);
        material[o / 3] = lamp === part.material ? known : PARTS.indexOf(lamp);
      }
    }
  }
  return { points, normals, material };
}

/** Packs the car (closed, at rest) and its hierarchy for the GPU. */
export function packCar(model: MustangModel): PackedCar {
  const t0 = performance.now();
  const { points: P, normals: N, material } = standing(model);
  const n = material.length;
  const every = new Uint32Array(n * 3);
  for (let i = 0; i < every.length; i++) every[i] = i;
  const t1 = performance.now();
  const bvh = buildBvh(P, every);
  const t2 = performance.now();
  const geo = new Float32Array(n * 12);
  const shade = new Float32Array(n * 12);
  for (let k = 0; k < n; k++) {
    const t = bvh.order[k];
    const o = k * 12;
    const a = t * 9;
    for (let c = 0; c < 3; c++) {
      geo[o + c] = P[a + c];
      geo[o + 4 + c] = P[a + 3 + c] - P[a + c];
      geo[o + 8 + c] = P[a + 6 + c] - P[a + c];
      shade[o + c] = N[a + c];
      shade[o + 4 + c] = N[a + 3 + c];
      shade[o + 8 + c] = N[a + 6 + c];
    }
    geo[o + 3] = material[t];
  }
  // Leaves index the reordered triangles directly.
  return {
    nodes: bvh.nodes,
    geo,
    shade,
    triangles: n,
    nodeCount: bvh.nodeCount,
    depth: bvh.depth,
    milliseconds: { mesh: t1 - t0, bvh: t2 - t1 },
  };
}
