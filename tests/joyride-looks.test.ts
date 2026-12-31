import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as T from "three";
import { plumes } from "../src/game/joyride/plumes";
import { bodykit, bonnet } from "../src/game/joyride/bodykit";
import { entry, newLook, SHOP, type Look } from "../src/game/joyride/catalog";
import { fleetArt, fleetMaterial, FIRST_CRUSH } from "../src/game/joyride/fleetArt";
import { FLEET } from "../src/game/joyride/fleetShapes";
import { createFlares } from "../src/game/joyride/flares";
import { MOST, STOCK } from "../src/game/joyride/garage";
import { groundLight } from "../src/game/joyride/light";
import { flipped, paintwork } from "../src/game/joyride/paint";
import { newRun, step } from "../src/game/joyride/simulation";
import { SIZE } from "../src/game/joyride/traffic";
import { RaceArt } from "../src/game/joyride/vehicleLights";
import { wheel } from "../src/game/joyride/wheels";
import { CARS, launch } from "../src/game/joyride/wreck";
import { wreckArt } from "../src/game/joyride/wreckArt";
import { buildMustangGeometry, finish } from "../src/game/vehicles/mustang/geometry";
import { finishesFor, paintMaterial } from "../src/game/vehicles/mustang/materials";
import { readModel } from "../src/game/vehicles/mustang/model";
import { MUSTANGS } from "../src/game/vehicles/mustang/spec";
import { BRAWLER, brawler } from "./joyride-helpers";

const materials = [new T.MeshBasicMaterial(), new T.MeshBasicMaterial()];
const file = readFileSync("public/assets/vehicles/mustang-phone.glb");
const model = buildMustangGeometry(
  await readModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)),
);
for (const piece of model.wheels)
  for (const [name, values] of Object.entries(finish(piece, finishesFor(MUSTANGS.white.trim))))
    piece.geometry.setAttribute(name, values);

/** The box round some meshes, having checked that every corner of them is a number. */
function bounds(list: (T.BufferGeometry | T.Mesh)[]) {
  const box = new T.Box3();
  for (const it of list) {
    const g = it instanceof T.Mesh ? it.geometry : it;
    for (const name of ["position", "normal"])
      for (const v of g.getAttribute(name).array) if (!Number.isFinite(v)) throw new Error(name);
    box.union(new T.Box3().setFromBufferAttribute(g.getAttribute("position") as never));
  }
  return box;
}
const dressed = (over: Partial<Look>) => ({ ...newLook(), ...over });

describe("what bolts on", () => {
  test("a car as built has nothing bolted to it", () => {
    expect(bodykit(newLook(), STOCK).finish(materials)).toHaveLength(0);
  });

  for (const kind of ["lip", "skirt", "arch", "hood", "spoiler", "exhaust"] as const)
    test(`every ${kind} is on the car, not through it or the road`, () => {
      for (const { id } of SHOP[kind]) {
        if (id === "stock" || id === "none") continue;
        const made = bodykit(dressed({ [kind]: id }), STOCK).finish(materials);
        const { min, max } = bounds(made);
        expect(min.x).toBeCloseTo(-max.x, 2);
        expect(max.x).toBeLessThan(1.13);
        // Set on the floor, it still clears it.
        expect(min.y).toBeGreaterThan(0.12);
        expect(max.y).toBeLessThan(2);
        expect(min.z).toBeGreaterThan(-2.75);
        expect(max.z).toBeLessThan(2.65);
        for (const { geometry } of made)
          for (const name of ["rest", "shade", "wear", "rub", "color", "surface"])
            expect(geometry.getAttribute(name).count).toBe(geometry.getAttribute("position").count);
      }
    });

  test("each level of ram bar adds steel in front of the car", () => {
    let last = 0;
    for (let ram = 1; ram <= MOST; ram++) {
      const made = bodykit(newLook(), { ...STOCK, ram }).finish(materials);
      const corners = made.reduce((n, m) => n + m.geometry.getAttribute("position").count, 0);
      expect(corners).toBeGreaterThan(last);
      expect(bounds(made).max.z).toBeGreaterThan(2.4);
      last = corners;
    }
  });

  test("the bonnet falls away towards the nose", () => {
    for (let z = 1.1; z < 2.2; z += 0.1) expect(bonnet(z + 0.1)).toBeLessThanOrEqual(bonnet(z));
  });
});

