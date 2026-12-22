import { parkingLots } from "@/lib/site-layout";
import { MUSTANGS, type MustangVariant } from "../vehicles/mustang/spec";
import { VEHICLE_VARIANTS, type VehicleVariant } from "../vehicles/VehicleSpec";

/**
 * Where the player and the vehicle fleet start. Positions are expressed in
 * each parking lot's own frame, so they follow the traced layout if it is
 * refined. Lot indices refer to `parkingLots` in site-layout.
 */

type LotPlacement = {
  lot: number;
  local: [number, number];
  heading: "north" | "south" | "east" | "west";
  /** Parked this far off square (rad). */
  turn?: number;
};

const HEADING_YAW = { north: Math.PI, south: 0, east: Math.PI / 2, west: -Math.PI / 2 } as const;

function place({ lot, local, heading, turn = 0 }: LotPlacement): { x: number; z: number; yaw: number } {
  const p = parkingLots[lot];
  const rot = p.rotY ?? 0;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return {
    x: p.pos[0] + local[0] * c + local[1] * s,
    z: p.pos[1] - local[0] * s + local[1] * c,
    yaw: HEADING_YAW[heading] + rot + turn,
  };
}

/** Central compound lot beside the main halls, facing the radome field. */
export const PLAYER_SPAWN = place({ lot: 2, local: [5.5, 9], heading: "north" });

export const VEHICLE_SPAWNS: { variant: VehicleVariant; x: number; z: number; yaw: number }[] = [
  {
    variant: VEHICLE_VARIANTS.desertCanopy,
    ...place({ lot: 2, local: [-4, 2], heading: "north" }),
  },
  { variant: VEHICLE_VARIANTS.oliveWagon, ...place({ lot: 0, local: [-10, 4], heading: "south" }) },
  { variant: VEHICLE_VARIANTS.desertWagon, ...place({ lot: 1, local: [-22, 0], heading: "east" }) },
];

/**
 * Two private cars across the lot from where the player starts, one showing its nose
 * and one its tail, clear of the lane out. UV-1 stays the vehicle nearest the canteen
 * cart, as the After Hours story expects. They belong to free exploration: Free Roam
 * and the scripted scenarios, whose runs are recorded and compared, are played
 * without them.
 */
export const MUSTANG_SPAWNS: { variant: MustangVariant; x: number; z: number; yaw: number }[] = [
  { variant: MUSTANGS.oxford, ...place({ lot: 2, local: [-3.4, -13], heading: "south", turn: 0.55 }) },
  { variant: MUSTANGS.vibrant, ...place({ lot: 2, local: [-9.6, -12.2], heading: "north", turn: 0.5 }) },
];
