import { describe, expect, test } from "bun:test";
import * as T from "three";
import { airArt, glare } from "../src/game/joyride/airArt";
import { createFlares } from "../src/game/joyride/flares";
import { fleetArt, fleetMaterial } from "../src/game/joyride/fleetArt";
import { FLEET } from "../src/game/joyride/fleetShapes";
import { groundLight } from "../src/game/joyride/light";
import { newDuel, newRun } from "../src/game/joyride/simulation";
import { lightBar, RaceArt } from "../src/game/joyride/vehicleLights";
import { launch } from "../src/game/joyride/wreck";

describe("Joyride lights and warnings", () => {
  for (const lite of [false, true]) {
    test(`the patrol signals with solid lamps even with flashing off (lite: ${lite})`, () => {
      const art = new RaceArt();
      const car = new T.Group();
      const bar = lightBar(art, car, lite);
      const road = new T.Color();
      const lenses = car.children.filter(
        (o): o is T.Mesh<T.BoxGeometry, T.MeshBasicMaterial> =>
          o instanceof T.Mesh && o.position.x !== 0,
      );
      const halos = () =>
        car.children.filter((o): o is T.Sprite => o instanceof T.Sprite && o.visible);
      const read = (time: number, tell: number) => {
        bar(time, true, road, tell);
        return {
          lenses: lenses.map((o) => o.material.color.getHex()),
          height: lenses[0].scale.y,
          halos: halos().map((o) => [o.scale.x, o.scale.y, o.material.opacity]),
          road: road.getHex(),
        };
      };
      const patrol = read(0, 0);
      expect(patrol.lenses[0]).not.toBe(patrol.lenses[1]);
      expect(read(0.2, 0)).toEqual(patrol);
      const warning = read(0, 0.2);
      const commit = read(0, 1);
      expect(commit.lenses).toEqual([0xffa51f, 0xffa51f]);
      expect(commit.height).toBeGreaterThan(warning.height);
      expect(warning.height).toBeGreaterThan(patrol.height);
      expect(commit.halos).toHaveLength(2);
      expect(read(0.2, 1)).toEqual(commit);
      for (const [width, height, opacity] of commit.halos) {
        expect(width).toBeLessThanOrEqual(3.5);
        expect(height).toBeLessThanOrEqual(2.5);
        expect(opacity).toBeWithin(0.35, 0.7);
      }
      // The dim phase must still signal, with a separate red light for a brake check.
      bar(0.2, false, road, 1, true);
      expect(halos()).toHaveLength(3);
      expect(halos().every((o) => o.material.opacity >= 0.3)).toBe(true);
      expect(read(0, 0)).toEqual(patrol);
      art.dispose();
    });
  }

  test("the rival's brake signal stands out and wreck lights stay steady with flashing off", () => {
    const art = new RaceArt();
    const flares = art.keep(createFlares(8));
    const fleet = fleetArt(art, art.keep(fleetMaterial(true)), FLEET.van(true), flares, true);
    const run = newDuel();
    run.takedown!.civilians.length = 0;
    launch(run, "sedan", run.car, { along: 0, across: 0, up: 0, roll: 0, pitch: 0, yaw: 0 });
    const wreck = fleet.root.getObjectByName("sedan") as T.InstancedMesh;
    const lamps = (time: number, tell: number) => {
      run.elapsed = time;
      run.police[0].tell = tell;
      flares.begin();
      fleet.update(run, 0, false);
      flares.end();
      const g = flares.mesh.geometry;
      expect(g.instanceCount).toBe(4);
      const power = g.getAttribute("aTint");
      expect(power.getW(0)).toBeWithin(0.25, 0.65);
      return { tail: power.getW(1), wreck: wreck.geometry.getAttribute("iState").getZ(0) };
    };
    const cruising = lamps(0, 0);
    const warning = lamps(0.11, 1);
    expect(warning.tail).toBeGreaterThan(1.5 * cruising.tail);
    expect(warning.tail).toBeLessThan(0.8);
    expect([cruising.wreck, warning.wreck, lamps(1.5, 0).wreck]).toEqual([0, 0, -1]);
    art.dispose();
  });

  test("the missile ring and curtain keep the countdown and lock without additive wash", () => {
    const art = new RaceArt();
    const ground = {
      tile: art.keep(new T.Texture()),
      light: groundLight(),
      haze: new T.Color(),
      storm: new T.Vector3(),
    };
    const air = airArt(art, ground, true);
    const run = newRun();
    run.missiles.push({
      id: 1,
      born: 0,
      p: { x: 0, y: 4, z: -20 },
      v: { x: 0, y: 0, z: 1 },
      axis: { x: 0, y: 0, z: 1 },
      aim: { s: 16, x: 0 },
      ttg: 1.5,
      committed: false,
    });
    const marks = () => {
      air.update(run, 0, { reducedMotion: true, flashing: false });
      const visible: number[][] = [];
      art.root.traverseVisible((o) => {
        if (!(o instanceof T.Mesh) || !(o.material instanceof T.ShaderMaterial)) return;
        const { held, close, time } = o.material.uniforms;
        if (!held) return;
        expect(o.material.blending).toBe(T.NormalBlending);
        visible.push([held.value, close.value, time.value]);
      });
      return visible;
    };
    run.elapsed = 0.1;
    expect(marks()).toEqual([[0, 1, 0], [0, 1, 0]]);
    Object.assign(run.missiles[0], { ttg: 0.375, committed: true });
    expect(marks()).toEqual([[1, 0.25, 0], [1, 0.25, 0]]);
    run.missiles.length = 0;
    expect(marks()).toEqual([]);
    art.dispose();
  });

  test("blast illumination is bounded and the no-flash setting has no initial spike", () => {
    expect(glare(0, true)).toBeWithin(1, 3);
    expect(glare(0, false)).toBe(0);
    expect(glare(0.35, false)).toBeGreaterThan(0);
    for (const flashing of [false, true]) expect(glare(1.6, flashing)).toBe(0);
  });
});
