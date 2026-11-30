import type { GameDistrict } from "../Game";
import { VEHICLE_VARIANTS } from "../vehicles/VehicleSpec";
import { CollisionWorld } from "./CollisionWorld";
import { CollisionLayer, createBox } from "./colliders";
import { GroundQuery, boxSurface } from "./GroundQuery";

export const LAB = { x: -11, z: 0 };
export const SHELTER = { x: -10.6, z: 218 };
/** Dawn Bread's van waits at the kerb under the bakery sign. */
export const BAKERY = { x: 8.4, z: 26 };
/**
 * The morning run keeps right: up the kerb, across into the northbound lane,
 * and a delivery stop with the hazards on outside Harbor Table.
 */
export const DELIVERY_ROUTE: [number, number][] = [
  [BAKERY.x, BAKERY.z],
  [8, 42],
  [3, 54],
  [-3.6, 66],
  [-4, 126],
  [-4, 174],
  [-4.2, 206],
  [-4.8, 222],
];
export const CITY_BOUNDS = { halfWidth: 45, minZ: -29, maxZ: 254 };

/**
 * Kicker ramps for stunt jumps: the ground rises from `start` to a lip
 * `height` metres up over `length` metres along `yaw`, then falls away over
 * `back` metres. They are part of the ground itself, so wheels and feet ride
 * them like any slope.
 */
export const RAMPS = [
  // On the avenue's median, between the two lanes: a long run-up from the south.
  { x: 0, z: 112, yaw: 0, length: 7.5, back: 3.6, width: 3.4, height: 1.55 },
  // In the north plaza, clear of the traffic line, jumping west.
  { x: 3, z: 249.2, yaw: -Math.PI / 2, length: 7, back: 3.4, width: 3.4, height: 1.45 },
] as const;

/** Ground height of the ramps at (x, z); 0 off them. */
export function rampHeight(x: number, z: number): number {
  let h = 0;
  for (const r of RAMPS) {
    const fx = Math.sin(r.yaw),
      fz = Math.cos(r.yaw);
    const dx = x - r.x,
      dz = z - r.z;
    const u = dx * fx + dz * fz;
    const v = dx * fz - dz * fx;
    if (Math.abs(v) > r.width / 2 || u < 0 || u > r.length + r.back) continue;
    h = Math.max(h, u <= r.length ? (r.height * u) / r.length : r.height * (1 - (u - r.length) / r.back));
  }
  return h;
}

/** The lip of each ramp, where a jump starts. */
export const RAMP_LIPS = RAMPS.map((r) => ({
  x: r.x + Math.sin(r.yaw) * r.length,
  z: r.z + Math.cos(r.yaw) * r.length,
  yaw: r.yaw,
}));
export const CITY_BLOCKS = Array.from({ length: 20 }, (_, i) => {
  const row = Math.floor(i / 2);
  return {
    x: i % 2 ? 23 : -23,
    z: row * 25 - 1,
    width: 18,
    depth: 18,
    height: 5 + ((row * 7 + i * 3) % 10),
    frontage:
      i === 0 ? "VERS3  /  FIELD LAB" : i === 3 ? "DAWN BREAD" : i === 18 ? "HARBOR TABLE" : "",
  };
});

export function buildCityWorld() {
  const collision = new CollisionWorld();
  const ground = new GroundQuery(rampHeight, (x, z, out) => {
    // Slope from the height field; flat everywhere but the ramps.
    const e = 0.05;
    const gx = (rampHeight(x + e, z) - rampHeight(x - e, z)) / (2 * e);
    const gz = (rampHeight(x, z + e) - rampHeight(x, z - e)) / (2 * e);
    const l = Math.hypot(gx, 1, gz);
    return Object.assign(out, { x: -gx / l, y: 1 / l, z: -gz / l });
  });
  const { halfWidth, minZ, maxZ } = CITY_BOUNDS;
  ground.addSurface(
    boxSurface([0, (maxZ + minZ) / 2], [2 * halfWidth, maxZ - minZ], 0, "flat", 0, "asphalt"),
  );
  const wall = (x: number, z: number, width: number, depth: number, height: number) =>
    collision.addStatic(
      createBox({
        x,
        z,
        hx: width / 2,
        hz: depth / 2,
        rot: 0,
        y0: -1,
        y1: height,
        layer: CollisionLayer.Structure,
      }),
    );
  for (const b of CITY_BLOCKS) wall(b.x, b.z, b.width, b.depth, b.height);
  for (const x of [-halfWidth, halfWidth]) wall(x, (maxZ + minZ) / 2, 1, maxZ - minZ, 3);
  for (const z of [minZ, maxZ]) wall(0, z, halfWidth * 2, 1, 3);
  return { collision, ground, gateSites: [] };
}

export const CITY_DISTRICT: GameDistrict = {
  buildWorld: buildCityWorld,
  playerSpawn: { x: -9.3, z: 0.5, yaw: 0 },
  vehicleSpawns: [
    {
      x: -8.4,
      z: 8,
      yaw: 0,
      variant: {
        ...VEHICLE_VARIANTS.oliveWagon,
        callsign: "RAIN-2",
        paint: "#19736b",
        roof: "open",
        rear: "open",
      },
    },
  ],
};
