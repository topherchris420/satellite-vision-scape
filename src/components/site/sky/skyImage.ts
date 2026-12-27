import * as THREE from "three";
import { SKY_LUT_HEIGHT as H, SKY_LUT_WIDTH as W } from "./atmosphere";
import type { SkyState } from "./presets";

/**
 * Equirectangular scene-linear HDR radiance. Map the solve's sun-relative
 * azimuth and sqrt(elevation) to world directions once per change of light.
 * The narrow forward-scattering aureole is part of the image. The disc itself
 * stays in the view shader, since the directional light already supplies it.
 * The lower hemisphere carries the red ground bounce.
 */
function panorama(state: SkyState) {
  const width = 512;
  const height = width / 2;
  const data = new Uint16Array(width * height * 4);
  const { sourceDir, solution, radianceScale, groundRadiance, keyColor, keyIntensity } = state;
  const lut = solution.lut;
  const half = THREE.DataUtils.toHalfFloat;
  const one = half(1);
  const azimuth = Math.atan2(sourceDir[2], sourceDir[0]);
  const horizon = Math.hypot(sourceDir[0], sourceDir[2]);
  const glow = state.preset.night ? 0 : keyIntensity * 0.38;
  for (let x = 0; x < width; x++) {
    const longitude = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
    const side = Math.cos(longitude - azimuth);
    const u = THREE.MathUtils.clamp((Math.acos(side) * W) / Math.PI - 0.5, 0, W - 1);
    const left = Math.min(Math.floor(u), W - 2);
    const a = u - left;
    for (let y = 0; y < height / 2; y++) {
      const floor = (y * width + x) * 4;
      const sky = floor + ((width * height) / 2) * 4;
      const elevation = ((y + 0.5) / height) * Math.PI;
      const v = Math.max(0, Math.sqrt((2 * elevation) / Math.PI) * H - 0.5);
      const bottom = Math.min(Math.floor(v), H - 2);
      const b = Math.min(1, v - bottom);
      const i = (bottom * W + left) * 4;
      const j = i + W * 4;
      const mu = side * horizon * Math.cos(elevation) + sourceDir[1] * Math.sin(elevation);
      const aureole = glow * Math.exp((mu - 1) / 0.0015);
      for (let c = 0; c < 3; c++) {
        const lower = (1 - a) * lut[i + c] + a * lut[i + 4 + c];
        const upper = (1 - a) * lut[j + c] + a * lut[j + 4 + c];
        data[sky + c] = half(((1 - b) * lower + b * upper) * radianceScale + aureole * keyColor[c]);
        data[floor + c] = half(groundRadiance[c]);
      }
      data[sky + 3] = data[floor + 3] = one;
    }
  }
  return new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
}

/** Both the visible dome and the roughness-prefiltered reflections read this image. */
export function createSkyImage(state: SkyState, hdri: boolean) {
  const image = hdri
    ? panorama(state)
    : new THREE.DataTexture(
        Uint16Array.from(state.solution.lut, THREE.DataUtils.toHalfFloat),
        W,
        H,
        THREE.RGBAFormat,
        THREE.HalfFloatType,
      );
  if (hdri) {
    image.mapping = THREE.EquirectangularReflectionMapping;
    image.colorSpace = THREE.LinearSRGBColorSpace;
    image.wrapS = THREE.RepeatWrapping;
  }
  image.magFilter = image.minFilter = THREE.LinearFilter;
  image.needsUpdate = true;
  return image;
}
