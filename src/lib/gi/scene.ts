import type { GiGrid } from "./grid";

/**
 * What the light solver sees: every built volume on the site as a rotated box,
 * a sphere or an upright cylinder, the ground as a height field with a colour
 * per cell, and the light sources. Plain typed arrays, so the whole scene can
 * be handed to a worker.
 */
export const GI_BOX = 0;
export const GI_SPHERE = 1;
export const GI_CYLINDER = 2;

/** Floats per primitive: x, y0, z, hx | r, y1 | cy, hz, cos, sin, rgb side, rgb top. */
export const GI_PRIMITIVE_STRIDE = 14;

export interface GiScene {
  grid: GiGrid;
  kinds: Uint8Array;
  primitives: Float32Array;
  /** Ground height at each probe column (row-major, z then x). */
  ground: Float32Array;
  /** Linear ground colour at each probe column, RGB. */
  groundColor: Float32Array;
  /** How much each column is worth solving: 1 near structures, 0 on the open plain. */
  relevance: Float32Array;
  /** Lamps: x, y, z, range, and intensity RGB (candela). */
  lamps: Float32Array;
}

export interface GiLight {
  /** Direction towards the key light. */
  sun: [number, number, number];
  /** Key light irradiance, linear RGB. */
  sunColor: [number, number, number];
  /** Sky radiance table: azimuth from the sun (half turn) by elevation, RGBA rows. */
  sky: Float32Array;
  skyWidth: number;
  skyHeight: number;
  skyScale: number;
  /** Colour of the open plain, for ground beyond the volume. */
  plain: [number, number, number];
  /** 0…1 strength of the lamps. */
  lampLevel: number;
}
