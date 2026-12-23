import { useCallback, useEffect, useRef, useState } from "react";
import { Photon, type PhotonStats } from "@/lib/photon/engine";
import {
  DEFAULT_CAMERA,
  LIGHTING,
  type LightingPreset,
  type OrbitCamera,
} from "@/lib/photon/presets";
import { materialsFor, packMaterials, PAINTS, type PackedCar } from "@/lib/photon/scene";
import type { ModelFile } from "@/game/vehicles/mustang/model";
import type { SkyMap } from "@/lib/photon/sky";
import type { PhotonReply, PhotonRequest } from "@/lib/photon/photon.worker";
import { RasterStudio } from "./rasterStudio";
import { useOrbit } from "./useOrbit";

type Engine = "photon" | "raster";

/** Most pixels the path tracer renders while the picture settles, and while it moves. */
const STILL_PIXELS = 2_400_000;
const MOVING_SCALE = 0.5;
/** Aim for this much GPU time per frame while the picture is settling. */
const FRAME_BUDGET_MS = 14;

interface Params {
  preset: string;
  paint: string;
  engine: Engine | null;
  hdr: "auto" | "on" | "off";
  spp: number;
  model: ModelFile;
  ui: boolean;
  /** Samples a frame, for captures; 0 lets the page decide from the GPU time. */
  batch: number;
}

function readParams(): Params {
  const q = new URLSearchParams(window.location.search);
  const engine = q.get("engine");
  const hdr = q.get("hdr");
  return {
    preset: LIGHTING.some((l) => l.id === q.get("light")) ? q.get("light")! : "noon",
    paint: q.get("paint") && PAINTS[q.get("paint")!] ? q.get("paint")! : "white",
    engine: engine === "raster" || engine === "photon" ? engine : null,
    hdr: hdr === "1" ? "on" : hdr === "0" ? "off" : "auto",
    spp: Math.max(1, Math.min(65536, Number(q.get("spp")) || 2048)),
    // A phone gets the game's lighter model.
    model:
      q.get("model") === "game" || (!q.has("model") && matchMedia("(pointer: coarse)").matches)
        ? "game"
        : "studio",
    ui: q.get("ui") !== "0",
    batch: Math.max(0, Math.min(64, Number(q.get("batch")) || 0)),
  };
}

/** One worker builds the car and bakes skies, so the page never stalls. */
function useBuilder() {
  const worker = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, (r: PhotonReply) => void>());
  const next = useRef(1);
  useEffect(() => {
    const w = new Worker(new URL("../../lib/photon/photon.worker.ts", import.meta.url), {
      type: "module",
    });
    w.onmessage = ({ data }: MessageEvent<PhotonReply>) => {
      pending.current.get(data.id)?.(data);
      pending.current.delete(data.id);
    };
    worker.current = w;
    return () => w.terminate();
  }, []);
  return useCallback(
    <K extends PhotonRequest["kind"]>(request: Omit<Extract<PhotonRequest, { kind: K }>, "id">) =>
      new Promise<Extract<PhotonReply, { kind: K }>>((resolve, reject) => {
        const id = next.current++;
        pending.current.set(id, (r) =>
          r.kind === "failed"
            ? reject(new Error(r.reason))
            : resolve(r as Extract<PhotonReply, { kind: K }>),
        );
        worker.current?.postMessage({ ...request, id });
      }),
    [],
  );
}