describe("wheels", () => {
  const shared = model.wheels[0].geometry;
  const before = shared.getAttribute("position").array.slice();
  for (const { id } of SHOP.wheel)
    test(`${id} fits its tyre at every size`, () => {
      for (const size of [0, 4]) {
        const look = dressed({ wheel: id, stance: { drop: 0, camber: 0, poke: 10, size } });
        const [left, right] = [true, false].map((l) =>
          wheel(look, model.wheels[l ? 0 : 1], l, materials, true),
        );
        for (const g of [left, right]) {
          const { min, max } = bounds([g]);
          // The tyre is as tall as ever: the rim has taken the room from its side wall.
          expect(max.y).toBeCloseTo(0.327, 2);
          expect(min.y).toBeCloseTo(-0.327, 2);
          expect(max.x - min.x).toBeLessThan(0.27);
        }
      }
      // Every Mustang shares the wheel this was made from.
      expect(shared.getAttribute("position").array).toEqual(before);
    });
});

describe("paint", () => {
  test("the shader hooks are there, and a look reaches the uniforms", () => {
    const paint = paintMaterial(MUSTANGS.white.trim, true);
    const plain = paint.customProgramCacheKey();
    const coat = paintwork(paint, false);
    expect(paint.customProgramCacheKey()).not.toBe(plain);
    const shader = {
      uniforms: {} as Record<string, T.IUniform>,
      vertexShader: T.ShaderLib.physical.vertexShader,
      fragmentShader: T.ShaderLib.physical.fragmentShader,
    };
    paint.onBeforeCompile(shader as never, null as never);
    for (const hook of ["vec2 jlDraw(", "jlFlipTo,jlCoat.z", "metalnessFactor=max(", "jlCoat.w*"])
      expect(shader.fragmentShader).toContain(hook);
    coat.dress(dressed({ livery: "flames", finish: "flip", paint: "teal", accent: "yellow" }));
    expect(shader.uniforms.jlLivery.value).toBe(7);
    expect(shader.uniforms.jlCoat.value.z).toBe(1);
    expect(paint.color.b).toBeCloseTo(entry("paint", "teal").rgb[2], 5);
  });

  test("a flip paint turns to a colour of its own, whatever it starts from", () => {
    const hsl = { h: 0, s: 0, l: 0 };
    for (const { rgb } of SHOP.paint) {
      flipped(rgb).getHSL(hsl);
      expect(hsl.s).toBeGreaterThan(0.7);
    }
  });
});

