import { describe, expect, test } from "bun:test";
import { unpackPixels } from "../src/game/joyride/gpu/readback";
import { filmPlan } from "../src/game/joyride/movie";
import { STEP } from "../src/game/joyride/simulation";

describe("local crash films", () => {
  test("bound the long and short sides, keep portrait framing and produce even rasters", () => {
    for (const [width, height, w, h] of [
      [3840, 2160, 1280, 720],
      [1080, 1920, 720, 1280],
      [960, 960, 720, 720],
      [2560, 1080, 1280, 540],
      [455, 311, 456, 312],
      [1, 1, 2, 2],
    ]) {
      const plan = filmPlan({ width, height }, 2, 0.5);
      expect([plan.width, plan.height]).toEqual([w, h]);
    }
  });

  for (const speed of [1, 0.5, 0.25])
    test("include even a last-tick impact at " + speed + "×, with a matching audio clock", () => {
      // A pause can stop the tape on any simulation tick. Check every
      // possible length up to the full lead-in and wreck follow-through.
      for (let ticks = 1; ticks <= 492; ticks++) {
        const duration = ticks * STEP;
        const { frames, time, samples } = filmPlan({ width: 1280, height: 720 }, duration, speed);
        expect(frames).toBe(1 + Math.ceil(ticks / (4 * speed)));
        expect(samples).toBe(frames * 1600);
        expect(time(0)).toBe(0);
        expect(time(frames - 1)).toBeCloseTo(duration, 10);
        expect(time(frames - 2)).toBeLessThan(duration);
        expect(time(frames - 2)).toBeCloseTo(((frames - 2) * speed) / 30, 10);
      }
    });
});

test("photos and clips share a tight raster on blue-first, red-first and odd-sized surfaces", () => {
  for (const width of [63, 64, 65, 1107]) {
    const pitch = Math.ceil(width / 64) * 256;
    const input = new Uint8Array(pitch * 3).fill(211);
    const target = { data: new Uint8ClampedArray(width * 12), width, height: 3 };
    for (let row = 0; row < 3; row++)
      for (let x = 0; x < width; x++) input.set([row, 73, x % 255, 255], row * pitch + x * 4);
    const original = input.slice();
    for (const bgra of [true, false, true]) {
      unpackPixels(input, pitch, bgra, target);
      for (let y = 0; y < 3; y++) {
        for (const x of [0, width - 1]) {
          const offset = (y * width + x) * 4;
          expect([...target.data.subarray(offset, offset + 4)]).toEqual(
            bgra ? [x % 255, 73, y, 255] : [y, 73, x % 255, 255],
          );
        }
      }
      expect(input).toEqual(original);
    }
  }
});
