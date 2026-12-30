import { describe, expect, test } from "bun:test";
import { Group, Mesh, PerspectiveCamera, Vector3 } from "three";
import { cockpitEye } from "../src/game/joyride/mounted";
import { lensFrame, lensTriangles, rearMirrors, REAR_SPAN } from "../src/game/joyride/mirrors";
import type { RaceArt } from "../src/game/joyride/vehicleLights";
import { buildMustangGeometry, ownGeometry } from "../src/game/vehicles/mustang/geometry";
import { finishesFor } from "../src/game/vehicles/mustang/materials";
import { readModel } from "../src/game/vehicles/mustang/model";
import { MUSTANGS } from "../src/game/vehicles/mustang/spec";

const finishes = finishesFor(MUSTANGS.white.trim);

async function mustang(phone: boolean) {
  const file = phone ? "mustang-phone.glb" : "mustang.glb";
  const model = await readModel(await Bun.file("public/assets/vehicles/" + file).arrayBuffer());
  const { body, doors } = buildMustangGeometry(model);
  return [
    { name: "body", piece: body, owner: "body", side: 0 },
    { name: "door-left", piece: doors[0], owner: "door_left", side: 1 },
    { name: "door-right", piece: doors[1], owner: "door_right", side: -1 },
  ].map(({ name, piece, owner, side }) => ({
    name,
    side: side as -1 | 0 | 1,
    source: ownGeometry(piece, finishes),
    glass: model.find((p) => p.owner === owner && p.material === "mirror")!,
  }));
}

describe("the three cockpit mirrors", () => {
  for (const phone of [true, false]) {
    test(
      "silver exactly follows the " + (phone ? "light" : "full") + " mesh through a glance",
      async () => {
        for (const { source, glass, side } of await mustang(phone)) {
          const lens = lensTriangles(source);
          expect(lens.index!.count).toBe(glass.index.length);
          expect(lens.getAttribute("position")).toBe(source.getAttribute("position"));
          const { centre, normal, curvature } = lensFrame(side);
          const central = centre.clone().sub(cockpitEye).normalize().reflect(normal);
          expect(central.x / -central.z).toBeCloseTo(side * 0.56, 5);
          const rest = lens.getAttribute("rest");
          const point = new Vector3(),
            n = new Vector3(),
            incident = new Vector3();
          for (const yaw of [-1.27, 0, 1.27]) {
            const eye = cockpitEye
              .clone()
              .add(new Vector3(0.077 * Math.sin(yaw), 0, 0.077 * (Math.cos(yaw) - 1)));
            let low = Infinity,
              high = -Infinity,
              near = -Infinity,
              far = -Infinity;
            for (const i of lens.index!.array) {
              point.fromBufferAttribute(rest, i);
              n.set((point.x - centre.x) * curvature, (point.y - centre.y) * curvature, 0)
                .add(normal)
                .normalize();
              incident.copy(point).sub(eye).normalize().reflect(n);
              // Rays stay within the shared rear target. A car behind on
              // the driver's left must read from the +X side of that target.
              const u = incident.x / -incident.z,
                v = incident.y / -incident.z;
              expect(incident.z).toBeLessThan(0);
              expect(Math.abs(u)).toBeLessThan(REAR_SPAN.x * 0.95);
              expect(Math.abs(v)).toBeLessThan(REAR_SPAN.y * 0.95);
              if (side) expect(u * side).toBeGreaterThan(0);
              if (point.x < low) {
                low = point.x;
                near = u;
              }
              if (point.x > high) {
                high = point.x;
                far = u;
              }
            }
            expect(far).toBeGreaterThan(near + 0.4);
          }
          source.dispose();
          lens.dispose();
        }
      },
    );
  }
  test("one camera follows the boot, obeys its frame budget and switches off outside the cockpit", async () => {
    const car = new Group();
    const owned: { dispose: () => void }[] = [];
    const art = {
      keep<T extends { dispose: () => void }>(t: T) {
        owned.push(t);
        return t;
      },
    } as unknown as RaceArt;
    for (const { source, name } of await mustang(true)) {
      const m = new Mesh(source);
      m.name = name;
      car.add(m);
    }
    const mirrors = rearMirrors(car, art, false);
    const view = new PerspectiveCamera();
    car.position.set(218, 1, -1520);
    car.rotation.set(0.08, 2.3, -0.16);
    view.position.copy(cockpitEye).applyQuaternion(car.quaternion).add(car.position);
    expect(mirrors.draw(view, 1 / 60)).toBeUndefined();
    mirrors.mount(true);
    const first = mirrors.draw(view, 1 / 60)!;
    expect(first.camera.quaternion.equals(car.quaternion)).toBe(true);
    const p = first.camera.position
      .clone()
      .sub(car.position)
      .applyQuaternion(car.quaternion.clone().invert());
    expect(p.distanceTo(new Vector3(0, 1.29, -1.6))).toBeLessThan(1e-7);
    for (const part of car.children) expect(part.children[0].visible).toBe(true);
    let rendered = 1;
    for (let i = 1; i < 120; i++) if (mirrors.draw(view, 1 / 60)) rendered++;
    expect(rendered).toBeGreaterThanOrEqual(59);
    expect(rendered).toBeLessThanOrEqual(61);
    mirrors.mount(false);
    for (const part of car.children) expect(part.children[0].visible).toBe(false);
    expect(mirrors.draw(view, 1)).toBeUndefined();
    mirrors.mount(true);
    expect(mirrors.draw(view, 0)?.target).toBe(first.target);
    for (const item of owned) item.dispose();
    for (const part of car.children) (part as Mesh).geometry.dispose();
  });
});
