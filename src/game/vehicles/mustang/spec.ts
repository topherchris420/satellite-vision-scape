import type { VehicleSpec, VehicleVariant } from "../VehicleSpec";
import { DOOR, DRIVER_EYE, STEERING, WHEEL } from "./body";
import type { PlateMark } from "./plateMarks";

/**
 * The Mustang as the rest of the game needs to know it. Its handling comes from the
 * soft body in SoftCar.ts; the tyre and suspension entries below are only what the
 * shared interface asks for. Left-hand drive, as built: it is a private import.
 */
export const MUSTANG_SPEC: VehicleSpec = {
  model: "Mustang convertible",
  mass: 1500,
  yawInertia: 2500,
  frontAxle: WHEEL.frontX,
  rearAxle: WHEEL.rearX,
  track: WHEEL.track * 2,
  tyreRadius: WHEEL.radius,
  tyreWidth: WHEEL.width,
  cgHeight: 0.52,
  collider: { halfWidth: 0.91, halfLength: 2.3, centerZ: 0.04, height: 1.38, clearance: 0.16 },
  engine: {
    maxForce: 9000,
    power: 168000,
    topSpeed: 62,
    reverseTopSpeed: 13,
    reverseForceScale: 0.8,
    engineBrake: 700,
    shiftSpeeds: [0, 16, 28, 42, 54],
  },
  brakeForce: 13000,
  handbrakeForce: 6000,
  tyres: {
    frontCornering: 80000,
    rearCornering: 84000,
    handbrakeRearGrip: 0.3,
    lowSpeedClamp: 1.4,
    rearGripBias: 1.1,
    stabilityGain: 0,
    stabilityTolerance: 1,
  },
  dragArea: 0.52,
  steering: { maxAngle: 0.6, falloffSpeed: 10.5, rate: 2.1, returnRate: 3.6, wheelRatio: 5.5 },
  suspension: {
    stiffness: 75,
    damping: 5,
    travel: 0.15,
    pitchStiffness: 62,
    pitchDamping: 11,
    rollStiffness: 72,
    rollDamping: 12,
    accelPitch: 0.012,
    lateralRoll: 0.012,
    maxTilt: 0.62,
  },
  // Left-hand drive: the driver is at +X.
  driverSide: 0,
  // Sunk into the cushion: a helmet has to fit under the soft top.
  seats: { driver: [0.36, 0.47, -0.12], passenger: [-0.36, 0.47, -0.12] },
  // Low and legs out, the way the car is sat in.
  cockpit: {
    wheel: { y: STEERING.hub[1], z: STEERING.hub[0], tilt: STEERING.tilt, radius: STEERING.radius },
    recline: 0.36,
    hip: 1.62,
    knee: 0.55,
    ankle: 0.2,
  },
  eye: [-DRIVER_EYE[2], DRIVER_EYE[1], DRIVER_EYE[0]],
  doors: { hingeZ: DOOR.front, length: DOOR.front - DOOR.back, openAngle: 1.08 },
  headlightZ: 2.16,
};

/** One car's colours, linear RGB. */
export interface MustangTrim {
  paint: readonly [number, number, number];
  /** Seats; the hard trim is a shade darker. */
  leather: readonly [number, number, number];
  /** The soft top. */
  roof: readonly [number, number, number];
}

const RED = [0.36, 0.014, 0.018] as const;

export interface MustangVariant extends VehicleVariant {
  trim: MustangTrim;
  /** What is etched into its number plate, between the letters and the digits. */
  mark: PlateMark;
}

export const MUSTANGS: Record<"white" | "black", MustangVariant> = {
  /** White, with its white top up, over a red interior. */
  white: {
    callsign: "SN-1",
    paint: "#e8e9e6",
    canvas: "#e6e5e1",
    rear: "open",
    trim: { paint: [0.8, 0.805, 0.79], leather: RED, roof: [0.7, 0.695, 0.67] },
    mark: "gengwu",
  },
  /** The same car under a black top. */
  black: {
    callsign: "SN-2",
    paint: "#e8e9e6",
    canvas: "#1a1a1b",
    rear: "open",
    trim: { paint: [0.8, 0.805, 0.79], leather: RED, roof: [0.018, 0.018, 0.02] },
    mark: "monad",
  },
};
