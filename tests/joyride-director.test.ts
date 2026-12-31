import { describe, expect, test } from "bun:test";
import { PerspectiveCamera, Vector3 } from "three";
import { between } from "../src/game/joyride/between";
import { locate, path } from "../src/game/joyride/course";
import { director } from "../src/game/joyride/director";
import { STOCK } from "../src/game/joyride/garage";
import { showroom, type Spot } from "../src/game/joyride/showroom";
import { newRun, step, STEP } from "../src/game/joyride/simulation";
import { fell } from "../src/game/joyride/takedown";
import { BRAWLER, brawler, finish, SKILLED } from "./joyride-helpers";

const everything = { reducedMotion: false, cuts: true, hold: false };

function takedown() {
  const state = newRun("arcade", false, STOCK);
  state.car.s = 740;
  Object.assign(state.police[0], { s: state.car.s, x: 3 });
  fell(state, 0, "slam", { along: 24, across: 0, up: 2, pitch: 0, yaw: 3, roll: 0 });
  const shots = director();
  shots.pace(state, 0, everything);
  return { state, shots };
}

/** A fight as the runtime plays it, at `fps` pictures a second. */
function play(
  choice: typeof everything,
  look: (now: { t: number; pace: number; shots: ReturnType<typeof director> }) => void,
  fps = 60,
) {
  const state = newRun("arcade", false, { ...STOCK });
  const drive = brawler({ ...BRAWLER, react: 40 });
  const shots = director(),
    frames = between();
  let owed = 0;
  let clock = 0;
  for (let t = 0; t < 45 && state.status === "running"; t += 1 / fps) {
    const pace = shots.pace(state, 1 / fps, choice);
    owed += pace / fps;
    while (owed >= STEP) {
      if (owed < STEP * 2) frames.keep(state);
      step(state, drive(state));
      owed -= STEP;
    }
    const shown = frames.at(state, owed / STEP);
    expect(shown.elapsed).toBeGreaterThanOrEqual(clock - 1e-9);
    expect(shown.elapsed).toBeLessThanOrEqual(state.elapsed + 1e-9);
    clock = shown.elapsed;
    look({ t, pace, shots });
  }
  return state;
}

