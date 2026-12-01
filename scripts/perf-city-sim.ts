/**
 * Headless CPU cost of one San Fierro frame (`Game.frame` at 60 Hz): input, 120 Hz physics,
 * traffic, the crowd, police and the story, without rendering, on the quiet street and the live
 * one. Run with `bun scripts/perf-city-sim.ts`. It needs no GPU, so it says the same thing on any
 * machine with a similar CPU; the browser adds the scene update and drawing on top.
 */
import { Game } from "../src/game/Game";
import { CityLife } from "../src/game/city/CityLife";
import { CityStoryLayer } from "../src/game/campaign/CityStoryLayer";
import { CITY_DISTRICT } from "../src/game/world/buildCityWorld";

const FRAME = 1 / 60;

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function street(live: boolean) {
  const saves = new Map<string, string>();
  const storage = {
    getItem: (k: string) => saves.get(k) ?? null,
    setItem: (k: string, v: string) => void saves.set(k, v),
    removeItem: (k: string) => void saves.delete(k),
  };
  const game = new Game({ visuals: false, district: CITY_DISTRICT, storage });
  const life = live ? new CityLife(game, { storage, ambient: true }) : null;
  const mission = new CityStoryLayer(game, storage, undefined, life ?? undefined);
  return {
    game,
    frame: () => game.frame(FRAME, { simulate: true, camera: null, establishing: false }),
    dispose() {
      mission.dispose();
      life?.dispose();
      game.dispose();
    },
  };
}

for (const live of [false, true]) {
  const s = street(live);
  for (let i = 0; i < 300; i++) s.frame();
  for (const [label, key] of [
    ["standing at the lab", null],
    ["walking up the avenue", "KeyW"],
  ] as const) {
    if (key) s.game.input.keyDown(key);
    const times: number[] = [];
    for (let i = 0; i < 1200; i++) {
      const t0 = performance.now();
      s.frame();
      times.push(performance.now() - t0);
    }
    if (key) s.game.input.keyUp(key);
    console.log(
      `${(live ? "live" : "quiet").padEnd(6)} ${label.padEnd(24)} median ${percentile(times, 0.5).toFixed(3)} ms · p95 ${percentile(times, 0.95).toFixed(3)} ms · max ${Math.max(...times).toFixed(3)} ms`,
    );
  }
  s.dispose();
}
