import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { EffectComposer, EffectGroup, Bloom, N8AO, SMAA } from "@react-three/postprocessing";
import { SMAAPreset } from "postprocessing";

import * as THREE from "three";
import { Terrain } from "./Terrain";
import { Structures } from "./Structures";
import { SiteFeatures } from "./SiteFeatures";
import { Roads } from "./Roads";
import { Atmosphere } from "./Atmosphere";
import { Controls, HOME_POSITION, type ControlMode, type FocusRequest } from "./Controls";
import { Lighting, type TimeOfDay } from "./Lighting";
import { getSkyState } from "./sky/presets";
import { CinematicGrade } from "./sky/CinematicGrade";
import { DustShafts } from "./sky/DustShafts";
import { DriveBlur } from "./sky/DriveBlur";
import { HdrOutput } from "./sky/HdrOutput";
import { MustangReflections } from "./MustangReflections";
import { HUD } from "./HUD";
import { MobileControls } from "./MobileControls";
import { TerrainDebug, TerrainDebugHUD } from "./TerrainDebug";
import { useIsMobile } from "@/hooks/use-mobile";
import type { Selection } from "@/lib/selection";
import { sampleTerrainFrame } from "@/lib/terrain";
import { SpatialContextLayer, type ContextStatus } from "./SpatialContextLayer";
import { PINE_GAP_SOURCE } from "@/lib/pine-gap";
import { getSiteTextures } from "@/lib/site-textures";
import { Game } from "@/game/Game";
import { usePlaySession } from "@/hooks/use-play-session";
import { GameRuntime } from "@/components/game/GameRuntime";
import { GameHUD } from "@/components/game/GameHUD";
import { SpectralGrade } from "@/components/game/SpectralGrade";
import type { AfterHoursSnapshot } from "@/game/afterhours/AfterHoursHud";
import { isTextEntry } from "@/game/core/DomInput";
import { GameplayState } from "@/game/core/GameState";
import type { FreeRoamSnapshot } from "@/game/freeroam/FreeRoamHud";
import { beginFreeRoam, checkController, type FrLaunch, type LaunchResult } from "@/lib/freeroam-ui";
import { warmScene, type WarmupOptions, type WarmupProgress } from "@/lib/shader-warmup";
import { CityDossierBriefing } from "@/components/game/CityDossierBriefing";
import { readCityDossier, usesCityStorage } from "@/game/campaign/cityRecord";
import { DailyBreadBriefing } from "@/components/game/DailyBreadBriefing";
import { readDailyBreadReport, type FiledBakery } from "@/game/campaign/bakery";
import { SignalAnomaly } from "@/components/game/hidden/SignalAnomaly";
import type { HiddenCase } from "@/game/hidden/HiddenCase";
import { browserStorage } from "@/game/afterhours/progress";
import { MUSTANGS } from "@/game/vehicles/mustang/spec";
import { canDraw } from "@/lib/can-draw";
import { isPortable } from "@/lib/portable";
import { NoGraphics } from "./NoGraphics";
import {
  FPS_BOUNDS,
  RESOLUTION_STEPS,
  loadBudget,
  saveBudget,
  stepDown,
  stepUp,
  type QualityTier,
  type RenderBudget,
} from "@/lib/render-budget";

const noSubscribe = () => () => undefined;
const noSnapshot = () => null;

// The hidden case and its screens load only when someone follows the signal.
const loadHiddenCase = () => import("@/game/hidden/HiddenCase");
const loadCaseHUD = () => import("@/components/game/hidden/HiddenCaseHUD");
const HiddenCaseHUD = lazy(loadCaseHUD);
const noCase = () => false;

/** Whether the hidden case is running (it may be paused behind the survey). */
function useCaseActive(hiddenCase: HiddenCase | null): boolean {
  const hud = hiddenCase?.hud;
  const read = useCallback(() => hud?.getSnapshot().active ?? false, [hud]);
  return useSyncExternalStore(hud ? hud.subscribe : noSubscribe, hud ? read : noCase, hud ? read : noCase);
}

/** After Hours' discrete state, or null before the game exists. */
function useAfterHoursSnapshot(game: Game | null): AfterHoursSnapshot | null {
  const hud = game?.afterHours.hud;
  return useSyncExternalStore(
    hud ? hud.subscribe : noSubscribe,
    hud ? hud.getSnapshot : noSnapshot,
    hud ? hud.getSnapshot : noSnapshot,
  );
}

/** Whether the avatar is on its feet (the weapon's buttons show only then). */
function useOnFoot(game: Game | null): boolean {
  const hud = game?.hud;
  const snapshot = useSyncExternalStore(
    hud ? hud.subscribe : noSubscribe,
    hud ? hud.getSnapshot : noSnapshot,
    hud ? hud.getSnapshot : noSnapshot,
  );
  return snapshot?.state === GameplayState.OnFoot;
}

/** Free Roam's discrete state, or null before the game exists. */
function useFreeRoamSnapshot(game: Game | null): FreeRoamSnapshot | null {
  const hud = game?.freeRoam.hud;
  return useSyncExternalStore(
    hud ? hud.subscribe : noSubscribe,
    hud ? hud.getSnapshot : noSnapshot,
    hud ? hud.getSnapshot : noSnapshot,
  );
}

