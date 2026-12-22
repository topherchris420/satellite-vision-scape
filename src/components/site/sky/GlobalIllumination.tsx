import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { GI_SPACING } from "@/lib/gi/grid";
import { giLight } from "@/lib/gi/light";
import { GI_SLICES } from "@/lib/gi/pack";
import type { GiScene } from "@/lib/gi/scene";
import { buildGiScene, PLAIN } from "@/lib/gi/site-scene";
import type { GiReply, GiRequest } from "@/lib/gi/solve.worker";
import { SKY_PRESETS, getSkyState, type SkyState, type TimeOfDay } from "./presets";
import { atmosphereUniforms, giTexture } from "./shaderChunks";
import { siteLamps } from "./SiteLights";

/** Seconds the bounced light takes to arrive once it is solved. */
const FADE_IN = 1.4;

type Solution = Pick<GiReply, "texels" | "open">;

const timeOf = (state: SkyState): TimeOfDay =>
  (Object.keys(SKY_PRESETS) as TimeOfDay[]).find((t) => SKY_PRESETS[t] === state.preset) ?? "day";

/**
 * Bounced light for the whole site. A worker traces the light probes for the
 * current time of day, then for the other two, so a change of light later is
 * instant; until a solution arrives the ambient light is the open plain's.
 * Nothing recompiles: the probes are always in the shaders, at zero strength.
 */
export function GlobalIllumination({ state, enabled }: { state: SkyState; enabled: boolean }) {
  const time = timeOf(state);
  const solved = useMemo(() => new Map<TimeOfDay, Solution>(), []);
  const shown = useRef<TimeOfDay | null>(null);
  const wanted = useRef(time);
  wanted.current = time;
  const grid = useRef<GiScene["grid"] | null>(null);

  useEffect(() => {
    if (!enabled || typeof Worker === "undefined") return;
    const scene = buildGiScene(siteLamps());
    grid.current = scene.grid;
    const queue = [wanted.current, ...(["day", "dusk", "night"] as TimeOfDay[])].filter(
      (t, i, all) => all.indexOf(t) === i && !solved.has(t),
    );
    if (queue.length === 0) return;
    const worker = new Worker(new URL("../../../lib/gi/solve.worker.ts", import.meta.url), { type: "module" });
    const ask = () => {
      // Whatever light the scene is in now goes first.
      const at = queue.indexOf(wanted.current);
      const next = queue.splice(at >= 0 ? at : 0, 1)[0];
      if (!next) return worker.terminate();
      worker.postMessage({ key: next, scene, light: giLight(getSkyState(next), PLAIN) } satisfies GiRequest);
    };
    worker.onmessage = ({ data }: MessageEvent<GiReply>) => {
      solved.set(data.key as TimeOfDay, { texels: data.texels, open: data.open });
      if (import.meta.env.DEV) console.debug(`Light probes, ${data.key}: ${Math.round(data.milliseconds)} ms`);
      ask();
    };
    // Without the worker the site simply keeps its open-plain ambient light.
    worker.onerror = () => worker.terminate();
    ask();
    return () => worker.terminate();
  }, [enabled, solved]);

  const arrived = useRef(0);
  useFrame(() => {
    const info = atmosphereUniforms.pgGiInfo.value;
    const solution = solved.get(time);
    const g = grid.current;
    if (!enabled || !solution || !g) {
      info[0] = 0;
      return;
    }
    if (shown.current !== time) {
      // The first solution fades in; later ones arrive with their new sky.
      if (shown.current === null) arrived.current = performance.now();
      shown.current = time;
      giTexture.dispose();
      giTexture.image = { data: solution.texels, width: g.nx, height: g.nz, depth: GI_SLICES };
      giTexture.needsUpdate = true;
      atmosphereUniforms.pgGiGrid.value.set([
        g.minX - GI_SPACING / 2,
        g.minZ - GI_SPACING / 2,
        1 / (g.nx * GI_SPACING),
        1 / (g.nz * GI_SPACING),
      ]);
      atmosphereUniforms.pgGiOpen.value.set(solution.open);
    }
    info[0] = Math.min(1, (performance.now() - arrived.current) / (FADE_IN * 1000));
  }, -1);

  useEffect(
    () => () => {
      atmosphereUniforms.pgGiInfo.value[0] = 0;
    },
    [],
  );
  return null;
}
