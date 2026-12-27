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
}

export interface JoyrideInput {
  throttle: boolean;
  brake: boolean;
  steer: number;
  boost: boolean;
  handbrake: boolean;
}

export interface JoyrideState {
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
}
