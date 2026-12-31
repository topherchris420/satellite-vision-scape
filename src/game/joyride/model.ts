import type { Lump } from "./debris";
import type { Build, Tune } from "./garage";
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
  /** In a duel the first car in the pack is racing you, with no power to arrest. */
  rival?: true;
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
    | "missile"
    | "slam"
    | "traffic"
    | "tumble";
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

/** How a cruiser was taken out. */
export type How =
  | "counter"
  | "spin"
  | "rail"
  | "slam"
  | "shunt"
  | "traffic"
  | "roadblock"
  | "ramp"
  | "stomp"
  | "pileup"
  | "missile"
  | "revenge";

export type CivilianKind = "sedan" | "van" | "truck";
/** Traffic. Oncoming cars have a negative speed. */
export interface Civilian extends Rider {
  id: number;
  kind: CivilianKind;
  /** Which paint it wears. */
  tint: number;
  lane: number;
  /** The speed it keeps when nothing is in the way. */
  cruise: number;
  lateral: number;
  /** You have gone by it, so it has paid what it is going to pay. */
  passed: boolean;
}

export type WreckKind = "cruiser" | "mustang" | "coupe" | CivilianKind;
/** Contact in metres relative to the rigid body's centre, before it rolls away. */
export interface Dent extends Vec {
  depth?: number;
  speed?: number;
  set?: number;
  force: number;
}
/** The frame owns the physical state. Its fitted body supplies a camera pose and contact bounds. */
export interface Wreck {
  id: number;
  kind: WreckKind;
  tint: number;
  born: number;
  body: Lump;
  frame: import("./structure").Frame;
  /** Load carried by a neighbouring wreck in a pile-up, N·s. */
  support?: { id: number; push: number };
  /** Where it is across the road, how far it reaches each way, and how fast it goes. */
  x: number;
  reach: { s: number; x: number; y: number; top: number };
  along: number;
  across: number;
  /** Until then, whatever it hits is your doing. */
  credit: number;
  lastBang: number;
  pulse: number;
  /** Up to two distinct areas of permanent deformation. */
  dents: Dent[];
  /** Preserve the strike that took the car off its wheels, even if later hits are deeper. */
  initialHit?: Dent;
  burning: boolean;
}

/** Metal on metal somewhere in the scene, for whoever draws it and plays it. */
export interface Bang {
  t: number;
  p: Vec;
  v: Vec;
  force: number;
  /** Contact pair and kinetic energy dissipated in joules for a secondary hit. */
  pair?: [number, number];
  joules?: number;
  /** For a collision with the environment. */
  owner?: number;
  surface?: "road" | "rail" | "wood";
}

/** What Takedown knows about a cruiser beyond how it drives. Same order as `police`. */
export interface Unit {
  /** 0 is fresh. At 1 the next solid blow finishes it. */
  hurt: number;
  /** When you last hit it. */
  shoved: number;
  /** Heavier car, harder to move. They come at four stars. */
  heavy: boolean;
  /** Its replacement joins at this time. */
  back: number;
  /** It makes no move before this. */
  rest: number;
}

export interface TakedownEvent {
  t: number;
  how: How;
  chain: number;
  points: number;
  wreck: number;
  /** Seconds earned on this takedown, for the sprint HUD and timing. */
  bonus?: number;
  rival?: true;
}

export interface Flight {
  /** Pitch velocity imparted at the lip of a ramp, radians per second. */
  pitchRate?: number;
  /** Fractional tick in contact after arriving from flight, seconds. */
  groundTime?: number;
  airtime: number;
  vertical: number;
  ramp: number;
}

/** The gold coupé drives at police[0], sharing contact and warning rules with
 * the rest of the pack. Its position belongs to it, even after a takedown. */
export interface Duel extends Flight {
  wreck: number | null;
  shield: number;
  boosting: boolean;
  nitro: number;
  jumps: number;
}

export interface Takedown {
  /** Dry race conditions belong to the recorded run. */
  dry: boolean;
  /** Which traffic is on the road. Decided before the start, never by the clock. */
  seed: number;
  /** The rolling-start sprint beside the radomes. */
  rush: boolean;
  duel: Duel | null;
  /** Seconds spent pushing continuously against a rail. */
  railTime: number;
  /** Permanent material lost scraping the rails, as a fraction of durability. */
  abrasion: number;
  build: Build;
  tune: Tune;
  units: Unit[];
  /** Everything this run will meet, in the order the road brings it. */
  road: Civilian[];
  met: number;
  civilians: Civilian[];
  rig: import("./structure").Frame | null;
  wrecks: Wreck[];
  patches: import("./contactPatch").Patch[];
  loose: import("./runningGear").LooseWheel[];
  made: number;
  bangs: Bang[];
  collisions: number;
  biggestHit: number;
  /** A side ram is edge-triggered and has to meet another body to do damage. */
  ram: { held: number; side: number; fired: number; hit: number; kicks: number };
  log: TakedownEvent[];
  chain: number;
  bestChain: number;
  cash: number;
  /** You, off your wheels: since when, and which wreck is yours. */
  crash: { since: number; wreck: Wreck; kicked: boolean; lean: number } | null;
  /** Slow-motion hold belongs to the crash until the driver releases it. */
  releaseNitro: boolean;
  crashes: number;
  lastRecovery: number;
  /** Nothing in the road can hurt you before this. */
  shield: number;
  nearMisses: number;
  lastNear: number;
  /** Metres driven into oncoming traffic, in all and in one go. */
  oncoming: number;
  oncomingNow: number;
  checks: number;
  lastCheck: number;
  /** Roadblocks driven straight through. */
  breaches: number;
  lastBreach: number;
  /** Blasts already looked at. */
  seen: number;
}

export interface JoyrideInput {
  /** Pedals take a trigger's travel (0 to 1) or a key. */
  throttle: boolean | number;
  brake: boolean | number;
  steer: number;
  boost: boolean;
  handbrake: boolean;
  /** Tap left (-1) or right (1). Only Takedown listens. */
  ram?: number;
}

export interface JoyrideState extends Flight {
  mode: Mode;
  /** Null in the classic chase, where the police cannot be fought. */
  takedown: Takedown | null;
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
  status: "running" | "escaped" | "busted" | "timeout" | "wrecked" | "outrun";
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
  transmission: import("./drivetrain").Transmission;
  acceleration: number;
  longestDrift: number;
  combo: number;
  lastDrift: number;
  lastImpact: number;
  lastLanding: number;
  lastClear: number;
  lastAirTime: number;
  lastBoost: number;
  jumps: number;
  bestJump: number;
  lateral: number;
  driftAngle: number;
  lastCrash: number;
  lastSmash: number;
  lastTag: number;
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
