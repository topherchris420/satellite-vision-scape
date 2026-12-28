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

export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** Road coordinates, like the cars. The height is that of the cabin. */
export interface Helicopter {
  s: number;
  x: number;
  y: number;
  /** Along the road, across it, and up. */
  speed: number;
  lateral: number;
  climb: number;
  station: "ahead" | "behind";
  /** 0 to 1 while it locks on. It fires at 1 and holds there until the last missile lands. */
  tell: number;
  /** Missiles still to go in this attack. */
  rounds: number;
  /** No new attack before this. */
  next: number;
  fired: number;
  shotAt: number;
}

/** Position, velocity and nose direction are in world space. The marker is on the road. */
export interface Missile {
  id: number;
  born: number;
  p: Vec;
  v: Vec;
  axis: Vec;
  aim: { s: number; x: number };
  /** Seconds to the marker. */
  ttg: number;
  /** The marker has stopped following. */
  committed: boolean;
}

export interface Blast {
  id: number;
  t: number;
  s: number;
  x: number;
  y: number;
  direct: boolean;
  /** Which crater it dug, or -1. */
  crater: number;
}

/** A hole in the road, in road coordinates. */
export interface Crater {
  s: number;
  x: number;
  radius: number;
  depth: number;
  t: number;
}

/** The body on its springs, relative to ordinary ride height. */
export interface Ride {
  y: number;
  vy: number;
  pitch: number;
  vp: number;
  roll: number;
  vr: number;
  /** Height and climb of each wheel: front left, front right, rear left, rear right. */
  hub: number[];
  drop: number[];
}

/** A contact, in the Mustang's own frame. Sound, sparks and bodywork read these. */
export interface Impact {
  t: number;
  kind:
    | "wall"
    | "cruiser"
    | "blockade"
    | "container"
    | "barricade"
    | "landing"
    | "crater"
    | "blast"
    | "missile";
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
  /** Null on the classic course. */
  heli: Helicopter | null;
  missiles: Missile[];
  blasts: Blast[];
  craters: Crater[];
  ride: Ride;
  /** Weight on the tyres as a share of the usual. 0 is off the ground. */
  load: number;
  /** Missiles that missed, and that did not. */
  evaded: number;
  lastEvaded: number;
  struck: number;
  lastStruck: number;
  /** 0 to 1: how much of the road under the car is rubble. */
  roughRoad: number;
  lastRough: number;
  /** Seconds until lockdown. */
  limit: number;
  car: Rider;
  police: Pursuer[];
  roadblocks: Rider[];
  panels: { s: number; x: number; hitAt: number }[];
  elapsed: number;
  status: "running" | "escaped" | "busted" | "timeout" | "wrecked";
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
