import type { PerspectiveCamera } from "three";
import { Vector3 } from "three";
import type { Kind } from "./catalog";
import { heading, path } from "./course";
import type { Dial, Part } from "./garage";
import type { JoyrideState } from "./model";
import { newRun } from "./simulation";

/**
 * Where the garage shows the car: parked on the closed road beside the domes at
 * dusk, with the camera walking round to whatever is being changed.
 */
const PARKED = { s: 1520, x: 1.2, yaw: 0.35 };
/** The moment of the run whose light it borrows. */
export const DUSK = 23;

/** Degrees round from the nose, degrees up, metres off, and what it looks at: along, across, up. */
type Seat = readonly [number, number, number, number, number, number];
const FRONT: Seat = [32, 9, 6.2, 0.2, 0, 0.62];
const NOSE: Seat = [16, 7, 4.4, 1.5, 0, 0.55];
const BONNET: Seat = [24, 27, 4.3, 1.1, 0, 0.8];
const REAR: Seat = [152, 11, 5.0, -1.3, 0, 0.72];
const TAIL: Seat = [168, 8, 4.0, -1.8, 0, 0.55];
const WHEEL: Seat = [70, 4, 3.5, 1.1, 0.5, 0.42];
const FLANK: Seat = [78, 7, 6.0, 0, 0, 0.6];
const ROOF: Seat = [118, 24, 4.6, -0.3, 0, 0.95];
const SEATS: Record<Kind | Part | Dial | "stance" | "plate" | "tuning", Seat> = {
  paint: FRONT,
  finish: FRONT,
  livery: [52, 14, 6.4, 0, 0, 0.62],
  accent: [52, 14, 6.4, 0, 0, 0.62],
  wheel: WHEEL,
  rim: WHEEL,
  lip: NOSE,
  skirt: [62, 6, 5.0, 0.2, 0.3, 0.45],
  arch: [48, 10, 5.0, 0.6, 0.2, 0.55],
  hood: BONNET,
  spoiler: REAR,
  exhaust: TAIL,
  tint: [96, 10, 4.6, 0, 0, 0.95],
  head: NOSE,
  tail: TAIL,
  roof: ROOF,
  cabin: ROOF,
  neon: [66, 5, 6.2, 0, 0, 0.42],
  flame: TAIL,
  stance: FLANK,
  plate: [174, 7, 3.2, -2, 0, 0.55],
  engine: BONNET,
  nitro: TAIL,
  armour: FRONT,
  ram: NOSE,
  tuning: FRONT,
  gearing: FRONT,
  balance: FLANK,
  shot: TAIL,
};
export type Spot = keyof typeof SEATS;

const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
/** The short way round. */
const turn = (from: number, to: number) => ((((to - from + 180) % 360) + 360) % 360) - 180;

export function showroom() {
  const state: JoyrideState = newRun("arcade", false);
  Object.assign(state.car, { ...PARKED, speed: 0 });
  for (const unit of state.police) unit.active = false;
  state.elapsed = DUSK;
  let seat: Seat = FRONT;
  const at = [...FRONT] as number[];
  /** What the player's own hand has added. */
  const hand = { round: 0, up: 0, zoom: 1 };
  let idle = 0;
  const target = new Vector3();
  return {
    state,
    look(spot: Spot) {
      if (SEATS[spot] === seat) return;
      seat = SEATS[spot];
      hand.round = hand.up = 0;
      hand.zoom = 1;
      idle = 0;
    },
    /** In degrees. */
    orbit(round: number, up: number) {
      hand.round += round;
      hand.up = clamp(hand.up + up, 1.5 - seat[1], 62 - seat[1]);
      idle = -6;
    },
    zoom(by: number) {
      hand.zoom = clamp(hand.zoom * by, 0.6, 1.7);
      idle = -6;
    },
    /** Moves the camera and answers how far off the car is, for the lens. */
    frame(dt: number, camera: PerspectiveCamera, still: boolean): number {
      state.elapsed += dt;
      idle += dt;
      // Left alone, it drifts a little to either side.
      const drift = still || idle < 0 ? 0 : 7 * Math.sin(idle * 0.22);
      const k = still || dt === 0 ? 1 : 1 - Math.exp(-dt * 4.2);
      at[0] += turn(at[0], seat[0] + hand.round + drift) * k;
      for (let i = 1; i < 6; i++) {
        const goal = seat[i] + (i === 1 ? hand.up : 0);
        at[i] += ((i === 2 ? goal * hand.zoom : goal) - at[i]) * k;
      }
      const [round, up, off, along, across, height] = at;
      const { car } = state;
      const facing = heading(car.s) + car.yaw;
      path(car.s, car.x, height, target);
      target.x += Math.sin(facing) * along + Math.cos(facing) * across;
      target.z += Math.sin(facing) * across - Math.cos(facing) * along;
      // On a wide screen the panel covers one side, so the car stands on the other.
      const wide = camera.aspect > 1.15;
      const far = off * (wide ? 1 : clamp(1.35 / camera.aspect, 1, 2.1));
      const a = facing + round * RAD;
      const flat = Math.cos(up * RAD) * far;
      camera.position.set(
        target.x + Math.sin(a) * flat,
        Math.max(0.22, target.y + Math.sin(up * RAD) * far),
        target.z - Math.cos(a) * flat,
      );
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
      camera.fov = 38;
      const w = 1000 * camera.aspect;
      camera.setViewOffset(w, 1000, wide ? 0.17 * w : 0, wide ? -40 : 200, w, 1000);
      return far;
    },
  };
}
