import { expect, test } from "bun:test";
import * as T from "three";
import { prompt, threat } from "../src/components/joyride/instruments";
import { dentAt, bodywork } from "../src/game/joyride/bodywork";
import { CHALLENGES, earned } from "../src/game/joyride/challenges";
import { chassis } from "../src/game/joyride/chassis";
import { drivetrain } from "../src/game/joyride/drivetrain";
import { combine, padReader, stick, type PadLike } from "../src/game/joyride/gamepad";
import { ghostPlayer, ghostRecorder, parseGhost } from "../src/game/joyride/ghost";
import type { Impact } from "../src/game/joyride/model";
import { displayBudget, flash, strikeAt, strikeClock } from "../src/game/joyride/presentation";
import { blank, improve, parseRecord } from "../src/game/joyride/records";
import { cameraRig, glanceRig } from "../src/game/joyride/rig";
import { defaults, restore } from "../src/game/joyride/settings";
import { newRun, step } from "../src/game/joyride/simulation";
import { driver, finish, idle, SKILLED } from "./joyride-helpers";

function pad(down: number[] = [], axes = [0, 0], values: Record<number, number> = {}): PadLike {
  return {
    connected: true,
    mapping: "standard",
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({
      pressed: down.includes(i) || (values[i] ?? 0) > 0.5,
      value: values[i] ?? Number(down.includes(i)),
    })),
  };
}

test("sticks and triggers are proportional, with a dead centre and full lock", () => {
  expect(stick(0.1)).toBe(0);
  expect(stick(-1)).toBe(-1);
  expect(stick(0.5)).toBeGreaterThan(0);
  expect(stick(0.5)).toBeLessThan(0.5);
  const reader = padReader();
  const { input } = reader.read(pad([], [-1, 0], { 7: 0.4, 6: 0.02 }));
  expect(input).toMatchObject({ throttle: 0.4, brake: 0, steer: -1 });
  const both = combine({ ...idle, throttle: true, steer: 1 }, { ...input, brake: 0.3 });
  expect(both).toMatchObject({ throttle: 1, brake: 0.3 });
});

test("looking toward a challenger never spends a ram on releasing the stick", () => {
  const reader = padReader();
  const axis = [0, 0, -1, 0];
  const look = reader.read(pad([11], axis));
  expect(look.glance).toBe(-1);
  expect(look.input.ram).toBe(0);
  expect(reader.read(pad([], axis)).input.ram).toBe(0);
  reader.read(pad());
  expect(reader.read(pad([], axis)).input.ram).toBe(-1);
  expect(reader.read(pad([], axis)).glance).toBe(0);
});

test("glances follow display time, respect reduced motion and reset on a camera cut", () => {
  const a = glanceRig(),
    b = glanceRig();
  a.aim(1);
  b.aim(1);
  for (let i = 0; i < 12; i++) a.update(1 / 120, true, false);
  expect(a.update(0, true, false)).toBeCloseTo(b.update(0.1, true, false), 6);
  expect(a.update(0.1, false, false)).toBe(0);
  a.aim(-1.7);
  expect(a.update(0.1, true, true)).toBe(-1);
  a.aim(0);
  expect(a.update(0.5, true, false)).toBe(0);
  b.reset();
  expect(b.update(0.1, true, false)).toBe(0);
});

test("a pad press is reported once and starting a run does not spend nitrous", () => {
  const reader = padReader();
  // Held when it appeared: not meant for this screen.
  expect(reader.read(pad([0])).pressed).toEqual([]);
  reader.read(pad());
  expect(reader.read(pad([0])).pressed).toEqual(["confirm"]);
  reader.swallow();
  const held = reader.read(pad([0]));
  expect(held.pressed).toEqual([]);
  expect(held.input.boost).toBe(false);
  reader.read(pad());
  expect(reader.read(pad([0])).input.boost).toBe(true);
  expect(reader.read(pad([13])).pressed).toEqual(["next"]);
});

test("half a trigger brakes the car less than a full one", () => {
  const speeds = [0.4, 0.8].map((brake) => {
    const r = newRun();
    r.car.speed = 40;
    for (let i = 0; i < 60; i++) step(r, { ...idle, brake });
    return r.car.speed;
  });
  expect(speeds[0]).toBeGreaterThan(speeds[1] + 2);
});

