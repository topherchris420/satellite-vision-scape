import { RAMPS } from "./course";
import type { JoyrideState } from "./model";
import type { Mode } from "./rules";

/** Par is a clean run with a yard cut and the tank saved for the last gap. */
export const PAR: Record<Mode, number> = { arcade: 59, expert: 57 };

/** One badge per idea in the course. All need an escape, and none needs all the others. */
export const CHALLENGES = [
  {
    id: "clear",
    name: "Clear skies",
    goal: () => "Jump all three roadblocks",
    won: (r: JoyrideState) => r.jumps === RAMPS.length,
  },
  {
    id: "sweep",
    name: "Dome sweep",
    goal: () => "Slide 40 m around the perimeter bend",
    won: (r: JoyrideState) => r.lastSweep >= 0,
  },
  {
    id: "yard",
    name: "Yard cut",
    goal: () => "Take the maintenance yard",
    won: (r: JoyrideState) => r.yard === "cut",
  },
  {
    id: "slip",
    name: "Slip the net",
    goal: () => "Dodge or break four police moves",
    won: (r: JoyrideState) => r.dodges + r.breaks >= 4,
  },
  {
    id: "clean",
    name: "Barely a scratch",
    goal: () => "Escape with 85% bodywork",
    won: (r: JoyrideState) => r.damage <= 0.15,
  },
  {
    id: "par",
    name: "Under par",
    goal: (mode: Mode) => `Escape in under ${PAR[mode]} seconds`,
    won: (r: JoyrideState) => r.elapsed < PAR[r.mode],
  },
] as const;
export type ChallengeId = (typeof CHALLENGES)[number]["id"];

export function earned(run: JoyrideState): ChallengeId[] {
  if (run.status !== "escaped") return [];
  return CHALLENGES.filter((c) => c.won(run)).map((c) => c.id);
}
