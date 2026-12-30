import { describe, expect, test } from "bun:test";
import { Triangle, Vector3 } from "three";
import { RADOME, RADOME_SHELL_LIFT } from "../src/lib/site-layout";
import { FACILITY, within } from "../src/game/joyride/facility";
import { facility } from "../src/game/joyride/landscape";
import { primitives, sceneryBatch } from "../src/game/joyride/sceneryBatch";

describe("the radomes seen from the road", () => {
  for (const lite of [true, false]) {
    test(`${lite ? "light" : "full"} shells face outwards and end on the mapped plinths`, () => {
      const parts = primitives(lite);
      const kit = sceneryBatch(parts);
      facility(kit, lite);
      const { p, n, extra } = kit.panel;
      parts.dispose();
      expect(p.length % 9).toBe(0);
      expect(n.length).toBe(p.length);
      expect(extra.length).toBe(p.length);
      const shells = FACILITY.domes.map(({ at, radius, roof }) => {
        const building = roof ? FACILITY.buildings.find((b) => within(at, b)) : undefined;
        if (roof) expect(building?.id).toBe("central-hall");
        const base = building ? building.height + 0.4 : RADOME.plinthHeight;
        const centre = new Vector3(at[0], base + radius * RADOME_SHELL_LIFT, at[1]);
        return { centre, base, radius, low: Infinity, high: 0, triangles: 0 };
      });
      const t = new Triangle(),
        out = new Vector3(),
        direction = new Vector3();
      let worstNormal = 1,
        worstEdge = 0,
        smallest = Infinity;
      for (let i = 0; i < p.length; i += 9) {
        t.a.fromArray(p, i);
        t.b.fromArray(p, i + 3);
        t.c.fromArray(p, i + 6);
        const shell = shells.find(({ centre, radius }) =>
          [t.a, t.b, t.c].every((v) => Math.abs(v.distanceTo(centre) - radius) < 1e-5),
        );
        if (!shell) throw new Error("panel off the survey sphere");
        shell.triangles++;
        smallest = Math.min(smallest, t.getArea());
        t.getNormal(out);
        for (const [j, v] of [t.a, t.b, t.c].entries()) {
          shell.low = Math.min(shell.low, v.y);
          shell.high = Math.max(shell.high, v.y);
          const a = i + j * 3;
          direction.subVectors(v, shell.centre).normalize();
          worstNormal = Math.min(
            worstNormal,
            out.dot(direction),
            out.dot(direction.fromArray(n, a)),
          );
          worstEdge = Math.max(worstEdge, Math.abs(extra[a] + extra[a + 1] + extra[a + 2] - 1));
        }
      }
      expect(smallest).toBeGreaterThan(0.0001);
      expect(worstNormal).toBeGreaterThan(0.9);
      expect(worstEdge).toBeLessThan(1e-6);
      for (const b of shells) {
        expect(b.triangles).toBeGreaterThan(200);
        expect(b.low).toBeCloseTo(b.base, 5);
        expect(b.high).toBeCloseTo(b.centre.y + b.radius, 5);
      }
    });
  }
});
