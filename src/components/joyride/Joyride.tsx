import { JoyrideFilmLinks } from "@/components/joyride/JoyrideFilms";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  Music,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import type { JoyrideState } from "@/game/joyride/model";
import type { Runtime } from "@/game/joyride/runtime";
import { LIMIT } from "@/game/joyride/simulation";
import { instruments } from "./instruments";
import "./joyride.css";

const bestKey = "pine-gap.joyride.best.v1";
type Screen =
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  | "error"
  | Exclude<JoyrideState["status"], "running">;
type Action = "left" | "right" | "gas" | "brake" | "nitro" | "drift" | "rear";
const actions: Record<string, Action> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  ArrowUp: "gas",
  KeyW: "gas",
  ArrowDown: "brake",
  KeyS: "brake",
  Space: "drift",
  ShiftLeft: "nitro",
  ShiftRight: "nitro",
  KeyV: "rear",
};

export function Joyride() {
  const canvas = useRef<HTMLCanvasElement>(null),
    hud = useRef<HTMLCanvasElement>(null);
  const stats = useRef<HTMLOutputElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const buttons = useRef(new Map<string, Action>());
  const [screen, setScreen] = useState<Screen>("loading");
  const current = useRef<Screen>("loading");
  const [touch, setTouch] = useState(false);
  const auto = useRef(false);
  const showFps = useRef(false);
  const [fpsVisible, setFpsVisible] = useState(false);
  const toggleFps = useCallback(() => {
    showFps.current = !showFps.current;
    setFpsVisible(showFps.current);
  }, []);
  const [sound, setSound] = useState(true),
    [music, setMusic] = useState(true);
  const [best, setBest] = useState(0);
  const [result, setResult] = useState<JoyrideState | null>(null);

  function show(next: Screen) {
    current.current = next;
    setScreen(next);
  }
  const play = useCallback((restart: boolean) => {
    if (!runtime.current || current.current === "error") return;
    buttons.current.clear();
    if (restart) setResult(null);
    show("playing");
    runtime.current.play(restart);
  }, []);
  const pause = useCallback(() => {
    if (current.current !== "playing") return;
    runtime.current?.pause();
    buttons.current.clear();
    show("paused");
  }, []);
  function enableTouch(on: boolean) {
    auto.current = on;
    setTouch(on);
  }

  useEffect(() => {
    let alive = true;
    enableTouch(matchMedia("(any-pointer:coarse)").matches);
    let high = 0;
    try {
      high = Number(localStorage.getItem(bestKey)) || 0;
      setBest(high);
    } catch {
      /* storage is optional */
    }
    const surface = canvas.current!;
    const held = buttons.current;
    function input() {
      const down = new Set(held.values());
      runtime.current?.lookBack(down.has("rear"));
      return {
        throttle: down.has("gas") || (auto.current && !down.has("brake")),
        brake: down.has("brake"),
        steer: Number(down.has("right")) - Number(down.has("left")),
        boost: down.has("nitro"),
        handbrake: down.has("drift"),
      };
    }
    function present(state: JoyrideState, view: string, fps: number) {
      if (!alive) return;
      instruments(hud.current!, state, auto.current, view, showFps.current ? fps : undefined);
      const value =
        Math.round(state.car.speed * 3.6) +
        " km/h · " +
        state.stars +
        " stars · " +
        Math.floor(state.score) +
        " points · " +
        state.jumps +
        " jumps · " +
        Math.floor(state.driftPoints) +
        " drift points · " +
        view;
      if (stats.current && stats.current.value !== value) stats.current.value = value;
      if (state.status === "running") return;
      if (state.status === "escaped" && Math.floor(state.score) > high) {
        high = Math.floor(state.score);
        setBest(high);
        try {
          localStorage.setItem(bestKey, String(high));
        } catch {
          /* private browsing */
        }
      }
      setResult(state);
      show(state.status);
    }
    function fail() {
      if (!alive) return;
      runtime.current?.pause();
      show("error");
    }
    surface.addEventListener("webglcontextlost", fail);
    void import("@/game/joyride/runtime")
      .then(async ({ createRuntime }) => {
        if (!alive) return;
        const game = await createRuntime(surface, input, present, fail);
        if (!alive || current.current === "error") {
          game.dispose();
          return;
        }
        runtime.current = game;
        show("ready");
      })
      .catch(fail);
    function key(e: KeyboardEvent) {
      if (e.type === "keyup") {
        held.delete(e.code);
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const running = current.current === "playing";
      if (
        !running &&
        e.code === "Enter" &&
        !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)
      ) {
        play(current.current !== "paused");
        return;
      }
      if (e.code === "KeyF" && !e.repeat) toggleFps();
      if (e.code === "KeyR" && !e.repeat) {
        play(true);
        return;
      }
      if (e.code === "Escape" || e.code === "KeyP") {
        if (e.repeat) return;
        if (running) pause();
        else if (current.current === "paused") play(false);
        return;
      }
      if (!running) return;
      if (e.code === "KeyC" && !e.repeat) runtime.current?.cycle();
      if (actions[e.code]) {
        e.preventDefault();
        held.set(e.code, actions[e.code]);
      }
    }
    function visibility() {
      if (document.hidden) pause();
    }
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      alive = false;
      surface.removeEventListener("webglcontextlost", fail);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", visibility);
      held.clear();
      runtime.current?.dispose();
      runtime.current = null;
    };
  }, [pause, play, toggleFps]);

  function hold(action: Action) {
    function release(e: PointerEvent<HTMLButtonElement>) {
      buttons.current.delete("touch" + e.pointerId);
    }
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        buttons.current.set("touch" + e.pointerId, action);
      },
      onLostPointerCapture: release,
      onPointerCancel: release,
      onPointerUp: release,
    };
  }
  const playing = screen === "playing",
    paused = screen === "paused";
  const performance =
    fpsVisible && (paused || result) ? runtime.current?.performanceSummary() : null;
  const title = paused
    ? "Paused"
    : screen === "escaped"
      ? "Pursuit evaded"
      : screen === "busted"
        ? "Busted"
        : screen === "timeout"
          ? "Lockdown"
          : "Pine Gap";
  return (
    <main className={"joy " + (playing ? "joy-live" : "")}>
      <canvas
        ref={canvas}
        className="joy-surface"
        aria-label="White Mustang on a fictional Pine Gap stunt course"
      />
      <canvas ref={hud} className="joy-surface" aria-hidden="true" />
      <output ref={stats} className="sr-only" aria-live="off" />
      {playing ? (
        <div className="joy-controls" onContextMenu={(e) => e.preventDefault()}>
          <div className="joy-tools">
            <button aria-label="Pause" title="Pause (Esc)" onClick={pause}>
              <Pause />
            </button>
            <button
              aria-label="Change camera"
              title="Camera (C)"
              onClick={() => runtime.current?.cycle()}
            >
              <Camera />
            </button>
            <button aria-label="Hold for rear view" title="Look back (V)" {...hold("rear")}>
              <Eye />
            </button>
          </div>
          {touch && (
            <div className="joy-pedals">
              <button aria-label="Steer left" {...hold("left")}>
                <ChevronLeft />
              </button>
              <button aria-label="Steer right" {...hold("right")}>
                <ChevronRight />
              </button>
              <button {...hold("brake")}>Brake</button>
              <button {...hold("drift")}>Drift</button>
              <button {...hold("nitro")}>
                <Zap size={15} />
                Nitro
              </button>
            </div>
          )}
        </div>
      ) : (
        <section className={"joy-menu " + (paused || result ? "joy-overlay" : "")}>
          <div className="joy-nav">
            <a href="/">
              <ArrowLeft size={17} /> Pine Gap
            </a>
            <button aria-pressed={fpsVisible} title="Frame rate (F)" onClick={toggleFps}>
              FPS
            </button>
            <button onClick={() => enableTouch(!touch)} aria-pressed={touch}>
              Touch {touch ? "on" : "off"}
            </button>
            <button
              aria-label="Music"
              title="Music"
              aria-pressed={music}
              onClick={() => {
                runtime.current?.audio.setMusic(!music);
                setMusic(!music);
              }}
              disabled={!runtime.current}
            >
              <Music size={17} />
            </button>
            <button
              aria-label="Sound"
              title="Sound"
              aria-pressed={sound}
              onClick={() => {
                runtime.current?.audio.setSound(!sound);
                setSound(!sound);
              }}
              disabled={!runtime.current}
            >
              {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
          </div>
          <div className="joy-content">
            <div className="joy-kicker">
              <i /> {result || paused ? "Pine Gap  /  Joyride" : "Fictional stunt course"}
            </div>
            <h1 className={result || paused ? "joy-outcome" : ""}>
              {title}
              {!result && !paused && <span>Joyride</span>}
            </h1>
            {result ? (
              <div className="joy-summary">
                <p>
                  {screen === "busted"
                    ? "They boxed you in. Use nitrous to pull away."
                    : screen === "timeout"
                      ? "Time ran out. Save a boost for the straights."
                      : "You beat the lockdown. Can you top that score?"}
                </p>
                <div>
                  <b>{Math.floor(result.score).toLocaleString("en-US")} pts</b>{" "}
                  {result.elapsed.toFixed(2)} s · {result.jumps}/3 jumps
                </div>
                <p>
                  Best jump {Math.round(result.bestJump)} m · Longest drift{" "}
                  {Math.floor(result.longestDrift)} m ·{" "}
                  {Math.floor(result.driftPoints).toLocaleString("en-US")} drift pts
                </p>
              </div>
            ) : (
              <>
                <h2>Three roadblocks. {LIMIT} seconds.</h2>
                <p>
                  Take a hard turn at speed to slide. Countersteer to catch it. Drift to refill
                  nitrous, then boost over the cruisers.
                </p>
              </>
            )}
            {performance && (
              <div className="joy-fps" aria-label="Frame timing">
                <b>{performance.fps.toFixed(1)} FPS average</b> · {performance.seconds.toFixed(1)} s
                · {performance.frames} frames
                <br />
                {Math.round(performance.withinBudget * 100)}% within 20 ms · 95th percentile{" "}
                {performance.p95 > 1000 ? ">1000" : performance.p95} ms
                <br />
                {performance.graphics} · Last frame {performance.width} × {performance.height}
              </div>
            )}
            <div className="joy-cta">
              {screen === "error" ? (
                <>
                  <button onClick={() => location.reload()}>Reload</button>
                  <p role="alert">Couldn’t start the course. Check WebGL 2 and your connection.</p>
                </>
              ) : (
                <>
                  <button disabled={screen === "loading"} onClick={() => play(!paused)}>
                    {screen === "loading"
                      ? "Loading Mustang…"
                      : paused
                        ? "Resume"
                        : result
                          ? "Run it back"
                          : "Start pursuit"}
                    <ChevronRight />
                  </button>
                  {paused ? (
                    <button className="joy-restart" onClick={() => play(true)}>
                      <RotateCcw size={16} /> Restart
                    </button>
                  ) : (
                    best > 0 && (
                      <strong>
                        Best escape
                        <br />
                        {best.toLocaleString("en-US")} pts
                      </strong>
                    )
                  )}
                </>
              )}
            </div>
            {!paused && !result && <JoyrideFilmLinks />}
            {touch ? (
              <p className="joy-keys">
                Auto gas is on. Hold Drift in a turn to slide. Tap the camera for chase, hood,
                cockpit or wide.
              </p>
            ) : (
              <p className="joy-keys">
                <kbd>WASD</kbd> / arrows to drive · <kbd>Shift</kbd> nitro · <kbd>Space</kbd> + turn
                to drift
                <br />
                <kbd>C</kbd> chase / hood / cockpit / wide · Hold <kbd>V</kbd> to look back
                <br />
                <kbd>F</kbd> FPS · <kbd>Esc</kbd> pause · <kbd>R</kbd> retry
              </p>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
