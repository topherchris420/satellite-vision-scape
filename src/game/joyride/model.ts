import type { Mode } from "./rules";

/** All positions are in metres, angles in radians and timestamps in simulation seconds. */
export interface Rider {
  s: number;
  x: number;
  y: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  steer: number;
  active: boolean;
}

export interface Pursuer extends Rider {
  lateral: number;
  recovery: number;
  /** 0 to 1 while the cruiser signals a move. At 1 it commits. */
  tell: number;
  /** Seconds left of a committed ram, and where it is aimed. */
  lunge: number;
  aim: number;
}

/** A contact, in the Mustang's own frame. Sound, sparks and bodywork read these. */
export interface Impact {
  t: number;
  kind: "wall" | "cruiser" | "blockade" | "container" | "barricade" | "landing" | "rough-road";
  /** -1 left to 1 right, and -1 rear to 1 front. */
  x: number;
  z: number;
  /** 0 to 1. */
  force: number;
}

/**
 * ram: a cruiser beside you swings in. box: one ahead brakes while another
 * holds your flank. cut: an interceptor on the shoulder ahead crosses your lane.
 */
export type Play = "none" | "ram" | "box" | "cut";

export interface JoyrideInput {
  /** Pedals take a trigger's travel (0 to 1) or a key. */
  throttle: boolean | number;
  brake: boolean | number;
  steer: number;
  boost: boolean;
  handbrake: boolean;
}

export interface JoyrideState {
  mode: Mode;
  /** Optional unranked cinematic road-hazard variant. */
  aerialFinale: boolean;
  scars: number[];
  roughRoad: number;
  lastRough: number;
  /** Seconds until lockdown. */
  limit: number;
  car: Rider;
  police: Pursuer[];
  roadblocks: Rider[];
  panels: { s: number; x: number; hitAt: number }[];
  elapsed: number;
  status: "running" | "escaped" | "busted" | "timeout";
  stars: number;
  heat: number;
  capture: number;
  score: number;
  nitro: number;
  boosting: boolean;
  braking: boolean;
  drifting: boolean;
  driftMeters: number;
  driftPoints: number;
  turnLoad: number;
  acceleration: number;
  longestDrift: number;
  combo: number;
  lastDrift: number;
  lastImpact: number;
  lastLanding: number;
  lastClear: number;
  lastAirTime: number;
  lastBoost: number;
  airtime: number;
  jumps: number;
  bestJump: number;
  vertical: number;
  lateral: number;
  driftAngle: number;
  lastCrash: number;
  lastSmash: number;
  lastTag: number;
  ramp: number;
  cleared: boolean;
  jumpStart: number;
  gapTime: number;
  /** Tyre grip under the car now, 1 on dry road. */
  grip: number;
  /** Depth of standing water under the car. */
  water: number;
  /** Load carried forward (braking, positive) or back (power). */
  transfer: number;
  /** Expert only: how far the wheels have locked. */
  lock: number;
  /** Seconds of upset left after a shove or a heavy landing. */
  shaken: number;
  scraping: boolean;
  /** 0 is straight, 1 is as battered as it gets. */
  damage: number;
  impacts: Impact[];
  /** The move the patrol is making, by which unit, and since when. */
  play: Play;
  playUnit: number;
  playStart: number;
  nextPlay: number;
  plays: number;
  /** The way out of a box or a cut: -1 left, 1 right. */
  boxOpen: number;
  dodges: number;
  lastDodge: number;
  breaks: number;
  lastBreak: number;
  threads: number;
  lastThread: number;
  /** Metres slid around the domes. Paid once at the target. */
  sweep: number;
  lastSweep: number;
  yard: "none" | "in" | "cut";
  lastYard: number;
}