export type { QualityTier } from "@/lib/render-budget";

/**
 * Development-only camera handle for the visual capture harness
 * (scripts/capture-shots.mjs): places the viewer camera exactly.
 */
function CaptureCameraBridge() {
  const camera = useThree((s) => s.camera);
  const clock = useThree((s) => s.clock);
  // With ?capture the render clock is held at zero from the first frame, so
  // time-driven visuals (cloud and dust drift, wind sway, pulses) are the
  // same in every capture however fast the renderer runs. Gameplay is
  // stepped explicitly by the harness.
  const frozen = useMemo(() => new URLSearchParams(window.location.search).has("capture"), []);
  useLayoutEffect(() => {
    if (!import.meta.env.DEV || !frozen) return;
    clock.autoStart = false;
    clock.stop();
    clock.elapsedTime = 0;
  }, [clock, frozen]);
  useFrame(() => {
    // Anything that restarts the clock (a frameloop change) is undone.
    if (frozen && clock.running) {
      clock.stop();
      clock.elapsedTime = 0;
    }
  });
  const controls = useThree((s) => s.controls) as unknown as {
    target: THREE.Vector3;
    update: () => void;
  } | null;
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __pineGapCamera?: unknown };
    w.__pineGapCamera = {
      camera,
      // Held at zero under ?capture; a recorder sets elapsedTime per frame.
      clock,
      set(pos: [number, number, number], target: [number, number, number], fov?: number) {
        camera.position.set(...pos);
        if (controls) {
          controls.target.set(...target);
          controls.update();
        }
        camera.lookAt(...target);
        if (fov && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
          (camera as THREE.PerspectiveCamera).fov = fov;
          camera.updateProjectionMatrix();
        }
      },
    };
    return () => {
      delete w.__pineGapCamera;
    };
  }, [camera, controls, clock]);
  return null;
}

/** Says when a few real frames have reached the screen. */
function ReadyProbe({ onReady }: { onReady: () => void }) {
  const frames = useRef(0);

  useFrame(() => {
    frames.current += 1;
    if (frames.current === 3) setTimeout(onReady, 0);
  });
  return null;
}

/**
 * Holds the first frame until the shaders are built. Sits inside the scene's
 * Suspense boundary, so by the time it runs, the terrain, textures, structures
 * and (once it exists) the game are all in the scene and nothing draws yet.
 */
function ShaderWarmup({
  phase,
  output,
  onProgress,
  onDone,
}: {
  phase: string | null;
  output: WarmupOptions["output"];
  onProgress: (progress: WarmupProgress) => void;
  onDone: (phase: string) => void;
}) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    if (!phase) return;
    const signal = { cancelled: false };
    void warmScene(gl, scene, camera, { output, onProgress, signal }).then((result) => {
      if (signal.cancelled) return;
      if (result.timedOut) console.warn("Shaders were still compiling at the deadline; drawing anyway.");
      onDone(phase);
    });
    return () => {
      signal.cancelled = true;
    };
  }, [phase, output, gl, scene, camera, onProgress, onDone]);
  return null;
}

/** Heading in degrees clockwise from grid north for a world XZ direction. */
function bearing(dx: number, dz: number) {
  return (Math.atan2(dx, -dz) * 180) / Math.PI;
}

// Minimap marker and telemetry strip. Follows the camera in the viewer modes
// and the player (or the vehicle being driven) in play mode. DOM writes are
// throttled: the marker at ~30 Hz, telemetry and vehicle markers at ~10 Hz.
function CameraTracker({
  markerRef,
  telemetryRef,
  vehicleMarkersRef,
  game,
  playing,
}: {
  markerRef: React.RefObject<SVGGElement | null>;
  telemetryRef: React.RefObject<HTMLDivElement | null>;
  vehicleMarkersRef: React.RefObject<SVGGElement | null>;
  game: Game | null;
  playing: boolean;
}) {
  const dir = useRef(new THREE.Vector3());
  const frame = useRef(0);
  useFrame(({ camera }) => {
    const n = frame.current++;
    let x: number;
    let y: number;
    let z: number;
    let deg: number;
    if (playing && game) {
      x = game.focusPoint.x;
      y = game.focusPoint.y;
      z = game.focusPoint.z;
      deg = bearing(Math.sin(game.focusHeading), Math.cos(game.focusHeading));
    } else {
      camera.getWorldDirection(dir.current);
      x = camera.position.x;
      y = camera.position.y;
      z = camera.position.z;
      deg = bearing(dir.current.x, dir.current.z);
    }
    const el = markerRef.current;
    if (el && n % 2 === 0) {
      el.setAttribute("transform", `translate(${x.toFixed(1)} ${z.toFixed(1)}) rotate(${deg.toFixed(1)})`);
    }
    const markers = vehicleMarkersRef.current;
    if (markers && game && n % 6 === 0) {
      game.vehicles.vehicles.forEach((v, i) => {
        const node = markers.children[i];
        if (!node) return;
        const heading = bearing(Math.sin(v.physics.yaw), Math.cos(v.physics.yaw));
        node.setAttribute(
          "transform",
          `translate(${v.physics.x.toFixed(1)} ${v.physics.z.toFixed(1)}) rotate(${heading.toFixed(0)})`,
        );
        node.setAttribute("opacity", v.driven ? "0" : "0.85");
      });
    }
    const tel = telemetryRef.current;
    if (tel && n % 6 === 0) {
      const grid = (v: number) =>
        `${v < 0 ? "-" : "+"}${Math.abs(Math.round(v)).toString().padStart(3, "0")}`;
      const hdg = ((Math.round(deg) % 360) + 360) % 360;
      const alt = Math.max(0, Math.round(y));
      tel.textContent = `E ${grid(x)} · N ${grid(-z)} · ALT ${alt
        .toString()
        .padStart(3, "0")} M · HDG ${hdg.toString().padStart(3, "0")}°`;
    }
  });
  return null;
}