describe("the director", () => {
  test("the HUD and sharp road return as the shot eases into the live rig", () => {
    const { state, shots } = takedown();
    const before = JSON.stringify(state);
    const driver = new PerspectiveCamera(54, 1.8);
    path(732, 0, 2.7, driver.position);
    driver.lookAt(path(746, 0, 0.5));
    const hit = driver.clone();
    expect(shots.hudCut).toBe("takedown");
    expect(shots.frame(state, 0, hit)).toBeGreaterThan(0);
    expect(locate(hit.position, state.car.s).s).toBeLessThan(state.car.s);
    const ahead = driver.getWorldDirection(new Vector3());
    expect(hit.getWorldDirection(new Vector3()).dot(ahead)).toBeGreaterThan(0.8);

    // Switch to Wide during the shot. The second half should follow this
    // frame's rig even if the player has moved or changed views since the hit.
    const wide = new PerspectiveCamera(62, 1.8);
    path(729, -1.4, 3.75, wide.position);
    wide.lookAt(path(751, 0, 0.5));
    shots.pace(state, 0.24, everything);
    shots.pace(state, 0.23, everything);
    expect(shots.cut).toBe("takedown");
    expect(shots.hudCut).toBeNull();
    const mid = wide.clone();
    expect(shots.frame(state, 0.23, mid)).toBe(0);
    const half = hit.position.clone().lerp(wide.position, 0.5);
    expect(mid.position.distanceTo(half)).toBeLessThan(1e-6);
    expect(mid.quaternion.angleTo(wide.quaternion)).toBeCloseTo(
      hit.quaternion.angleTo(wide.quaternion) / 2,
      6,
    );
    expect(mid.fov).toBeCloseTo((hit.fov + wide.fov) / 2);

    shots.pace(state, 0.149, everything);
    const last = wide.clone();
    shots.frame(state, 0.149, last);
    expect(last.position.distanceTo(wide.position)).toBeLessThan(0.001);
    expect(last.quaternion.angleTo(wide.quaternion)).toBeLessThan(0.001);
    expect(last.fov).toBeCloseTo(wide.fov, 3);
    shots.pace(state, 0.01, everything);
    expect(shots.cut).toBeNull();
    expect(JSON.stringify(state)).toBe(before);
  });

  test("mounted views return directly, with no extra slow motion or travel through the car", () => {
    const { state, shots } = takedown();
    const chase = director();
    chase.pace(state, 0, everything);
    for (let i = 0; i < 40; i++) {
      const pace = shots.pace(state, 1 / 60, { ...everything, mounted: true });
      expect(pace).toBe(chase.pace(state, 1 / 60, everything));
      if (i < 19) continue;
      expect(shots.cut).toBeNull();
      const camera = new PerspectiveCamera(72, 0.6);
      camera.position.set(4, 1, 7);
      expect(shots.frame(state, 1 / 60, camera)).toBe(0);
      expect(camera.position.toArray()).toEqual([4, 1, 7]);
      expect(camera.fov).toBe(72);
    }
  });

  test("switching off cuts or enabling reduced motion cancels a shot immediately", () => {
    for (const change of [{ cuts: false }, { reducedMotion: true }]) {
      const { state, shots } = takedown();
      expect(shots.pace(state, 0.04, everything)).toBeLessThan(1);
      expect(shots.pace(state, 0.01, { ...everything, ...change })).toBe(1);
      expect(shots.cut).toBeNull();
      expect(shots.hudCut).toBeNull();
      expect(shots.pace(state, 0.01, everything)).toBe(1);
      expect(shots.cut).toBeNull();
    }
  });

  test("slows for a hit, shows it, and gives the road back", () => {
    let slowest = 1,
      took = 0,
      was: string | null = null,
      last = -9;
    const starts: number[] = [];
    const camera = new PerspectiveCamera(55, 1.8, 0.1, 1000);
    const state = play(everything, ({ t, pace, shots }) => {
      slowest = Math.min(slowest, pace);
      if (shots.cut === "takedown" && was !== "takedown") {
        starts.push(t);
        expect(t - last).toBeGreaterThan(4);
      }
      if (shots.cut === "takedown") {
        took += 1 / 60;
        last = t;
      }
      was = shots.cut;
    });
    expect(state.takedown!.log.length).toBeGreaterThan(2);
    expect(slowest).toBeLessThan(0.35);
    expect(starts.length).toBeGreaterThan(0);
    expect(took / starts.length).toBeLessThan(1.25);
    expect(director().frame(state, 0, camera)).toBe(0);
  });

  test("the camera stays over the road and off the ground", () => {
    const camera = new PerspectiveCamera(55, 1.8, 0.1, 1000);
    const state = newRun("arcade", false, { ...STOCK });
    const drive = brawler({ ...BRAWLER, react: 40 });
    const shots = director();
    let looked = 0;
    for (let i = 0; i < 120 * 60 && state.status === "running"; i++) {
      step(state, drive(state));
      shots.pace(state, STEP * 3, everything);
      const far = shots.frame(state, STEP * 3, camera);
      if (!far) continue;
      looked++;
      const at = locate(camera.position, state.car.s);
      expect(Math.abs(at.x)).toBeLessThan(7.5);
      expect(camera.position.y).toBeGreaterThan(0.6);
      expect(far).toBeLessThan(40);
      for (const v of camera.matrix.compose(camera.position, camera.quaternion, camera.scale)
        .elements)
        expect(Number.isFinite(v)).toBe(true);
    }
    expect(looked).toBeGreaterThan(10);
  });

  test("reduced motion keeps real time and the driver's seat", () => {
    play({ ...everything, reducedMotion: true }, ({ pace, shots }) => {
      expect(pace).toBe(1);
      expect(shots.cut).toBeNull();
    });
  });

  test("without cuts it never leaves the car for a takedown", () => {
    play({ ...everything, cuts: false }, ({ shots }) => expect(shots.cut).not.toBe("takedown"));
  });

  test("the classic chase runs at the speed it always did", () => {
    const shots = director();
    finish("arcade", SKILLED, (r) => {
      expect(shots.pace(r, 1 / 120, everything)).toBe(1);
    });
  });

  test("a restart in slow motion starts at full speed, from your seat", () => {
    const shots = director();
    const state = newRun("arcade", false, { ...STOCK });
    const drive = brawler(BRAWLER);
    let pace = 1;
    while (pace > 0.5 && state.status === "running") {
      step(state, drive(state));
      pace = shots.pace(state, STEP, everything);
    }
    expect(pace).toBeLessThan(0.5);
    shots.reset();
    const next = newRun("arcade", false, { ...STOCK });
    expect(shots.pace(next, 1 / 60, everything)).toBe(1);
    expect(shots.cut).toBeNull();
  });
});

describe("between two steps", () => {
  test("a picture is part way, and the run is left alone", () => {
    const state = newRun("arcade", true, { ...STOCK });
    const drive = brawler(BRAWLER);
    const frames = between();
    expect(frames.at(state, 0.5)).toBe(state);
    for (let i = 0; i < 120 * 12; i++) {
      const was = { ...state.car };
      const at = state.elapsed;
      frames.keep(state);
      step(state, drive(state));
      const now = { ...state.car };
      const half = frames.at(state, 0.5);
      if (Math.abs(now.s - was.s) < 3) {
        expect(half.car.s).toBeCloseTo((was.s + now.s) / 2, 6);
        expect(half.car.x).toBeCloseTo((was.x + now.x) / 2, 6);
      }
      expect(half.elapsed).toBeCloseTo((at + state.elapsed) / 2, 9);
      expect(state.car).toEqual(now);
      if (half.takedown!.crash) expect(half.takedown!.wrecks).toContain(half.takedown!.crash.wreck);
      expect(frames.at(state, 1).car.s).toBeCloseTo(now.s, 9);
    }
  });
});

describe("the garage", () => {
  test("the camera finds a seat for everything on sale, clear of the ground and the car", () => {
    const room = showroom();
    const camera = new PerspectiveCamera(38, 1.7, 0.1, 1000);
    for (const spot of ["paint", "wheel", "hood", "exhaust", "plate", "cabin", "ram"] as Spot[]) {
      room.look(spot);
      room.orbit(200, -400);
      room.zoom(0.01);
      for (let i = 0; i < 240; i++) room.frame(1 / 60, camera, false);
      expect(camera.position.y).toBeGreaterThan(0.2);
      expect(room.frame(1 / 60, camera, true)).toBeGreaterThan(1.8);
    }
    expect(room.state.car.speed).toBe(0);
  });
});
