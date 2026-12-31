import { describe, expect, test } from "bun:test";
import { practiceHint } from "../src/components/joyride/wording";
import { threat } from "../src/components/joyride/instruments";
import { padReader } from "../src/game/joyride/gamepad";
import type { JoyrideInput } from "../src/game/joyride/model";
import { practiceSession, type PracticeCue } from "../src/game/joyride/practice";
import { COUNTER_TELL } from "../src/game/joyride/ram";
import { STEP } from "../src/game/joyride/simulation";
import { slide } from "../src/game/joyride/touch";
import { idle } from "./joyride-helpers";

type Session = ReturnType<typeof practiceSession>;
const gas = { ...idle, throttle: true };

function drive(session: Session, count: number, input = idle) {
  for (let i = 0; i < count; i++) session.advance(input);
}

function until(session: Session, phase: PracticeCue["phase"], input: JoyrideInput = idle) {
  for (let i = 0; i < 4 / STEP && session.cue.phase !== phase; i++) session.advance(input);
  expect(session.cue.phase).toBe(phase);
}

function counter(session: Session, side: number, input = idle) {
  until(session, "now", input);
  expect(threat(session.state)?.from).toBe(side);
  expect(session.state.police[0].tell).toBeGreaterThanOrEqual(COUNTER_TELL);
  session.advance({ ...input, ram: side });
  // A tap launches the car. It has not yet closed the distance.
  expect(session.state.takedown!.log).toHaveLength(0);
  expect(session.cue.phase).not.toBe("passed");
  until(session, "passed", input);
  expect(session.state.takedown!.log.map((hit) => hit.how)).toEqual(["counter"]);
  expect(session.state.impacts).toContainEqual(
    expect.objectContaining({ t: session.state.elapsed, kind: "slam", x: side }),
  );
  until(session, "drive", input);
}

function toDrift() {
  const session = practiceSession();
  counter(session, -1);
  counter(session, 1, gas);
  expect(session.cue.drill).toBe("drift");
  return session;
}

describe("optional driving practice", () => {
  test("auto gas can cause a second slam on the counter tick, on either flank", () => {
    const session = practiceSession();
    for (const side of [-1, 1]) {
      until(session, "now", gas);
      const { state } = session;
      session.advance({ ...gas, ram: side });
      until(session, "passed", gas);
      const game = state.takedown!;
      expect(game.log).toHaveLength(1);
      expect(game.log[0]).toMatchObject({ how: "counter", t: game.ram.hit });
      const contacts = state.impacts.filter((i) => i.t === game.ram.hit && i.kind === "slam");
      expect(contacts.map((i) => i.x)).toEqual([side, side * 0.5]);
      until(session, "drive", gas);
    }
    expect(session.cue.drill).toBe("drift");
  });

  test("the cue waits for a real hit, and early, wrong-side and held rams never advance it", () => {
    const session = practiceSession();
    const first = session.state;
    expect(first.heli).toBeNull();
    expect(first.takedown!.dry).toBe(true);
    expect(first.police.filter((car) => car.active)).toHaveLength(1);
    session.advance({ ...gas, ram: -1 });
    until(session, "retry", gas);
    expect(first.takedown!.log.some((hit) => hit.how === "counter")).toBe(false);
    until(session, "now", gas);
    expect(session.state).not.toBe(first);
    const at = session.state.elapsed;
    drive(session, 10 / STEP, gas);
    expect(session.state.elapsed).toBe(at);
    expect(session.state.takedown!.civilians).toHaveLength(0);
    const wrong = { ...gas, ram: 1 };
    until(session, "release", wrong);
    drive(session, 3 / STEP, wrong);
    expect(session.cue).toEqual({ drill: "left", number: 1, phase: "release" });
    expect(session.state.nitro).toBe(100);
    counter(session, -1, gas);
    expect(session.cue.drill).toBe("right");
  });

  test("steering alone can score a slide but cannot pass the handbrake lesson", () => {
    const session = toDrift();
    const { state } = session;
    expect(state.police.some((car) => car.active)).toBe(false);
    for (let i = 0; i < 100 && state.driftMeters < 6; i++)
      session.advance({ ...gas, steer: 1 });
    expect(state.driftMeters).toBeGreaterThanOrEqual(6);
    expect(session.cue.phase).toBe("drive");
    session.advance({ ...gas, handbrake: true, steer: 1 });
    expect(session.cue.phase).toBe("drive");
  });

  test("both counters, a thumb-steered drift and a sustained boost complete the four drills", () => {
    const session = toDrift();
    drive(session, 20, { ...gas, handbrake: true });
    expect(session.state.driftMeters).toBe(0);
    const drift = { ...gas, handbrake: true, steer: slide(-0.7) };
    until(session, "passed", drift);
    expect(session.state.driftMeters).toBeGreaterThanOrEqual(6);
    expect(session.state.driftPoints).toBeGreaterThan(0);
    const boost = { ...gas, boost: true };
    until(session, "release", boost);
    expect(session.cue.drill).toBe("nitro");
    drive(session, 1 / STEP, boost);
    expect(session.state.nitro).toBe(100);
    session.advance(idle);
    drive(session, 0.6 / STEP, { ...boost, brake: true });
    expect(session.state.boosting).toBe(false);
    expect(session.cue.phase).toBe("drive");
    drive(session, 0.4 / STEP, boost);
    session.advance(gas);
    drive(session, 0.5 / STEP - 1, boost);
    expect(session.cue.phase).toBe("drive");
    session.advance(boost);
    expect(session.cue.phase).toBe("passed");
    expect(session.state.boosting).toBe(true);
    expect(session.state.nitro).toBeLessThan(100);
    until(session, "complete");
    expect(session.cue.number).toBe(4);
    expect(practiceSession().cue).toEqual({ drill: "left", number: 1, phase: "drive" });
  });

  test("a failed run retries its own drill, with fresh state and no carry-over", () => {
    const session = toDrift();
    const old = session.state;
    old.limit = old.elapsed + STEP;
    session.advance(gas);
    expect(old.status).toBe("timeout");
    expect(session.cue.phase).toBe("retry");
    until(session, "drive");
    expect(session.state).not.toBe(old);
    expect(session.state.status).toBe("running");
    expect(session.state.score).toBe(0);
    expect(session.cue.drill).toBe("drift");
  });

  test("the same cue names the keyboard, touch and controller actions", () => {
    const session = practiceSession();
    const pad = padReader();
    for (const side of [-1, 1]) {
      until(session, "now");
      const cue = session.cue;
      expect(practiceHint(cue, false, false)).toContain(side < 0 ? "Q" : "E");
      expect(practiceHint(cue, true, false)).toContain("Ram " + cue.drill);
      expect(practiceHint(cue, false, true)).toContain("right stick " + cue.drill);
      const frame = pad.read({ connected: true, mapping: "standard", axes: [0, 0, side], buttons: [] });
      session.advance(frame.input);
      until(session, "passed");
      until(session, "drive");
    }
    expect(practiceHint(session.cue, true, false)).toContain("Drift");
    expect(practiceHint(session.cue, false, false)).toContain("Space");
  });
});
