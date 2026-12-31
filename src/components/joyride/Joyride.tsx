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
import type { PracticeCue } from "@/game/joyride/practice";
import type { Runtime } from "@/game/joyride/runtime";
import type { Playback } from "@/game/joyride/playback";
import { challengeFrom, challengeGrid, unpackChallenge } from "@/game/joyride/challenge";
import { medalsFor } from "@/game/joyride/challenges";
import { BOOK_KEY, newBook, parseBook, settle, swap } from "@/game/joyride/contracts";
import { DAILY_KEY, dailyGrid, dayOf, improveDaily, parseDaily } from "@/game/joyride/daily";
import type { Cut } from "@/game/joyride/director";
import {
  newGarage,
  parseGarage,
  payout,
  STOCK,
  tuned,
  sameBuild,
  type Garage as Owned,
} from "@/game/joyride/garage";
import { activePad, combine, padReader, rumble, type PadAction } from "@/game/joyride/gamepad";
import { parseGhost } from "@/game/joyride/ghost";
import { FILM_GRID, filmGrid } from "@/game/joyride/filmRace";
import { applyGrid, type Grid } from "@/game/joyride/grid";
import {
  blank,
  boardFor,
  boardOf,
  BOARDS,
  borrowed,
  counts,
  ghostKey,
  improve,
  readBest,
  recordKey,
  type Best,
  type Board,
} from "@/game/joyride/records";
import { defaults, restore, type Settings } from "@/game/joyride/settings";
import { Contracts } from "./Contracts";
import { Garage } from "./Garage";
import { Replay } from "./Replay";
import { SteerPad } from "./SteerPad";
import { Headline, Medals, ShareRun, Statistics, type Outcome } from "./Results";
import { duelGap, instruments } from "./instruments";
import { practiceHint } from "./wording";
import { JoyrideOptions } from "./JoyrideOptions";
import "./joyride.css";
import "./menu.css";
import {
  Briefing,
  CourseProfile,
  DailyTerms,
  Difficulty,
  Events,
  Rival,
  type Choice,
} from "./RaceMenu";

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
/** Which race it is, so that a rematch can be told from another one. */
const raceIn = (grid: Grid | null, settings: Settings, garage: Owned) =>
  grid ? [grid.kind, grid.event, grid.seed].join(" ") : boardIn(settings, garage);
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

/**
 * A finger resting on the pedals when a menu takes their place would press whatever
 * is under it on the way up. Keep it from ever counting as a tap. The buttons that
 * are tapped, like Pause, are left alone. React listens passively, so this cannot be a prop.
 */
function keepHeld(controls: HTMLDivElement | null) {
  if (!controls) return;
  const start = (e: TouchEvent) => {
    const button = (e.target as Element).closest("button");
    if (!button || button.dataset.held) e.preventDefault();
  };
  controls.addEventListener("touchstart", start, { passive: false });
  return () => controls.removeEventListener("touchstart", start);
}

/**
 * `film` races the run in the film and `code` the run in a friend's link. Without
 * either it is the menu, where the daily run is one of the events.
 */
