import { JoyrideFilmLinks } from "@/components/joyride/JoyrideFilms";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Eye,
  Flag,
  LoaderCircle,
  Music,
  Pause,
  RotateCcw,
  Settings2,
  Wrench,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import type { JoyrideState } from "@/game/joyride/model";
import type { Runtime } from "@/game/joyride/runtime";
import type { Playback } from "@/game/joyride/playback";
import { medalsFor, type ChallengeId } from "@/game/joyride/challenges";
import type { Cut } from "@/game/joyride/director";
import {
  newGarage,
  parseGarage,
  payout,
  STOCK,
  tuned,
  type Garage as Owned,
} from "@/game/joyride/garage";
import { activePad, combine, padReader, rumble, type PadAction } from "@/game/joyride/gamepad";
import { parseGhost } from "@/game/joyride/ghost";
import { FILM_GHOST, filmGrid } from "@/game/joyride/filmRace";
import {
  blank,
  boardFor,
  boardOf,
  BOARDS,
  ghostKey,
  improve,
  readBest,
  recordKey,
  type Best,
  type Board,
} from "@/game/joyride/records";
import { RULES } from "@/game/joyride/rules";
import { defaults, restore, type Settings } from "@/game/joyride/settings";
import { Garage } from "./Garage";
import { Replay } from "./Replay";
import { duelGap, instruments } from "./instruments";
import { JoyrideOptions } from "./JoyrideOptions";
import "./joyride.css";
import "./menu.css";
import { Events, Difficulty, Briefing, CourseProfile, FilmTarget } from "./RaceMenu";

const settingsKey = "pine-gap.joyride.settings.v1";
const garageKey = "pine-gap.joyride.garage.v1";
const eachBoard = (best: (on: Board) => Best) =>
  Object.fromEntries(BOARDS.map((on) => [on, best(on)])) as Record<Board, Best>;
/** Storage is optional: private browsing, a full quota or a blocked frame. */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* the run still counts, it is just not remembered */
  }
}

const count = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);

/** What the car is built to in this event. Null is the classic chase, which has no upgrades. */
const buildFor = ({ event, stock }: Settings, garage: Owned) =>
  event === "pursuit" ? null : stock ? STOCK : garage.build;
const boardIn = (settings: Settings, garage: Owned) => {
  const build = buildFor(settings, garage);
  return boardFor(
    settings.mode,
    settings.helicopter,
    settings.event,
    !!build && tuned(build),
    settings.dry,
  );
};
interface Outcome {
  run: JoyrideState;
  /** The fastest escape before this one, if there was one. */
  previous: number;
  fresh: ChallengeId[];
  /** Money made. */
  paid: number;
}
type Screen =
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  | "error"
  | Exclude<JoyrideState["status"], "running">;
type Action =
  | "left"
  | "right"
  | "gas"
  | "brake"
  | "nitro"
  | "drift"
  | "rear"
  | "lookLeft"
  | "lookRight"
  | "ramLeft"
  | "ramRight";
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
  KeyZ: "lookLeft",
  KeyX: "lookRight",
  KeyQ: "ramLeft",
  KeyE: "ramRight",
};

