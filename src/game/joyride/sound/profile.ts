import { BANK_BYTES, DIRECTIONS } from "./hrtf";

/** Optional personal measurements stay in this tab. No filenames, network
 * requests, storage entries, or changes to the default measurement bank. */
export type EarProfile = { data: ArrayBuffer; distance: number; ear: number };
export const PROFILE_BYTES = BANK_BYTES + 8;
let current: EarProfile | undefined;
export const earProfile = () => current;
export function selectEarProfile(value?: EarProfile) {
  current = value;
}

/** JHR2 stores the measurement radius and half receiver spacing in metres
 * before the packed impulse responses. Validate before creating any audio. */
export function readEarProfile(raw: ArrayBuffer): EarProfile {
  const header = new DataView(raw);
  if (raw.byteLength !== PROFILE_BYTES || header.getUint32(0) !== 0x4a485232)
    throw new Error("Choose a .jhr file made with the Joyride converter.");
  const distance = header.getFloat32(4, true);
  const ear = header.getFloat32(8, true);
  if (!(distance >= 0.3 && distance <= 10 && ear >= 0.05 && ear <= 0.12))
    throw new Error("Invalid measurement distance or ear spacing.");
  const coefficients = new Int16Array(raw, 12);
  let index = 0;
  for (let i = 0; i < DIRECTIONS; i++) {
    const delay = coefficients[index++] / 512;
    if (Math.abs(delay) > 46) throw new Error("Invalid ear delay.");
    for (let side = 0; side < 2; side++) {
      let energy = 0,
        sum = 0;
      for (let k = 0; k < 128; k++) {
        const value = coefficients[index++] / 8192;
        energy += value * value;
        sum += Math.abs(value);
      }
      if (energy < 1e-5 || energy > 10 || sum > 16)
        throw new Error("Ear filters are silent or too loud.");
    }
  }
  // Convert the header to the common bank layout without changing the file.
  const data = raw.slice(8);
  new DataView(data).setUint32(0, 0x4a485231);
  return { distance, ear, data };
}
