import { GI_COEFFICIENTS as C, GI_LAYERS } from "./grid";
import type { GiScene } from "./scene";
import type { GiVolume } from "./solve";

/**
 * The volume as one 3D texture of half floats: a stack of layers for red, one
 * for green, one for blue (each texel the mean and the three directional
 * terms), and a last slice with the ground height each column stands on. One
 * texture means one sampler, and the ground material has none to spare.
 */
export const GI_SLICES = GI_LAYERS * 3 + 1;

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

/** IEEE half float of a number, rounded to nearest, saturating at the largest half. */
export function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exponent = ((x >>> 23) & 0xff) - 112;
  const mantissa = x & 0x7fffff;
  if (exponent >= 31) return sign | 0x7bff;
  if (exponent <= 0) {
    if (exponent < -10) return sign;
    const m = (mantissa | 0x800000) >>> (14 - exponent);
    return sign | m;
  }
  const half = sign | (exponent << 10) | (mantissa >>> 13);
  return mantissa & 0x1000 && (half & 0x7fff) < 0x7bff ? half + 1 : half;
}

export function packVolume(scene: GiScene, volume: GiVolume): Uint16Array {
  const plane = scene.grid.nx * scene.grid.nz;
  const out = new Uint16Array(plane * GI_SLICES * 4);
  const { coefficients } = volume;
  for (let channel = 0; channel < 3; channel++)
    for (let y = 0; y < GI_LAYERS; y++)
      for (let c = 0; c < plane; c++) {
        const from = (y * plane + c) * C + channel * 4;
        const to = ((channel * GI_LAYERS + y) * plane + c) * 4;
        for (let k = 0; k < 4; k++) out[to + k] = toHalf(coefficients[from + k]);
      }
  const top = GI_LAYERS * 3 * plane * 4;
  for (let c = 0; c < plane; c++) out[top + c * 4] = toHalf(scene.ground[c]);
  return out;
}
