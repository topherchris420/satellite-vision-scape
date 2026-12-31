import { CHALLENGES, earned, FIGHTS, type ChallengeId } from "./challenges";
import { sameBuild, tuned, type Build } from "./garage";
import type { JoyrideState } from "./model";
import type { Settings } from "./settings";
import type { Mode } from "./rules";
import { TRAFFIC } from "./traffic";

/**
 * Runs that cannot be compared do not share a board: with and without the
 * helicopter, with and without the fighting, and in a stock or a changed car.
 */
const PREFIXES = [
  "",
  "takedown.",
  "takedown.tuned.",
  "rush.",
  "rush.tuned.",
  "duel.",
  "duel.tuned.",
] as const;
type Course = (typeof PREFIXES)[number];
type Surface = Course | `dry.${Exclude<Course, "">}`;
export type Board = `${Surface}${Mode}${"" | ".air"}`;
export function boardFor(
  mode: Mode,
  air: boolean,
  event: Settings["event"],
  changed: boolean,
  dry = false,
): Board {
  const prefix = event === "pursuit" ? "" : (`${event}.${changed ? "tuned." : ""}` as const);
  const surface: Surface = prefix && dry ? `dry.${prefix}` : prefix;
  return `${surface}${mode}${air ? ".air" : ""}`;
}
export function boardOf(run: JoyrideState): Board {
  const game = run.takedown;
  return boardFor(
    run.mode,
    !!run.heli,
    !game ? "pursuit" : game.rush ? "rush" : game.duel ? "duel" : "takedown",
    !!game && tuned(game.build),
    game?.dry,
  );
}
/** Whether the car was built to something that is not in your garage, as in a friend's challenge. */
export const borrowed = ({ takedown: game }: JoyrideState, own: Build) =>
  !!game && tuned(game.build) && !sameBuild(game.build, own);
/** Whether a run belongs on your boards. One with its own traffic cannot be set up in the menu. */
export const counts = (run: JoyrideState, own: Build) =>
  (!run.takedown || run.takedown.seed === TRAFFIC) && !borrowed(run, own);
const SURFACES: Surface[] = [...PREFIXES];
for (const prefix of PREFIXES) if (prefix) SURFACES.push(`dry.${prefix}`);
export const BOARDS: Board[] = SURFACES.flatMap((event) =>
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

// The new traffic, scoring and time limits change the line to beat in
// Takedown. Leave the old data intact. The Pursuit simulation is unchanged.
const revised = (on: Board) => on.startsWith("takedown.");
const oldRecordKey = (on: Board) => "pine-gap.joyride.record.v2." + on;
export const recordKey = (on: Board) =>
  revised(on) ? "pine-gap.joyride.record.v3." + on : oldRecordKey(on);
export const ghostKey = (on: Board) =>
  (revised(on) ? "pine-gap.joyride.ghost.v2." : "pine-gap.joyride.ghost.v1.") + on;

/** Keep earned badges even when the fastest time and point total start afresh. */
export function readBest(on: Board, read: (key: string) => string | null): Best {
  const saved = read(recordKey(on));
  if (saved === null && revised(on))
    return { ...blank(), medals: parseRecord(read(oldRecordKey(on))).medals };
  return parseRecord(saved);
}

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
