import { PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import { cockpitEye, bonnetEye } from "./mounted";
import { displayBudget, frameReport, nextView, VIEWS } from "./presentation";
import { createActors } from "./actors";
import { JoyrideAudio } from "./audio";
import { path } from "./course";
import type { JoyrideInput, JoyrideState } from "./model";
import { createScene } from "./scene";
import { newRun, step, STEP } from "./simulation";

export type Runtime = Awaited<ReturnType<typeof createRuntime>>;

export async function createRuntime(
  canvas: HTMLCanvasElement,
  input: () => JoyrideInput,
  present: (state: JoyrideState, view: string, fps: number) => void,
  failed: () => void,
) {
  const renderer = new WebGLRenderer({ canvas, powerPreference: "high-performance" });
  const gl = renderer.getContext();
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const software =
    ext && /swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  const lite =
    !!software || matchMedia("(pointer:coarse)").matches || navigator.hardwareConcurrency <= 4;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const camera = new PerspectiveCamera(55, 1, 0.08, 1450);
  const target = new Vector3();
  const audio = new JoyrideAudio();
  const world = createScene(renderer, lite);
  const actors = await createActors(world.scene, lite).catch((e) => {
    world.dispose();
    renderer.dispose();
    throw e;
  });
  let state = newRun(),
    raf = 0,
    running = false,
    last = 0,
    accumulator = 0;
  let view = 0,
    rear = false,
    boostFov = 0,
    lift = 0,
    disposed = false;
  const report = frameReport();
  const budget = displayBudget(software ? 320000 : lite ? 790000 : 1600000);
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
    const body = actors.update(state, dt, motion.matches, cockpit, hood);
    const dir = rear ? -1 : 1;
    const distance = wide ? 10.8 : 7.6;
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
    const shake =
      !motion.matches && state.lastImpact >= 0
        ? Math.max(0, 0.125 - (state.elapsed - state.lastImpact) * 0.45)
        : 0;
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
      if (!motion.matches) camera.rotateX(shake * 0.16 * Math.sin(state.elapsed * 63));
    } else {
      path(
        c.s - dir * (distance + portrait * 2.5),
        c.x * 0.95 + (wide ? 1.75 * Math.cos(state.elapsed * 0.3) * (motion.matches ? 0 : 1) : 0),
        c.y + elevation + shake * Math.sin(state.elapsed * 63),
        camera.position,
      );
      path(c.s + dir * (wide ? 11 : 6), c.x * 0.85, 0.52 + c.y * 0.66, target);
      camera.lookAt(target);
      if (!motion.matches) camera.rotateZ(state.driftAngle * 0.035 + shake * 0.12);
    }
    boostFov += ((state.boosting && !motion.matches ? 8 : 0) - boostFov) * Math.min(1, dt * 6);
    camera.fov =
      (cockpit ? 72 : hood ? 67 : wide ? 62 : 54) + portrait * (cockpit ? 49 : 27) + boostFov;
    camera.updateProjectionMatrix();
    world.render(camera, state, motion.matches, actors.submit);
  }

  function pause() {
    running = false;
    cancelAnimationFrame(raf);
    audio.pause();
    rear = false;
  }

  function tick(now: number) {
    if (!running) return;
    const interval = last ? (now - last) * 0.001 : 0;
    report.record(interval);
    budget.sample(interval);
    const dt = Math.min(0.25, interval);
    last = now;
    accumulator += dt;
    const controls = input();
    while (accumulator >= STEP) {
      step(state, controls);
      accumulator -= STEP;
    }
    try {
      render(dt);
      audio.update(state);
      present(state, rear ? "Rear" : VIEWS[view], budget.fps);
    } catch (e) {
      console.error(e);
      pause();
      failed();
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
          graphics: software ? "Light (software)" : lite ? "Light" : "Full",
        }
      );
    },
    cycle() {
      view = nextView(view);
    },
    lookBack(on: boolean) {
      rear = on;
    },
    play(restart: boolean) {
      if (running) pause();
      if (restart) {
        report.clear();
        state = newRun();
        accumulator = boostFov = lift = 0;
      }
      audio.resume();
      running = true;
      budget.reset();
      last = 0;
      raf = requestAnimationFrame(tick);
    },
  };
}
