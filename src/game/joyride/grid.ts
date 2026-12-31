import type { Build } from "./garage";
import type { Ghost } from "./ghost";
import type { Mode } from "./rules";
import type { Settings } from "./settings";

/** The run to compare yours with, in numbers. */
export interface Target {
  /** Who drove it, as the instruments name them. */
  name: string;
  time: number;
  takedowns: number;
  chain: number;
  jumps: number;
}

/**
 * A race that is set up for you: the film, the daily run or a friend's challenge.
 * It decides the rules and the traffic. How it looks, sounds and is steered stays yours.
 */
export interface Grid {
  kind: "film" | "daily" | "challenge";
  event: Settings["event"];
  mode: Mode;
  helicopter: boolean;
  dry: boolean;
  /** What everyone's car is built to. Null in Pursuit, which has no upgrades. */
  build: Build | null;
  seed: number;
  /** Drives beside you. A daily run brings your own instead. */
  ghost: Ghost | null;
  target?: Target;
  /** The day of a daily run, as YYYY-MM-DD in UTC. */
  day?: string;
}

/** Your settings with the race's own rules over them. They are never saved like this. */
export function applyGrid(settings: Settings, grid: Grid): Settings {
  const { event, mode, helicopter, dry } = grid;
  return { ...settings, event, mode, helicopter, dry, stock: true };
}
