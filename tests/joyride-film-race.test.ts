import { expect, test } from "bun:test";
import { LENGTH, YARD } from "../src/game/joyride/course";
import { filmCrash, filmInputs, INSPECT_TICK } from "../src/game/joyride/filmImpact";
import { measurements } from "../src/game/joyride/inspectMetrics";
import { FILM_GHOST, FILM_RUN, filmGrid } from "../src/game/joyride/filmRace";
import { ghostPlayer, parseGhost } from "../src/game/joyride/ghost";
import { defaults } from "../src/game/joyride/settings";
import { brawler } from "./joyride-helpers";
import { director } from "../src/game/joyride/director";
import { ghostRecorder } from "../src/game/joyride/ghost";
import { ramReady } from "../src/game/joyride/ram";
import { newRush, step, STEP } from "../src/game/joyride/simulation";

// The scripted driver used to make the 30 fps Dome Rush film. It issues only regular controls.
function scriptedRun() {
  const race = newRush("arcade", true);
  const game = race.takedown!;
  const drive = brawler({ react: 1, fight: true });
  const shots = director();
  const recorder = ghostRecorder(race.mode);
  const controls = filmInputs();
  let owed = 0,
    frames = 0;
  recorder.record(race);
  while (race.status === "running" && frames < 1800) {
    const move = { ...drive(race) };
    const { x, s } = race.car;
    if (game.crash) move.boost = false;
    if (ramReady(race)) {
      if (game.crash) {
        const other = race.police
          .filter((p) => p.active && Math.abs(p.s - s) < 22)
          .sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s))[0];
        move.ram = Math.sign((other?.x ?? 0) - x) || 1;
      } else {
        const target = race.police
          .filter((p) => p.active && Math.abs(p.s - s) < 3.3 && Math.abs(p.x - x) < 4.6)
          .sort((a, b) => b.tell - a.tell)[0];
        if (target) move.ram = Math.sign(target.x - x) || 1;
      }
    }
    const frameTime = 1 / 30;
    owed +=
      frameTime *
      shots.pace(race, frameTime, { reducedMotion: false, cuts: true, hold: move.boost });
    while (owed >= STEP && race.status === "running") {
      const archived = controls.next();
      if (!archived.done) expect(archived.value).toEqual({ ram: 0, ...move });
      step(race, move);
      recorder.record(race);
      owed -= STEP;
    }
    frames++;
  }
  return {
    frames,
    status: race.status,
    score: Math.floor(race.score),
    jumps: race.jumps,
    crashes: game.crashes,
    chain: game.bestChain,
    takedowns: game.log.length,
    ghost: recorder.finish(race),
  };
}

test("the Dome Rush film and its race ghost come from a playable stock run", () => {
  const actual = scriptedRun();
  expect(actual).toMatchObject({
    status: "escaped",
    frames: 676,
    crashes: 2,
    jumps: 1,
    takedowns: 10,
    chain: 7,
  });
  // Round-trip like storage so -0 and 0 have the same representation.
  expect(JSON.parse(JSON.stringify(actual))).toEqual(FILM_RUN);
  expect(actual.ghost.mode).toBe(FILM_GHOST.mode);
}, 30000);

test("the film inspection retains both sides of the pile-up, with the wheel damage at the selected tick", async () => {
  const tape = await filmCrash(async () => {});
  expect(tape.clips.map((hit) => hit.kind)).toEqual(["slam", "slam", "crash"]);
  const driver = tape.open(tape.best());
  expect(driver.clip.kind).toBe("crash");
  expect(driver.clip.frame - tape.clips[1].frame).toBeLessThan(0.85 / STEP);
  const at = driver.impact + (INSPECT_TICK - driver.clip.frame) * STEP;
  const state = driver.seek(at);
  expect(state.elapsed).toBeCloseTo(INSPECT_TICK * STEP, 7);
  const frame = state.takedown!.crash!.wreck.frame;
  const parts = measurements(frame);
  expect(parts).toMatchObject({ kind: "mustang", broken: 14, kj: 96 });
  expect(parts.wheels.map((wheel) => wheel.lost)).toEqual([false, true, false, true]);
  expect(parts.wheels[1].mm).toBe(45);
  expect(parts.wheels[2].set).toBe(8);
  expect(driver.seek(driver.impact - STEP).takedown!.crash).toBeNull();
  expect(measurements(driver.seek(at).takedown!.crash!.wreck.frame)).toEqual(parts);
});

test("the ghost rolls on its own clock and reports the exact gap at the finish", () => {
  const raw = JSON.stringify(FILM_GHOST);
  const ghost = parseGhost(raw, "arcade")!;
  expect(ghost).not.toBeNull();
  const player = ghostPlayer(ghost);
  expect(player.pose(0).s).toBe(YARD.start);
  expect(player.pose(0).tumble).toBeUndefined();
  expect(player.gap(YARD.start, 0)).toBe(0);
  const rolls = ghost.tumbles!;
  expect(rolls.length).toBeGreaterThan(10);
  const i = Math.floor(rolls.length / 2);
  const t = rolls[i][0] / 10;
  const a = player.pose(t).tumble!.p.clone();
  const b = player.pose(t + 0.1).tumble!.p.clone();
  const halfway = player.pose(t + 0.05).tumble!;
  expect(halfway.p.distanceTo(a.lerp(b, 0.5))).toBeLessThan(1e-6);
  expect(halfway.turn.length()).toBeCloseTo(1, 6);
  expect(player.pose(ghost.time - 0.01).tumble).toBeUndefined();
  expect(player.gap(LENGTH, ghost.time)).toBe(0);
  expect(player.gap(LENGTH, ghost.time - 0.12)).toBeCloseTo(-0.12, 6);
  const near = player.pose(ghost.time - 0.002);
  expect(player.gap(near.s, ghost.time - 0.002)).toBeCloseTo(0, 6);
  expect(player.pose(ghost.time).active).toBe(false);
  expect(JSON.stringify(ghost)).toBe(raw);
});

test("old ghosts still load and malformed tumble data is ignored safely", () => {
  const parse = (tumbles: unknown) =>
    parseGhost(JSON.stringify({ ...FILM_GHOST, tumbles }), "arcade");
  const old = parse(undefined)!;
  expect(ghostPlayer(old).pose(5).tumble).toBeUndefined();
  const t = FILM_GHOST.tumbles![0];
  for (const bad of [
    null,
    false,
    [[1]],
    [t, t],
    [[-1, ...t.slice(1)]],
    [[1, 0, 0, 0, 0, 0, 0, 0]],
    [[5, 1e19, ...t.slice(2)]],
  ]) {
    expect(parse(bad)).toBeNull();
  }
});

test("film rules leave comfort settings, audio preferences and the saved event intact", () => {
  const saved = {
    ...defaults(true),
    event: "duel" as const,
    mode: "expert" as const,
    helicopter: false,
    dry: true,
    sound: false,
  };
  const copy = { ...saved };
  expect(filmGrid(saved)).toEqual({
    ...saved,
    event: "rush",
    mode: "arcade",
    helicopter: true,
    dry: false,
    stock: true,
  });
  expect(saved).toEqual(copy);
});