test("saved settings keep every valid choice and drop the rest", () => {
  const base = defaults();
  expect(restore(null, base)).toEqual(base);
  expect(restore("{not json", base)).toEqual(base);
  const saved = restore(
    JSON.stringify({ mode: "expert", hud: 9, resolution: 0.5, flashing: "no", other: 1 }),
    base,
  );
  expect(saved).toEqual({ ...base, mode: "expert", resolution: 0.5 });
  // A first visit from someone who asked their system for less motion starts calm.
  expect(defaults(true)).toMatchObject({ motion: "reduced", flashing: false });
});

test("a ghost retraces the recorded run and survives storage, not tampering", () => {
  const recorder = ghostRecorder("arcade");
  const { run, tape } = finish("arcade", SKILLED, (r) => recorder.record(r));
  expect(run.status).toBe("escaped");
  const raw = JSON.stringify(recorder.finish(run));
  expect(raw.length).toBeLessThan(20000);
  const ghost = parseGhost(raw, "arcade")!;
  expect(ghost).not.toBeNull();
  const replay = newRun("arcade");
  const player = ghostPlayer(ghost);
  let worst = 0,
    drift = 0;
  for (const input of tape) {
    step(replay, input);
    const pose = player.pose(replay.elapsed);
    worst = Math.max(worst, Math.abs(pose.s - replay.car.s));
    drift = Math.max(drift, Math.abs(player.gap(replay.car.s, replay.elapsed)));
  }
  expect(worst).toBeLessThan(1);
  // The same run is level with itself all the way.
  expect(drift).toBeLessThan(0.12);
  expect(player.gap(1000, replay.elapsed)).toBeGreaterThan(0);

  expect(parseGhost(raw, "expert")).toBeNull();
  expect(parseGhost("nonsense", "arcade")).toBeNull();
  const g = JSON.parse(raw);
  expect(parseGhost(JSON.stringify({ ...g, time: 20 }), "arcade")).toBeNull();
  expect(
    parseGhost(JSON.stringify({ ...g, data: [...g.data.slice(0, -5), 0, 0, 0, 0, 0] }), "arcade"),
  ).toBeNull();
});

test("watching a run changes nothing in it", () => {
  const plain = finish("expert", SKILLED).run;
  const recorder = ghostRecorder("expert");
  const engine = drivetrain(),
    springs = chassis(),
    rig = cameraRig();
  const watched = finish("expert", SKILLED, (r) => {
    recorder.record(r);
    engine.update(1 / 120, r.car.speed, 1, r.airtime > 0, 0);
    springs.update(r, 1 / 120, false);
    rig.update(r, 1 / 120, false);
    prompt(r);
  }).run;
  expect(watched).toEqual(plain);
});

test("records keep the best score, the fastest time and every medal", () => {
  const { run } = finish("arcade", { ...SKILLED, yard: true });
  const first = improve(blank(), run);
  expect(first.fastest).toBe(true);
  expect(first.record.medals).toContain("clear");
  expect(first.record.medals).toContain("yard");
  expect(first.fresh).toEqual(first.record.medals);
  const slower = improve(first.record, { ...run, elapsed: run.elapsed + 3, yard: "none" });
  expect(slower.fastest).toBe(false);
  expect(slower.record.time).toBe(run.elapsed);
  expect(slower.record.medals).toContain("yard");
  expect(slower.fresh).toEqual([]);
  // Nothing counts without an escape.
  const busted = { ...run, status: "busted" as const };
  expect(earned(busted)).toEqual([]);
  expect(improve(first.record, busted).record).toBe(first.record);
  expect(parseRecord(JSON.stringify(first.record))).toEqual(first.record);
  expect(parseRecord('{"score":"9","time":-1,"medals":["clear","cheat"]}')).toEqual({
    score: 0,
    time: 0,
    medals: ["clear"],
  });
  expect(new Set(CHALLENGES.map((c) => c.id)).size).toBe(CHALLENGES.length);
});

test("the gearbox climbs once through the gears, settles, and flares in the air", () => {
  const box = drivetrain();
  let ups = 0;
  for (let t = 0; t < 12; t += 1 / 60) {
    const e = box.update(1 / 60, Math.min(43, t * 6), 0.7, false, 0);
    if (e.shifted > 0) ups++;
    expect(e.shifted).toBeGreaterThanOrEqual(0);
    expect(e.rpm).toBeLessThan(1.2);
  }
  expect(ups).toBe(4);
  const ground = box.update(1 / 60, 43, 0.7, false, 0).rpm;
  let air = 0;
  for (let i = 0; i < 40; i++) air = box.update(1 / 60, 43, 0.7, true, 0).rpm;
  expect(air).toBeGreaterThan(ground);
});

