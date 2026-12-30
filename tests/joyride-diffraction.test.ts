import { describe, expect, test } from "bun:test";
import { Quaternion, Vector3 } from "three";
import { STOCK } from "../src/game/joyride/garage";
import { newRun } from "../src/game/joyride/simulation";
import { Acoustics, Motion, Ray, SOUND_SPEED } from "../src/game/joyride/sound/acoustics";
import { EdgePath } from "../src/game/joyride/sound/diffraction";
import { airIndex } from "../src/game/joyride/sound/air";
import { launch } from "../src/game/joyride/wreck";

const obstacle = () => ({
  p: new Vector3(0, 1, 0),
  inverse: new Quaternion(),
  half: new Vector3(1, 1, 2),
  axis: new Vector3(0, 1, 0),
  velocity: new Vector3(),
  rate: 0,
});

describe("binaural diffraction around vehicles and containers", () => {
  test("a diagonal route unfolds at a single edge and reverses exactly", () => {
    const box = obstacle();
    const path = new EdgePath();
    const l = new Vector3(0, 1.4, 3),
      s = new Vector3(2, 0.6, 1);
    // In plan the two legs to the corner (1, 2) have equal length.
    expect(path.find(box, l, s, 0)).toBe(true);
    expect(path.a.distanceTo(new Vector3(1, 1, 2))).toBeLessThan(1e-9);
    expect(path.a.distanceTo(path.b)).toBeLessThan(1e-9);
    const old = path.a.clone();
    expect(path.find(box, s, l, 0)).toBe(true);
    expect(path.a.distanceTo(old)).toBeLessThan(1e-9);
  });

  test("an object resting on the road cannot diffract under the ground", () => {
    const path = new EdgePath(),
      box = obstacle();
    const l = new Vector3(0, 0.3, 6),
      s = new Vector3(0, 0.3, -6);
    expect(path.find(box, l, s, 0)).toBe(true);
    expect(Math.abs(path.a.x)).toBeCloseTo(1);
    expect(path.a.x).toEqual(path.b.x);
    expect(path.a.y).toBeCloseTo(0.3);
    expect(path.a.z).toBeCloseTo(2);
    expect(path.b.z).toBeCloseTo(-2);
    // Lift the wreck and the shortest route now passes underneath it.
    box.p.y = 1.15;
    expect(path.find(box, l, s, 0)).toBe(true);
    expect(path.a.y).toBeCloseTo(0.15);
    expect(path.b.y).toBeCloseTo(0.15);
  });

  test("spinning edges carry their own velocities and longer detours lose more treble", () => {
    const box = obstacle(),
      path = new EdgePath();
    box.velocity.set(5, 1, 0);
    box.rate = Math.PI;
    const turn = new Quaternion().setFromAxisAngle(box.axis, 0.45);
    box.inverse.copy(turn).invert();
    const l = new Vector3(0.8, 1, 6).applyQuaternion(turn);
    const s = new Vector3(0.8, 1, -6).applyQuaternion(turn);
    expect(path.find(box, l, s, 0)).toBe(true);
    expect(path.a.distanceTo(new Vector3(1, 1, 2).applyQuaternion(turn))).toBeLessThan(1e-9);
    for (const [p, v] of [
      [path.a, path.va],
      [path.b, path.vb],
    ]) {
      const expected = box.axis
        .clone()
        .cross(p.clone().sub(box.p))
        .multiplyScalar(box.rate)
        .add(box.velocity);
      expect(v.distanceTo(expected)).toBeLessThan(1e-9);
    }
    let cutoff = Infinity,
      gain = 1;
    for (const length of [0, 0.01, 0.06, 0.25, 0.9, 2]) {
      path.attenuate(length);
      expect(path.gain).toBeLessThan(gain);
      expect(path.cutoff).toBeLessThan(cutoff);
      expect(path.cutoff).toBeGreaterThan(500);
      cutoff = path.cutoff;
      gain = path.gain;
    }
  });

  test("one blocked emitter has a delayed, moving edge direction independent of the direct sound", () => {
    const state = newRun("arcade", false, STOCK);
    for (const p of state.police) p.active = false;
    const spawn = () =>
      launch(state, "sedan", state.car, {
        along: 0,
        across: 0,
        up: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
      }).body;
    const body = spawn();
    body.turn.identity();
    body.p.set(0.6, 1, 0);
    const camera = { position: new Vector3(0, 1, 6), quaternion: new Quaternion() };
    const room = new Acoustics(),
      motion = new Motion(),
      direct = new Ray(),
      edge = new Ray();
    motion.move(new Vector3(0, 1, -6), 0);
    function hear() {
      room.begin(state, camera, 1 / 60, "Chase");
      room.paths(motion, { level: 1, radius: 20 }, direct, new Ray(), new Ray(), edge);
    }
    hear();
    expect(direct.local.x).toBe(0);
    expect(edge.local.x).toBeLessThan(-0.05);
    expect(edge.gain).toBeGreaterThan(0.1);
    expect(edge.gain).toBeLessThan(direct.gain);
    const total = 2 * Math.hypot(6 - body.half.z, 0.3) + 2 * body.half.z;
    expect(edge.delay * SOUND_SPEED).toBeCloseTo(total, 7);
    expect(edge.air).toBeCloseTo(airIndex(total, false), 7);
    expect(edge.distance).toBeLessThan(total / 2);
    expect(edge.delay).toBeGreaterThan(direct.delay);
    camera.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
    hear();
    expect(edge.local.x).toBeGreaterThan(0.05);
    body.p.x += (12 * 6) / SOUND_SPEED;
    body.v.x = 12;
    hear();
    expect(edge.derivative).toBeLessThan(-0.001);
    body.v.x = 0;
    body.p.set(0, 0.72, 0);
    hear();
    expect(edge.local.y).toBeGreaterThan(0.05);
    body.p.x = 4;
    hear();
    expect(edge.gain).toBe(0);
    body.p.x = 0;
    const other = spawn();
    other.p.set(0, 1, 3);
    other.turn.identity();
    hear();
    expect(edge.gain).toBe(0);
  });
});
