import recording from "./domeRush.json";
import { STOCK } from "./garage";
import type { Ghost } from "./ghost";
import { applyGrid, type Grid } from "./grid";
import type { Settings } from "./settings";
import { TRAFFIC } from "./traffic";

/** The race clock and poses behind the Dome Rush film, before cinematic slow motion. */
export const FILM_RUN = recording;
export const FILM_GHOST: Ghost = { ...recording.ghost, mode: "arcade" };
export const FILM_GRID: Grid = {
  kind: "film",
  event: "rush",
  mode: FILM_GHOST.mode,
  helicopter: true,
  dry: false,
  build: STOCK,
  seed: TRAFFIC,
  ghost: FILM_GHOST,
  target: {
    name: "Film",
    time: FILM_GHOST.time,
    takedowns: FILM_RUN.takedowns,
    chain: FILM_RUN.chain,
    jumps: FILM_RUN.jumps,
  },
};

/** Override only the competition rules. Keep the player's controls, comfort and presentation. */
export const filmGrid = (settings: Settings) => applyGrid(settings, FILM_GRID);
