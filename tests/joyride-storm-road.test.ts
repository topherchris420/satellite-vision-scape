import { expect, test } from "bun:test";
import { Scene, Group } from "three";
import { newRun, step, STEP } from "../src/game/joyride/simulation";
import {
  ROAD_CUE_SECONDS,
  revealScars,
  scarHeight,
  scarSurface,
  STORM_SCARS,
  upcomingScar,
} from "../src/game/joyride/stormRoad";
import { stormArt } from "../src/game/joyride/stormArt";
import { defaults, restore } from "../src/game/joyride/settings";
import { driver, idle, SKILLED } from "./joyride-helpers";

test("classic race stays clear; optional fixed scenic cue activates once and resets", () => {
  const classic = newRun();
  const aerial = newRun("arcade", true);
  const first = STORM_SCARS[0];
  for (const run of [classic, aerial]) {
    run.car.s = first.reveal;
    run.elapsed = 40;
    revealScars(run);
  }
  expect(classic.scars.every((stamp) => stamp < 0)).toBe(true);
  expect(aerial.scars[0]).toBe(40);
  expect(upcomingScar(aerial)).toBe(first);
  expect(scarSurface(aerial, first.s, first.x)).toEqual({ rough: 0, height: 0 });
  aerial.elapsed += ROAD_CUE_SECONDS + STEP;
  revealScars(aerial);
  expect(aerial.scars[0]).toBe(40);
  expect(scarSurface(aerial, first.s, first.x).rough).toBe(1);
  expect(scarSurface(aerial, first.s, first.x + first.width + 0.1)).toEqual({
    rough: 0,
    height: 0,
  });
  expect(scarHeight(0.6)).toBeGreaterThan(scarHeight(0));
  expect(scarHeight(1)).toBe(0);
  expect(newRun("arcade", true).scars.every((stamp) => stamp < 0)).toBe(true);
});

test("scar affects fixed-step ground contact; clear lane and airborne car do not receive the road penalty", () => {
  const scar = STORM_SCARS[0];
  function sample(enabled: boolean, across: number, airborne = false) {
    const run = newRun("arcade", enabled);
    run.elapsed = 40;
    run.scars[0] = 38;
    run.car.s = scar.s;
    run.car.x = across;
    run.car.speed = 20;
    run.police.forEach((p) => (p.active = false));
    if (airborne) {
      run.airtime = STEP;
      run.car.y = 4;
    }
    step(run, { ...idle, throttle: true });
    return run;
  }
  const classic = sample(false, scar.x);
  const damage = sample(true, scar.x);
  expect(damage.grip).toBeLessThan(classic.grip);
  expect(damage.car.y).toBeGreaterThan(0);
  expect(damage.roughRoad).toBeGreaterThan(0.9);
  expect(sample(true, scar.x + 5).roughRoad).toBe(0);
  expect(sample(true, scar.x, true).roughRoad).toBe(0);
});

test("aerial finale is explicitly opt-in; legacy preferences remain classic", () => {
  expect(defaults().aerialFinale).toBe(false);
  expect(restore('{"mode":"expert"}', defaults()).aerialFinale).toBe(false);
  expect(restore('{"aerialFinale":true}', defaults()).aerialFinale).toBe(true);
});

test("scenic art stays hidden in classic and resets without leaking meshes", () => {
  const scene = new Scene();
  const art = stormArt(scene, true);
  const root = scene.getObjectByName("Optional fictional aerial finale")!;
  art.update(newRun(), false, true);
  expect(root.visible).toBe(false);
  const run = newRun("arcade", true);
  run.car.s = STORM_SCARS[0].reveal;
  run.elapsed = 40;
  revealScars(run);
  art.update(run, false, false);
  expect(root.visible).toBe(true);
  expect(root.getObjectByName("Decorative police helicopter")!.visible).toBe(true);
  const patch = root.children[1] as Group;
  expect(patch.visible).toBe(true);
  expect(patch.children[0].visible).toBe(false); // pavement appears after the cue
  run.elapsed += ROAD_CUE_SECONDS + STEP;
  art.update(run, true, false);
  expect(patch.children[0].visible).toBe(true);
  art.update(newRun("arcade", true), true, false);
  expect(root.visible).toBe(false);
  art.dispose();
  expect(scene.children).toHaveLength(0);
});

test("the optional finale remains deterministic and gives the player a way to finish", () => {
  for (const mode of ["arcade", "expert"] as const) {
    const a = newRun(mode, true),
      b = newRun(mode, true);
    const controls = driver(SKILLED);
    while (a.status === "running") {
      const input = controls(a);
      step(a, input);
      step(b, input);
    }
    expect(a).toEqual(b);
    expect(a.status).toBe("escaped");
    expect(a.scars.every((stamp) => stamp >= 0)).toBe(true);
  }
});
