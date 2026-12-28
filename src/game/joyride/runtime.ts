import { PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import { cockpitEye, bonnetEye } from "./mounted";
import { displayBudget, frameReport, nextView, VIEWS } from "./presentation";
import { createActors } from "./actors";
import { JoyrideAudio } from "./audio";
import { path } from "./course";
import { ghostPlayer, ghostRecorder, type Ghost, type GhostPlayer } from "./ghost";
import type { JoyrideInput, JoyrideState } from "./model";
import { cameraRig } from "./rig";
import type { Mode } from "./rules";
import { createScene } from "./scene";
import type { Settings } from "./settings";
import { newRun, step, STEP } from "./simulation";
import { loadSky } from "./skylight";

export type Runtime = Awaited<ReturnType<typeof createRuntime>>;

export interface Hooks {
  input(): JoyrideInput;
  /** `gap` is seconds behind (positive) or ahead of the best run, when one is loaded. */
  present(state: JoyrideState, view: string, fps: number, gap?: number): void;
  /** Strength of a jolt from 0 to 1 and its length, for a controller's motors. */
  feel(strong: number, weak: number, ms: number): void;
  failed(): void;
}

export async function createRuntime(canvas: HTMLCanvasElement, hooks: Hooks, initial: Settings) {
  let settings = initial;
  const renderer = new WebGLRenderer({ canvas, powerPreference: "high-performance" });
  const gl = renderer.getContext();
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const software =
    ext && /swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  const lite =
    settings.graphics === "auto"
      ? !!software || matchMedia("(pointer:coarse)").matches || navigator.hardwareConcurrency <= 4
      : settings.graphics === "light";
  const camera = new PerspectiveCamera(55, 1, 0.08, 1450);
  const target = new Vector3();
  const audio = new JoyrideAudio();
  const world = createScene(renderer, lite, await loadSky());
  const actors = await createActors(world, lite).catch((e) => {
    world.dispose();
    renderer.dispose();
    throw e;
  });
  await world.warm(camera);
  let state = newRun(),
    raf = 0,
    running = false,
    last = 0,
    accumulator = 0;
  let view = 0,
    rear = false,
    boostFov = 0,
    lift = 0,
    felt = 0,
    buzz = 0,
    disposed = false;
  const report = frameReport();
  const rig = cameraRig();
  let rival: GhostPlayer | null = null;
  let recorder = ghostRecorder(settings.mode);
  const ceiling = software ? 320000 : lite ? 790000 : 1600000;
  const budget = displayBudget(ceiling * settings.resolution ** 2);
  const comfort = () => ({
    reducedMotion: settings.motion === "reduced",
    flashing: settings.flashing,
  });
  function render(dt: number) {
    const width = canvas.clientWidth || 1,
      height = canvas.clientHeight || 1;
    const scale = Math.min(devicePixelRatio, Math.sqrt(budget.pixels / (width * height)));
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
    camera.aspect = width / height;
    const c = state.car;
    const cockpit = !rear && VIEWS[view] === "Cockpit",
      hood = !rear && VIEWS[view] === "Hood",
      wide = !rear && VIEWS[view] === "Wide";
    const choice = comfort();
    const calm = choice.reducedMotion;
    const ghost = settings.ghost && rival ? rival.pose(state.elapsed) : null;
    const body = actors.update(state, dt, choice, cockpit, hood, ghost);
    const sway = rig.update(state, dt, calm);
    const dir = rear ? -1 : 1;
    const distance = (wide ? 10.8 : 7.6) + sway.back * dir;
    // Lift the boom over the roof of a tailgating cruiser, without moving
    // the player or hiding an approaching threat.
    let clearance = 0;
    for (const p of state.police) {
      const behind = (c.s - p.s) * dir;
      if (!p.active || behind < 1 || behind > distance + 3) continue;
      clearance = Math.max(clearance, Math.min(1, (3.2 - Math.abs(p.x - c.x)) / 1.6));
    }
    lift += (clearance - lift) * Math.min(1, dt * 7);
    const elevation = (wide ? 3.75 : 2.72) + lift * 1.35;
    const portrait = Math.max(0, 1 - camera.aspect);
    const shake = sway.shake;
    if (cockpit || hood) {
      // The model faces +Z, the camera -Z. Use the actual chassis pivot so
      // the wheel, gloves and windscreen stay registered on jumps and slides.
      camera.position
        .copy(cockpit ? cockpitEye : bonnetEye)
        .applyQuaternion(body.quaternion)
        .add(body.position);
      camera.quaternion.copy(body.quaternion);
      camera.rotateY(Math.PI);
      camera.rotateX(cockpit ? -0.131 : -0.105);
      camera.rotateX(shake * 0.16 * Math.sin(state.elapsed * 63));
      // A blow tips the head. Only pitch would move the near plane over the bodywork.
      if (!calm) camera.rotateZ((sway.roll - state.driftAngle * 0.035) * dir);
    } else {
      path(
        c.s - dir * (distance + portrait * 2.5),
        c.x * 0.95 +
          (rear ? 0 : rig.lag) +
          sway.side +
          (wide ? 1.75 * Math.cos(state.elapsed * 0.3) * (calm ? 0 : 1) : 0),
        c.y + elevation + sway.up + shake * Math.sin(state.elapsed * 63),
        camera.position,
      );
      path(c.s + dir * (wide ? 11 : 6), c.x * 0.85, 0.52 + c.y * 0.66, target);
      camera.lookAt(target);
      if (!calm) camera.rotateZ(sway.roll);
    }
    boostFov += ((state.boosting && !calm ? 8 : 0) - boostFov) * Math.min(1, dt * 6);
    camera.fov =
      (cockpit ? 72 : hood ? 67 : wide ? 62 : 54) + portrait * (cockpit ? 49 : 27) + boostFov;
    camera.updateProjectionMatrix();
    world.strain(budget.pixels / (ceiling * settings.resolution ** 2));
    world.render(camera, state, choice, actors.submit, actors.movers);
  }

  function pause() {
    running = false;
    cancelAnimationFrame(raf);
    audio.pause();
    rear = false;
  }

  /** The pad's motors follow the same contacts as the sparks. */
  function jolt() {
    for (; felt < state.impacts.length; felt++) {
      const { kind, force } = state.impacts[felt];
      if (kind === "landing" || kind === "crater")
        hooks.feel(0.25 + 0.5 * force, 0.2, 90 + 90 * force);
      else hooks.feel(0.3 + 0.7 * force, 0.3 + 0.4 * force, 110 + 190 * force);
      buzz = state.elapsed + 0.25;
    }
    if (state.elapsed < buzz) return;
    const rough = state.scraping ? 0.35 : Math.max(state.lock * 0.3, state.water * 0.3);
    if (rough < 0.1) return;
    hooks.feel(0, rough, 120);
    buzz = state.elapsed + 0.1;
  }

  function tick(now: number) {
    if (!running) return;
    const interval = last ? (now - last) * 0.001 : 0;
    report.record(interval);
    budget.sample(interval);
    const dt = Math.min(0.25, interval);
    last = now;
    accumulator += dt;
    const controls = hooks.input();
    while (accumulator >= STEP) {
      step(state, controls);
      recorder.record(state);
      accumulator -= STEP;
    }
    try {
      render(dt);
      audio.update(state, dt);
      jolt();
      const gap = settings.ghost ? rival?.gap(state.car.s, state.elapsed) : undefined;
      hooks.present(state, rear ? "Rear" : VIEWS[view], budget.fps, gap);
    } catch (e) {
      console.error(e);
      pause();
      hooks.failed();
      return;
    }
    if (state.status !== "running") pause();
    if (running) raf = requestAnimationFrame(tick);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    pause();
    audio.dispose();
    actors.dispose();
    world.dispose();
    renderer.dispose();
  }

  audio.setSound(settings.sound);
  audio.setMusic(settings.music);
  // Compile the shaders behind the starting screen, before starting the clock.
  try {
    render(0);
  } catch (e) {
    dispose();
    throw e;
  }
  return {
    pause,
    dispose,
    audio,
    performanceSummary() {
      const summary = report.summary();
      return (
        summary && {
          ...summary,
          width: canvas.width,
          height: canvas.height,
          graphics: (lite ? "Light" : "Full") + (software ? " (software)" : ""),
        }
      );
    },
    /** Everything but the graphics path can change between frames. */
    configure(next: Settings) {
      settings = next;
      budget.limit(ceiling * next.resolution ** 2);
      audio.setSound(next.sound);
      audio.setMusic(next.music);
    },
    /** The run just driven, for the player to keep. */
    recording(): Ghost {
      return recorder.finish(state);
    },
    cycle() {
      view = nextView(view);
    },
    lookBack(on: boolean) {
      rear = on;
    },
    play(restart: boolean, mode: Mode = state.mode, best: Ghost | null = null) {
      if (running) pause();
      if (restart) {
        report.clear();
        state = newRun(mode, settings.helicopter);
        recorder = ghostRecorder(mode);
        rival = best ? ghostPlayer(best) : null;
        accumulator = boostFov = lift = felt = buzz = 0;
      }
      audio.resume();
      running = true;
      budget.reset();
      last = 0;
      raf = requestAnimationFrame(tick);
    },
  };
}
