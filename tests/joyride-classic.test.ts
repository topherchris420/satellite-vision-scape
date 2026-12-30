import { expect, test } from "bun:test";
import type { Mode } from "../src/game/joyride/rules";
import { newRun, step } from "../src/game/joyride/simulation";
import { driver, PASSIVE, SKILLED, type Skill } from "./joyride-helpers";

/**
 * Taken from the chase as it stood before Takedown was added beside it. The
 * recorded outcomes protect the existing records, medals and ghosts.
 */
type Row = [Mode, boolean, Skill, string, number, number, number, number, number, number, number];
const BEFORE: Row[] = [
  ["arcade", false, SKILLED, "escaped", 56.699999999997424, 13032.93622600173, 0.10499999999999998, 2490, -0.003585203864189526, 0, 7],
  ["arcade", false, PASSIVE, "escaped", 66.50833333333233, 7049, 0.5002, 2490, -0.028000167619157978, 0, 14],
  ["arcade", true, SKILLED, "escaped", 60.349999999997216, 16280.527168126084, 0.9353633702516952, 2490, -0.0005453812509994599, 0, 21],
  ["arcade", true, PASSIVE, "wrecked", 36.949999999998546, 3000, 1, 1132.4627571803012, -0.2695554689522821, 4.41, 9],
  ["expert", false, SKILLED, "escaped", 56.52499999999743, 11858.492484198516, 0.1258, 2490, -0.003224883726647473, 0, 8],
  ["expert", false, PASSIVE, "timeout", 63.99999999999701, 6636.154638339284, 0.6146, 2339.9740314570163, 0.2493032102693487, 5.95, 14],
  ["expert", true, SKILLED, "escaped", 60.141666666663895, 13945.961695314152, 0.9412028231772448, 2490, -0.0029496327135244385, 0, 16],
  ["expert", true, PASSIVE, "wrecked", 24.191666666665935, 3000, 1, 802.8590083314936, -0.30541782104867954, 3.16, 5],
]; // prettier-ignore

function chase(mode: Mode, helicopter: boolean, skill: Skill) {
  const run = newRun(mode, helicopter);
  const drive = driver(skill);
  while (run.status === "running") step(run, drive(run));
  const { status, elapsed, score, damage, car, heat, impacts } = run;
  return [status, elapsed, score, damage, car.s, car.x, heat, impacts.length] as const;
}

test("the classic chase preserves pre-Takedown outcomes and repeats exactly", () => {
  for (const [mode, helicopter, skill, ...expected] of BEFORE) {
    const actual = chase(mode, helicopter, skill);
    expect(chase(mode, helicopter, skill)).toEqual(actual);
    expect(actual[0]).toBe(expected[0]);
    expect(actual[1]).toBe(expected[1]);
    expect(actual[7]).toBe(expected[7]);
    // Different CPUs can round intermediate physics calculations differently.
    // Bound the accumulated error to a few bits at the bottom of the mantissa.
    for (const i of [2, 3, 4, 5, 6] as const) {
      const tolerance = 64 * Number.EPSILON * Math.max(1, Math.abs(expected[i]));
      expect(Math.abs(actual[i] - expected[i])).toBeLessThanOrEqual(tolerance);
    }
  }
});
