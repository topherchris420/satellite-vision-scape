import { expect, test } from "bun:test";
import { Euler, Quaternion, Vector3 } from "three";
import { RAMPS } from "../src/game/joyride/course";
import * as fixed from "../src/game/joyride/deterministic";
import { settleDriver } from "../src/game/joyride/drivenFrame";
import { flight, land } from "../src/game/joyride/flight";
import { measurements } from "../src/game/joyride/inspectMetrics";
import { crashOut } from "../src/game/joyride/pileup";
import { suspend, touchDown } from "../src/game/joyride/ride";
import { ARM, DROOP } from "../src/game/joyride/roadContact";
import { buckle, hubAt, shorten } from "../src/game/joyride/runningGear";
import { newRush, STEP } from "../src/game/joyride/simulation";
import { CARS, hubShift, newFrame } from "../src/game/joyride/structure";
import { rimPulse, wheelBeat } from "../src/game/joyride/wheelBeat";
import { FailureSounds } from "../src/game/joyride/sound/failures";
import type { Soundstage } from "../src/game/joyride/sound/mixer";

test("portable contact maths cover road coordinates, tyre angles and damping", () => {
  let error = 0;
  const compare = (a: number, b: number) => {
    error = Math.max(Math.abs(a - b), error);
  };
  const q = new Quaternion(),
    target = new Quaternion(),
    e = new Euler();
  for (let k = -2048; k <= 2048; k++) {
    const x = k / 2048,
      y = (k % 777) / 777;
    compare(fixed.sin(x * 5000), Math.sin(x * 5000));
    compare(fixed.cos(x * 5000), Math.cos(x * 5000));
    compare(fixed.asin(x), Math.asin(x));
    compare(fixed.atan2(y, -x), Math.atan2(y, -x));
    compare(fixed.exp(-x * x * 100), Math.exp(-x * x * 100));
    fixed.orient(q, x, -x * 3, y);
    target.setFromEuler(e.set(x, -x * 3, y, "YXZ"));
    compare(q.dot(target), 1);
  }
  expect(error).toBeLessThan(2e-14);
});

function launchAt(dt: number, speed: number, offset: number) {
  const r = newRush("arcade", false),
    c = r.car,
    lip = RAMPS[2];
  Object.assign(c, { s: lip.s + offset * speed * dt, speed, x: lip.x });
  r.ramp = 2;
  let impact = 0;
  for (let i = 0; i < 3 / dt && !impact; i++) {
    impact = flight(c, r, c.s - speed * dt, dt, true);
    if (!impact) c.s += speed * dt;
  }
  expect(impact).toBeGreaterThan(0);
  return r;
}

test("tyre contact splits a tick accurately at the lip and again on landing", () => {
  for (const speed of [42, 56, 66]) {
    const first = launchAt(STEP, speed, 0);
    const angle = first.car.pitch;
    expect(angle).toBeLessThan(0);
    for (const h of [1 / 60, 1 / 120, 1 / 240]) {
      for (const fraction of [0.1, 0.5, 0.99]) {
        const r = launchAt(h, speed, fraction);
        expect(r.car.y).toBeCloseTo(DROOP + ARM * Math.abs(angle), 7);
        expect(r.vertical).toBeCloseTo(first.vertical, 7);
        expect(r.airtime).toBeCloseTo(first.airtime, 7);
        expect(r.groundTime!).toBeWithin(0, h);
      }
    }
  }
});

function drop(speed: number) {
  const r = newRush("arcade", false);
  const f = (r.takedown!.rig = newFrame("mustang"));
  Object.assign(r.car, { y: DROOP, s: 540, speed: 30, x: 0 });
  r.vertical = -speed;
  touchDown(r);
  land(r.car, r, speed);
  let lowest = 0,
    highest = 0,
    roll = 0,
    hop = 0;
  for (let i = 0; i < 240; i++) {
    r.elapsed += STEP;
    suspend(r, STEP, () => {});
    settleDriver(r, STEP);
    r.car.s += STEP * r.car.speed;
    lowest = Math.min(lowest, r.ride.y);
    highest = Math.max(highest, r.ride.vy);
    roll = Math.max(roll, Math.abs(r.ride.roll));
    hop = Math.max(hop, Math.abs(r.ride.vy - r.ride.drop[0]));
  }
  return { r, f, lowest, highest, roll, hop };
}

test("the running suspension carries unsprung inertia, rebounds and yields only on a hard drop", () => {
  const small = drop(2),
    hard = drop(15);
  expect(small.hop).toBeGreaterThan(1);
  expect(small.lowest).toBeGreaterThan(hard.lowest);
  expect(small.highest).toBeWithin(0.4, 1.5);
  expect(Math.abs(small.r.ride.vy)).toBeLessThan(0.015);
  for (const w of small.f.wheels) {
    expect(w.strutSet).toBe(0);
    expect(w.pressure).toBe(1);
    expect(w.work).toBe(0);
  }
  expect(hard.lowest).toBeGreaterThan(-0.21);
  expect(hard.highest).toBeLessThan(2.5);
  expect(hard.roll).toBeLessThan(0.005);
  for (const w of hard.f.wheels) {
    expect(w.pressure).toBe(0);
    expect(w.strutSet).toBeWithin(0.02, 0.1);
    expect(Math.max(...w.radial)).toBeGreaterThan(0.014);
  }
});

