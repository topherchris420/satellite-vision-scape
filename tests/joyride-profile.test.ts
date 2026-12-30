import { describe, expect, test } from "bun:test";
import { Ray } from "../src/game/joyride/sound/acoustics";
import { decodeFilters, STRIDE } from "../src/game/joyride/sound/hrtf";
import {
  earProfile,
  PROFILE_BYTES,
  readEarProfile,
  selectEarProfile,
} from "../src/game/joyride/sound/profile";

const bytes = new Uint8Array(PROFILE_BYTES);
const metadata = new DataView(bytes.buffer);
metadata.setUint32(0, 0x4a485232);
metadata.setFloat32(4, 0.8, true);
metadata.setFloat32(8, 0.079, true);
bytes.set(new Uint8Array(await Bun.file("public/assets/joyride/kemar.bin").arrayBuffer(), 4), 12);

describe("tab-local headphone measurements", () => {
  test("keeps the profile geometry separate from the common impulse format", () => {
    const profile = readEarProfile(bytes.buffer);
    expect(profile.distance).toBeCloseTo(0.8);
    expect(profile.ear).toBeCloseTo(0.079);
    expect(decodeFilters(profile.data, 48000).filters.length).toBe(710 * 257);
    expect(metadata.getUint32(0)).toBe(0x4a485232);
    expect(earProfile()).toBeUndefined();
    try {
      selectEarProfile(profile);
      expect(earProfile()).toBe(profile);
    } finally {
      selectEarProfile();
    }
    expect(earProfile()).toBeUndefined();
  });

  test("uses the supplied radius for the parallax transition and the supplied spacing for levels", () => {
    const profile = readEarProfile(bytes.buffer);
    const ray = new Ray(),
      values = new Float32Array(STRIDE);
    ray.local.set(1, 0, 0);
    ray.distance = 1;
    ray.gain = 1;
    ray.write(values, 0, 1, 0, 48000, 1);
    expect(values[17]).toBe(1);
    ray.write(values, 0, 1, 0, 48000, 1, profile);
    expect(values[17]).toBe(0);
    expect(values[4]).toBe(values[5]);
    ray.distance = 0.35;
    ray.write(values, 0, 1, 0, 48000, 1, profile);
    expect(values[17]).toBe(1);
    const contrast = values[5] / values[4];
    expect(contrast).toBeGreaterThan(1);
    ray.write(values, 0, 1, 0, 48000, 1, { ...profile, ear: 0.095 });
    expect(values[5] / values[4]).toBeGreaterThan(contrast);
  });

  test("rejects malformed, silent, excessively loud and invalid geometry files before playback", () => {
    expect(() => readEarProfile(bytes.buffer.slice(0, 5))).toThrow();
    for (const change of [
      (v: DataView) => v.setUint32(0, 0),
      (v: DataView) => v.setFloat32(4, NaN, true),
      (v: DataView) => v.setFloat32(8, 0.3, true),
      (v: DataView) => v.setInt16(12, 30000, true),
      (v: DataView) => new Int16Array(v.buffer, 14, 128).fill(0),
      (v: DataView) => new Int16Array(v.buffer, 14, 128).fill(18000),
      (v: DataView) => new Int16Array(v.buffer, 14, 128).fill(1300),
    ]) {
      const copy = bytes.buffer.slice(0);
      change(new DataView(copy));
      expect(() => readEarProfile(copy)).toThrow();
    }
  });
});
