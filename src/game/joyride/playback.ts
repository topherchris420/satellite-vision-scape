import { measurements } from "./inspectMetrics";
import { Vector3, type PerspectiveCamera } from "three";
import { CONTAINERS, groundHeight, path, rightEdge } from "./course";
import { over } from "./director";
import type { JoyrideState } from "./model";
import type { Film, FilmFrame } from "./movie";
import type { ReplayTape } from "./replay";

const close = { name: "Wheel height", azimuth: -1.08, elevation: 0.035, distance: 5.35 };
const angles = [
  { name: "Trackside", azimuth: -0.53, elevation: 0.12, distance: 9.7 },
  { name: "Follow", azimuth: Math.PI + 0.35, elevation: 0.24, distance: 10.6 },
  { name: "High angle", azimuth: Math.PI * 0.68, elevation: 0.85, distance: 11.2 },
  close,
];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Follow the driver into a contact and then the deforming safety cell.
 * Camera controls stay confined to the fictional course. No free flight. */
export function replayCamera() {
  const target = new Vector3();
  let view = 0,
    azimuth = 0,
    elevation = 0,
    zoom = 1;
  let lift = 0;

  function select(n: number) {
    view = n % angles.length;
    ({ azimuth, elevation } = angles[view]);
    zoom = 1;
    lift = 0;
  }
  select(0);

  return {
    inspect: false,
    get name() {
      return angles[view].name;
    },
    cycle() {
      select(view + 1);
    },
    orbit(x: number, y: number) {
      azimuth -= x * Math.PI * 2;
      elevation = clamp(elevation + y * 2, -0.035, 1.14);
    },
    zoom(by: number) {
      zoom = clamp(zoom * Math.exp(by), 0.68, 1.45);
    },
    frame(camera: PerspectiveCamera, r: JoyrideState, subject: number, offset: number, dt: number) {
      const w = r.takedown!.wrecks.find((wreck) => wreck.id === subject);
      const k = w ? clamp((offset + 0.03) / 0.3, 0, 1) : 0;
      const mix = this.inspect && w ? 1 : k * k * (3 - 2 * k);
      const car = r.car;
      path(car.s, car.x, car.y + 0.86, target);
      let s = car.s,
        x = car.x;
      if (w) {
        target.lerp(w.body.p, mix);
        s += mix * (w.body.s - s);
        x += mix * (w.x - x);
      }
      // Look across the axle line. Low, long-lens framing exposes runout
      // and broken links without mounting the listener on a spinning hub.
      const low = angles[view] === close;
      // Keep enough space for a truck and bring portrait crops farther back.
      const portrait = Math.max(0, 1 - camera.aspect);
      const distance =
        angles[view].distance * zoom * (this.inspect && !low ? 0.77 : 1) +
        portrait * (this.inspect || low ? 6 : 5) +
        (w?.kind === "truck" ? (low ? 3 : 1.6) * mix : 0);
      const along = s + Math.cos(azimuth) * Math.cos(elevation) * distance;
      const across = clamp(
        x + Math.sin(azimuth) * Math.cos(elevation) * distance,
        -6.95,
        rightEdge(along) - 0.65,
      );
      const eye = camera.position;
      const high = target.y + Math.sin(elevation + (this.inspect ? 0.16 : 0)) * distance;
      path(along, across, Math.max(groundHeight(along, across) + (low ? 0.46 : 1.12), high), eye);
      for (const b of CONTAINERS)
        if (Math.abs(b.s - along) < b.length + 0.55 && Math.abs(b.x - across) < b.width + 0.55)
          eye.y = Math.max(eye.y, 3.25);
      // At a rail a lateral orbit runs out of road. Raise the camera instead.
      const flat = Math.hypot(eye.x - target.x, eye.z - target.z);
      const min = low ? (w?.kind === "truck" ? 5.5 : 3.85) : 6;
      if (flat < min - (low ? 0 : 1))
        eye.y = Math.max(eye.y, target.y + Math.sqrt(min * min - flat * flat));
      const up = over(r, eye, w) - eye.y;
      lift = dt ? Math.max(up, lift * Math.exp(-dt * 5)) : up;
      eye.y += lift;
      camera.lookAt(target);
      camera.fov = (low ? 39 : 49) + 30 * portrait;
      camera.updateProjectionMatrix();
      return eye.distanceTo(target);
    },
  };
}

interface Transport {
  draw(
    state: JoyrideState,
    camera: ReturnType<typeof replayCamera>,
    id: number,
    offset: number,
    lapse: number,
    dt: number,
    seek: boolean,
    still: boolean,
    film?: FilmFrame,
  ): HTMLCanvasElement;
  photo(): Promise<Blob>;
  film(): Film;
  sound(playing: boolean): void;
  end(): void;
  fail(): void;
}

