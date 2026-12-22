/**
 * The irradiance volume's lattice: a box of light probes over the facility.
 *
 * Probes stand on the terrain rather than on level planes, so the lowest layer
 * is always knee high and the layers spread out with height, where light
 * varies slowly. Each probe stores, per colour channel, the mean radiance
 * arriving at it and the mean of radiance times direction (four numbers): the
 * first two bands of spherical harmonics, enough for diffuse light.
 */
export const GI_SPACING = 5;
/** Margin of open ground kept around the outermost structure (m). */
export const GI_MARGIN = 45;
/** Heights of the probe layers above the ground (m): 0.4, then a (1.5^i - 1) spread. */
export const GI_HEIGHT_SCALE = 3;
export const GI_HEIGHT_GROWTH = 1.5;
export const GI_LAYERS = 7;

export function layerHeight(layer: number): number {
  return GI_HEIGHT_SCALE * (GI_HEIGHT_GROWTH ** layer - 1) + (layer === 0 ? 0.35 : 0);
}

/** Continuous layer coordinate of a height above the ground, clamped to the volume. */
export function heightLayer(height: number): number {
  const t = Math.log(1 + Math.max(0, height) / GI_HEIGHT_SCALE) / Math.log(GI_HEIGHT_GROWTH);
  return Math.min(GI_LAYERS - 1, t);
}

export interface GiGrid {
  minX: number;
  minZ: number;
  nx: number;
  nz: number;
}

/** Numbers stored per probe: three channels of (mean, mean·x, mean·y, mean·z). */
export const GI_COEFFICIENTS = 12;
