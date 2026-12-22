import type { SkyState } from "@/components/site/sky/presets";
import { SKY_LUT_HEIGHT, SKY_LUT_WIDTH } from "@/components/site/sky/atmosphere";
import type { GiLight } from "./scene";

/**
 * The solved sky and its key light, as the global illumination solver wants
 * them. The sky table is clear sky; the cumulus the dome draws over it are
 * added as the thin even veil they average to.
 */
export function giLight(state: SkyState, plain: [number, number, number]): GiLight {
  const { sourceDir, keyColor, keyIntensity, solution, radianceScale, preset } = state;
  const { coverage, density } = preset.clouds;
  const share = Math.min(0.3, coverage * density * 0.4);
  const sky = Float32Array.from(solution.lut, (v, i) => {
    const c = i % 4;
    if (c === 3 || share === 0) return v;
    // Half in sun, half in shade: a little under half of a white diffuser.
    const cloud = ((keyColor[c] * keyIntensity * 0.45) / Math.PI + (solution.skyIrradiance[c] * radianceScale) / Math.PI) / radianceScale;
    return v * (1 - share) + cloud * share;
  });
  return {
    sun: [...sourceDir],
    sunColor: [keyColor[0] * keyIntensity, keyColor[1] * keyIntensity, keyColor[2] * keyIntensity],
    sky,
    skyWidth: SKY_LUT_WIDTH,
    skyHeight: SKY_LUT_HEIGHT,
    skyScale: radianceScale,
    plain,
    lampLevel: preset.siteLights,
  };
}