test("camera and springs answer a blow, settle, and stay within the mounted views' bound", () => {
  const r = newRun();
  const rig = cameraRig(),
    springs = chassis(),
    calm = cameraRig();
  const blow: Impact = { t: 0.1, kind: "cruiser", x: 1, z: 0, force: 1 };
  r.elapsed = 0.1;
  r.impacts.push(blow);
  let side = 0,
    shake = 0,
    roll = 0;
  for (let i = 0; i < 240; i++) {
    r.elapsed += 1 / 60;
    const pose = rig.update(r, 1 / 60, false);
    side = Math.min(side, pose.side);
    shake = Math.max(shake, pose.shake);
    roll = Math.max(roll, Math.abs(springs.update(r, 1 / 60, false).roll));
    expect(calm.update(r, 1 / 60, true)).toEqual({ back: 0, side: 0, up: 0, roll: 0, shake: 0 });
  }
  expect(side).toBeLessThan(-0.1);
  expect(roll).toBeGreaterThan(0.01);
  // mountedGeometry allows for 0.02 rad of pitch at 0.16 rad per unit of shake.
  expect(shake).toBeLessThanOrEqual(0.125);
  expect(Math.abs(rig.pose.side) + Math.abs(springs.pose.roll)).toBeLessThan(0.002);
});

test("dents stay on the side that was hit, within a limit, and a restart repairs them", () => {
  // The driver's right is -X on the model.
  expect(dentAt({ t: 0, kind: "wall", x: 1, z: 0.7, force: 1 }).at.x).toBeLessThan(0);
  const root = new T.Group();
  const body = new T.Mesh(new T.BoxGeometry(1.84, 1.2, 4.6, 12, 8, 30));
  body.name = "body";
  root.add(body);
  const p = body.geometry.getAttribute("position").array;
  const before = p.slice();
  const wear = bodywork(root);
  const r = newRun();
  r.elapsed = 1;
  const wall: Impact = { t: 1, kind: "wall", x: 1, z: 0.7, force: 1 };
  r.impacts.push({ ...wall, force: 0.16 }, { ...wall, kind: "landing" });
  wear.update(r);
  expect(p).toEqual(before);
  for (let i = 0; i < 9; i++) r.impacts.push(wall);
  wear.update(r);
  let most = 0;
  for (let i = 0; i < p.length; i += 3) {
    const moved = Math.hypot(p[i] - before[i], p[i + 1] - before[i + 1], p[i + 2] - before[i + 2]);
    if (before[i] > 0.1) expect(moved).toBe(0);
    most = Math.max(most, moved);
  }
  expect(most).toBeGreaterThan(0.05);
  expect(most).toBeLessThan(0.151);
  wear.update(newRun());
  expect(p).toEqual(before);
});

test("the HUD names the side a move comes from and the way out of it", () => {
  const seen = new Set<string>();
  const r = newRun();
  const drive = driver({ ...SKILLED, read: false });
  while (r.status === "running") {
    step(r, drive(r));
    const danger = threat(r);
    if (!danger || r.airtime > 0 || r.capture > 0.05) continue;
    if (r.lastCrash >= 0 && r.elapsed - r.lastCrash < 0.78) continue;
    seen.add(danger.play);
    const [, , detail = ""] = prompt(r);
    expect(detail).toContain(danger.open < 0 ? "LEFT" : "RIGHT");
    if (danger.play === "ram") expect(danger.open).toBe(-danger.from);
  }
  expect(seen.size).toBeGreaterThan(1);
});

test("lightning belongs to the last act, once per strike, below three flashes a second", () => {
  expect(strikeAt(1600)).toBe(-1);
  const clock = strikeClock();
  const times: number[] = [];
  const { run } = finish("arcade", SKILLED, (r) => {
    if (clock(r).age === 0) times.push(r.elapsed);
  });
  expect(run.status).toBe("escaped");
  expect(times.length).toBe(7);
  for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThan(0.67);
  expect(flash(0)).toBe(1);
  expect(flash(0.6)).toBe(0);
  expect(clock(newRun()).age).toBe(Infinity);
});

test("a sharpness ceiling applies at once and slow frames never raise it", () => {
  const budget = displayBudget(320000);
  budget.limit(80000);
  expect(budget.pixels).toBe(80000);
  for (let i = 0; i < 40; i++) budget.sample(0.1);
  expect(budget.pixels).toBeLessThanOrEqual(80000);
  budget.limit(320000);
  expect(budget.pixels).toBe(320000);
});
