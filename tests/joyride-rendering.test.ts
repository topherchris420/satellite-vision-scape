import { describe, expect, test } from "bun:test";
import * as T from "three";
import { frameReport } from "../src/game/joyride/presentation";
import { bonnetEye, cockpitEye, mountedGeometry } from "../src/game/joyride/mounted";
import { batchPatrol, patrolInstances } from "../src/game/joyride/compactRig";
import { plantBand, plantView, trackVisibility } from "../src/game/joyride/visibility";
import { RaceArt } from "../src/game/joyride/vehicleLights";
import { glassMaterial, paintMaterial } from "../src/game/vehicles/mustang/materials";
import { MUSTANGS } from "../src/game/vehicles/mustang/spec";
import { buildMustangGeometry, toBody } from "../src/game/vehicles/mustang/geometry";
import { readModel } from "../src/game/vehicles/mustang/model";

const frustumAt = (x: number, y = 0) => {
  const camera = new T.PerspectiveCamera(60, 1, 0.08, 300);
  camera.position.set(x, y, 0);
  camera.updateMatrixWorld();
  return new T.Frustum().setFromProjectionMatrix(
    new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
};

describe("Joyride rendering", () => {
  test("a stationary camera can look back across the scrub without losing or doubling a distance band", () => {
    const plants = [-161, -133, -50, -27, 27, 50, 133, 161].map((z) => ({ x: 0, z }));
    const near = plantBand(plants, 0, 50, 2);
    const far = plantBand(plants, 50, 160, 2);
    const eye = new T.Vector3(0, 2, 0);
    const changed = plantView();
    const camera = new T.PerspectiveCamera(60, 1, 0.08, 300);
    camera.position.copy(eye);
    for (const direction of [-1, 1, -1]) {
      camera.lookAt(0, 2, direction);
      camera.updateMatrixWorld();
      const view = new T.Frustum().setFromProjectionMatrix(
        new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      expect(changed(eye, view)).toBe(true);
      expect(changed(eye, view)).toBe(false);
      const seen = [near, far].flatMap((band) => {
        const count = band.select(eye, view);
        return [...band.indices.slice(0, count)].map((i) => plants[i].z * direction);
      });
      expect(seen.sort((a, b) => a - b)).toEqual([27, 50, 133]);
    }
  });

  test("an offscreen tree can still throw its shadow across the drive", () => {
    const trees = [{ x: 55, z: -30 }];
    const sun = new T.Vector3(1, 0.2, 0).normalize();
    const eye = new T.Vector3(0, 2, 0);
    const view = frustumAt(0, 2);
    expect(plantBand(trees, 0, 120, 12).select(eye, view)).toBe(0);
    expect(plantBand(trees, 0, 120, 12, sun).select(eye, view)).toBe(1);
    expect(plantBand(trees, 0, 120, 12, sun.setX(-sun.x)).select(eye, view)).toBe(0);
  });

  test("timing counts actual frame intervals including stalls, without pause gaps or restart carryover", () => {
    const report = frameReport();
    for (const d of [0, -1, Infinity, NaN]) report.record(d);
    expect(report.summary()).toBeNull();
    for (let i = 0; i < 94; i++) report.record(0.02);
    for (let i = 0; i < 5; i++) report.record(0.035);
    report.record(2);
    expect(report.summary()).toMatchObject({ frames: 100, withinBudget: 0.94, p95: 35 });
    expect(report.summary()!.fps).toBeCloseTo(100 / 4.055, 6);
    report.clear();
    expect(report.summary()).toBeNull();
    for (let i = 0; i < 120; i++) report.record(1 / 60);
    expect(report.summary()!.fps).toBeCloseTo(60);
  });

  test("visibility preserves primitive order, reflected geometry and camera reversals", () => {
    for (const indexed of [false, true]) {
      const g = new T.BufferGeometry();
      const vertices = [];
      // A block visible only across y=0 and a separate one outside the view.
      for (const x of [0, 50]) {
        for (let i = 0; i < 96; i++) vertices.push(x, 14, -5, x + 1, 14, -5, x, 15, -5);
      }
      g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
      if (indexed) g.setIndex(Array.from({ length: 576 }, (_, i) => 575 - i));
      const clip = trackVisibility(g);
      const target = g.index!;
      function verify(x: number) {
        clip(frustumAt(x, -14));
        expect(g.drawRange.count).toBe(288);
        const first = x === 0 ? 0 : 288;
        expect([...target.array.slice(0, 288)]).toEqual(
          Array.from({ length: 288 }, (_, i) => first + (indexed ? 287 - i : i)),
        );
      }
      verify(0);
      const version = target.version;
      verify(0);
      expect(target.version).toBe(version);
      verify(50);
      clip(frustumAt(-50));
      expect(g.drawRange.count).toBe(0);
      verify(0);
      g.dispose();
    }
  });

  test("mounted views retain every triangle reaching the near plane across the full range of camera shake", async () => {
    for (const file of ["mustang", "mustang-phone"]) {
      const car = buildMustangGeometry(
        await readModel(await Bun.file("public/assets/vehicles/" + file + ".glb").arrayBuffer()),
      );
      for (const piece of [car.body, ...car.doors]) {
        const g = piece.geometry,
          p = g.getAttribute("position"),
          pivot = new T.Vector3(...toBody(piece.pivot));
        for (const [eye, angle] of [
          [cockpitEye, 0.131],
          [bonnetEye, 0.105],
        ] as const) {
          const cut = mountedGeometry(g, pivot, eye);
          expect(cut.getAttribute("position")).toBe(p);
          expect(cut.index!.count).toBeLessThan(g.index!.count);
          for (const f of g.groups) {
            const out = cut.groups.find((group) => group.materialIndex === f.materialIndex);
            const keep = new Set<string>();
            if (out)
              for (let i = out.start; i < out.start + out.count; i += 3)
                keep.add(cut.index!.array.subarray(i, i + 3).join());
            let lost = 0;
            for (let i = f.start; i < f.start + f.count; i += 3) {
              const tri = g.index!.array.subarray(i, i + 3);
              if (keep.has(tri.join())) continue;
              for (const k of tri) {
                const dy = p.getY(k) + pivot.y - eye.y,
                  dz = p.getZ(k) + pivot.z - eye.z;
                for (const pitch of [angle - 0.02, angle, angle + 0.02]) {
                  if (dz * Math.cos(pitch) - dy * Math.sin(pitch) >= 0.08) lost++;
                }
              }
            }
            expect(lost).toBe(0);
          }
          cut.dispose();
        }
      }
    }
  });

  test("only rigid cars specialize out damage effects", () => {
    for (const rigid of [false, true]) {
      for (const m of [paintMaterial(MUSTANGS.white.trim, rigid), glassMaterial(rigid)]) {
        expect(m.defines?.RIGID_FINISH).toBe(rigid ? 1 : undefined);
        expect(m.defines?.PHYSICAL).toBeDefined();
        m.dispose();
      }
    }
  });

  test("police batches retain local materials, visible car transforms and independent lights", () => {
    const art = new RaceArt();
    const opaque = art.keep(new T.MeshStandardMaterial());
    const glass = art.keep(new T.MeshStandardMaterial({ transparent: true }));
    const g = art.keep(new T.BoxGeometry());
    const body = new T.Group();
    body.add(new T.Mesh(g, opaque), new T.Mesh(g, opaque), new T.Mesh(g, glass));
    batchPatrol(art, body);
    expect(body.children).toHaveLength(2);
    const cars = [body, body.clone(), body.clone()];
    const submit = patrolInstances(art, cars);
    const origin = new T.Vector3(1000, 0, 0);
    const mesh = art.root.children.find((o) => o instanceof T.InstancedMesh) as T.InstancedMesh;
    const matrix = new T.Matrix4();
    for (let i = 0; i < cars.length; i++) {
      cars[i].position.set(1000 + i, 0, -10);
      cars[i].rotation.y = i * 0.1;
      cars[i].updateMatrixWorld(true);
      expect(
        cars[i].children.find((o) => o instanceof T.Mesh && o.material === glass)?.visible,
      ).toBe(true);
    }
    cars[0].visible = false;
    submit(frustumAt(origin.x), origin);
    expect(mesh.count).toBe(2);
    expect(mesh.material).toBe(opaque);
    for (let i = 0; i < 2; i++) {
      mesh.getMatrixAt(i, matrix);
      matrix.premultiply(mesh.matrixWorld);
      for (let j = 0; j < 16; j++)
        expect(matrix.elements[j]).toBeCloseTo(cars[i + 1].matrixWorld.elements[j], 5);
    }
    submit(frustumAt(0), origin);
    expect(mesh.visible).toBe(false);
    cars[0].visible = true;
    submit(frustumAt(origin.x), origin);
    expect(mesh.count).toBe(3);
    art.dispose();
  });
});
