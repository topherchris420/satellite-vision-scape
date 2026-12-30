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

/** Takedown has its own six. A run against the patrol should not be judged on how little it met. */
export const FIGHTS = [
  {
    id: "five",
    name: "Five down",
    goal: () => "Take down five cruisers",
    won: (r: JoyrideState) => r.takedown!.log.length >= 5,
  },
  {
    id: "kinds",
    name: "Variety",
    goal: () => "Take cruisers down three different ways",
    won: (r: JoyrideState) => new Set(r.takedown!.log.map((e) => e.how)).size >= 3,
  },
  {
    id: "chain",
    name: "Chain reaction",
    goal: () => "Chain four takedowns",
    won: (r: JoyrideState) => r.takedown!.bestChain >= 4,
  },
  {
    id: "revenge",
    name: "Last word",
    goal: () => "Take a cruiser down with your own wreck",
    won: (r: JoyrideState) => r.takedown!.log.some((e) => e.how === "revenge"),
  },
  {
    id: "oncoming",
    name: "Wrong side",
    goal: () => "Drive 400 m into oncoming traffic",
    won: (r: JoyrideState) => r.takedown!.oncoming >= 400,
  },
  {
    id: "upright",
    name: "On all fours",
    goal: () => "Escape without crashing",
    won: (r: JoyrideState) => r.takedown!.crashes === 0,
  },
] as const;

export type ChallengeId = (typeof CHALLENGES | typeof FIGHTS)[number]["id"];
/** The medals a run can win. */
export const medalsFor = (takedown: boolean) => (takedown ? FIGHTS : CHALLENGES);

export function earned(run: JoyrideState): ChallengeId[] {
  if (run.status !== "escaped") return [];
  return medalsFor(!!run.takedown)
    .filter((c) => c.won(run))
    .map((c) => c.id);
}
