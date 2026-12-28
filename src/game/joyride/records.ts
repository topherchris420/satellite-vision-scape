import { CHALLENGES, earned, type ChallengeId } from "./challenges";
import type { JoyrideState } from "./model";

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
      medals: CHALLENGES.map((c) => c.id).filter(
        (id) => Array.isArray(medals) && medals.includes(id),
      ),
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
      medals: CHALLENGES.map((c) => c.id).filter(
        (id) => before.medals.includes(id) || won.includes(id),
      ),
    },
    fresh: won.filter((id) => !before.medals.includes(id)),
    fastest,
  };
}
