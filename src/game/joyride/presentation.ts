/** All visual timing follows the race clock. Weather cannot change a replay. */
export const VIEWS = ["Chase", "Hood", "Cockpit", "Wide"] as const;
export const nextView = (index: number) => (index + 1) % VIEWS.length;

export function weatherAt(t: number) {
  const shower = 0.5 - 0.5 * Math.cos((t * Math.PI) / 10);
  const dusk = Math.min(1, t / 62);
  const rain = 0.18 + 0.82 * shower;
  return { rain, dusk, mist: 0.0065 + 0.0058 * rain, night: 0.26 * rain + 0.74 * dusk };
}

/** Measure elapsed display time, never the clamped physics delta. Allow
 * headroom at 60 Hz and avoid chasing isolated frames during shader warmup. */
export function displayBudget(ceiling: number) {
  let pixels = ceiling,
    fps = 0,
    frames = 0,
    seconds = 0,
    fast = 0;
  function reset() {
    fps = frames = seconds = fast = 0;
  }
  return {
    reset,
    get fps() {
      return fps;
    },
    get pixels() {
      return pixels;
    },
    sample(dt: number) {
      if (dt <= 0) return;
      seconds += dt;
      frames++;
      if (seconds < 0.8) return;
      fps = frames / seconds;
      fast = fps > 57 ? fast + 1 : 0;
      if (fps < 52) pixels = Math.max(185000, Math.floor(pixels * Math.max(0.68, fps / 58)));
      if (fast >= 4) {
        pixels = Math.min(ceiling, Math.round(pixels * 1.08));
        fast = 0;
      }
      frames = seconds = 0;
    },
  };
}

/** Accumulate the actual intervals between presented animation callbacks.
 * Exclude pauses (the first callback has no previous timestamp). Keep a
 * bounded histogram, never per-frame allocations or a device identifier. */
export function frameReport() {
  const bins = new Uint32Array(1002);
  let seconds = 0,
    frames = 0,
    withinBudget = 0;
  return {
    clear() {
      seconds = frames = withinBudget = 0;
      bins.fill(0);
    },
    record(dt: number) {
      if (!(dt > 0 && Number.isFinite(dt))) return;
      frames++;
      seconds += dt;
      if (dt <= 0.02) withinBudget++;
      bins[Math.min(1001, Math.round(dt * 1000))]++;
    },
    summary() {
      if (!frames) return null;
      let left = Math.ceil(frames * 0.95),
        p95 = 0;
      while (left > bins[p95]) left -= bins[p95++];
      return { fps: frames / seconds, frames, seconds, p95, withinBudget: withinBudget / frames };
    },
  };
}
