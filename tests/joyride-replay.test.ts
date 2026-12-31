import { describe, expect, test } from "bun:test";
import { PerspectiveCamera } from "three";
import { replayCamera } from "../src/game/joyride/playback";
import { newDuel, newRun, newRush, STEP, step } from "../src/game/joyride/simulation";
import { replayTape } from "../src/game/joyride/replay";
import { STOCK } from "../src/game/joyride/garage";
import { brawler } from "./joyride-helpers";

describe("instant crash replay", () => {
  for (const [event, setup] of [
    ["Dome Rush", () => newRush("arcade", true)],
    ["Takedown", () => newRun("expert", true, STOCK)],
    ["Duel", () => newDuel("arcade", true)],
  ] as const)
    test(
      event + " reproduces full simulation states in both directions without writing to the run",
      () => {
        const live = setup();
        const drive = brawler({ fight: true, react: 12 });
        const tape = replayTape(live);
        expect(tape.clips).toHaveLength(0);
        const samples = new Map<number, string>();
        const record = () => JSON.stringify(live);
        let index = 0;
        let lastEvent = 0;
        let lastCrash = 0;
        while (live.status === "running" && live.elapsed < 26) {
          const move = { ...drive(live) };
          move.ram = index % 179 === 74 ? (index % 2 ? 1 : -1) : 0;
          step(live, move);
          tape.record(live, move);
          index++;
          // Reusing the controller buffer after a step must not change its recording.
          move.throttle = 0;
          move.steer = 0.123;
          const game = live.takedown!;
          if (lastEvent !== game.log.length || lastCrash !== game.crashes || index % 360 === 0) {
            lastEvent = game.log.length;
            lastCrash = game.crashes;
            samples.set(index, record());
          }
        }
        expect(tape.clips.length).toBeGreaterThan(1);
        expect(tape.best()).toBeLessThan(tape.clips.length);
        const before = record();
        let compared = 0;
        for (let i = 0; i < tape.clips.length; i++) {
          const play = tape.open(i);
          const frame = play.clip.frame;
          const at = play.seek(play.impact);
          expect(at.takedown!.wrecks.some((w) => w.id === play.clip.subject)).toBe(true);
          expect(at.elapsed).toBeCloseTo(frame * STEP, 6);
          const subject = at.takedown!.wrecks.find((w) => w.id === play.clip.subject)!;
          expect(Math.hypot(subject.body.s - at.car.s, subject.x - at.car.x)).toBeLessThanOrEqual(
            18,
          );
          const frozen = JSON.stringify(at);
          const lens = replayCamera();
          const camera = new PerspectiveCamera(55, 1.6, 0.08, 1450);
          for (let angle = 0; angle < 4; angle++) {
            const focus = lens.frame(camera, at, play.clip.subject, 0, STEP);
            expect(focus).toBeGreaterThan(3.5);
            expect(camera.position.y).toBeGreaterThan(lens.name === "Wheel height" ? 0.45 : 1);
            expect(camera.projectionMatrix.elements.every(Number.isFinite)).toBe(true);
            lens.cycle();
          }
          expect(
            play.seek(play.duration).takedown!.wrecks.some((w) => w.id === play.clip.subject),
          ).toBe(true);
          play.seek(0);
          expect(JSON.stringify(play.seek(play.impact)) === frozen).toBe(true);
          for (const [n, source] of samples) {
            const time = play.impact + (n - frame) * STEP;
            if (time < 0 || time > play.duration) continue;
            const restored = play.seek(time);
            expect(JSON.stringify(restored) === source).toBe(true);
            if (restored.takedown!.crash) {
              const w = restored.takedown!.crash!.wreck;
              expect(restored.takedown!.wrecks).toContain(w);
              expect(w.body.p.isVector3).toBe(true);
              expect(w.body.turn.isQuaternion).toBe(true);
            }
            compared++;
          }
          const changed = play.seek(play.duration);
          changed.score = -100;
          changed.takedown!.cash = -100;
          changed.car.s = -1;
          const fresh = tape.open(i).seek(play.duration);
          expect(fresh.car.s).toBeGreaterThanOrEqual(0);
          expect(fresh.score).toBeGreaterThanOrEqual(0);
          expect(fresh.takedown!.cash).toBeGreaterThanOrEqual(0);
        }
        expect(compared).toBeGreaterThan(4);
        expect(record() === before).toBe(true);
      },
    );
});