export function Joyride({ filmRace = false }: { filmRace?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    output = useRef<HTMLCanvasElement>(null),
    hud = useRef<HTMLCanvasElement>(null);
  const stats = useRef<HTMLOutputElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const buttons = useRef(new Map<string, Action>());
  const tapped = useRef(0);
  const glance = useRef({ id: -1, start: 0, value: 0 });
  const [screen, setScreen] = useState<Screen>("loading");
  const [loading, setLoading] = useState("Loading game");
  const current = useRef<Screen>("loading");
  const [touch, setTouch] = useState(false);
  const auto = useRef(false);
  const showFps = useRef(false);
  const [fpsVisible, setFpsVisible] = useState(false);
  const toggleFps = useCallback(() => {
    showFps.current = !showFps.current;
    setFpsVisible(showFps.current);
  }, []);
  const [settings, setSettings] = useState<Settings>(() =>
    filmRace ? filmGrid(defaults()) : defaults(),
  );
  const preferences = useRef(settings);
  const chosen = useRef(settings);
  const [restored, setRestored] = useState(false);
  const [options, setOptions] = useState(false);
  const [garage, setGarage] = useState(newGarage);
  const owned = useRef(garage);
  const [inGarage, setInGarage] = useState(false);
  const [watching, setWatching] = useState<Playback | null>(null);
  const replay = useRef<Playback | null>(null);
  const closeReplay = useCallback(() => {
    replay.current?.close();
    replay.current = null;
    setWatching(null);
  }, []);
  const watch = () => {
    const player = runtime.current?.replay();
    if (!player) return;
    replay.current = player;
    setWatching(player);
  };
  /** The options or the garage are open. */
  const panel = useRef(false);
  const [pad, setPad] = useState(false);
  const menu = useRef<HTMLElement>(null);
  const [records, setRecords] = useState(() => eachBoard(blank));
  const kept = useRef(records);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const result = outcome?.run ?? null;
  const { sound, music, mode, event } = settings;
  const fighting = event !== "pursuit";
  const graphics = settings.graphics + (settings.webgpu ? "-gpu" : "-gl");
  const best = records[boardIn(settings, garage)];

  function show(next: Screen) {
    current.current = next;
    setScreen(next);
  }
  const play = useCallback(
    (restart: boolean) => {
      if (!runtime.current || current.current === "error") return;
      buttons.current.clear();
      tapped.current = 0;
      glance.current = { id: -1, start: 0, value: 0 };
      if (restart) setOutcome(null);
      panel.current = false;
      setOptions(false);
      setInGarage(false);
      show("playing");
      if (restart) {
        const { mode } = chosen.current;
        const build = buildFor(chosen.current, owned.current);
        const rival = filmRace
          ? FILM_GHOST
          : parseGhost(read(ghostKey(boardIn(chosen.current, owned.current))), mode);
        // The clock starts at once, so put the car back in its own clothes first.
        runtime.current.dress(owned.current.look, build ?? STOCK);
        runtime.current.play(true, mode, rival, build);
      } else runtime.current.play(false);
    },
    [filmRace],
  );
  const change = useCallback(
    <K extends keyof Settings>(key: K, value: Settings[K]) => {
      // The film's fixed race settings and temporary ghost never replace the player's setup.
      const changed = { ...chosen.current, [key]: value };
      const next = filmRace ? filmGrid(changed) : changed;
      chosen.current = next;
      setSettings(next);
      if (!filmRace || key !== "ghost") {
        preferences.current = { ...preferences.current, [key]: value };
        write(settingsKey, JSON.stringify(preferences.current));
      }
      // A different graphics path is a new renderer, built by the effect below.
      if (key !== "graphics" && key !== "webgpu") runtime.current?.configure(next);
    },
    [filmRace],
  );
  const toggleOptions = useCallback((on: boolean) => {
    panel.current = on;
    setOptions(on);
  }, []);
  const keepGarage = useCallback((next: Owned) => {
    owned.current = next;
    setGarage(next);
    write(garageKey, JSON.stringify(next));
  }, []);
  const toggleGarage = useCallback((on: boolean) => {
    panel.current = on;
    setOptions(false);
    setInGarage(on);
    const build = buildFor(chosen.current, owned.current);
    if (!on) runtime.current?.dress(owned.current.look, build ?? STOCK);
  }, []);
  const pause = useCallback(() => {
    if (current.current !== "playing") return;
    runtime.current?.pause();
    glance.current.id = -1;
    glance.current.value = 0;
    buttons.current.clear();
    show("paused");
  }, []);
  function leaveRun() {
    if (current.current !== "paused") return;
    runtime.current?.abandon();
    show("ready");
    menu.current?.scrollTo(0, 0);
  }
  function enableTouch(on: boolean) {
    auto.current = on;
    setTouch(on);
  }

  useEffect(() => {
    // Read storage once, before the renderer is built from it.
    const base = defaults(matchMedia("(prefers-reduced-motion: reduce)").matches);
    preferences.current = restore(read(settingsKey), base);
    chosen.current = filmRace ? filmGrid(preferences.current) : preferences.current;
    kept.current = eachBoard((on) => readBest(on, read));
    owned.current = parseGarage(read(garageKey));
    setGarage(owned.current);
    setSettings(chosen.current);
    setRecords(kept.current);
    enableTouch(matchMedia("(any-pointer:coarse)").matches);
    setRestored(true);
  }, [filmRace]);

  useEffect(() => {
    if (!restored) return;
    let alive = true;
    show("loading");
    setLoading("Loading game");
    setOutcome(null);
    setInGarage(false);
    const surface = canvas.current!;
    const composite = output.current!;
    const held = buttons.current;
    const reader = padReader();
    let padInUse = false;
    /** Buttons do the same thing whether they are read by the race loop or by the menu. */
    function press(action: PadAction) {
      const player = replay.current;
      if (player) {
        if (action === "confirm") player.toggle();
        if (action === "pause" || action === "restart") {
          if (player.read().exporting !== null) player.cancelMovie();
          else closeReplay();
        }
        if (action === "camera") player.cycle();
        if (action === "previous" || action === "next") player.next(action === "previous" ? -1 : 1);
        return;
      }
      const now = current.current;
      if (now === "playing") {
        if (action === "pause") pause();
        else if (action === "restart") play(true);
        else if (action === "camera") runtime.current?.cycle();
        return;
      }
      if (action === "pause" && now === "paused") return play(false);
      if (action === "restart" && now !== "loading") return play(true);
      const items = [
        ...(menu.current?.querySelectorAll<HTMLElement>("button:enabled,a,input:enabled") ?? []),
      ];
      const at = items.indexOf(document.activeElement as HTMLElement);
      if (action === "previous" || action === "next") {
        const by = action === "next" ? 1 : -1;
        const to = at < 0 ? (by > 0 ? 0 : items.length - 1) : at + by;
        items[(to + items.length) % items.length]?.focus();
      } else if (action === "confirm") {
        reader.swallow();
        if (at >= 0) items[at].click();
        else if (now !== "loading" && now !== "error") play(now !== "paused");
      }
    }
    function poll() {
      const device = activePad();
      if (!device) {
        if (padInUse) {
          // The controller went to sleep or came unplugged. Do not drive on without it.
          padInUse = false;
          setPad(false);
          reader.reset();
          pause();
        }
        return null;
      }
      const frame = reader.read(device);
      if (frame.used && !padInUse) {
        padInUse = true;
        setPad(true);
      }
      for (const action of frame.pressed) press(action);
      return frame;
    }
    // The race loop polls once a frame. Between races a slower check is enough.
    const idle = window.setInterval(() => {
      if (current.current !== "playing" && !document.hidden) poll();
    }, 50);

    function input() {
      const down = new Set(held.values());
      const frame = poll();
      const look = Number(down.has("lookRight")) - Number(down.has("lookLeft"));
      runtime.current?.lookBack(
        down.has("rear") || !!frame?.rear,
        look || glance.current.value || frame?.glance || 0,
      );
      const keys = {
        throttle: down.has("gas"),
        brake: down.has("brake"),
        steer: Number(down.has("right")) - Number(down.has("left")),
        boost: down.has("nitro"),
        handbrake: down.has("drift"),
        ram: tapped.current || Number(down.has("ramRight")) - Number(down.has("ramLeft")),
      };
      tapped.current = 0;
      const both = frame ? combine(keys, frame.input) : keys;
      if ((auto.current || chosen.current.autoGas) && !both.brake) both.throttle = true;
      return both;
    }
    function present(
      state: JoyrideState,
      view: string,
      fps: number,
      gap?: number,
      cut?: Cut | null,
    ) {
      if (!alive) return;
      instruments(hud.current!, state, {
        touch: auto.current,
        pad: padInUse,
        view,
        fps: showFps.current ? fps : undefined,
        gap,
        filmRace,
        cut,
        settings: chosen.current,
      });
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
        (state.takedown
          ? count(state.takedown.log.length, "takedown", "takedowns") +
            " · " +
            count(state.takedown.crashes, "crash", "crashes") +
            " · "
          : "") +
        (state.takedown?.rush
          ? "Dome Rush · " + Math.ceil(Math.max(0, state.limit - state.elapsed)) + " s left · "
          : state.takedown?.duel
            ? "Duel · " + duelGap(state) + " · "
            : "") +
        view +
        (filmRace && gap !== undefined
          ? " · Film gap " + (gap < 0 ? "−" : "+") + Math.abs(gap).toFixed(2) + " s"
          : "");
      if (stats.current && stats.current.value !== value) stats.current.value = value;
      if (state.status === "running") return;
      const on = boardOf(state);
      const before = kept.current[on];
      const { record, fresh, fastest } = improve(before, state);
      if (state.status === "escaped") {
        kept.current = { ...kept.current, [on]: record };
        setRecords(kept.current);
        write(recordKey(on), JSON.stringify(record));
        if (fastest) write(ghostKey(on), JSON.stringify(runtime.current!.recording()));
      }
      const paid = payout(state);
      if (paid) keepGarage({ ...owned.current, cash: owned.current.cash + paid });
      setOutcome({ run: state, previous: before.time, fresh, paid });
      show(state.status);
    }
    function fail() {
      if (!alive) return;
      closeReplay();
      runtime.current?.pause();
      // The message is on the menu, so nothing may stand in front of it.
      panel.current = false;
      setOptions(false);
      setInGarage(false);
      show("error");
    }
    surface.addEventListener("webglcontextlost", fail);
    void import("@/game/joyride/runtime")
      .then(async ({ createRuntime }) => {
        if (!alive) return;
        const game = await createRuntime(
          surface,
          {
            async loading(stage) {
              if (alive) setLoading(stage);
              // Yield a paint before synchronous scene construction and shader
              // linking. Cancel obsolete builds when the player switches presets.
              await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0)));
              if (!alive) throw new DOMException("Course replaced", "AbortError");
            },
            input,
            present,
            feel(strong, weak, ms) {
              if (padInUse && chosen.current.rumble) rumble(activePad(), strong, weak, ms);
            },
            failed: fail,
          },
          chosen.current,
          composite,
        );
        if (!alive || current.current === "error") {
          game.dispose();
          return;
        }
        runtime.current = game;
        game.configure(chosen.current);
        const build = buildFor(chosen.current, owned.current);
        game.dress(owned.current.look, build ?? STOCK);
        show("ready");
      })
      .catch(fail);
    function key(e: KeyboardEvent) {
      if (e.type === "keyup") {
        held.delete(e.code);
        return;
      }
      if (replay.current) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // Letters typed on a number plate are not commands.
      const typing = e.target instanceof HTMLInputElement && e.target.type === "text";
      if (typing && e.code !== "Escape") return;
      const running = current.current === "playing";
      if (
        !running &&
        !panel.current &&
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
        if (panel.current) {
          toggleOptions(false);
          toggleGarage(false);
        } else if (running) pause();
        else if (current.current === "paused") play(false);
        return;
      }
      if (!running) return;
      if (!e.repeat) runtime.current?.audio.wake();
      if (e.code === "KeyC" && !e.repeat) runtime.current?.cycle();
      if (actions[e.code]) {
        e.preventDefault();
        if (!e.repeat && e.code === "KeyQ") tapped.current = -1;
        if (!e.repeat && e.code === "KeyE") tapped.current = 1;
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
      window.clearInterval(idle);
      surface.removeEventListener("webglcontextlost", fail);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", visibility);
      held.clear();
      runtime.current?.dispose();
      runtime.current = null;
    };
  }, [
    pause,
    play,
    toggleFps,
    toggleOptions,
    toggleGarage,
    keepGarage,
    closeReplay,
    restored,
    graphics,
    filmRace,
  ]);

  function hold(action: Action) {
    function release(e: PointerEvent<HTMLButtonElement>) {
      buttons.current.delete("touch" + e.pointerId);
    }
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        if (action === "ramLeft") tapped.current = -1;
        if (action === "ramRight") tapped.current = 1;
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
      ? result?.takedown?.duel
        ? "Duel won"
        : "Pursuit evaded"
      : screen === "outrun"
        ? "Outrun"
        : screen === "busted"
          ? "Busted"
          : screen === "timeout"
            ? "Lockdown"
            : screen === "wrecked"
              ? "Wrecked"
              : "Pine Gap";
  const startMenu = !paused && !result && !options;
  return (
    <main className={"joy " + (playing ? "joy-live" : "")}>
      <canvas
        key={graphics}
        ref={canvas}
        className="joy-surface"
        aria-label="Your Mustang on a fictional stunt road beside the domes of Pine Gap"
      />
      <canvas
        key={graphics + "-output"}
        ref={output}
        className="joy-surface joy-output"
        aria-hidden="true"
        hidden
      />
      <canvas ref={hud} className="joy-surface joy-hud" aria-hidden="true" />
      <output ref={stats} className="sr-only" aria-live="off" />
      {watching ? (
        <Replay player={watching} close={closeReplay} />
      ) : playing ? (
        <div
          className="joy-controls"
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget || e.button !== 0 || glance.current.id !== -1) return;
            glance.current = { id: e.pointerId, start: e.clientX, value: 0 };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const look = glance.current;
            if (e.pointerId !== look.id) return;
            const width = Math.min(225, e.currentTarget.clientWidth * 0.28);
            look.value = Math.max(-1, Math.min(1, (e.clientX - look.start) / width));
          }}
          onLostPointerCapture={(e) => {
            if (glance.current.id === e.pointerId) glance.current = { id: -1, start: 0, value: 0 };
          }}
        >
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
            <div className={"joy-pedals" + (fighting ? " joy-brawl" : "")}>
              <button aria-label="Steer left" {...hold("left")}>
                <ChevronLeft />
              </button>
              <button aria-label="Steer right" {...hold("right")}>
                <ChevronRight />
              </button>
              {fighting && (
                <>
                  <button aria-label="Ram left" className="joy-jab" {...hold("ramLeft")}>
                    <ChevronLeft size={17} /> Ram
                  </button>
                  <button aria-label="Ram right" className="joy-jab" {...hold("ramRight")}>
                    Ram <ChevronRight size={17} />
                  </button>
                </>
              )}
              <button {...hold("brake")}>Brake</button>
              <button {...hold("drift")}>Drift</button>
              <button {...hold("nitro")}>
                <Zap size={15} />
                Nitro
              </button>
            </div>
          )}
        </div>
      ) : inGarage && runtime.current ? (
        <Garage
          panel={menu}
          runtime={runtime.current}
          garage={garage}
          change={keepGarage}
          stock={settings.stock}
          setStock={(on) => change("stock", on)}
          close={() => toggleGarage(false)}
        />
      ) : (
        <section
          ref={menu}
          data-event={event}
          data-dry={fighting && settings.dry ? "" : undefined}
          className={
            "joy-menu " + (paused || result ? "joy-overlay" : startMenu ? "joy-start" : "")
          }
        >
          <div className="joy-nav">
            <a
              href={filmRace ? "/joyride" : "/"}
              aria-label={filmRace ? "All events" : "Back to Pine Gap"}
            >
              <ArrowLeft size={17} /> <span>{filmRace ? "All events" : "Pine Gap"}</span>
            </a>
            <button aria-pressed={fpsVisible} title="Frame rate (F)" onClick={toggleFps}>
              FPS
            </button>
            <button onClick={() => enableTouch(!touch)} aria-pressed={touch}>
              Touch {touch ? "on" : "off"}
            </button>
            <button aria-expanded={options} onClick={() => toggleOptions(!options)}>
              <Settings2 size={16} /> Options
            </button>
            <button
              aria-label="Music"
              title="Music"
              aria-pressed={music}
              onClick={() => change("music", !music)}
            >
              <Music size={17} />
            </button>
            <button
              aria-label="Sound"
              title="Sound"
              aria-pressed={sound}
              onClick={() => change("sound", !sound)}
            >
              {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
          </div>
          {options ? (
            <JoyrideOptions
              settings={settings}
              change={change}
              running={paused}
              filmRace={filmRace}
              close={() => toggleOptions(false)}
            />
          ) : (
            <div className="joy-content">
              <div className="joy-kicker">
                <i /> {result || paused ? "Pine Gap  /  Joyride" : "Northern Territory / Australia"}
              </div>
              <h1 className={result || paused ? "joy-outcome" : ""}>
                {title}
                {!result && !paused && <span>Joyride</span>}
              </h1>
              {startMenu && !filmRace && <Events settings={settings} change={change} />}
              {filmRace && <FilmTarget run={result} />}
              {outcome ? (
                <Summary outcome={outcome} filmRace={filmRace} />
              ) : (
                <Briefing settings={settings} touch={touch} pad={pad} filmRace={filmRace} />
              )}
              {startMenu && !filmRace && <Difficulty settings={settings} change={change} />}
              {performance && (
                <div className="joy-fps" aria-label="Frame timing">
                  <b>{performance.fps.toFixed(1)} FPS average</b> · {performance.seconds.toFixed(1)}{" "}
                  s · {performance.frames} frames
                  <br />
                  {Math.round(performance.withinBudget * 100)}% within 20 ms · 95th percentile{" "}
                  {performance.p95 > 1000 ? ">1000" : performance.p95} ms
                  <br />
                  {performance.graphics} · Last frame {performance.width} × {performance.height}
                  <br />
                  {performance.audio}
                </div>
              )}
              <div className="joy-cta">
                {screen === "error" ? (
                  <>
                    <button onClick={() => location.reload()}>Reload</button>
                    <p role="alert">
                      Couldn’t start the course. Check WebGL 2 and your connection.
                    </p>
                  </>
                ) : (
                  <>
                    <button
                      aria-live="polite"
                      disabled={screen === "loading"}
                      onClick={() => play(!paused)}
                    >
                      {screen === "loading"
                        ? loading + "…"
                        : paused
                          ? "Resume"
                          : outcome && boardOf(outcome.run) === boardIn(settings, garage)
                            ? "Run it back"
                            : filmRace
                              ? "Race the film"
                              : event === "rush"
                                ? "Start Dome Rush"
                                : event === "duel"
                                  ? "Start duel"
                                  : fighting
                                    ? "Start takedown"
                                    : "Start pursuit"}
                      {screen === "loading" ? (
                        <LoaderCircle className="joy-loader" size={18} />
                      ) : (
                        <ChevronRight />
                      )}
                    </button>
                    {(paused || result) && runtime.current?.hasReplay && (
                      <button className="joy-restart" onClick={watch}>
                        <Clapperboard size={16} /> Crash replay
                      </button>
                    )}
                    {!paused && !filmRace && (
                      <button
                        className="joy-restart"
                        disabled={screen === "loading"}
                        onClick={() => toggleGarage(true)}
                      >
                        <Wrench size={16} /> Garage
                        <b>${garage.cash.toLocaleString("en-US")}</b>
                      </button>
                    )}
                    {filmRace && !paused && (
                      <a className="joy-screening" href="/joyride?watch=rush">
                        <Clapperboard size={16} /> Watch film
                      </a>
                    )}
                    {paused ? (
                      <>
                        <button className="joy-restart" onClick={() => play(true)}>
                          <RotateCcw size={16} /> Restart
                        </button>
                        <button
                          className="joy-restart"
                          onClick={leaveRun}
                          title="Leave this run without banking its earnings"
                        >
                          <Flag size={16} /> {filmRace ? "Exit run" : "Exit to events"}
                        </button>
                      </>
                    ) : (
                      best.time > 0 && (
                        <strong>
                          Best {mode} · {best.time.toFixed(2)} s ·{" "}
                          {best.score.toLocaleString("en-US")} pts · {best.medals.length}/
                          {medalsFor(fighting).length} medals
                        </strong>
                      )
                    )}
                  </>
                )}
              </div>
              {outcome && (
                <>
                  <Medals outcome={outcome} medals={records[boardOf(outcome.run)].medals} />
                  {!filmRace && <Events settings={settings} change={change} />}
                  {!filmRace && <Difficulty settings={settings} change={change} />}
                </>
              )}
              {pad ? (
                <p className="joy-keys">
                  <kbd>RT</kbd> gas · <kbd>LT</kbd> brake · <kbd>A</kbd> or <kbd>RB</kbd> nitro ·{" "}
                  <kbd>B</kbd> + turn to drift
                  <br />
                  <kbd>Y</kbd> camera · Hold <kbd>LB</kbd> to look back · <kbd>Menu</kbd> pause ·{" "}
                  <kbd>View</kbd> retry
                  <br />
                  Hold <kbd>RS</kbd> and tilt to look · D-pad and <kbd>A</kbd> for menus
                </p>
              ) : touch ? (
                <p className="joy-keys">
                  Auto gas is on. Hold Drift in a turn. Drag the view to look sideways.
                </p>
              ) : (
                <p className="joy-keys">
                  <kbd>WASD</kbd> / arrows · <kbd>Shift</kbd> nitro · <kbd>Space</kbd> drift
                  <br />
                  <kbd>C</kbd> camera · <kbd>V</kbd> rear · <kbd>Z</kbd> / <kbd>X</kbd> or drag to
                  look
                  <br />
                  <kbd>F</kbd> FPS · <kbd>Esc</kbd> pause · <kbd>R</kbd> retry
                </p>
              )}
              {startMenu && !filmRace && <JoyrideFilmLinks />}
            </div>
          )}
          {startMenu && <CourseProfile event={event} />}
        </section>
      )}
    </main>
  );
}

