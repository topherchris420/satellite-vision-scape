import type { PracticeCue } from "@/game/joyride/practice";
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

/** The cue changes only at a lesson boundary, never with the speedometer. */
export function practiceHint({ drill, phase }: PracticeCue, touch: boolean, pad: boolean) {
  if (phase === "release") return "Release the brakes, ram and nitro to begin.";
  if (phase === "passed") {
    if (drill === "drift") return "6 m drift held. Straighten up and release.";
    if (drill === "nitro") return "Nitro fired. Practice complete!";
    return "Counter landed! A takedown refills your nitro.";
  }
  if (phase === "retry")
    return drill === "left" || drill === "right"
      ? "Try again. Wait for the cue and ram toward the cruiser."
      : "Try again. Start straight and keep your speed up.";
  if (drill === "drift")
    return "Hold " + (touch ? "Drift" : pad ? "B" : "Space") + " and steer either way for 6 m.";
  if (drill === "nitro")
    return "Release both brakes. Hold " + (touch ? "Nitro" : pad ? "A or RB" : "Shift") + " for ½ s.";
  const action = touch
    ? "Tap Ram " + drill
    : pad
      ? "Flick the right stick " + drill
      : "Tap " + (drill === "left" ? "Q" : "E") + " to ram " + drill;
  return phase === "now"
    ? action + " now. Time waits for your tap."
    : "Stay straight. Wait for the cue on your " + drill + ".";
}
