import type { Settings } from "@/game/joyride/settings";

const NAMES: Record<Settings["event"], string> = {
  takedown: "Takedown",
  rush: "Dome Rush",
  duel: "Duel",
  pursuit: "Pursuit",
};
export const eventName = (event: Settings["event"]) => NAMES[event];

/** A signed number. The sign says which way it went, not whether that is good. */
export const difference = (n: number, digits = 0) =>
  (n < 0 ? "−" : n > 0 ? "+" : "") + Math.abs(n).toFixed(digits);
