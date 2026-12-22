import type { VehicleSpec, VehicleVariant } from "../VehicleSpec";
import { DIALS, DOOR, DRIVER_EYE, STEERING, WHEEL } from "./body";

/**
 * The Mustang as the rest of the game needs to know it. Its handling comes from the
 * soft body in SoftCar.ts; the tyre and suspension entries below are only what the
 * shared interface asks for. Left-hand drive, as built: it is a private import.
 */
export const MUSTANG_SPEC: VehicleSpec = {
  model: "Mustang LX 5.0",
  mass: 1500,
  yawInertia: 2500,
  frontAxle: WHEEL.frontX,
  rearAxle: WHEEL.rearX,
  track: WHEEL.track * 2,
  tyreRadius: WHEEL.radius,
  tyreWidth: WHEEL.width,
  cgHeight: 0.52,
  collider: { halfWidth: 0.88, halfLength: 2.29, centerZ: -0.02, height: 1.2, clearance: 0.16 },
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
  seats: { driver: [0.36, 0.52, -0.42], passenger: [-0.36, 0.52, -0.42] },
  // Low and legs out, the way the car is sat in.
  cockpit: {
    wheel: { y: STEERING.hub[1], z: STEERING.hub[0], tilt: STEERING.tilt, radius: 0.19 },
    recline: 0.24,
    hip: 1.62,
    knee: 0.55,
    ankle: 0.2,
  },
  eye: [-DRIVER_EYE[2], DRIVER_EYE[1], DRIVER_EYE[0]],
  doors: { hingeZ: DOOR.front, length: DOOR.front - DOOR.back, openAngle: 1.08 },
  headlightZ: 2.16,
};

/** Factory colours of a 1990-93 car, linear RGB. */
export interface MustangTrim {
  paint: readonly [number, number, number];
  /** Seat faces and door inserts. */
  leather: readonly [number, number, number];
}

const SCARLET = [0.42, 0.018, 0.022] as const;
const WHITE_LEATHER = [0.72, 0.69, 0.63] as const;

export interface MustangVariant extends VehicleVariant {
  trim: MustangTrim;
}

export const MUSTANGS: Record<"oxford" | "vibrant", MustangVariant> = {
  /** Oxford White over a full Scarlet Red interior. */
  oxford: {
    callsign: "LX-1",
    paint: "#e8e9e6",
    canvas: "#1a1a1b",
    rear: "open",
    trim: { paint: [0.8, 0.81, 0.79], leather: SCARLET },
  },
  /** Vibrant White over white leather with red carpet, dash and trim. */
  vibrant: {
    callsign: "LX-2",
    paint: "#eff0f2",
    canvas: "#f0efec",
    rear: "open",
    trim: { paint: [0.86, 0.87, 0.88], leather: WHITE_LEATHER },
  },
};

export { DIALS };