/** What happened, in numbers. The difference to your last best is printed, not judged. */
function duelFinish(run: JoyrideState) {
  const metres = Math.abs(run.police[0].s - run.car.s);
  const margin = metres < 0.5 ? "less than a metre" : Math.round(metres) + " m";
  return run.status === "escaped"
    ? "You beat the gold coupé by " + margin + "."
    : "The gold coupé won by " + margin + ". Try a side ram as it draws level.";
}

function Summary({
  outcome: { run, previous, paid },
  filmRace,
}: {
  outcome: Outcome;
  filmRace: boolean;
}) {
  const escaped = run.status === "escaped";
  const game = run.takedown;
  const difference = run.elapsed - previous;
  return (
    <div className="joy-summary">
      <p>
        {run.status === "outrun" || (escaped && game?.duel)
          ? duelFinish(run)
          : run.status === "busted"
            ? "They boxed you in. Take the open side, or use nitrous to break through."
            : run.status === "timeout"
              ? game?.rush
                ? "Time ran out. Hit a cruiser as its warning flashes to earn four seconds."
                : "Time ran out. Save a boost for the straights."
              : run.status === "wrecked"
                ? filmRace
                  ? "The car has taken all it can. Save a ram for when a cruiser flashes its warning."
                  : game
                    ? "The car has taken all it can. Armour from the garage buys more hits."
                    : "Air One finished the car. Leave the red marker as soon as it stops following you."
                : "You beat the lockdown with " + (run.limit - run.elapsed).toFixed(1) + " s left."}
      </p>
      <div>
        <b>{Math.floor(run.score).toLocaleString("en-US")} pts</b> {run.elapsed.toFixed(2)} s ·{" "}
        {game
          ? game.log.length + (game.log.length === 1 ? " takedown" : " takedowns")
          : run.jumps + "/3 jumps"}
      </div>
      {game && (
        <p>
          <b>${paid.toLocaleString("en-US")} earned</b>
          {game.rush && <> · Dome Rush +{run.limit - RULES[run.mode].rush} s</>}
          {game.duel && (
            <>
              {" "}
              ·{" "}
              {count(
                game.log.filter((event) => event.rival).length,
                "rival takedown",
                "rival takedowns",
              )}
            </>
          )}
          <br />
          Best chain {game.bestChain} · Near misses {game.nearMisses} · Oncoming{" "}
          {Math.floor(game.oncoming)} m · Crashes {game.crashes}
          {game.collisions > 0 && (
            <>
              <br />
              {count(game.collisions, "wreck collision", "wreck collisions")} · Hardest hit{" "}
              {Math.round(game.biggestHit / 1000).toLocaleString("en-US")} kJ
            </>
          )}
        </p>
      )}
      <p>
        {escaped && previous > 0 && (
          <>
            Previous best {previous.toFixed(2)} s, difference {difference < 0 ? "−" : "+"}
            {Math.abs(difference).toFixed(2)} s
            <br />
          </>
        )}
        Best jump {Math.round(run.bestJump)} m · Longest drift {Math.floor(run.longestDrift)} m ·{" "}
        {Math.floor(run.driftPoints).toLocaleString("en-US")} drift pts
        <br />
        {!game && `Rams dodged ${run.dodges} · Blocks broken ${run.breaks} · `}Bodywork{" "}
        {Math.round((1 - run.damage) * 100)}%
        {run.heli && (
          <>
            <br />
            Missiles dodged {run.evaded} · Direct hits {run.struck}
          </>
        )}
      </p>
    </div>
  );
}

function Medals({ outcome: { run, fresh }, medals }: { outcome: Outcome; medals: ChallengeId[] }) {
  return (
    <ul className="joy-medals" aria-label="Medals">
      {medalsFor(!!run.takedown).map((c) => {
        const won = medals.includes(c.id);
        return (
          <li key={c.id} className={won ? "joy-won" : ""}>
            <i aria-hidden="true">{won ? "★" : "☆"}</i>
            <span>
              {c.name}
              {fresh.includes(c.id) && <em> New</em>}
              <small>
                {c.goal(run.mode)}
                <span className="sr-only">{won ? ", earned" : ", not earned yet"}</span>
              </small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
