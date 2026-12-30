import { describe, expect, test } from "bun:test";
import { Quaternion, Vector3 } from "three";
import { Acoustics, Motion, Ray, SOUND_SPEED } from "../src/game/joyride/sound/acoustics";

describe("sound from a turning emitter", () => {
  test("a listener hears the source on its old heading after a right-angle turn", () => {
    const car = new Motion();
    const now = new Vector3(1.6, 5, -34.3);
    const forward = new Vector3(1, 0, 0);
    const up = new Vector3(0, 1, 0);
    for (let i = -30; i <= 0; i++) {
      const p =
        i <= -8 ? new Vector3(0.8 * (i + 10), 1, -34.3) : new Vector3(1.6, 5 + i / 2, -34.3);
      car.move(p, 0.01, false, i <= -8 ? forward : up);
    }
    expect(car.position).toEqual(now);
    const eye = new Vector3(0, 1, 0);
    const wave = car.arrival(eye);
    expect(wave.seconds).toBeCloseTo(0.1, 10);
    expect(wave.position.x).toBeCloseTo(0, 10);
    expect(wave.position.y).toBeCloseTo(1, 10);
    expect(wave.velocity.x).toBeGreaterThan(79);
    expect(wave.axis.distanceTo(forward)).toBeLessThan(1e-8);
    const scene = new Acoustics();
    scene.begin(
      { car: { s: 0 }, takedown: null, water: 0 },
      { position: eye, quaternion: new Quaternion() },
      0.01,
      "Chase",
    );
    const direct = new Ray(),
      road = new Ray();
    scene.paths(car, { level: 1, radius: 20, bounce: true, axis: up }, direct, road, new Ray());
    expect(direct.delay).toBeCloseTo(0.1, 9);
    expect(direct.local.z).toBeCloseTo(-1, 9);
    expect(direct.derivative).toBeCloseTo(0, 9);
    expect(road.delay).toBeGreaterThan(direct.delay);
    expect(road.local.x).toBeLessThan(0);
    expect(road.local.y).toBeLessThan(0);
  });

  test("each reflection has its own time of emission across the ring boundary", () => {
    const source = new Motion();
    const at = (t: number) => new Vector3(59 * t - 42, 2, -80);
    for (let i = 0; i <= 540; i++) source.move(at(i / 360), 1 / 360);
    const point = new Vector3(1.5, 0, 0);
    for (const leg of [0, 0.0123, 0.04658, 0.229]) {
      const wave = source.arrival(point, leg);
      expect(wave.seconds).toBeLessThan(0.6);
      expect(wave.position.distanceTo(at(1.5 - wave.seconds))).toBeLessThan(1e-8);
      expect(wave.position.distanceTo(point)).toBeCloseTo((wave.seconds - leg) * SOUND_SPEED, 8);
      expect(wave.velocity.x).toBeCloseTo(59, 6);
    }
  });

  test("curved paths at uneven frame intervals meet the backward sound cone", () => {
    const source = new Motion();
    const path = (t: number) =>
      new Vector3(35 * Math.sin(2 * t), 4 + Math.sin(4 * t), -64 + 35 * Math.cos(2 * t));
    const eye = new Vector3(0.6, 1, 0.9);
    const saved = [{ t: 0, p: path(0) }];
    source.move(path(0), 0);
    let t = 0;
    for (let i = 0; i < 480; i++) {
      const dt = [1 / 60, 1 / 144, 1 / 40, 1 / 90][i % 4];
      t += dt;
      const p = path(t);
      saved.push({ t, p });
      source.move(p, dt);
      if (t < 0.5) continue;
      for (const leg of [0, 0.11]) {
        const wave = source.arrival(eye, leg);
        const time = t - wave.seconds;
        const at = saved.findIndex((item) => item.t >= time);
        const a = saved[at - 1],
          b = saved[at];
        const expected = a.p.clone().lerp(b.p, (time - a.t) / (b.t - a.t));
        expect(wave.position.distanceTo(expected)).toBeLessThan(1e-7);
        expect(expected.distanceTo(eye) / SOUND_SPEED + leg).toBeCloseTo(wave.seconds, 9);
      }
    }
  });

  test("a teleport discards the old curve, coasting carries only the last velocity", () => {
    const source = new Motion();
    const eye = new Vector3();
    for (let i = 0; i < 80; i++) source.move(new Vector3(i, 0, -40), 0.02);
    source.coast(0.02);
    expect(source.position.x).toBeCloseTo(80, 6);
    expect(source.move(new Vector3(-24, 0, 0), 0.01)).toBe(true);
    const wave = source.arrival(eye);
    expect(wave.position.x).toBe(-24);
    expect(wave.velocity.lengthSq()).toBe(0);
    expect(wave.seconds).toBeCloseTo(24 / SOUND_SPEED, 10);
  });
});
