import { describe, expect, test } from "bun:test";
import { BufferAttribute, Vector3 } from "three";
import {
  bladeCentre,
  bladeParts,
  bow,
  stroke,
  wipePhase,
  wiperRig,
} from "../src/game/joyride/blades";
import { buildMustangGeometry, ownGeometry, SLOT } from "../src/game/vehicles/mustang/geometry";
import { finishesFor } from "../src/game/vehicles/mustang/materials";
import { readModel } from "../src/game/vehicles/mustang/model";
import { MUSTANGS } from "../src/game/vehicles/mustang/spec";

const finishes = finishesFor(MUSTANGS.white.trim);
function clearance(p: Vector3) {
  const v = 0.491068 * (p.y - 0.962) - 0.871121 * (p.z - 0.868);
  return 0.871121 * (p.y - 0.962) + 0.491068 * (p.z - 0.868) - bow(p.x, v);
}

describe("sweeping the windscreen", () => {
  test("the two reversals are continuous and seeking ignores render rate", () => {
    expect(stroke(0)).toBe(0);
    expect(stroke(0.5)).toBe(1);
    expect(stroke(1)).toBe(0);
    expect(wipePhase(0)).toBe(0);
    const forward = [];
    let last = 0;
    for (let i = 0; i <= 120 * 24; i++) {
      const phase = wipePhase(i / 120);
      const frequency = ((phase - last + 1) % 1) * 120;
      if (i) expect(frequency).toBeCloseTo(0.81 - 0.21 * Math.cos(((i - 0.5) * Math.PI) / 1200), 5);
      last = phase;
      forward.push(stroke(phase));
    }
    for (let i = forward.length - 1; i >= 0; i -= 7)
      expect(stroke(wipePhase(i / 120))).toBe(forward[i]);
  });

  for (const light of [true, false]) {
    test(
      "rubber, arms and moving audio stay on the " + (light ? "light" : "full") + " model",
      async () => {
        const file = light ? "mustang-phone.glb" : "mustang.glb";
        const model = await readModel(
          await Bun.file("public/assets/vehicles/" + file).arrayBuffer(),
        );
        const { body } = buildMustangGeometry(model);
        const g = ownGeometry(body, finishes),
          p = g.getAttribute("position") as BufferAttribute;
        const start = p.array.slice(),
          point = new Vector3(),
          contact = new Vector3();
        const cover = g.groups.find((group) => group.materialIndex === SLOT.glass)!;
        const index = g.index!.array;
        const glass = new Set(index.slice(cover.start, cover.start + cover.count));
        let pane = 0;
        for (const i of glass) {
          point.fromBufferAttribute(p, i);
          // The dashboard instruments also have clear covers. Only the
          // curved outer pane receives drops. The design offset is 2 mm.
          if (point.z < 0.16 || point.z > 0.9 || point.y + 0.55 * point.z <= 1.27) continue;
          expect(Math.abs(clearance(point) - 0.002)).toBeLessThan(0.001);
          pane++;
        }
        expect(pane).toBeGreaterThan(40);
        const parts = bladeParts(g);
        const moving = new Set(parts.flatMap(({ arm, rubber }) => [...arm, ...rubber]));
        let torn = 0;
        for (let i = 0; i < index.length; i += 3) {
          const n =
            Number(moving.has(index[i])) +
            Number(moving.has(index[i + 1])) +
            Number(moving.has(index[i + 2]));
          if (n !== 0 && n !== 3) torn++;
        }
        expect(torn).toBe(0);
        expect(moving.size).toBe(light ? 214 : 314);
        const pose = wiperRig(g);
        for (let frame = 1; frame <= 50; frame++) {
          const amount = stroke(frame / 50);
          pose(amount);
          expect(p.updateRanges.reduce((sum, r) => sum + r.count, 0)).toBe(moving.size * 3);
          for (const { arm, rubber, blade } of parts) {
            bladeCentre(contact, blade, amount);
            let gap = Infinity,
              near = Infinity,
              far = 0,
              pin = Infinity;
            for (const i of rubber) {
              point.fromBufferAttribute(p, i);
              gap = Math.min(gap, clearance(point));
              near = Math.min(near, point.distanceTo(contact));
              far = Math.max(far, point.distanceTo(contact));
            }
            for (const i of arm)
              pin = Math.min(pin, point.fromBufferAttribute(p, i).distanceTo(blade.spindle));
            expect(pin).toBeLessThan(0.009);
            expect(gap).toBeGreaterThan(0.001);
            expect(gap).toBeLessThan(0.004);
            expect(near).toBeLessThan(0.077);
            expect(far).toBeGreaterThan(0.24);
            expect(far).toBeLessThan(0.28);
          }
        }
        expect(p.array).toEqual(start);
        // A bodywork repair or dent elsewhere needs a full upload.
        p.setY(0, p.getY(0) - 0.3);
        p.needsUpdate = true;
        const y = p.getY(0);
        pose(0.5);
        expect(p.updateRanges).toEqual([]);
        expect(p.getY(0)).toBe(y);
        g.dispose();
      },
    );
  }
});