export function Joyride({
  film = false,
  code = null,
  inspect = false,
}: {
  film?: boolean;
  code?: string | null;
  inspect?: boolean;
}) {
  const openFilm = useRef(inspect);
  const canvas = useRef<HTMLCanvasElement>(null),
    output = useRef<HTMLCanvasElement>(null),
    hud = useRef<HTMLCanvasElement>(null);
  const stats = useRef<HTMLOutputElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const buttons = useRef(new Map<string, Action>());
  const tapped = useRef(0);
  /** Where the thumb holds the wheel, from −1 to 1. */
  const wheel = useRef(0);
  const turn = useCallback((value: number) => {
    wheel.current = value;
  }, []);
  const glance = useRef({ id: -1, start: 0, value: 0 });
  const [screen, setScreen] = useState<Screen>("loading");
  const [lesson, setLesson] = useState<PracticeCue | null>(null);
  const [practiced, setPracticed] = useState(false);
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
    film ? filmGrid(defaults()) : defaults(),
  );
  /** The race that is set up for you, if it is one. */
  const [grid, setGrid] = useState<Grid | null>(film ? FILM_GRID : null);
  const lane = useRef(grid);
  const [badLink, setBadLink] = useState(false);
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
  const [today, setToday] = useState(() => parseDaily(null, ""));
  const daily = useRef(today);
  const [book, setBook] = useState(newBook);
  const contracts = useRef(book);
  /** The run on the screen, for the pause menu to read. */
  const latest = useRef<JoyrideState | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const result = outcome?.run ?? null;
  const { sound, music, mode, event } = settings;
  const fighting = !!lesson || event !== "pursuit";
  const graphics = settings.graphics + (settings.webgpu ? "-gpu" : "-gl");
  /** The film and a friend's run have a page to themselves. The daily run shares the menu. */
  const locked = !!grid && grid.kind !== "daily";
  const lent = !!grid?.build && tuned(grid.build) && !sameBuild(grid.build, garage.build);
  const best =
    grid?.kind === "daily"
      ? { ...today, medals: null }
      : locked
        ? null
        : records[boardIn(settings, garage)];

  function show(next: Screen) {
    current.current = next;
    setScreen(next);
  }
  /** Put a race's rules over the player's own settings, or take them off again. */
  const enter = useCallback((next: Grid | null) => {
    lane.current = next;
    const mine = next ? applyGrid(preferences.current, next) : preferences.current;
    // Nobody opens a friend's challenge to race alone.
    chosen.current = next?.kind === "challenge" ? { ...mine, ghost: true } : mine;
    setGrid(next);
    setSettings(chosen.current);
    runtime.current?.configure(chosen.current);
  }, []);
  const openDaily = useCallback(() => {
    const day = dayOf(new Date());
    // Storage can be blocked, so what this page remembers of today comes first.
    if (daily.current.day !== day) daily.current = parseDaily(read(DAILY_KEY), day);
    setToday(daily.current);
    enter(dailyGrid(day));
  }, [enter]);
  const keepBook = useCallback((next: typeof contracts.current) => {
    contracts.current = next;
    setBook(next);
    write(BOOK_KEY, JSON.stringify(next));
  }, []);
  const play = useCallback(
    (restart: boolean, practice = runtime.current?.practicing) => {
      if (!runtime.current || current.current === "error") return;
      // A menu left open overnight starts the new day's run. A rematch stays on its own day.
      if (!practice && restart && current.current === "ready" && lane.current?.kind === "daily")
        if (lane.current.day !== dayOf(new Date())) openDaily();
      buttons.current.clear();
      tapped.current = 0;
      glance.current = { id: -1, start: 0, value: 0 };
      if (restart) {
        setOutcome(null);
        setPracticed(false);
      }
      panel.current = false;
      setOptions(false);
      setInGarage(false);
      show("playing");
      if (restart && practice) {
        runtime.current.dress(owned.current.look, STOCK);
        setLesson(runtime.current.practice());
      } else if (restart) {
        const { mode } = chosen.current;
        const race = lane.current;
        const build = race ? race.build : buildFor(chosen.current, owned.current);
        const rival =
          race?.kind === "daily"
            ? daily.current.ghost
            : race
              ? race.ghost
              : parseGhost(read(ghostKey(boardIn(chosen.current, owned.current))), mode);
        // The clock starts at once, so put the car back in its own clothes first.
        runtime.current.dress(owned.current.look, build ?? STOCK);
        runtime.current.play(true, mode, rival, build, race?.seed);
      } else runtime.current.play(false);
    },
    [openDaily],
  );
  const change = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    // A race's own rules and its temporary ghost never replace the player's setup.
    const race = lane.current;
    const changed = { ...chosen.current, [key]: value };
    const next = race ? applyGrid(changed, race) : changed;
    chosen.current = next;
    setSettings(next);
    if (!race?.ghost || key !== "ghost") {
      preferences.current = { ...preferences.current, [key]: value };
      write(settingsKey, JSON.stringify(preferences.current));
    }
    // A different graphics path is a new renderer, built by the effect below.
    if (key !== "graphics" && key !== "webgpu") runtime.current?.configure(next);
  }, []);
  const pick = (next: Choice) => {
    if (next === "daily") return openDaily();
    if (lane.current) enter(null);
    change("event", next);
  };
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
    const build = lane.current ? lane.current.build : buildFor(chosen.current, owned.current);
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
  const leaveRun = useCallback((completed = false) => {
    runtime.current?.pause();
    runtime.current?.abandon();
    buttons.current.clear();
    tapped.current = wheel.current = 0;
    latest.current = null;
    if (stats.current) stats.current.value = "";
    setLesson(null);
    setPracticed(completed);
    show("ready");
    menu.current?.scrollTo(0, 0);
  }, []);
  function enableTouch(on: boolean) {
    auto.current = on;
    setTouch(on);
  }

  useEffect(() => {
    // Read storage once, before the renderer is built from it.
    const base = defaults(matchMedia("(prefers-reduced-motion: reduce)").matches);
    preferences.current = restore(read(settingsKey), base);
    kept.current = eachBoard((on) => readBest(on, read));
    owned.current = parseGarage(read(garageKey));
    contracts.current = parseBook(read(BOOK_KEY));
    daily.current = parseDaily(read(DAILY_KEY), dayOf(new Date()));
    setGarage(owned.current);
    setRecords(kept.current);
    setBook(contracts.current);
    setToday(daily.current);
    enableTouch(matchMedia("(any-pointer:coarse)").matches);
    if (code === null) {
      enter(film ? FILM_GRID : null);
      setRestored(true);
      return;
    }
    // Read the link first, so that the renderer is built once and for the right race.
    let alive = true;
    void unpackChallenge(code).then((race) => {
      if (!alive) return;
      setBadLink(!race);
      enter(race && challengeGrid(race));
      setRestored(true);
    });
    return () => {
      alive = false;
    };
  }, [film, code, enter]);

  useEffect(() => {
    if (!restored) return;
    let alive = true;
    show("loading");
    setLoading("Loading game");
    setOutcome(null);
    setLesson(null);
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
        steer: Number(down.has("right")) - Number(down.has("left")) || wheel.current,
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
      const race = lane.current;
      latest.current = state;
      instruments(hud.current!, state, {
        touch: auto.current,
        pad: padInUse,
        view,
        fps: showFps.current ? fps : undefined,
        gap,
        rival: race?.target?.name,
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
        (race?.target && gap !== undefined
          ? " · " +
            race.target.name +
            " gap " +
            (gap < 0 ? "−" : "+") +
            Math.abs(gap).toFixed(2) +
            " s"
          : "");
      if (stats.current && stats.current.value !== value) stats.current.value = value;
      if (state.status === "running") return;
      const escaped = state.status === "escaped";
      const built = owned.current.build;
      const lent = borrowed(state, built);
      const board = counts(state, built);
      const dated = !board && !!race?.day && race.day === daily.current.day;
      const recording = escaped ? runtime.current!.recording() : null;
      let previous = 0;
      let fresh: Outcome["fresh"] = [];
      if (board) {
        const on = boardOf(state);
        const before = kept.current[on];
        const better = improve(before, state);
        previous = before.time;
        fresh = better.fresh;
        if (recording) {
          kept.current = { ...kept.current, [on]: better.record };
          setRecords(kept.current);
          write(recordKey(on), JSON.stringify(better.record));
          if (better.fastest) write(ghostKey(on), JSON.stringify(recording));
        }
      } else if (dated) {
        previous = daily.current.time;
        if (recording) {
          daily.current = improveDaily(daily.current, race.day!, state, recording);
          setToday(daily.current);
          write(DAILY_KEY, JSON.stringify(daily.current));
        }
      }
      // A car lent by a friend earns nothing, or a link could buy out the garage.
      const paid = lent ? 0 : payout(state);
      const settled = lent
        ? { book: contracts.current, done: [], paid: 0 }
        : settle(contracts.current, state);
      const earned = paid + settled.paid;
      if (!lent) keepBook(settled.book);
      if (earned) keepGarage({ ...owned.current, cash: owned.current.cash + earned });
      setOutcome({
        run: state,
        grid: race,
        race: race ? raceIn(race, chosen.current, owned.current) : boardOf(state),
        timed: board || dated,
        lent,
        previous,
        fresh,
        paid,
        bonus: settled.paid,
        done: settled.done,
        send:
          recording && challengeFrom(state, recording, owned.current.look.plate, race?.day ?? null),
      });
      show(state.status);
    }
    function fail() {
      if (!alive) return;
      closeReplay();
      runtime.current?.pause();
      setLesson(null);
      // The message is on the menu, so nothing may stand in front of it.
      panel.current = false;
      setOptions(false);
      setInGarage(false);
      show("error");
    }
    const obsolete = () => !alive || current.current === "error";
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
            coach(state, cue, view, fps) {
              if (!alive) return;
              if (cue.phase === "complete") return leaveRun(true);
              setLesson(cue);
              instruments(hud.current!, state, {
                touch: auto.current,
                pad: padInUse,
                view,
                fps: showFps.current ? fps : undefined,
                settings: chosen.current,
                practice: true,
              });
              if (stats.current)
                stats.current.value = Math.round(state.car.speed * 3.6) + " km/h · " +
                  Math.round(state.nitro) + "% nitro · " + view;
            },
            feel(strong, weak, ms) {
              if (padInUse && chosen.current.rumble) rumble(activePad(), strong, weak, ms);
            },
            failed: fail,
          },
          chosen.current,
          composite,
        );
        if (obsolete()) {
          game.dispose();
          return;
        }
        runtime.current = game;
        game.configure(chosen.current);
        const build = lane.current ? lane.current.build : buildFor(chosen.current, owned.current);
        game.dress(owned.current.look, build ?? STOCK);
        if (openFilm.current && typeof structuredClone === "function") {
          setLoading("Replaying film");
          const { filmCrash, focusCrash } = await import("@/game/joyride/filmImpact");
          const tape = await filmCrash(async () => {
            await new Promise<void>((done) => requestAnimationFrame(() => done()));
            if (!alive) throw new DOMException("Course replaced", "AbortError");
          });
          if (obsolete()) return;
          openFilm.current = false;
          const player = game.replay(tape);
          if (player) {
            focusCrash(player);
            replay.current = player;
            setWatching(player);
          }
        }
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
    leaveRun,
    toggleFps,
    toggleOptions,
    toggleGarage,
    keepGarage,
    keepBook,
    closeReplay,
    restored,
    graphics,
  ]);

  function hold(action: Action) {
    function release(e: PointerEvent<HTMLButtonElement>) {
      buttons.current.delete("touch" + e.pointerId);
    }
    return {
      "data-held": true,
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
  const hint = lesson && practiceHint(lesson, touch, pad);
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
  const picked: Choice = grid ? "daily" : event;
  const conditions = grid ? (
    <DailyTerms grid={grid} />
  ) : (
    <Difficulty settings={settings} change={change} pending={!restored} />
  );
  // The controls make way for the contracts once a run has been driven. Pause always has them.
  const keysShown = paused || (startMenu && (locked || !book.runs));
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
        <Replay player={watching} close={closeReplay} film={inspect && screen === "ready"} />
      ) : playing ? (
        <div
          ref={keepHeld}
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
          {lesson && (
            <div
              className="joy-coach"
              data-phase={lesson.phase}
              style={{ fontSize: settings.hud + "em" }}
            >
              <div role="status" aria-atomic="true">
                <b>
                  Practice {lesson.number}/4 ·{" "}
                  {lesson.phase === "now"
                    ? "Counter now"
                    : lesson.drill === "left" || lesson.drill === "right"
                      ? "Counter " + lesson.drill
                      : lesson.drill}
                </b>
                <span>{hint}</span>
              </div>
              <button aria-label="Exit practice" onClick={() => leaveRun()}>
                Exit
              </button>
            </div>
          )}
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
              {settings.touchSteer === "slide" ? (
                <SteerPad steer={turn} />
              ) : (
                <>
                  <button aria-label="Steer left" {...hold("left")}>
                    <ChevronLeft />
                  </button>
                  <button aria-label="Steer right" {...hold("right")}>
                    <ChevronRight />
                  </button>
                </>
              )}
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
          // A daily run is always stock. The switch is about every other race.
          stock={preferences.current.stock}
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
              href={locked ? "/joyride" : "/"}
              aria-label={locked ? "All events" : "Back to Pine Gap"}
            >
              <ArrowLeft size={17} /> <span>{locked ? "All events" : "Pine Gap"}</span>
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
              grid={grid}
              close={() => toggleOptions(false)}
            />
          ) : (
            <div className={"joy-content" + (result || paused ? " joy-split" : "")}>
              <div className="joy-kicker">
                <i />{" "}
                {grid?.kind === "challenge"
                  ? "Challenge from " + grid.target!.name
                  : result || paused
                    ? "Pine Gap  /  Joyride"
                    : "Northern Territory / Australia"}
              </div>
              <h1 className={result || paused ? "joy-outcome" : ""}>
                {title}
                {!result && !paused && <span>Joyride</span>}
              </h1>
              {badLink && startMenu && (
                <p className="joy-notice" role="status">
                  That challenge link is damaged or out of date. Ask for it again, or pick an event.
                </p>
              )}
              {/* Wait for the saved grid so an early choice cannot be silently replaced. */}
              {startMenu && !locked && <Events picked={picked} pick={pick} pending={!restored} />}
              {locked && <Rival grid={grid} run={result} />}
              {outcome ? (
                <Headline outcome={outcome} book={book} />
              ) : lesson ? (
                <div className="joy-briefing">
                  <h2>Practice {lesson.number} / 4</h2>
                  <p>{hint}</p>
                  <p>Dry road · Stock car · No earnings or records</p>
                </div>
              ) : (
                <Briefing settings={settings} touch={touch} pad={pad} grid={grid} lent={lent} />
              )}
              {startMenu && !locked && conditions}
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
                          : outcome?.race === raceIn(grid, settings, garage)
                            ? "Run it back"
                            : locked
                              ? "Race " + (grid.kind === "film" ? "the film" : grid.target!.name)
                              : grid
                                ? "Start daily run"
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
                    {outcome?.send && <ShareRun race={outcome.send} touch={touch} />}
                    {(paused || result) && runtime.current?.hasReplay && (
                      <button className="joy-restart" onClick={watch}>
                        <Clapperboard size={16} /> Crash replay
                      </button>
                    )}
                    {!paused && !locked && (
                      <button
                        className="joy-restart"
                        disabled={screen === "loading"}
                        onClick={() => toggleGarage(true)}
                      >
                        <Wrench size={16} /> Garage
                        <b>${garage.cash.toLocaleString("en-US")}</b>
                      </button>
                    )}
                    {startMenu && !locked && (
                      <button
                        className="joy-practice"
                        disabled={screen === "loading"}
                        onClick={() => play(true, true)}
                      >
                        Practice
                        <span>Counters · Drift · Nitro</span>
                      </button>
                    )}
                    {grid?.kind === "film" && !paused && (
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
                          onClick={() => leaveRun()}
                          title={lesson ? "Return to events" : "Leave this run without banking its earnings"}
                        >
                          <Flag size={16} /> {lesson ? "Exit practice" : locked ? "Exit run" : "Exit to events"}
                        </button>
                      </>
                    ) : (
                      startMenu &&
                      best &&
                      best.time > 0 && (
                        <strong>
                          Best {best.medals ? mode : "today"} · {best.time.toFixed(2)} s ·{" "}
                          {best.score.toLocaleString("en-US")} pts
                          {best.medals &&
                            ` · ${best.medals.length}/${medalsFor(fighting).length} medals`}
                        </strong>
                      )
                    )}
                  </>
                )}
              </div>
              {startMenu && practiced && (
                <p role="status" className="joy-notice">
                  Practice complete. You landed both counters, drifted and fired nitro.
                </p>
              )}
              {outcome ? (
                <>
                  <div className="joy-more">
                    {!outcome.lent && (
                      <Contracts
                        book={book}
                        run={outcome.run}
                        swap={(id) => keepBook(swap(book, id))}
                      />
                    )}
                    {outcome.timed && !outcome.grid?.day && (
                      <Medals outcome={outcome} medals={records[boardOf(outcome.run)].medals} />
                    )}
                  </div>
                  {!locked && <Events picked={picked} pick={pick} />}
                  {!locked && conditions}
                  <Statistics outcome={outcome} />
                </>
              ) : (
                !lesson &&
                !lent &&
                (paused || (book.runs > 0 && !locked)) && (
                  <div className="joy-more">
                    <Contracts
                      book={book}
                      run={paused ? latest.current : null}
                      swap={paused ? undefined : (id) => keepBook(swap(book, id))}
                    />
                  </div>
                )
              )}
              {!keysShown ? null : pad ? (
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
                  Auto gas is on. {settings.touchSteer === "slide" && "Slide your thumb to steer. "}
                  Hold Drift in a turn. Drag the view to look sideways.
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
              {startMenu && !locked && <JoyrideFilmLinks />}
            </div>
          )}
          {startMenu && <CourseProfile event={event} />}
        </section>
      )}
    </main>
  );
}
