import { CHALLENGES, earned, FIGHTS, type ChallengeId } from "./challenges";
import { tuned } from "./garage";
import type { JoyrideState } from "./model";
import type { Mode } from "./rules";

/**
 * Runs that cannot be compared do not share a board: with and without the
 * helicopter, with and without the fighting, and in a stock or a changed car.
 */
type Event = "" | "takedown." | "takedown.tuned.";
export type Board = `${Event}${Mode}${"" | ".air"}`;
export const boardFor = (mode: Mode, air: boolean, takedown: boolean, changed: boolean): Board =>
  `${takedown ? (changed ? "takedown.tuned." : "takedown.") : ""}${mode}${air ? ".air" : ""}`;
export const boardOf = (run: JoyrideState): Board =>
  boardFor(run.mode, !!run.heli, !!run.takedown, !!run.takedown && tuned(run.takedown.build));
export const BOARDS: Board[] = (["", "takedown.", "takedown.tuned."] as const).flatMap((event) =>
  (["", ".air"] as const).flatMap((air) =>
    (["arcade", "expert"] as const).map((mode): Board => `${event}${mode}${air}`),
  ),
);
const ALL = [...CHALLENGES, ...FIGHTS].map((c) => c.id);

/** What this browser remembers of one driving mode. */
export interface Best {
  score: number;
  /** Fastest escape in seconds. 0 until there is one. */
  time: number;
  medals: ChallengeId[];
}
export const blank = (): Best => ({ score: 0, time: 0, medals: [] });

export function parseRecord(raw: string | null): Best {
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<Best> | null;
    const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
    const medals: unknown = saved?.medals;
    return {
      score: number(saved?.score),
      time: number(saved?.time),
      medals: ALL.filter((id) => Array.isArray(medals) && medals.includes(id)),
    };
  } catch {
    return blank();
  }
}

/** Fold a finished run in. `fastest` says whether its line should become the ghost. */
export function improve(before: Best, run: JoyrideState) {
  if (run.status !== "escaped") return { record: before, fresh: [], fastest: false };
  const won = earned(run);
  const fastest = !before.time || run.elapsed < before.time;
  return {
    record: {
      score: Math.max(before.score, Math.floor(run.score)),
      time: fastest ? run.elapsed : before.time,
      medals: ALL.filter((id) => before.medals.includes(id) || won.includes(id)),
    },
    fresh: won.filter((id) => !before.medals.includes(id)),
    fastest,
  };
}