describe("traffic and wreckage", () => {
  test("a folded panel follows the chassis on seek, and a reused instance is straight", () => {
    const art = new RaceArt();
    const fleet = fleetArt(
      art,
      art.keep(fleetMaterial(false)),
      FLEET.van(true),
      art.keep(createFlares(40)),
      false,
    );
    const r = newRun("arcade", false, STOCK);
    const turn = { along: 0, across: 0, up: 0, roll: 0, pitch: 0, yaw: 0 };
    const w = launch(r, "cruiser", r.car, turn);
    w.dents.push({ x: 0.9, y: 0.32, z: -1.9, force: 0.85 });
    w.burning = true;
    r.elapsed = 2;
    fleet.update(r, 0);
    const mesh = fleet.root.getObjectByName("cruiser") as T.InstancedMesh;
    // A surface dent alone cannot make a wheel disappear.
    expect(mesh.geometry.getAttribute("iFate").getY(0)).toBe(0);
    expect(mesh.geometry.getAttribute("supports").count).toBe(
      mesh.geometry.getAttribute("position").count,
    );
    expect(mesh.geometry.getAttribute("iFate").getY(0)).toBe(fleet.looks.get(w.id)!.lost);
    const dent = mesh.geometry.getAttribute("iDentA");
    expect(dent.getX(0)).toBeCloseTo(0.9);
    expect(dent.getY(0)).toBeCloseTo(CARS.cruiser.lift + 0.32);
    expect(dent.getZ(0)).toBeCloseTo(-1.9);
    expect(dent.getW(0)).toBeCloseTo(0.85);
    expect(mesh.geometry.getAttribute("iDentB").getW(0)).toBe(0);
    expect(fleet.looks.get(w.id)!.burn).toBeCloseTo(0.26);
    const shadow = { vertexShader: T.ShaderLib.depth.vertexShader };
    mesh.customDepthMaterial!.onBeforeCompile(shadow as never, null as never);
    expect(shadow.vertexShader).toContain("pressPanel(p,iDentA)");
    r.elapsed = 0.45;
    w.body.turn.setFromAxisAngle(new T.Vector3(1, 0, 0), 2.3);
    fleet.update(r, 0);
    expect(fleet.looks.get(w.id)!.burn).toBeCloseTo(0.45 * 0.13);
    expect(dent.getW(0)).toBeCloseTo(0.85);
    r.takedown!.wrecks.length = 0;
    launch(r, "cruiser", r.car, turn);
    fleet.update(r, 0);
    expect(dent.getW(0)).toBe(0);
    art.dispose();
  });

  test("the rival's mirrors and wing sit just outside its collision hull", () => {
    for (const lite of [false, true]) {
      const g = FLEET.coupe(lite);
      const { min, max } = bounds([g]);
      const { half, lift } = CARS.coupe;
      expect(min.y).toBeCloseTo(0, 2);
      expect(max.y).toBeLessThan(lift + half.y + 0.1);
      expect(Math.abs(max.z - half.z)).toBeLessThan(0.06);
      expect(Math.abs(min.z + half.z)).toBeLessThan(0.06);
      expect(max.x).toBeGreaterThan(half.x);
      expect(max.x - half.x).toBeLessThan(0.16);
      expect(Array.from(g.getAttribute("normal").array).every(Number.isFinite)).toBe(true);
    }
  });

  test("each kind of car is the size the race takes it for", () => {
    for (const kind of ["sedan", "van", "truck"] as const) {
      const { min, max } = bounds([FLEET[kind](true)]);
      const { long, wide } = SIZE[kind];
      expect(min.y).toBeCloseTo(0, 2);
      expect(Math.abs(max.z - long)).toBeLessThan(0.16);
      expect(Math.abs(max.x - wide)).toBeLessThan(0.22);
    }
  });

  for (const lite of [false, true])
    test(`a whole fight is drawn without a piece out of place${lite ? ", light" : ""}`, () => {
      const art = new RaceArt();
      const flares = art.keep(createFlares(40));
      const cruiser = FLEET.van(true);
      const fleet = fleetArt(art, art.keep(fleetMaterial(lite)), cruiser, flares, lite);
      const smoke = plumes(200, new T.Texture(), new T.Vector3(0, 1, 0));
      const damage = wreckArt(art, fleet, smoke, groundLight(), () => new T.Color(1, 0, 0), lite);
      const r = newRun("arcade", false, { ...STOCK });
      const drive = brawler(BRAWLER);
      const pieces = () =>
        damage.solid.children.filter((o): o is T.InstancedMesh => o instanceof T.InstancedMesh);
      let most = 0;
      for (let i = 0; r.status === "running" && i < 120 * 30; i++) {
        step(r, drive(r));
        if (i % 4) continue;
        flares.begin();
        fleet.update(r, 4 / 120);
        flares.end();
        damage.update(r, 4 / 120, false);
        for (const mesh of [...pieces(), ...(fleet.root.children as T.InstancedMesh[])]) {
          expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
          for (let k = 0; k < mesh.count * 16; k += 16)
            expect(Number.isFinite(mesh.instanceMatrix.array[k + 13])).toBe(true);
        }
        most = Math.max(most, pieces()[0].count);
      }
      expect(r.takedown!.log.length).toBeGreaterThan(1);
      expect(most).toBeGreaterThan(0);
      for (const { crush, lost } of fleet.looks.values()) {
        expect(crush).toBeGreaterThanOrEqual(Math.min(...Object.values(FIRST_CRUSH)));
        expect(crush).toBeLessThanOrEqual(1);
        // The long truck has three axles.
        expect(lost).toBeLessThan(64);
      }
      // The next run starts with a clean road.
      damage.update(newRun("arcade", false, { ...STOCK }), 0, false);
      expect(pieces().every((mesh) => mesh.count === 0)).toBe(true);
      smoke.dispose();
      art.dispose();
    });
});
