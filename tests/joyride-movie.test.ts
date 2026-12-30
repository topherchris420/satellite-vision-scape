import { describe, expect, test } from "bun:test";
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
