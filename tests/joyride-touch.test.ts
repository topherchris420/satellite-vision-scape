import { describe, expect, test } from "bun:test";
import { defaults, restore } from "../src/game/joyride/settings";
import { slide } from "../src/game/joyride/touch";

describe("sliding a thumb to steer", () => {
  test("a resting thumb goes straight", () => {
    expect(slide(0)).toBe(0);
    expect(slide(0.07)).toBe(0);
    expect(slide(-0.07)).toBe(0);
  });

  test("left and right are the same, and further is always harder", () => {
    let last = 0;
    for (let i = 9; i <= 85; i++) {
      const turn = slide(i / 100);
      expect(turn).toBeGreaterThan(last);
      expect(slide(-i / 100)).toBe(-turn);
      last = turn;
    }
  });

  test("starts gently and reaches full lock before the edge", () => {
    expect(slide(0.09)).toBeLessThan(0.02);
    expect(slide(0.4)).toBeGreaterThan(0.2);
    expect(slide(0.4)).toBeLessThan(0.42);
    expect(slide(0.85)).toBe(1);
    expect(slide(3)).toBe(1);
    expect(slide(-3)).toBe(-1);
  });

  test("nonsense from the browser goes straight", () => {
    expect(slide(NaN)).toBe(0);
    expect(slide(Infinity)).toBe(1);
  });
});

describe("the touch steering setting", () => {
  test("is the slide unless buttons were chosen", () => {
    expect(defaults().touchSteer).toBe("slide");
    expect(restore(JSON.stringify({ event: "rush" }), defaults()).touchSteer).toBe("slide");
    expect(restore('{"touchSteer":"buttons"}', defaults()).touchSteer).toBe("buttons");
    expect(restore('{"touchSteer":"tilt"}', defaults()).touchSteer).toBe("slide");
  });
});