// Terrain-conforming Selection Ring
function SelectionRing({ sel }: { sel: Selection }) {
  const ref = useRef<THREE.Mesh>(null);
  const frame = sampleTerrainFrame(sel.pos[0], sel.pos[1]);

  const quat = useMemo(() => {
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 0, 1);
    q.setFromUnitVectors(up, frame.normal);
    return q;
  }, [frame.normal]);

  useFrame(({ clock }) => {
    ref.current?.scale.setScalar(1 + Math.sin(clock.elapsedTime * 3) * 0.05);
  });

  return (
    <mesh ref={ref} position={[sel.pos[0], frame.height + 0.25, sel.pos[1]]} quaternion={quat}>
      <ringGeometry args={[sel.radius + 1, sel.radius + 1.9, 48]} />
      <meshBasicMaterial
        color="#fbbf24"
        transparent
        opacity={0.8}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

export function SiteScene({ fieldEntry = null }: { fieldEntry?: string | null }) {
  const [dailyBreadReport, setDailyBreadReport] = useState<FiledBakery | null>(null);
  const [cityDossier, setCityDossier] = useState<ReturnType<typeof readCityDossier>>(null);
  useEffect(() => {
    const load = (key: string) => window.localStorage.getItem(key);
    const read = () => {
      setDailyBreadReport(readDailyBreadReport(load));
      setCityDossier(readCityDossier(load));
    };
    const onStorage = (event: StorageEvent) => {
      if (usesCityStorage(event.key)) read();
    };
    read();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const isMobile = useIsMobile();
  // Wait for a client-side hardware profile before mounting WebGL or the game.
  // SSR starts without this information; mounting at desktop quality first can
  // exhaust a phone's GPU memory before the mobile media-query effect runs.
  const [deviceProfile, setDeviceProfile] = useState<"portable" | "desktop" | null>(null);
  const [drawable, setDrawable] = useState(true);
  useEffect(() => {
    if (!canDraw()) {
      setDrawable(false);
      return;
    }
    const portable = isPortable();
    if (portable) {
      setBudget({ tier: "low", step: 0 });
    } else {
      const loaded = loadBudget();
      rendererName.current = loaded.renderer;
      setBudget({ tier: loaded.tier, step: loaded.step });
      setManualQuality(loaded.manual);
    }
    setDeviceProfile(portable ? "portable" : "desktop");
  }, []);
  const [mode, setMode] = useState<ControlMode>("play");
  const [time, setTime] = useState<TimeOfDay>("day");
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [showIndex, setShowIndex] = useState(false);
  const [showDebug, setShowDebug] = useState(false);

  // What this device can afford: a tier chosen once, and a render resolution
  // that follows the frame rate (see render-budget.ts).
  const [budget, setBudget] = useState<RenderBudget>({ tier: "high", step: 0 });
  const qualityTier = budget.tier;
  const [blur, setBlur] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  const [manualQuality, setManualQuality] = useState(false);
  const rendererName = useRef("");
  useEffect(() => {
    if (deviceProfile === "desktop") saveBudget(budget, rendererName.current, manualQuality);
  }, [deviceProfile, budget, manualQuality]);

  const markerRef = useRef<SVGGElement>(null);
  const vehicleMarkersRef = useRef<SVGGElement>(null);
  const telemetryRef = useRef<HTMLDivElement>(null);

  // The playable world is created on the client only (it builds collision
  // and terrain data and touches WebGL/Audio resources) and lives for the
  // whole visit, so switching camera modes never resets it.
  const [game, setGame] = useState<Game | null>(null);
  const [gameError, setGameError] = useState<string | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  // On portable devices, let the terrain reach the screen before constructing
  // gameplay meshes and collision data. This avoids two peak allocations at once.
  const [terrainOnScreen, setTerrainOnScreen] = useState(false);
  const canCreateGame = deviceProfile === "desktop" || (deviceProfile === "portable" && terrainOnScreen);
  useEffect(() => {
    if (!canCreateGame) return;
    let instance: Game;
    try {
      instance = new Game({ visuals: true, dustSprite: getSiteTextures().smokeSprite });
    } catch (error) {
      // The viewer still works without gameplay; explain instead of crashing.
      console.error("Play mode failed to initialise", error);
      setGameError(error instanceof Error ? error.message : String(error));
      setMode((m) => (m === "play" ? "fly" : m));
      return;
    }
    setGame(instance);
    // Development-only handle for debugging and automated browser checks.
    if (import.meta.env.DEV) (window as unknown as { __pineGapGame?: Game }).__pineGapGame = instance;
    return () => instance.dispose();
  }, [canCreateGame]);
  // What the shaders are being built for. Nothing draws while a phase is
  // unfinished; a desktop has one phase (the whole world), a phone two.
  const warmupPhase =
    game || gameError
      ? `world:${qualityTier}`
      : deviceProfile === "portable"
        ? terrainOnScreen
          ? null
          : "terrain"
        : null;
  const [warmedPhase, setWarmedPhase] = useState<string | null>(null);
  const warming = warmupPhase === null || warmedPhase !== warmupPhase;
  const onWarmupDone = useCallback((phase: string) => setWarmedPhase(phase), []);
  const loadBarRef = useRef<HTMLDivElement>(null);
  const loadLabelRef = useRef<HTMLDivElement>(null);
  const onWarmupProgress = useCallback(({ ready: done, total }: WarmupProgress) => {
    if (loadBarRef.current) loadBarRef.current.style.transform = `scaleX(${total ? done / total : 0})`;
    if (loadLabelRef.current) loadLabelRef.current.textContent = total ? `Building shaders · ${done} of ${total}` : "";
  }, []);
  const onFramesDrawn = useCallback(() => {
    if (warmedPhase === "terrain") setTerrainOnScreen(true);
    else setReady(true);
  }, [warmedPhase]);
  const gameUnavailable = useRef(false);
  gameUnavailable.current = gameError !== null;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const gameRef = useRef<Game | null>(null);
  gameRef.current = game;
  const playing = mode === "play" && gameError === null;
  const session = usePlaySession(game, canvas, playing);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const immersive = playing && session.status === "running";
  const afterHours = useAfterHoursSnapshot(game);
  // The concert borrows midnight; the player's own choice returns afterwards.
  const effectiveTime: TimeOfDay = afterHours?.timeOverride ?? time;
  const alteredVisible = playing && !!afterHours?.altered.on;

  // Factual viewer modes never show After Hours fiction.
  useEffect(() => {
    game?.afterHours.setViewerActive(playing);
  }, [game, playing]);
  useEffect(() => {
    game?.afterHours.visuals?.setQuality(qualityTier);
  }, [game, qualityTier]);

  useEffect(() => {
    game?.vehicleFx?.skids.setRelief(deviceProfile === "desktop" && qualityTier !== "low");
  }, [deviceProfile, game, qualityTier]);

  const startAfterHours = useCallback((capturePointer = true) => {
    if (!game) return;
    setTime("dusk");
    if (capturePointer) session.start();
    else session.startUnlocked();
    // Unpause now (not in the next effect) so the radio starts inside this click.
    game.setPaused(false);
    game.afterHours.start();
    game.afterHours.kickAudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, session.start, session.startUnlocked]);
  const leaveAfterHours = useCallback(() => game?.afterHours.stop(), [game]);

  // Free Roam: the scenario chooses the light; the person's N key is left alone while it runs.
  const freeRoam = useFreeRoamSnapshot(game);
  const freeRoamOn = freeRoam?.active ?? false;
  // The results card asks for the person's whole attention (and its buttons are where the thumbs would be).
  const freeRoamDone = freeRoamOn && (freeRoam?.objective?.status === "success" || freeRoam?.objective?.status === "failed");
  const onFoot = useOnFoot(game);
  const freeRoamLight = freeRoam?.timeOfDay ?? "day";
  const freeRoamRun = freeRoam ? `${freeRoam.challengeId}:${freeRoam.seed}` : "";
  useEffect(() => {
    if (freeRoamOn) setTime(freeRoamLight);
  }, [freeRoamOn, freeRoamLight, freeRoamRun]);

  const startFreeRoam = useCallback(
    async (launch: FrLaunch): Promise<LaunchResult> => {
      if (!game) return { ok: false, detail: "The game is not ready yet." };
      // Audio and pointer lock may only start inside the click that asked.
      game.unlockAudio();
      if (launch.controller === "human" || launch.controller === "assist") session.start();
      const ready = await checkController(launch.controller);
      if (!ready.ok) return { ok: false, detail: `${ready.detail} You can still play yourself, or use the scripted baseline.` };
      if (launch.controller !== "human" && launch.controller !== "assist") session.startUnlocked();
      game.setPaused(false);
      beginFreeRoam(game, launch);
      return { ok: true, detail: "started" };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game, session.start, session.startUnlocked],
  );
  const startRace = useCallback(() => {
    if (!game) return;
    // Audio and pointer lock may only start inside the click that asked.
    game.unlockAudio();
    session.start();
    game.setPaused(false);
    game.roam.startRace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, session.start]);
  const driveMustang = useCallback(() => {
    if (!game) return;
    game.unlockAudio();
    session.start();
    game.setPaused(false);
    game.takeWheel(MUSTANGS.white.callsign);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, session.start]);
  const replayFreeRoamTrace = useCallback(
    (text: string): LaunchResult => {
      if (!game) return { ok: false, detail: "The game is not ready yet." };
      if (!game.roam.startReplay(text))
        return { ok: false, detail: "That file is not a valid Free Roam replay for this scenario version. Choose an exported svs-freeroam-trace/v1 file (up to 32 MiB)." };
      session.startUnlocked();
      game.setPaused(false);
      return { ok: true, detail: "replaying" };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game, session.startUnlocked],
  );
  const leaveFreeRoam = useCallback(() => game?.roam.stop(), [game]);

  // The hidden case. Nothing of it is fetched until a visitor accepts the transmission.
  const [hiddenCase, setHiddenCase] = useState<HiddenCase | null>(null);
  const hiddenCaseRef = useRef<HiddenCase | null>(null);
  hiddenCaseRef.current = hiddenCase;
  const caseActive = useCaseActive(hiddenCase);
  const [inspected, setInspected] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (!selected) return;
    setInspected((seen) => (seen.has(selected.name) ? seen : new Set(seen).add(selected.name)));
  }, [selected]);
  const [signalError, setSignalError] = useState(false);
  const acceptCase = useCallback((source?: "daily-bread" | "san-fierro") => {
    if (!game) return;
    setSignalError(false);
    // Audio and pointer lock may only start inside the click that asked.
    game.unlockAudio();
    setSelected(null);
    modeRef.current = "play";
    setMode("play");
    if (isMobile) session.startUnlocked();
    else session.start();
    game.setPaused(false);
    void Promise.all([loadHiddenCase(), loadCaseHUD()]).then(([{ HiddenCase: Case }]) => {
      if (gameRef.current !== game || modeRef.current !== "play") return;
      let c = hiddenCaseRef.current;
      if (!c) {
        c = new Case(game, browserStorage(), true);
        hiddenCaseRef.current = c;
        setHiddenCase(c);
        if (import.meta.env.DEV) (window as unknown as { __pineGapCase?: HiddenCase }).__pineGapCase = c;
      }
      c.onPointer = (free) => {
        if (free) sessionRef.current.releasePointer();
      };
      c.start(source);
    }).catch(() => {
      if (gameRef.current === game && modeRef.current === "play") {
        sessionRef.current.releasePointer();
        setMode("fly");
        setSignalError(true);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, isMobile, session.start, session.startUnlocked]);
  const disposeCase = useCallback(() => {
    hiddenCaseRef.current?.dispose();
    hiddenCaseRef.current = null;
    setHiddenCase(null);
    if (import.meta.env.DEV) delete (window as unknown as { __pineGapCase?: HiddenCase }).__pineGapCase;
  }, []);
  const leaveCase = useCallback(() => {
    disposeCase();
    if (isMobile) session.startUnlocked();
    else session.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disposeCase, isMobile, session.start, session.startUnlocked]);
  const caseToSurvey = useCallback(() => {
    disposeCase();
    setMode("fly");
  }, [disposeCase]);
  const resumeCase = useCallback(
    (unlocked: boolean) => (unlocked ? session.startUnlocked() : session.start()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.start, session.startUnlocked],
  );
  const recaptureCase = useCallback(() => {
    if (!isMobile) session.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, session.start]);
  useEffect(
    () => () => {
      hiddenCaseRef.current?.dispose();
      hiddenCaseRef.current = null;
      setHiddenCase(null);
    },
    [game],
  );
  // Leaving play for a survey view (2, 3 or 4) hides the case's fictional props
  // without ending the investigation; returning to play shows them again.
  useEffect(() => {
    hiddenCase?.setViewing(playing);
  }, [hiddenCase, playing]);
  const [contextStatus, setContextStatus] = useState<ContextStatus>({
    state: "loading",
    entities: 0,
  });
  const onContextStatus = useCallback((status: ContextStatus) => setContextStatus(status), []);

  // Development-only switches for the visual capture harness.
  const [captureClean, setCaptureClean] = useState(false);
  const sessionStatus = useRef(session.status);
  sessionStatus.current = session.status;
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __pineGapCapture?: unknown };
    w.__pineGapCapture = {
      setMode,
      setTime,
      setQuality: (q: QualityTier) => {
        setBudget({ tier: q, step: 0 });
        setManualQuality(true);
      },
      setClean: setCaptureClean,
      status: () => ({ status: sessionStatus.current, mode: modeRef.current }),
      startPlay: () => {
        setMode("play");
        sessionRef.current.startUnlocked();
      },
    };
    return () => {
      delete w.__pineGapCapture;
    };
  }, []);

  const handleQualityChange = useCallback((q: QualityTier) => {
    setBudget({ tier: q, step: 0 });
    setManualQuality(true);
  }, []);

  const flyToSelection = useCallback(() => {
    if (!selected) return;
    setMode("fly");
    setFocus({ x: selected.pos[0], z: selected.pos[1], r: selected.radius, ts: Date.now() });
  }, [selected]);

  const inspectFromIndex = useCallback((s: Selection) => {
    setSelected(s);
    setMode("fly");
    setFocus({ x: s.pos[0], z: s.pos[1], r: s.radius, ts: Date.now() });
  }, []);

  const navigateTo = useCallback((x: number, z: number) => {
    setMode("fly");
    setFocus({ x, z, r: 10, ts: Date.now() });
  }, []);

  useEffect(() => {
    if (mode !== "fly") setFocus(null);
  }, [mode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Leave seed entry and native select type-ahead to the focused control.
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTextEntry(e.target)) return;
      switch (e.code) {
        case "Digit1":
          setMode((m) => (gameUnavailable.current ? m : "play"));
          break;
        case "Digit2":
          setMode("fly");
          break;
        case "Digit3":
          setMode("cinematic");
          break;
        case "Digit4":
          setMode("overhead");
          break;
        case "KeyN":
          // A Free Roam scenario sets its own light, the same for everyone who plays it.
          if (gameRef.current?.freeRoam.active) break;
          setTime((t) => (t === "day" ? "dusk" : t === "dusk" ? "night" : "day"));
          break;
        case "KeyH":
          // While an agent holds the controls, H is "take control" (handled by
          // the game input), not the shortcuts overlay.
          if (hiddenCaseRef.current?.hud.getSnapshot().rover?.autonomous) break;
          if (gameRef.current?.agent.runtime.mode !== "human") break;
          if (gameRef.current.freeRoam.active && gameRef.current.roam.hud.getSnapshot().mode !== "HUMAN") break;
          setShowHelp((v) => !v);
          break;
        case "KeyI":
          setShowIndex((v) => !v);
          break;
        case "KeyG":
          setShowDebug((v) => !v);
          break;
        case "Escape":
          setSelected(null);
          setShowHelp(false);
          setShowIndex(false);
          setShowDebug(false);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const sky = getSkyState(effectiveTime);
  const fogColor = useMemo(
    () => new THREE.Color(...sky.solution.horizonSide.map((c) => c * sky.radianceScale) as [number, number, number]),
    [sky],
  );

  // Derive DPR and post features from QualityTier. Low is the phone tier:
  // no ambient occlusion, a single shadow cascade, the cheap sky.
  const fullResolution = qualityTier === "ultra" ? 2 : qualityTier === "high" ? 1.5 : 1;
  const dpr =
    deviceProfile === "portable"
      ? 0.85
      : Math.min(Math.max(1, typeof window === "undefined" ? 1 : window.devicePixelRatio), fullResolution) *
        RESOLUTION_STEPS[budget.step];
  const enableAO = qualityTier !== "low";
  const canBlur = deviceProfile === "desktop" && qualityTier !== "low" &&
    !reduceMotion && !afterHours?.preferences.reducedMotion;

  if (!drawable) return <NoGraphics />;
  return (
    <div
      className={`relative h-dvh w-screen overflow-hidden bg-slate-900 ${captureClean ? "capture-clean" : ""}`}
    >
      <HUD
        mode={mode}
        onModeChange={(m) => setMode(m === "play" && gameError ? "fly" : m)}
        time={time}
        onTimeChange={setTime}
        qualityTier={qualityTier}
        onQualityChange={handleQualityChange}
        motionBlur={canBlur && blur}
        onBlurChange={canBlur ? setBlur : undefined}
        showDebug={showDebug}
        onToggleDebug={() => setShowDebug((v) => !v)}
        selected={selected}
        onClearSelected={() => setSelected(null)}
        onFlyTo={flyToSelection}
        onInspect={inspectFromIndex}
        onNavigate={navigateTo}
        showHelp={showHelp}
        onToggleHelp={() => setShowHelp((v) => !v)}
        showIndex={showIndex}
        onToggleIndex={() => setShowIndex((v) => !v)}
        markerRef={markerRef}
        telemetryRef={telemetryRef}
        isMobile={isMobile}
        immersive={immersive}
        signal={
          ready && game && !gameError ? (
            <SignalAnomaly
              surveying={!playing}
              inspections={inspected.size}
              caseActive={caseActive}
              onAccept={acceptCase}
            />
          ) : null
        }
      />

      {playing && game && ready && (
        <GameHUD
          game={game}
          status={session.status}
          onStart={session.start}
          onStartAfterHours={startAfterHours}
          onStartFreeRoam={startFreeRoam}
          onStartRace={startRace}
          onDriveMustang={driveMustang}
          onReplayTrace={replayFreeRoamTrace}
          onLeaveFreeRoam={leaveFreeRoam}
          onCapture={session.start}
          onResumeUnlocked={session.startUnlocked}
          onReleasePointer={session.releasePointer}
          onLeaveAfterHours={leaveAfterHours}
          onPause={session.pause}
          onExplore={() => setMode("fly")}
          isMobile={isMobile}
          markerRef={markerRef}
          vehicleMarkersRef={vehicleMarkersRef}
          caseActive={caseActive}
          hasDailyBread={dailyBreadReport !== null}
          hasCityDossier={cityDossier !== null}
          dailyBreadBriefing={fieldEntry === "san-fierro" && cityDossier
            ? <CityDossierBriefing dossier={cityDossier} onAccept={() => acceptCase("san-fierro")} />
            : fieldEntry === "daily-bread" && dailyBreadReport
              ? <DailyBreadBriefing report={dailyBreadReport} onAccept={() => acceptCase("daily-bread")} />
              : undefined}
        />
      )}

      {playing && hiddenCase && caseActive && (
        <Suspense fallback={null}>
          <HiddenCaseHUD
            hiddenCase={hiddenCase}
            status={session.status}
            isMobile={isMobile}
            onResume={resumeCase}
            onRecapture={recaptureCase}
            onReturnToSurvey={caseToSurvey}
            onLeave={leaveCase}
          />
        </Suspense>
      )}

      {signalError && !playing && <p role="alert" className="absolute bottom-3 left-3 z-30 bg-black/80 p-2 text-xs text-white">Transmission interrupted. Reopen the carrier to retry.</p>}
      {showDebug && <TerrainDebugHUD onClose={() => setShowDebug(false)} />}

      {gameError && (
        <div className="pointer-events-none absolute left-1/2 top-5 z-30 -translate-x-1/2 rounded-lg border border-rose-300/30 bg-[#140a0b]/85 px-4 py-2 font-mono text-[10px] uppercase tracking-[.14em] text-rose-200">
          Play mode unavailable on this device — viewer modes remain active
        </div>
      )}

      {!playing && <aside
        className="pointer-events-auto absolute bottom-[5.25rem] left-5 z-20 hidden w-[21rem] overflow-hidden rounded-xl border border-white/10 bg-[#071014]/80 font-mono text-[9px] text-white/55 shadow-[0_16px_50px_rgba(0,0,0,.25)] backdrop-blur-xl lg:block"
        aria-label="Spatial provenance"
      >
        <div className="flex items-center justify-between border-b border-white/[.07] px-3 py-2">
          <span className="uppercase tracking-[.18em] text-white/70">Data confidence</span>
          <span className="flex items-center gap-1.5 text-[8px] uppercase tracking-wider text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> Historical baseline
          </span>
        </div>
        <div className="grid grid-cols-3 gap-px bg-white/[.07]">
          <div className="bg-[#071014]/95 px-3 py-2.5">
            <span className="text-emerald-300">PHYSICAL</span>
            <div className="mt-1 text-[8px] leading-relaxed text-white/35">
              Image-traced layout
            </div>
          </div>
          <div className="bg-[#071014]/95 px-3 py-2.5">
            <span className="text-amber-300">TWIN</span>
            <div className="mt-1 text-[8px] leading-relaxed text-white/35">
              Antennas / 2016 survey
            </div>
          </div>
          <div className="bg-[#071014]/95 px-3 py-2.5">
            <span className="text-rose-300">DYNAMIC</span>
            <div className="mt-1 text-[8px] leading-relaxed text-white/35">
              USGS / {contextStatus.state} · {contextStatus.entities}
            </div>
          </div>
        </div>
        <details className="px-3 py-2">
          <summary className="cursor-pointer uppercase tracking-wider text-white/40 hover:text-white/70">
            Manifest & limitations
          </summary>
          <p className="mt-2 leading-relaxed text-white/35">
            Antenna positions and diameters: {PINE_GAP_SOURCE.epoch}. Building footprints,
            roads and gardens traced from the supplied overhead photographs. Heights,
            terrain and lighting are estimated. This is a historical reconstruction.
            <a className="mt-2 block text-amber-200 underline" href={PINE_GAP_SOURCE.url} target="_blank" rel="noreferrer">Open public survey ↗</a>
          </p>
        </details>
      </aside>}

      {isMobile && ready && !freeRoamDone && (mode === "fly" || immersive) && (
        <MobileControls
          mode={mode}
          combat={freeRoamOn && onFoot}
          aiming={freeRoam?.aiming ?? false}
          view={!freeRoamOn}
        />
      )}

      {alteredVisible && qualityTier === "low" && afterHours && (
        <div
          aria-hidden
          className={`altered-grade pointer-events-none absolute inset-0 z-[5] ${afterHours.preferences.reducedMotion ? "altered-grade--still" : ""}`}
          style={{ opacity: 0.28 * afterHours.preferences.effectIntensity }}
        />
      )}

      <div
        className={`absolute inset-0 z-30 flex flex-col items-center justify-center overflow-hidden bg-[#05090b] transition-opacity duration-1000 ${
          ready && (game || gameError) ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        <div className="absolute inset-0 opacity-30 [background-image:linear-gradient(rgba(255,255,255,.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.025)_1px,transparent_1px)] [background-size:48px_48px]" />
        <div className="relative flex h-24 w-24 items-center justify-center rounded-full border border-amber-300/20 before:absolute before:inset-2 before:animate-spin before:rounded-full before:border before:border-transparent before:border-t-amber-300/70">
          <div className="h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_24px_rgba(252,211,77,.8)]" />
        </div>
        <div className="relative mt-6 font-mono text-[9px] uppercase tracking-[.38em] text-amber-200/70">
          Building Pine Gap
        </div>
        <div className="relative mt-2 h-px w-48 overflow-hidden bg-white/10">
          <div
            ref={loadBarRef}
            className="h-full w-full origin-left bg-amber-300 transition-transform duration-200 [transform:scaleX(0)]"
          />
        </div>
        <div
          ref={loadLabelRef}
          role="status"
          className="relative mt-2 h-3 font-mono text-[8px] uppercase tracking-[.18em] text-white/40"
        />
        <p className="relative mt-5 max-w-xs px-6 text-center font-sans text-[12px] leading-relaxed text-white/55">
          Next: take the Mustang out, race an AI agent&apos;s recorded run, or walk the site in your own time.
        </p>
        {!(ready && (game || gameError)) && !fieldEntry && (
          <div className="relative mt-4 flex flex-wrap justify-center gap-2 text-xs font-bold">
            <a className="rounded-lg border border-pink-300/30 px-4 py-3 text-pink-200 hover:bg-pink-950" href="/joyride">
              Play Joyride ↗
            </a>
            <a className="rounded-lg border border-white/25 px-4 py-3 text-white hover:bg-white/10" href="/joyride?watch=cinematic">
              Watch trailers
            </a>
          </div>
        )}
      </div>

      {deviceProfile && <Canvas
        shadows={deviceProfile === "portable" ? false : "percentage"}
        frameloop={warming ? "never" : "always"}
        dpr={dpr}
        camera={{ fov: 55, near: 0.1, far: 9000, position: HOME_POSITION }}
        gl={{
          antialias: false,
          powerPreference: "high-performance",
          stencil: false,
          toneMapping: THREE.NoToneMapping,
          outputColorSpace: THREE.SRGBColorSpace,
          // Keeping every frame alive doubles down on WebGL memory pressure.
          // Retain it only for the development capture harness.
          preserveDrawingBuffer: import.meta.env.DEV &&
            typeof window !== "undefined" && new URLSearchParams(window.location.search).has("capture"),
        }}
        onPointerMissed={() => setSelected(null)}
        onCreated={({ gl }) => setCanvas(gl.domElement)}
      >
        {!manualQuality && deviceProfile !== "portable" && (
          <PerformanceMonitor
            flipflops={4}
            bounds={() => FPS_BOUNDS}
            // Resolution first. The tier only moves on the briefing card: changing it
            // rebuilds the trees and ground cover, which nobody should feel during play.
            onDecline={() => setBudget((b) => stepDown(b, sessionStatus.current === "briefing"))}
            onIncline={() => setBudget(stepUp)}
          />
        )}
        <Suspense fallback={null}>
          <Lighting
            time={effectiveTime}
            tier={qualityTier}
            shadowFocus={playing && game ? game.focusPoint : null}
            fogScale={mode === "overhead" ? 0.35 : 1}
            portable={deviceProfile === "portable"}
          />
          <Terrain quality={qualityTier} />
          <Roads />
          <Structures onSelect={setSelected} time={effectiveTime} />
          <SiteFeatures planarWater={deviceProfile === "desktop" && (qualityTier === "high" || qualityTier === "ultra")} />
          <Atmosphere time={effectiveTime} />
          <SpatialContextLayer onStatus={onContextStatus} />
          {selected && <SelectionRing sel={selected} />}
          {showDebug && <TerrainDebug />}
          {/* Enables fog on every material; the shared aerial-perspective chunk does the real work. */}
          <fog attach="fog" args={[fogColor, 1100, 5500]} />
          {game && (
            <GameRuntime game={game} playing={playing} status={session.status} time={effectiveTime} />
          )}
          <ShaderWarmup
            phase={warmupPhase}
            output={deviceProfile === "portable" ? "canvas" : "linear"}
            onProgress={onWarmupProgress}
            onDone={onWarmupDone}
          />
          {!warming && !ready && <ReadyProbe key={warmupPhase} onReady={onFramesDrawn} />}
        </Suspense>

        {/* Mounted from the start, so materials are built once, for the output they really draw to. */}
        {deviceProfile !== "portable" && (
          <EffectComposer multisampling={0} stencilBuffer={false}>
            {enableAO ? (
              <N8AO
                aoRadius={qualityTier === "medium" ? 2.2 : 2.6}
                intensity={qualityTier === "medium" ? 1.6 : 2.1}
                distanceFalloff={1.4}
                aoSamples={qualityTier === "ultra" ? 24 : qualityTier === "high" ? 16 : 8}
                denoiseSamples={qualityTier === "medium" ? 4 : 8}
                denoiseRadius={10}
                color={sky.preset.night ? "#05070d" : "#140805"}
                halfRes={qualityTier !== "ultra"}
                depthAwareUpsampling
              />
            ) : (
              <></>
            )}
            {/* HDR bloom, tone mapping and grading in one pass; anti-aliasing runs
                after it on the display-referred image. */}
            <EffectGroup>
              {qualityTier !== "low" ? <DriveBlur game={game} active={immersive && canBlur && blur} /> : <></>}
              {qualityTier !== "low" ? <DustShafts tier={qualityTier} /> : <></>}
              <Bloom
                mipmapBlur
                intensity={sky.preset.night ? 0.85 : 0.42}
                luminanceThreshold={sky.preset.night ? 0.55 : 1.15}
                luminanceSmoothing={0.35}
                radius={0.78}
                levels={qualityTier === "low" ? 5 : 8}
              />
              <CinematicGrade grade={sky.preset.grade} />
              {/* Altered Signal grade (fiction, play mode only); low tier uses a CSS fallback. */}
              {alteredVisible && game && qualityTier !== "low" ? (
                <SpectralGrade presentation={game.afterHours.presentation} />
              ) : (
                <></>
              )}
            </EffectGroup>
            <SMAA preset={qualityTier === "low" ? SMAAPreset.MEDIUM : SMAAPreset.ULTRA} />
          </EffectComposer>
        )}
        {deviceProfile !== "portable" && <HdrOutput />}
        <MustangReflections
          game={game}
          enabled={deviceProfile !== "portable" && (qualityTier === "high" || qualityTier === "ultra")}
        />

        <CameraTracker
          markerRef={markerRef}
          telemetryRef={telemetryRef}
          vehicleMarkersRef={vehicleMarkersRef}
          game={game}
          playing={playing}
        />
        <Controls mode={mode} focus={focus} />
        {import.meta.env.DEV && <CaptureCameraBridge />}
      </Canvas>}
    </div>
  );
}
