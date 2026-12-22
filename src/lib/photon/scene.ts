/**
 * The Mustang as the path tracer sees it: the same solid the game contours, cut
 * finer, with every part given a physically measured surface. Plain arrays only.
 */
import { buildCarMesh, type CarPart } from "@/game/vehicles/mustang/body";
import { buildBvh } from "./bvh";
import type { Rgb } from "./sky";

/** Surface kinds, as the shader reads them. */
export const KIND = { standard: 0, paint: 1, glass: 2, lamp: 3 } as const;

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
  /** Share of the base coat that is metallic flake, 0 for a solid colour. */
  flake: number;
}

export interface Paint {
  name: string;
  base: Rgb;
  flake: number;
  /** Roughness of the flakes' own reflection. */
  flakeRoughness: number;
}

/** Factory whites of a 1990–93 car, and two finishes that show what the paint model does. */
export const PAINTS: Record<string, Paint> = {
  oxford: { name: "Oxford White", base: [0.8, 0.81, 0.79], flake: 0, flakeRoughness: 0.3 },
  vibrant: { name: "Vibrant White", base: [0.86, 0.87, 0.88], flake: 0, flakeRoughness: 0.3 },
  black: { name: "Black", base: [0.012, 0.012, 0.013], flake: 0, flakeRoughness: 0.3 },
  red: {
    name: "Red metallic (not a period colour)",
    base: [0.42, 0.012, 0.016],
    flake: 0.35,
    flakeRoughness: 0.28,
  },
};

const SCARLET: Rgb = [0.42, 0.018, 0.022];
const SCARLET_TRIM: Rgb = [0.31, 0.013, 0.018];
const SCARLET_CARPET: Rgb = [0.25, 0.009, 0.013];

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

/** Material order; index 0 is always the paint. */
export const PARTS: CarPart[] = [
  "paint", "trim", "seat", "boot", "carpet", "chrome", "alloy",
  "rubber", "dark", "lamp", "amber", "lens", "dial", "glass",
]; // prettier-ignore

export function materialsFor(paint: Paint, leather: Rgb = SCARLET): PhotonMaterial[] {
  const table: Record<CarPart, PhotonMaterial> = {
    // Enamel under a clear coat about 50 microns thick.
    paint: {
      base: paint.base,
      kind: KIND.paint,
      roughness: paint.flakeRoughness,
      metalness: 0,
      coat: 1,
      coatRoughness: 0.035,
      emission: [0, 0, 0],
      flake: paint.flake,
    },
    trim: plain(SCARLET_TRIM, 0.52),
    seat: plain(leather, 0.42),
    boot: plain([0.012, 0.012, 0.013], 0.6),
    carpet: plain(SCARLET_CARPET, 0.98),
    // Chromium plate reflects about 55% at normal incidence, nearly flat across the spectrum.
    chrome: plain([0.55, 0.556, 0.554], 0.035, { metalness: 1 }),
    // Cast aluminium wheels, machined and clear coated.
    alloy: plain([0.91, 0.92, 0.924], 0.24, { metalness: 1, coat: 1, coatRoughness: 0.06 }),
    // Carbon-black rubber.
    rubber: plain([0.021, 0.021, 0.023], 0.72),
    dark: plain([0.018, 0.018, 0.02], 0.5),
    dial: plain([0.8, 0.8, 0.76], 0.5),
    // Headlamp: a mirror bowl behind clear glass. About 200,000 cd/m² lit.
    lamp: plain([0.86, 0.87, 0.88], 0.06, {
      kind: KIND.lamp,
      metalness: 1,
      coat: 1,
      coatRoughness: 0.01,
      emission: [210_000, 190_000, 150_000],
    }),
    amber: plain([0.75, 0.22, 0.01], 0.1, {
      coat: 1,
      coatRoughness: 0.01,
      emission: [9_000, 3_000, 200],
    }),
    lens: plain([0.36, 0.008, 0.01], 0.1, {
      coat: 1,
      coatRoughness: 0.01,
      emission: [6_000, 150, 120],
    }),
    // Laminated windscreen glass with its green edge, as a thin sheet.
    glass: plain([0.86, 0.91, 0.89], 0, { kind: KIND.glass }),
  };
  return PARTS.map((p) => table[p]);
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

/**
 * Builds the car (closed, at rest) and its hierarchy. `cell` is the contour step in
 * metres: the game uses 4.5 cm; the studio can afford finer.
 */
export function packCar(cell = 0.03): PackedCar {
  const t0 = performance.now();
  const mesh = buildCarMesh(cell);
  const t1 = performance.now();
  const bvh = buildBvh(mesh.positions, mesh.indices);
  const t2 = performance.now();
  const n = mesh.indices.length / 3;
  const geo = new Float32Array(n * 12);
  const shade = new Float32Array(n * 12);
  const P = mesh.positions;
  const N = mesh.normals;
  for (let k = 0; k < n; k++) {
    const t = bvh.order[k];
    const a = mesh.indices[t * 3] * 3;
    const b = mesh.indices[t * 3 + 1] * 3;
    const c = mesh.indices[t * 3 + 2] * 3;
    const material = PARTS.indexOf(mesh.part[t]);
    geo.set(
      [
        P[a], P[a + 1], P[a + 2], material,
        P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2], 0,
        P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2], 0,
      ],
      k * 12,
    ); // prettier-ignore
    shade.set(
      [N[a], N[a + 1], N[a + 2], 0, N[b], N[b + 1], N[b + 2], 0, N[c], N[c + 1], N[c + 2], 0],
      k * 12,
    );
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