export function MustangStudio() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [params] = useState(readParams);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [status, setStatus] = useState("Fetching the car…");
  const [light, setLight] = useState(params.preset);
  const [paint, setPaint] = useState(params.paint);
  const [dof, setDof] = useState(false);
  const [stats, setStats] = useState<PhotonStats | null>(null);
  const [ui, setUi] = useState(params.ui);
  const photon = useRef<Photon | null>(null);
  const raster = useRef<RasterStudio | null>(null);
  const moving = useRef(false);
  const camera = useRef<OrbitCamera>(DEFAULT_CAMERA);
  const build = useBuilder();
  const skies = useRef(new Map<string, SkyMap>());
  const preset = LIGHTING.find((l) => l.id === light) ?? LIGHTING[0];

  const sky = useCallback(
    async (p: LightingPreset) => {
      const known = skies.current.get(p.id);
      if (known) return known;
      const { sky } = await build<"sky">({ kind: "sky", preset: p });
      skies.current.set(p.id, sky);
      return sky;
    },
    [build],
  );

  const size = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return [1, 1] as const;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = el.clientWidth * dpr;
    let h = el.clientHeight * dpr;
    const limit = Math.sqrt(STILL_PIXELS / Math.max(1, w * h));
    const scale = Math.min(1, limit) * (moving.current ? MOVING_SCALE : 1);
    w *= scale;
    h *= scale;
    return [Math.round(w), Math.round(h)] as const;
  }, []);

  // Start the engine: WebGPU path tracing where the browser has it, WebGL otherwise.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    (async () => {
      let car: PackedCar | null = null;
      if (params.engine !== "raster" && "gpu" in navigator) {
        try {
          const p = await Photon.create(canvas, { hdr: params.hdr, maxSamples: params.spp });
          if (cancelled) return p.destroy();
          photon.current = p;
          ({ car } = await build<"car">({ kind: "car", file: params.model }));
          if (cancelled) return;
          p.setCar(car);
          setEngine("photon");
        } catch (e) {
          console.warn("Photon could not start; falling back to WebGL.", e);
          photon.current?.destroy();
          photon.current = null;
        }
      }
      if (!photon.current) {
        const r = new RasterStudio(canvas);
        raster.current = r;
        await r.setCar(PAINTS[params.paint]);
        if (cancelled) return;
        setEngine("raster");
      }
      setStatus("");
    })().catch((e: unknown) => {
      console.error(e);
      if (!cancelled) setStatus("The car could not be loaded. Reload the page to try again.");
    });
    return () => {
      cancelled = true;
      photon.current?.destroy();
      photon.current = null;
      raster.current?.dispose();
      raster.current = null;
    };
  }, [build, params]);

  // Lighting and paint.
  useEffect(() => {
    if (!engine) return;
    let stale = false;
    (async () => {
      if (photon.current) {
        const s = await sky(preset);
        if (stale || !photon.current) return;
        photon.current.setSky(s);
        photon.current.setLighting(preset);
      } else raster.current?.setLighting(preset);
    })();
    return () => {
      stale = true;
    };
  }, [engine, preset, sky]);

  useEffect(() => {
    if (!engine) return;
    const p = PAINTS[paint];
    photon.current?.setMaterials(packMaterials(materialsFor(p)));
    raster.current?.setPaint(p);
  }, [engine, paint]);

  useEffect(() => {
    camera.current = { ...camera.current, fStop: dof ? 2.8 : 0 };
    photon.current?.setCamera(camera.current);
  }, [dof, engine]);

  useOrbit(wrapRef, (c, isMoving) => {
    camera.current = { ...c, fStop: camera.current.fStop };
    moving.current = isMoving;
    photon.current?.setCamera(camera.current);
    raster.current?.setCamera(camera.current);
  });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "h" || e.key === "H") setUi((v) => !v);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // The frame loop.
  useEffect(() => {
    if (!engine) return;
    let frame = 0;
    let shown = 0;
    photon.current?.setCamera(camera.current);
    raster.current?.setCamera(camera.current);
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const [w, h] = size();
      const p = photon.current;
      if (p) {
        p.resize(w, h);
        const per =
          params.batch ||
          (p.stats.sampleMs
            ? Math.max(1, Math.min(16, Math.floor(FRAME_BUDGET_MS / p.stats.sampleMs)))
            : 1);
        p.render(moving.current ? 1 : per);
        if (now - shown > 250) {
          shown = now;
          setStats({ ...p.stats });
        }
      } else if (raster.current) {
        raster.current.resize(w, h);
        raster.current.render();
      }
    };
    frame = requestAnimationFrame(tick);
    const w = window as unknown as { __mustangStudio?: unknown };
    w.__mustangStudio = {
      engine,
      stats: () => (photon.current ? { ...photon.current.stats } : null),
      converged: () => photon.current?.converged ?? true,
      /** Resolves once the GPU has finished, and its timings have been read. */
      idle: async () => {
        await photon.current?.idle();
        await new Promise((r) => setTimeout(r, 250));
      },
      setCamera: (c: Partial<OrbitCamera>) => {
        camera.current = { ...camera.current, ...c };
        photon.current?.setCamera(camera.current);
        raster.current?.setCamera(camera.current);
      },
    };
    return () => {
      cancelAnimationFrame(frame);
      delete w.__mustangStudio;
    };
  }, [engine, size, params.batch]);

  const button = (active: boolean) =>
    `rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${active ? "bg-white text-black" : "bg-white/10 text-white/80 hover:bg-white/20"}`;

  return (
    <div ref={wrapRef} className="fixed inset-0 touch-none select-none bg-black">
      <canvas ref={canvasRef} className="h-full w-full" style={{ imageRendering: "auto" }} />
      {ui && (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-3 p-3 text-white sm:p-4">
          <div className="pointer-events-auto max-w-[22rem] rounded-lg bg-black/55 p-3 backdrop-blur">
            <div className="text-sm font-semibold">Mustang convertible</div>
            <div className="mt-0.5 text-xs text-white/70">
              {engine === "photon"
                ? "Path traced on your GPU: physical sky, sun and bounced light, in high dynamic range."
                : engine === "raster"
                  ? "Your browser has no WebGPU, so this is the game's WebGL car under the same sky."
                  : status}
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {LIGHTING.map((l) => (
                <button
                  key={l.id}
                  className={button(l.id === light)}
                  onClick={() => setLight(l.id)}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {Object.entries(PAINTS).map(([id, p]) => (
                <button key={id} className={button(id === paint)} onClick={() => setPaint(id)}>
                  {p.name}
                </button>
              ))}
            </div>
            {engine === "photon" && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button className={button(dof)} onClick={() => setDof(!dof)}>
                  Depth of field
                </button>
              </div>
            )}
            <div className="mt-3 flex gap-3 text-xs text-white/70">
              <a href="/" className="underline">
                Back to Pine Gap
              </a>
              <span>Drag to turn, scroll to zoom, H hides this</span>
            </div>
          </div>
          {stats && (
            <div className="pointer-events-none rounded-lg bg-black/55 p-3 font-mono text-[11px] leading-5 text-white/80 backdrop-blur">
              <div>
                {stats.samples} samples · {stats.width}×{stats.height}
              </div>
              <div>{stats.frameMs.toFixed(1)} ms a frame</div>
              {stats.sampleMs !== null && <div>{stats.sampleMs.toFixed(2)} ms GPU a sample</div>}
              {stats.postMs !== null && (
                <div>{stats.postMs.toFixed(2)} ms GPU filter and tone map</div>
              )}
              <div>{stats.hdr ? "HDR display output" : "Standard range output"}</div>
              <div className="max-w-[16rem] truncate">{stats.adapter}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
