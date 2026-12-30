import { describe, expect, test } from "bun:test";
import { Object3D, Vector3 } from "three";
import { cockpitEye } from "../src/game/joyride/mounted";
import { newRun } from "../src/game/joyride/simulation";
import { pattern } from "../src/game/joyride/sound/drops";
import { rainOnCar } from "../src/game/joyride/sound/rain";
import type { Soundstage } from "../src/game/joyride/sound/mixer";

describe("rain on the Mustang", () => {
  test("glass and fabric have distinct attacks as the shower fills in", () => {
    const tracks = Array.from({ length: 6 }, (_, i) => pattern(i));
    const busy: number[] = [];
    for (const [i, data] of tracks.entries()) {
      let sum = 0,
        level = 0,
        change = 0,
        active = 0,
        peak = 0;
      let last = data[data.length - 1];
      for (const v of data) {
        sum += v;
        level += v * v;
        change += (v - last) ** 2;
        if (Math.abs(v) > 1e-5) active++;
        peak = Math.max(peak, Math.abs(v));
        last = v;
      }
      expect(peak).toBeLessThan(1);
      expect(Math.abs(sum / data.length)).toBeLessThan(1e-7);
      expect(level / data.length).toBeGreaterThan(0.0001);
      if (i % 3 === 2) expect(change / level).toBeLessThan(0.1);
      else expect(change / level).toBeGreaterThan(0.8);
      busy.push(active / data.length);
    }
    for (let i = 0; i < 3; i++) expect(busy[i + 3]).toBeGreaterThan(busy[i] + 0.25);
    expect(tracks[0].slice(0, 512)).not.toEqual(tracks[1].slice(0, 512));
    expect(tracks[0].slice(0, 512)).toEqual(pattern(0).slice(0, 512));
  });

  test("the windscreen catches more drops at speed and the two halves straddle the driver", () => {
    const car = new Object3D();
    car.position.set(252, 1, -1156);
    car.rotation.y = Math.PI;
    const state = newRun();
    const update = rainOnCar();
    const render = (rain: number, speed: number) => {
      state.car.speed = speed;
      const sources: { name: string; direction: Vector3; flux: number }[] = [];
      const tap = {
        loop(
          name: string,
          p: Vector3,
          _send: unknown,
          _factory: unknown,
          { flux }: { flux: number },
        ) {
          const local = p
            .clone()
            .sub(car.position)
            .applyQuaternion(car.quaternion.clone().invert());
          sources.push({ name, direction: local.sub(cockpitEye), flux });
        },
      };
      update(tap as unknown as Soundstage, state, car, rain, 1);
      return sources;
    };
    expect(render(0, 45)).toEqual([]);
    const idling = render(0.8, 0);
    const moving = render(0.8, 53);
    expect(moving.map((p) => p.name)).toEqual(["rainLeft", "rainRight", "rainTop"]);
    expect(moving[0].direction.x).toBeGreaterThan(0);
    expect(moving[1].direction.x).toBeLessThan(0);
    expect(moving[2].direction.y).toBeGreaterThan(0);
    for (const i of [0, 1]) expect(moving[i].flux).toBeGreaterThan(2 * idling[i].flux);
    expect(moving[2].flux).toBeCloseTo(idling[2].flux, 6);
    car.rotation.x = Math.PI;
    expect(render(1, 0)[2].flux).toBe(0);
  });
});