/** One animation loop for a selected shot. When frozen, only paint on demand. */
export function playback(tape: ReplayTape, transport: Transport, reducedMotion: boolean) {
  const lens = replayCamera();
  let index = tape.best();
  let shot = tape.open(index);
  let time = 0,
    last: number | null = null,
    rate = reducedMotion ? 1 : 0.5;
  let playing = true,
    jump = true,
    closed = false,
    raf = 0;
  let encoding: AbortController | null = null;
  let progress = 0;
  let report: ReturnType<typeof measurements> | null = null;

  function read() {
    return {
      index,
      count: tape.clips.length,
      shot: shot.clip,
      inspect: lens.inspect,
      report,
      duration: shot.duration,
      impact: shot.impact,
      time,
      playing,
      rate,
      angle: lens.name,
      exporting: encoding ? progress : null,
    };
  }
  let notify: ((current: ReturnType<typeof read>) => void) | undefined;
  let capture: { resolve: (frame: Blob) => void; reject: (error: Error) => void } | null = null;
  function draw() {
    if (closed || raf || encoding) return;
    raf = requestAnimationFrame(frame);
  }
  function frame(now: number) {
    raf = 0;
    if (closed || encoding) return;
    const dt = last === null ? 0 : Math.min(0.18, (now - last) / 1000);
    last = now;
    const lapse = playing && !jump ? Math.min(shot.duration - time, dt * rate) : 0;
    time += lapse;
    try {
      const state = shot.seek(time);
      const focus = lens.inspect && state.takedown?.wrecks.find((w) => w.id === shot.clip.subject);
      report = focus ? measurements(focus.frame) : null;
      transport.draw(
        state,
        lens,
        shot.clip.subject,
        time - shot.impact,
        lapse,
        dt,
        jump,
        !playing || time >= shot.duration || !!capture,
      );
      if (capture) {
        const request = capture;
        capture = null;
        void transport.photo().then(request.resolve, request.reject);
      }
    } catch (e) {
      console.error(e);
      close();
      transport.fail();
      return;
    }
    jump = false;
    if (time >= shot.duration) {
      playing = false;
      transport.sound(false);
    }
    notify?.(read());
    if (playing) draw();
  }
  function toggle(on = !playing) {
    if (closed || encoding) return;
    if (on && time >= shot.duration) {
      time = 0;
      jump = true;
    }
    playing = on;
    last = null;
    transport.sound(on);
    draw();
  }
  function close() {
    if (closed) return;
    closed = true;
    encoding?.abort();
    cancelAnimationFrame(raf);
    capture?.reject(new Error("Replay closed"));
    capture = null;
    transport.end();
  }
  function returnToFrame() {
    encoding = null;
    jump = true;
    draw();
  }
  async function movie() {
    if (closed || capture || encoding) throw new Error("Camera not available");
    const control = new AbortController();
    encoding = control;
    progress = 0;
    playing = false;
    last = null;
    cancelAnimationFrame(raf);
    raf = 0;
    transport.sound(false);
    notify?.(read());
    try {
      const film = transport.film();
      const copy = tape.open(index);
      const { makeMovie } = await import("./movie");
      return await makeMovie(
        film,
        copy.duration,
        rate,
        (output, at, lapse, dt) =>
          transport.draw(
            copy.seek(at),
            lens,
            copy.clip.subject,
            at - copy.impact,
            lapse,
            dt,
            at === 0,
            false,
            output,
          ),
        (percent) => {
          if (encoding === control && percent !== progress && !closed) {
            progress = percent;
            notify?.(read());
          }
        },
        control.signal,
      );
    } catch (error) {
      if (!control.signal.aborted) throw error;
    } finally {
      if (encoding === control) returnToFrame();
    }
  }
  draw();
  return {
    read,
    close,
    toggle,
    movie,
    inspect() {
      if (closed || encoding) return;
      lens.inspect = !lens.inspect;
      if (lens.inspect && time < shot.impact) {
        time = Math.min(shot.duration, shot.impact + 0.12);
        jump = true;
        toggle(false);
      } else draw();
    },
    canRecord:
      typeof VideoEncoder !== "undefined" &&
      (!transport.film().mix ||
        (typeof AudioEncoder !== "undefined" && typeof OfflineAudioContext !== "undefined")),
    cancelMovie() {
      if (!encoding) return;
      encoding.abort();
      returnToFrame();
    },
    photo() {
      return new Promise<Blob>((resolve, reject) => {
        if (closed || capture || encoding) return reject(new Error("Camera not available"));
        capture = { resolve, reject };
        toggle(false);
      });
    },
    listen(fn?: typeof notify) {
      notify = fn;
      // A frozen first frame may finish before the controls subscribe.
      notify?.(read());
    },
    redraw: draw,
    next(direction: number) {
      if (closed || encoding) return;
      index = (index + direction + tape.clips.length) % tape.clips.length;
      shot = tape.open(index);
      time = 0;
      jump = true;
      toggle(true);
    },
    scrub(seconds: number) {
      if (closed || encoding) return;
      time = clamp(seconds, 0, shot.duration);
      jump = true;
      toggle(false);
    },
    speed() {
      if (closed || encoding) return;
      rate = rate === 1 ? 0.25 : rate * 2;
      draw();
    },
    cycle() {
      if (closed || encoding) return;
      lens.cycle();
      draw();
    },
    orbit(x: number, y: number) {
      if (closed || encoding) return;
      lens.orbit(x, y);
      draw();
    },
    zoom(by: number) {
      if (closed || encoding) return;
      lens.zoom(by);
      draw();
    },
  };
}

export type Playback = ReturnType<typeof playback>;
