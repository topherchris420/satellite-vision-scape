import type { Look } from "./catalog";

/** Each outlet on one bank. The muzzle axis points down local -Z then
 * turns outwards. Both the sound source and visible plume use this pose. */
export type Outlet = readonly [x: number, y: number, z: number, turn: number];
export const NOZZLES: Record<Look["exhaust"], readonly Outlet[]> = {
  stock: [[0.627, 0.29, -2.19, 0]],
  cannon: [[0.627, 0.292, -2.3, 0]],
  quad: [
    [0.565, 0.292, -2.27, 0],
    [0.675, 0.292, -2.27, 0],
  ],
  side: [[0.99, 0.205, -0.775, 0.62]],
};
