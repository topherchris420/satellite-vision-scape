import { deriveSeed, hashString, RandomStream } from "@/lib/freeroam/rng";
import { STOCK } from "./garage";
import { parseGhost, type Ghost } from "./ghost";
import type { Grid } from "./grid";
import type { JoyrideState } from "./model";

/**
 * One race a day. The page reads the date. Everything after that follows from it,
 * so everybody meets the same traffic in the same weather, in the same stock car.
 */
export const DAILY_KEY = "pine-gap.joyride.daily.v1";

/** The day it is in UTC, so that it changes for everyone at once. */
export const dayOf = (date: Date) => date.toISOString().slice(0, 10);

export function dailyGrid(day: string): Grid {
  const seed = deriveSeed(hashString(day), "joyride daily");
  const draw = new RandomStream(seed);
  return {
    kind: "daily",
    // Pursuit has no traffic, so a day could not change it.
    event: draw.pick(["takedown", "rush", "duel"] as const),
    dry: draw.chance(0.5),
    helicopter: draw.chance(0.5),
    mode: "arcade",
    build: { ...STOCK },
    seed,
    ghost: null,
    day,
  };
}

/** What this browser remembers of the day. Yesterday's is gone. */
export interface Daily {
  day: string;
  /** Fastest escape in seconds. 0 until there is one. */
  time: number;
  score: number;
  ghost: Ghost | null;
}
const unraced = (day: string): Daily => ({ day, time: 0, score: 0, ghost: null });

export function parseDaily(raw: string | null, day: string): Daily {
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<Daily> | null;
    if (!saved || saved.day !== day) return unraced(day);
    const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
    return {
      day,
      time: number(saved.time),
      score: number(saved.score),
      ghost: saved.ghost ? parseGhost(JSON.stringify(saved.ghost), "arcade") : null,
    };
  } catch {
    return unraced(day);
  }
}

/** Fold a finished run into the day it was started on, however late it ended. */
export function improveDaily(before: Daily, day: string, run: JoyrideState, ghost: Ghost): Daily {
  if (run.status !== "escaped" || before.day > day) return before;
  const best = before.day === day ? before : unraced(day);
  const faster = !best.time || run.elapsed < best.time;
  return {
    day,
    time: faster ? run.elapsed : best.time,
    score: Math.max(best.score, Math.floor(run.score)),
    ghost: faster ? ghost : best.ghost,
  };
}
