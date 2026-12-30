import { describe, expect, test } from "bun:test";
import { path, HALF_WIDTH } from "../src/game/joyride/course";
import { beside, bearing, FACILITY, onCourse, openRuns } from "../src/game/joyride/facility";
import { plantings } from "../src/game/joyride/bush";
import { SUN } from "../src/game/joyride/sunset";
import { buildings, dishes, domes } from "../src/lib/site-layout";

const gap = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe("Pine Gap beside the race", () => {
  test("the site keeps its real size and layout", () => {
    expect(FACILITY.domes.length).toBe(domes.length);
    expect(FACILITY.dishes.length).toBe(dishes.length);
    expect(FACILITY.buildings.length).toBe(buildings.length);
    domes.forEach((d, i) => {
      expect(FACILITY.domes[i].radius).toBe(d.radius);
      expect(gap(FACILITY.domes[i].at, FACILITY.domes[0].at)).toBeCloseTo(
        gap(d.pos, domes[0].pos),
        6,
      );
      // Turned, never mirrored: the same way round seen from above.
      const side = (o: readonly number[], a: readonly number[], b: readonly number[]) =>
        (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      expect(side(FACILITY.domes[0].at, FACILITY.domes[6].at, FACILITY.domes[i].at)).toBeCloseTo(
        side(domes[0].pos, domes[6].pos, d.pos),
        4,
      );
    });
  });

  test("a building's corners turn with it", () => {
    const corner = (at: readonly number[], yaw: number, [w, d]: readonly number[]) => [
      at[0] + (w / 2) * Math.cos(yaw) + (d / 2) * Math.sin(yaw),
      at[1] - (w / 2) * Math.sin(yaw) + (d / 2) * Math.cos(yaw),
    ];
    buildings.forEach((b, i) => {
      const there = FACILITY.buildings[i];
      const [x, z] = corner(b.pos, b.rotY ?? 0, b.size);
      expect(gap(corner(there.at, there.yaw, b.size), onCourse([x, z]))).toBeLessThan(1e-6);
    });
  });

  test("nothing stands on the road, the works yard or the run-off", () => {
    for (const d of [...FACILITY.domes, ...FACILITY.dishes, ...FACILITY.tanks])
      expect(beside(d.at).clear - d.radius).toBeGreaterThan(5);
    for (const b of FACILITY.buildings) {
      const c = Math.cos(b.yaw),
        s = Math.sin(b.yaw);
      for (const u of [-0.5, 0, 0.5])
        for (const v of [-0.5, 0, 0.5]) {
          const x = u * b.size[0],
            z = v * b.size[1];
          expect(beside([b.at[0] + x * c + z * s, b.at[1] - x * s + z * c]).clear).toBeGreaterThan(
            5,
          );
        }
    }
    for (const line of [...FACILITY.fences, ...FACILITY.roads])
      for (const run of openRuns(line, 4))
        for (const p of run) expect(beside(p).clear).toBeGreaterThan(4);
  });

  test("the bush is the same every time, and off the road", () => {
    const lite = plantings(true);
    expect(plantings(true)).toEqual(lite);
    const all = Object.values(lite).flat();
    expect(all.length).toBeGreaterThan(1500);
    for (const p of all) expect(beside([p.x, p.z]).clear).toBeGreaterThan(1);
    for (const list of Object.values(lite))
      list.forEach((p, i) => i && expect(p.s).toBeGreaterThanOrEqual(list[i - 1].s));
  });

  test("the sun goes down in the west", () => {
    expect(bearing(SUN.x, SUN.z)).toBeGreaterThan(240);
    expect(bearing(SUN.x, SUN.z)).toBeLessThan(290);
  });

  test("the domes are there to see for a good part of the run", () => {
    let seen = 0,
      all = 0,
      closest = Infinity;
    for (let s = 0; s < 2490; s += 10, all++) {
      const here = path(s),
        ahead = path(s + 1);
      if (
        FACILITY.domes.some(({ at, radius }) => {
          const x = at[0] - here.x,
            z = at[1] - here.z,
            far = Math.hypot(x, z);
          closest = Math.min(closest, far - radius - HALF_WIDTH);
          return far < 700 && (x * (ahead.x - here.x) + z * (ahead.z - here.z)) / far > 0.8;
        })
      )
        seen++;
    }
    expect(seen / all).toBeGreaterThan(0.4);
    expect(closest).toBeLessThan(20);
  });
});