test("the front axle loads first and its position and velocity transfer into the free chassis", () => {
  const r = launchAt(STEP, 66, 0.37);
  const g = r.takedown!,
    f = (g.rig = newFrame("mustang"));
  r.lastLanding = r.elapsed = 5;
  touchDown(r);
  const down = -r.vertical;
  land(r.car, r, down);
  suspend(r, STEP, () => {});
  settleDriver(r, STEP);
  const { ride } = r;
  expect(ride.hub[0]).toBeLessThan(ride.hub[2]);
  expect(f.wheels[0].roadLoad).toBeGreaterThan(f.wheels[2].roadLoad);
  expect(ride.vy).toBeLessThan(-8);
  const at = hubShift(f, f.wheels[0], new Vector3());
  const v = ride.drop[0] - ride.vy - ride.vp * ARM - ride.vr * CARS.mustang.track;
  crashOut(r, "traffic", "contact", 1, 1);
  const { body: b, frame } = g.crash!.wreck;
  expect(frame).toBe(f);
  const wheel = f.wheels[0];
  const q = b.turn.clone().invert();
  const arm = hubAt(f.net.x, wheel, new Vector3()).sub(b.p);
  const local = arm
    .clone()
    .applyQuaternion(q)
    .sub(hubAt(f.net.rest, wheel, new Vector3()));
  expect(local.distanceTo(at)).toBeLessThan(1e-6);
  const rel = hubAt(f.net.v, wheel, new Vector3())
    .sub(b.v)
    .sub(arm.sub(f.cg).cross(b.spin).negate());
  expect(rel.applyQuaternion(q).y).toBeCloseTo(v, 6);
});

test("a series of small strikes pays only for the additional set in the metal", () => {
  const w = newFrame("mustang").wheels[0];
  for (let i = 1; i <= 6; i++) {
    buckle(w, 0.327, 2, 0.032, 0, 200);
    expect(w.work).toBeCloseTo(i * 200, 5);
  }
  shorten(w, 0.01, 3, 45000, 100);
  expect(w.work).toBeCloseTo(1300, 5);
  const set = w.strutSet;
  shorten(w, 0.01, -8, 65000);
  expect(w.strutSet).toBe(set);
});

test("the inspection view uses the outside of each wheel and includes every broken beam", () => {
  const f = newFrame("mustang");
  for (const w of f.wheels) {
    w.camber = (-w.side * 3 * Math.PI) / 180;
    w.toe = (w.side * 5 * Math.PI) / 180;
  }
  f.net.broken[0] = f.net.broken[f.wheels[2].links[3]] = 1;
  const d = measurements(f);
  for (const w of d.wheels) {
    expect(w.camber).toBe(3);
    expect(w.toe).toBe(-5);
  }
  expect(d.broken).toBe(2);
});

test("binaural impact cues follow the actual mount, including after a seek and a handoff", () => {
  const heard: Vector3[] = [];
  const stage: Pick<Soundstage, "count" | "once"> = {
    count: 0,
    once: (p) => {
      heard.push(new Vector3().copy(p));
    },
  };
  const events = new FailureSounds(),
    f = newFrame("mustang"),
    w = f.wheels[1];
  const p = new Vector3(10, 1, 15),
    q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.8);
  const play = (own = false) => events.play(stage, {} as AudioBuffer, { ...f }, p, q, p, 1, own);
  play();
  expect(heard).toHaveLength(0);
  const bar = f.net.beams[w.links[3]],
    j = bar.b * 3;
  f.offset[j] = 0.125;
  f.net.broken[w.links[3]] = 1;
  play(true);
  play();
  expect(heard).toHaveLength(1);
  const expected = new Vector3()
    .fromArray(f.net.rest, j)
    .add(new Vector3(0.125, CARS.mustang.lift, 0))
    .applyQuaternion(q)
    .add(p);
  expect(heard[0].distanceTo(expected)).toBeLessThan(1e-8);
  w.pressure = 0;
  play();
  play();
  expect(heard).toHaveLength(2);
  events.reset();
  events.seek(f);
  play();
  expect(heard).toHaveLength(2);
  w.strutSet = 0.022;
  play();
  play();
  expect(heard).toHaveLength(3);
});

test("wheel rumble and audio follow a loaded dent through both directions of rotation", () => {
  const w = newFrame("mustang").wheels[0];
  w.radial[8] = 0.02;
  w.work = 25;
  w.normalLoad = 4050;
  for (const direction of [1, -1]) {
    w.omega = direction * 20 * Math.PI;
    w.angle = 0;
    expect(wheelBeat(w).rate).toBeCloseTo(10);
    expect(rimPulse(w, 0.008)).toBeGreaterThan(0);
    w.angle = Math.PI;
    expect(rimPulse(w, 0.008)).toBe(0);
    expect(rimPulse(w, 0.1)).toBeGreaterThan(0);
  }
  w.normalLoad = 0;
  expect(rimPulse(w, 0.1)).toBe(0);
  w.normalLoad = 4050;
  w.detached = true;
  expect(rimPulse(w, 0.1)).toBe(0);
});
