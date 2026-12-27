import { PerspectiveCamera, Vector3, WebGLRenderer } from "three";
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
  present: (state: JoyrideState) => void,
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
  let resolution = software ? 320000 : lite ? 790000 : 2000000;
  let frames = 0,
    frameTime = 0;

  function render(dt: number) {
    const width = canvas.clientWidth || 1,
      height = canvas.clientHeight || 1;
    const scale = Math.min(devicePixelRatio, Math.sqrt(resolution / (width * height)));
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
    camera.aspect = width / height;
    const c = state.car;
    const hood = !rear && view === 2,
      wide = !rear && view === 1;
    const dir = rear ? -1 : 1;
    const distance = hood ? -1.2 : wide ? 9.1 : 6.3;
    // Lift the boom over the roof of a tailgating cruiser, without moving
    // the player or hiding an approaching threat.
    let clearance = 0;
    for (const p of state.police) {
      const behind = (c.s - p.s) * dir;
      if (!p.active || behind < 1 || behind > distance + 3) continue;
      clearance = Math.max(clearance, Math.min(1, (3.2 - Math.abs(p.x - c.x)) / 1.6));
    }
    lift += (clearance - lift) * Math.min(1, dt * 7);
    const elevation = hood ? 1.47 : (wide ? 4.05 : 2.72) + lift * 1.35;
    const portrait = Math.max(0, 1 - camera.aspect);
    const shake =
      !motion.matches && state.lastImpact >= 0
        ? Math.max(0, 0.125 - (state.elapsed - state.lastImpact) * 0.45)
        : 0;
    path(
      c.s - dir * (distance + (hood ? 0 : portrait * 2.5)),
      c.x * (hood ? 1 : 0.95),
      c.y + elevation + shake * Math.sin(state.elapsed * 63),
      camera.position,
    );
    path(
      c.s + dir * (hood ? 14 : 6),
      c.x * (hood ? 1 : 0.85),
      0.76 + c.y * (hood ? 0.78 : 0.66),
      target,
    );
    camera.lookAt(target);
    if (!motion.matches)
      camera.rotateZ((hood ? c.roll * 0.5 : state.driftAngle * 0.035) + shake * 0.12);
    boostFov += ((state.boosting && !motion.matches ? 8 : 0) - boostFov) * Math.min(1, dt * 6);
    camera.fov = (hood ? 67 : 54) + portrait * 27 + boostFov;
    camera.updateProjectionMatrix();
    actors.update(state, dt, motion.matches);
    world.render(camera, c.s);
  }

  function pause() {
    running = false;
    cancelAnimationFrame(raf);
    audio.pause();
    rear = false;
  }

  function tick(now: number) {
    if (!running) return;
    const dt = last ? Math.min(0.25, (now - last) * 0.001) : 0;
    last = now;
    frameTime += dt;
    if (++frames === 45) {
      // Budget pixels independently of physics and the native-resolution HUD.
      if (frameTime > 1.5) resolution = Math.max(185000, Math.round(resolution * 0.76));
      frames = frameTime = 0;
    }
    accumulator += dt;
    const controls = input();
    while (accumulator >= STEP) {
      step(state, controls);
      accumulator -= STEP;
    }
    try {
      render(dt);
      audio.update(state);
      present(state);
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
    cycle() {
      view = (view + 1) % 3;
    },
    lookBack(on: boolean) {
      rear = on;
    },
    play(restart: boolean) {
      if (running) pause();
      if (restart) {
        state = newRun();
        accumulator = boostFov = lift = 0;
      }
      audio.resume();
      running = true;
      last = 0;
      raf = requestAnimationFrame(tick);
    },
  };
}
