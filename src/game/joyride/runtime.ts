import { PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import { rimPulse } from "./wheelBeat";
import { cockpitEye, bonnetEye } from "./mounted";
import { displayBudget, frameReport, nextView, VIEWS } from "./presentation";
import { createActors } from "./actors";
import { JoyrideAudio } from "./audio";
import { prepareRain } from "./sound/rain";
import { between } from "./between";
import type { Look } from "./catalog";
import { corridor, groundHeight, path } from "./course";
import { director, over, type Cut } from "./director";
import { STOCK, type Build } from "./garage";
import { ghostPlayer, ghostRecorder, type Ghost, type GhostPlayer } from "./ghost";
import type { JoyrideInput, JoyrideState } from "./model";
import { playback, type Playback } from "./playback";
import { practiceSession, type PracticeCue } from "./practice";
import { replayTape, type ReplayTape } from "./replay";
import { cameraRig, glanceRig } from "./rig";
import type { Mode } from "./rules";
import { createScene } from "./scene";
import type { Settings } from "./settings";
import { DUSK, showroom, type Spot } from "./showroom";
import { newDuel, newRun, newRush, step, STEP } from "./simulation";
import { clearance, framing, speedRig, STILL, streak } from "./speed";
import { compositor } from "./gpu/compositor";
import { loadSky } from "./skylight";

export type Runtime = Awaited<ReturnType<typeof createRuntime>>;

export interface Hooks {
  /** Yield before a costly stage so that the menu can paint the new status. */
  loading?(stage: string): Promise<void>;
  input(): JoyrideInput;
  /** `gap` is seconds behind (positive) or ahead of the best run, when one is loaded. */
  present(state: JoyrideState, view: string, fps: number, gap?: number, cut?: Cut | null): void;
  /** Practice never enters the race results or recording path, even on a failed attempt. */
  coach(state: JoyrideState, cue: PracticeCue, view: string, fps: number): void;
  /** Strength of a jolt from 0 to 1 and its length, for a controller's motors. */
  feel(strong: number, weak: number, ms: number): void;
  failed(): void;
}

export async function createRuntime(
  canvas: HTMLCanvasElement,
  hooks: Hooks,
  initial: Settings,
  output?: HTMLCanvasElement,
) {
  let settings = initial;
  const gpu = !!(initial.webgpu && output && navigator.gpu);
  const renderer = new WebGLRenderer({
    canvas,
    powerPreference: "high-performance",
    alpha: gpu,
    premultipliedAlpha: !gpu,
  });
  if (gpu) renderer.setClearAlpha(1);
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
  // Start the two backends together. Asking for a device after the entire
  // WebGL scene is queued can stall adapter selection behind shader linking.
  const composite = gpu ? compositor(canvas, output!, lite) : null;
  async function prepare() {
    let sky: Awaited<ReturnType<typeof loadSky>> = null;
    let world: ReturnType<typeof createScene> | undefined;
    let actors: Awaited<ReturnType<typeof createActors>> | undefined;
    try {
      await hooks.loading?.("Loading sky");
      if (settings.sound && (settings.event === "pursuit" || !settings.dry)) prepareRain();
      sky = await loadSky();
      await hooks.loading?.("Building track");
      world = createScene(renderer, lite, sky);
      await hooks.loading?.("Loading cars");
      actors = await createActors(world, lite);
      await hooks.loading?.("Lighting track");
      await world.warm(camera);
      await hooks.loading?.("First frame");
      return { world, actors };
    } catch (e) {
      composite?.dispose();
      actors?.dispose();
      if (world) world.dispose();
      else sky?.dispose();
      renderer.dispose();
      throw e;
    }
  }
  const { world, actors } = await prepare();
  const audio = new JoyrideAudio(actors.emitters);
  let state = newRun(),
    raf = 0,
    running = false,
    last = 0,
    accumulator = 0;
  let pendingRam = 0;
  let view = 0,
    rear = false,
    lift = 0,
    felt = 0,
    shifted = 0,
    buzz = 0,
    touch = 0,
    disposed = false;
  const report = frameReport();
  const rig = cameraRig();
  const haste = speedRig();
  const glance = glanceRig();
  const frames = between();
  const shots = director();
  let tape: ReplayTape | null = null;
  let review: Playback | null = null;
  let stand: ReturnType<typeof showroom> | null = null;
  let ghostLine: GhostPlayer | null = null;
  let recorder: ReturnType<typeof ghostRecorder> | null = null;
  let practice: ReturnType<typeof practiceSession> | null = null;
  let savedView = 0;
  const ceiling = software ? 320000 : lite ? 790000 : 1600000;
  const budget = displayBudget(ceiling * settings.resolution ** 2);
  const comfort = () => ({
    reducedMotion: settings.motion === "reduced",
    flashing: settings.flashing,
  });
  function resize(still = false) {
    const width = canvas.clientWidth || 1,
      height = canvas.clientHeight || 1;
    // A frozen replay can afford a clean frame without changing the race's
    // adaptive resolution or permanently holding a large drawing buffer.
    const pixels = still ? 2250000 * settings.resolution ** 2 : budget.pixels;
    const scale = Math.min(devicePixelRatio, Math.sqrt(pixels / (width * height)));
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
    camera.aspect = width / height;
  }
  /** `state` is the race as shown, `lapse` its time since the last frame, and `dt` yours. */
  function render(state: JoyrideState, lapse: number, dt: number) {
    resize();
    camera.clearViewOffset();
    const c = state.car;
    const cut = shots.cut;
    // Nobody wants to be inside while it rolls.
    const seated = !rear && !cut && !state.takedown?.crash;
    const cockpit = seated && VIEWS[view] === "Cockpit",
      hood = seated && VIEWS[view] === "Hood",
      wide = !rear && VIEWS[view] === "Wide";
    const choice = comfort();
    const calm = choice.reducedMotion;
    const ghost = settings.ghost && ghostLine ? ghostLine.pose(state.elapsed) : null;
    const look = glance.update(dt, seated, calm);
    const body = actors.update(state, lapse, choice, cockpit, hood, ghost, look !== 0);
    const sway = rig.update(state, lapse, calm);
    const rush = haste.update(state, lapse, calm);
    const dir = rear && !cut ? -1 : 1;
    const frame = framing(rush, wide, calm);
    const distance = frame.back + sway.back * dir;
    // Lift the boom over the roof of a tailgating cruiser, without moving
    // the player or hiding an approaching threat.
    lift += (clearance(state, distance, frame.up, dir) - lift) * Math.min(1, dt * 7);
    const elevation = frame.up + lift;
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
      if (look) {
        // Eyes pivot a few centimetres in front of the neck. Camera pose
        // also locates the two ears, including during a partial turn.
        if (cockpit) camera.translateZ(0.077);
        camera.rotateY(-look * (cockpit ? 1.27 : 1.12));
        if (cockpit) camera.translateZ(-0.077);
      }
      camera.rotateX(cockpit ? -0.131 : -0.105);
      camera.rotateX(shake * 0.16 * Math.sin(state.elapsed * 63));
      // A blow tips the head. Only pitch would move the near plane over the bodywork.
      if (!calm)
        camera.rotateZ((sway.roll - state.driftAngle * 0.035 + rush.bank * 0.4) * dir + rush.roll);
    } else {
      const yaw = look * 0.84;
      const reach = distance + portrait * 2.5;
      const s = c.s - dir * reach * Math.cos(yaw);
      let x =
        c.x * 0.95 +
        (rear ? 0 : rig.lag * (1 + 0.45 * rush.rush)) +
        sway.side +
        rush.side +
        (wide ? 1.75 * Math.cos(state.elapsed * 0.3) * (calm ? 0 : 1) : 0);
      const y = c.y + elevation + sway.up + rush.up + shake * Math.sin(state.elapsed * 63);
      if (look) {
        const [left, right] = corridor(s, c.x);
        x = Math.max(left, Math.min(right, x - reach * Math.sin(yaw)));
      }
      path(s, x, y, camera.position);
      if (look) {
        const roof = state.takedown ? over(state, camera.position) : y;
        camera.position.y = Math.max(roof, groundHeight(s, x) + 1.1);
      }
      const { ahead } = frame;
      path(
        c.s + dir * ahead * Math.cos(yaw),
        c.x * 0.85 + ahead * Math.sin(yaw),
        frame.aim + c.y * 0.66,
        target,
      );
      camera.lookAt(target);
      if (!calm) camera.rotateZ(sway.roll + rush.bank * dir + rush.roll);
    }
    // A tall screen is already wide from top to bottom. Open it by less.
    const lens = cockpit
      ? 72 + 4 * rush.rush + 7 * rush.surge
      : hood
        ? 67 + 9 * rush.rush + 8 * rush.surge
        : frame.fov;
    const base = cockpit ? 72 : hood ? 67 : wide ? 62 : 54;
    camera.fov =
      base + (lens - base) * (1 - 0.5 * Math.min(1, portrait)) + portrait * (cockpit ? 49 : 27);
    const far = shots.frame(state, dt, camera);
    // The crash camera keeps the road ahead of the wreck readable.
    const focus = cut === "takedown" ? far : 0;
    camera.updateProjectionMatrix();
    world.strain(budget.pixels / (ceiling * settings.resolution ** 2));
    const shot = {
      ...choice,
      focus,
      packDepth: composite?.enabled,
      rear: actors.rear(camera, dt),
      // A cut has its own lens. The road's comes back as the view eases home.
      streak: calm || shots.hudCut ? STILL : streak(rush),
    };
    world.render(camera, state, shot, actors.submit, actors.movers);
    composite?.draw(camera, state, body, shot);
    if (running) audio.update(state, lapse, dt, camera, body, cut ?? (rear ? "Rear" : VIEWS[view]));
  }

  /** The garage: the parked car, and whatever is on it. */
  function display(dt: number) {
    if (!stand) return;
    resize();
    const choice = comfort();
    const focus = stand.frame(dt, camera, choice.reducedMotion);
    camera.updateProjectionMatrix();
    const body = actors.update(stand.state, dt, choice, false, false, null);
    world.strain(budget.pixels / (ceiling * settings.resolution ** 2));
    const shot = { ...choice, focus, hour: DUSK, packDepth: composite?.enabled };
    world.render(camera, stand.state, shot, actors.submit, actors.movers);
    composite?.draw(camera, stand.state, body, shot);
  }
  function browse(now: number) {
    if (!stand) return;
    const interval = last ? (now - last) * 0.001 : 0;
    budget.sample(interval);
    last = now;
    try {
      display(Math.min(0.1, interval));
    } catch (e) {
      console.error(e);
      stand = null;
      hooks.failed();
      return;
    }
    raf = requestAnimationFrame(browse);
  }

  function pause() {
    running = false;
    pendingRam = 0;
    cancelAnimationFrame(raf);
    audio.pause();
    glance.reset();
    rear = false;
  }

  function resetMotion() {
    composite?.reset();
    frames.clear();
    shots.reset();
    rig.reset();
    haste.reset();
    accumulator = pendingRam = lift = felt = shifted = buzz = touch = 0;
  }

  function resume() {
    audio.resume();
    running = true;
    budget.reset();
    last = 0;
    raf = requestAnimationFrame(tick);
  }

  /** The pad's motors follow the same contacts as the sparks. */
  function jolt() {
    const span = state.elapsed - touch;
    touch = state.elapsed;
    for (; felt < state.impacts.length; felt++) {
      const { kind, force } = state.impacts[felt];
      if (kind === "landing" || kind === "crater")
        hooks.feel(0.25 + 0.5 * force, 0.2, 90 + 90 * force);
      else hooks.feel(0.3 + 0.7 * force, 0.3 + 0.4 * force, 110 + 190 * force);
      buzz = state.elapsed + 0.25;
    }
    const box = state.transmission;
    if (box.changes !== shifted && box.age >= 0.1) {
      shifted = box.changes;
      if (box.age < 0.24 && !state.takedown?.crash && state.elapsed >= buzz) {
        hooks.feel(0.12 + 0.15 * box.load, 0.18, 55);
        buzz = state.elapsed + 0.08;
      }
    }
    if (state.elapsed < buzz) return;
    const rough = state.scraping ? 0.35 : Math.max(state.lock * 0.3, state.water * 0.3);
    const game = state.takedown;
    let pulse = 0;
    if (!state.airtime && game?.rig)
      for (const w of game.rig.wheels) pulse = Math.max(pulse, rimPulse(w, span));
    if (rough < 0.1 && pulse < 0.04) return;
    // A flat pulses the small motor in time with that corner of the car.
    // A long rail scrape or the clutch bite takes priority.
    const ms = pulse > rough ? 38 : 120;
    hooks.feel(pulse * 0.26, Math.max(rough, pulse), ms);
    buzz = state.elapsed + ms * 0.00085;
  }

  function tick(now: number) {
    if (!running) return;
    const interval = last ? (now - last) * 0.001 : 0;
    report.record(interval);
    budget.sample(interval);
    const dt = Math.min(0.25, interval);
    last = now;
    const frame = raf;
    const controls = hooks.input();
    // Polling the controller can pause or restart from inside input().
    if (!running || frame !== raf) return;
    const pace = practice ? 1 : shots.pace(state, dt, {
      reducedMotion: settings.motion === "reduced",
      cuts: settings.cuts,
      hold: controls.boost,
      mounted: rear || VIEWS[view] === "Hood" || VIEWS[view] === "Cockpit",
    });
    accumulator += dt * pace;
    // Preserve a short press on high refresh displays and during slow motion.
    pendingRam = controls.ram || pendingRam;
    while (accumulator >= STEP) {
      if (state.takedown && accumulator < STEP * 2) frames.keep(state);
      const input = pendingRam ? { ...controls, ram: pendingRam } : controls;
      pendingRam = 0;
      accumulator -= STEP;
      if (practice) {
        practice.advance(input);
        if (state !== practice.state) {
          state = practice.state;
          resetMotion();
          break;
        }
        continue;
      }
      step(state, input);
      tape?.record(state, input);
      recorder?.record(state);
      if (state.status !== "running") break;
    }
    try {
      const waiting = practice?.cue.phase === "release" ||
        (practice?.cue.phase === "now" && state.takedown!.ram.fired < 0);
      render(frames.at(state, accumulator / STEP), waiting ? 0 : dt * pace, dt);
      jolt();
      const name = rear ? "Rear" : VIEWS[view];
      if (practice) hooks.coach(state, practice.cue, name, budget.fps);
      else {
        const gap = settings.ghost ? ghostLine?.gap(state.car.s, state.elapsed) : undefined;
        hooks.present(state, name, budget.fps, gap, shots.hudCut);
      }
    } catch (e) {
      console.error(e);
      pause();
      hooks.failed();
      return;
    }
    if (!practice && state.status !== "running") pause();
    if (running) raf = requestAnimationFrame(tick);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    review?.close();
    stand = null;
    pause();
    audio.dispose();
    composite?.dispose();
    actors.dispose();
    world.dispose();
    renderer.dispose();
  }

  audio.setSound(settings.sound);
  audio.setMusic(settings.music);
  audio.configure(settings);
  // Compile the shaders behind the starting screen, before starting the clock.
  try {
    render(state, 0, 0);
  } catch (e) {
    dispose();
    throw e;
  }
  return {
    pause,
    dispose,
    audio,
    /** Release the old run's replay history on the way back to event selection. */
    abandon() {
      if (running || review) return;
      if (practice) {
        view = savedView;
        practice = null;
      }
      tape = null;
      ghostLine = null;
      recorder = null;
      frames.clear();
    },
    get hasReplay() {
      return !!tape?.clips.length;
    },
    replay(source: ReplayTape | null = tape) {
      if (!source?.clips.length || disposed || running || review || stand) return null;
      const track = audio.replay();
      const choice = comfort();
      review = playback(
        source,
        {
          draw(frame, lens, id, offset, lapse, dt, seek, still, film) {
            if (seek) composite?.reset();
            if (film) {
              if (canvas.width !== film.width || canvas.height !== film.height)
                renderer.setSize(film.width, film.height, false);
              camera.aspect = film.width / film.height;
            } else resize(still);
            camera.clearViewOffset();
            const body = actors.update(
              frame,
              lapse,
              choice,
              false,
              false,
              null,
              false,
              lens.inspect ? id : undefined,
            );
            const focus = lens.frame(camera, frame, id, offset, seek ? 0 : dt);
            if (lens.inspect && !film) {
              // Leave room beside the damage table, or below it on a
              // narrow phone. Off-axis projection keeps the listener
              // and the perspective fixed when the overlay appears.
              const width = canvas.clientWidth || 1;
              const height = canvas.clientHeight || 1;
              const across = width > height ? Math.min(86, width * 0.11) : 0;
              const down =
                width > height ? 0 : Math.min(height * 0.1, Math.max(0, 340 - height / 2));
              camera.setViewOffset(width, height, -across, -down, width, height);
            }
            const shot = { ...choice, focus, packDepth: composite?.enabled };
            world.render(camera, frame, shot, actors.submit, actors.movers);
            composite?.draw(camera, frame, body, shot, !!film);
            const effects = film ? film.mix : track;
            effects?.frame(frame, lapse, dt, camera, body, lens.name, seek);
            return output && !output.hidden ? output : canvas;
          },
          film() {
            return {
              width: (canvas.clientWidth || 1) * devicePixelRatio,
              height: (canvas.clientHeight || 1) * devicePixelRatio,
              mix: settings.sound ? (ctx) => audio.filmMix(ctx) : undefined,
              pixels: (previous) => composite?.pixels(previous),
            };
          },
          sound: (on) => track?.play(on),
          // Capture before the compositor presents and discards the buffer.
          // No HUD, DOM or extra WebGL preserveDrawingBuffer cost while racing.
          photo() {
            const photo = composite?.photo();
            if (photo) return photo;
            return new Promise<Blob>((resolve, reject) =>
              canvas.toBlob(
                (file) => (file ? resolve(file) : reject(new Error("No frame"))),
                "image/png",
              ),
            );
          },
          end() {
            review = null;
            track?.dispose();
            if (!disposed && !gl.isContextLost()) {
              composite?.reset();
              render(state, 0, 0);
            }
          },
          fail: hooks.failed,
        },
        choice.reducedMotion,
      );
      return review;
    },
    performanceSummary() {
      const summary = report.summary();
      return (
        summary && {
          ...summary,
          width: canvas.width,
          height: canvas.height,
          graphics:
            (lite ? "Light" : "Full") +
            (software ? " (software)" : "") +
            (composite?.enabled
              ? " · WebGPU + WebGL 2 · " + composite.emitted.toLocaleString() + " particles"
              : " · WebGL 2"),
          audio: audio.report(),
        }
      );
    },
    /** Everything but the graphics path can change between frames. */
    configure(next: Settings) {
      settings = next;
      if (next.sound && (next.event === "pursuit" || !next.dry)) prepareRain();
      budget.limit(ceiling * next.resolution ** 2);
      audio.setSound(next.sound);
      audio.setMusic(next.music);
      audio.configure(next);
    },
    /** What the car wears. The ram bar is the only upgrade that shows. */
    dress(look: Look, build: Build = STOCK) {
      actors.dress(look, build);
      // Behind a menu there is no next frame to show it in.
      if (!running && !stand) render(state, 0, 0);
    },
    /** Parks the car in the garage light, or puts the road back. Not during a run. */
    garage(open: boolean) {
      if (running || open === !!stand) return;
      cancelAnimationFrame(raf);
      last = 0;
      budget.reset();
      composite?.reset();
      stand = open ? showroom() : null;
      if (open) raf = requestAnimationFrame(browse);
      else render(state, 0, 0);
    },
    inspect(spot: Spot) {
      stand?.look(spot);
    },
    orbit(round: number, up: number) {
      stand?.orbit(round, up);
    },
    zoom(by: number) {
      stand?.zoom(by);
    },
    /** The run just driven, for the player to keep. */
    recording(): Ghost | null {
      return recorder?.finish(state) ?? null;
    },
    cycle() {
      view = nextView(view);
    },
    lookBack(on: boolean, side = 0) {
      rear = on;
      glance.aim(side);
    },
    get practicing() {
      return practice !== null;
    },
    practice() {
      if (running) pause();
      if (!practice) savedView = view;
      view = 0;
      practice = practiceSession();
      state = practice.state;
      tape = ghostLine = recorder = null;
      report.clear();
      resetMotion();
      resume();
      return practice.cue;
    },
    /** With a build it is a Takedown run, without one the classic chase. */
    play(
      restart: boolean,
      mode: Mode = state.mode,
      best: Ghost | null = null,
      build?: Build | null,
      seed?: number,
    ) {
      review?.close();
      if (running) pause();
      if (stand) {
        cancelAnimationFrame(raf);
        stand = null;
      }
      if (restart) {
        if (practice) view = savedView;
        practice = null;
        report.clear();
        const start =
          settings.event === "rush" ? newRush : settings.event === "duel" ? newDuel : newRun;
        state = start(mode, settings.helicopter, build ?? undefined, settings.dry, seed);
        resetMotion();
        recorder = ghostRecorder(mode);
        recorder.record(state);
        tape = state.takedown && typeof structuredClone === "function" ? replayTape(state) : null;
        ghostLine = best ? ghostPlayer(best) : null;
      }
      resume();
    },
  };
}
