import recording from "./domeRush.json";
import type { Ghost } from "./ghost";
import type { Settings } from "./settings";

/** The race clock and poses behind the 28-second film, before cinematic slow motion. */
export const FILM_RUN = recording;
export const FILM_GHOST: Ghost = { ...recording.ghost, mode: "arcade" };

/** Override only the competition rules. Keep the player's controls, comfort and presentation. */
export function filmGrid(settings: Settings): Settings {
  return {
    ...settings,
    event: "rush",
    mode: FILM_GHOST.mode,
    helicopter: true,
    stock: true,
    dry: false,
  };
}
