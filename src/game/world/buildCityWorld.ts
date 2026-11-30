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
/**
 * The waterfront district. Harbor Avenue (x −14…14) and its twenty blocks
 * are the original core; around them the city carries on: Bayview Avenue on
 * the bay side and Market Avenue inland, service streets behind the blocks,
 * a downtown north of the north plaza, warehouses south of the south plaza,
 * an edge road inland and a promenade on the bay.
 *
 * Compass: +Z is north, and facing north −X is on your right, so −X is east
 * and +X is west. The bay is to the west (+X).
 */
export const CITY_BOUNDS = { halfWidth: 112, minZ: -180, maxZ: 412 };

/** North–south streets, as [low, high] edges in x (east to west). */
export const STREETS_NS = {
  eastEdge: [-112, -100],
  market: [-82.5, -62.5],
  eastService: [-44.5, -32],
  harbor: [-14, 14],
  westService: [32, 44.5],
  bayview: [62.5, 82.5],
  promenade: [100, 112],
} as const;

/** East–west streets, as [south, north] edges in z. */
export const STREETS_EW = {
  southEdge: [-180, -158],
  mission: [-100, -86],
  southPlaza: [-28.5, -10],
  northPlaza: [233, 253.5],
  pacific: [318, 332],
  northEdge: [390, 412],
} as const;

/** Centre lines of the avenues beyond Harbor Avenue. */
export const AVENUE = { bayview: 72.5, market: -72.5 } as const;

/**
 * Kicker ramps for stunt jumps: the ground rises from `start` to a lip
 * `height` metres up over `length` metres along `yaw`, then falls away over
 * `back` metres. They are part of the ground itself, so wheels and feet ride
 * them like any slope.
 */
export const RAMPS = [
  // On the avenue's median, between the two lanes: a long run-up from the south.
  { x: 0, z: 112, yaw: 0, length: 7.5, back: 3.6, width: 3.4, height: 1.55 },
  // In the north plaza, clear of the traffic line, jumping east.
  { x: 3, z: 249.2, yaw: -Math.PI / 2, length: 7, back: 3.4, width: 3.4, height: 1.45 },
  // Bayview Avenue's median: the warehouse straight by the docks is the run-up.
  { x: 72.5, z: -12, yaw: 0, length: 7.5, back: 3.6, width: 3.2, height: 1.6 },
  // Market Avenue's median, jumping south towards the plaza.
  { x: -72.5, z: 214, yaw: Math.PI, length: 7.5, back: 3.6, width: 3.2, height: 1.6 },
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
export type District = "core" | "downtown" | "warehouse" | "residential" | "market" | "dock";

export interface CityBlock {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  frontage: string;
  /** Which way the shopfront faces along x (−1 towards −X, east; +1 towards +X, west). */
  face: -1 | 1;
  district: District;
}

const CORE_BLOCKS: CityBlock[] = Array.from({ length: 20 }, (_, i) => {
  const row = Math.floor(i / 2);
  return {
    x: i % 2 ? 23 : -23,
    z: row * 25 - 1,
    width: 18,
    depth: 18,
    height: 5 + ((row * 7 + i * 3) % 10),
    frontage:
      i === 0 ? "VERS3  /  FIELD LAB" : i === 3 ? "DAWN BREAD" : i === 18 ? "HARBOR TABLE" : "",
    face: i % 2 ? -1 : 1,
    district: "core" as const,
  };
});

/** Rows of blocks south and north of the core, the same for every column (z bands). */
const SOUTH_ROWS: [number, number][] = [
  [-158, -132.5],
  [-125.5, -100],
  [-86, -60.75],
  [-53.75, -28.5],
];
const NORTH_ROWS: [number, number][] = [
  [253.5, 282.25],
  [289.25, 318],
  [332, 357.5],
  [364.5, 390],
];
/** Beside the core, the outer columns have full cross streets every 50 m. */
const MID_ROWS: [number, number][] = [
  [-10, 29.5],
  [43.5, 79.5],
  [93.5, 129.5],
  [143.5, 179.5],
  [193.5, 233],
];
/** Block columns beyond the core, as [low, high] edges in x. */
const OUTER_COLUMNS: [number, number][] = [
  [-100, -82.5],
  [-62.5, -44.5],
  [44.5, 62.5],
  [82.5, 100],
];
const CORE_COLUMNS: [number, number][] = [
  [-32, -14],
  [14, 32],
];

const NAMES: Record<string, string> = {
  "-91:-113": "MISSION AUTO PARTS",
  "-53:-73": "COLD STORE 9",
  "54:-41": "SEAWARD FREIGHT",
  "91:-145": "PIER 14 STORES",
  "-91:10": "MARKET LAUNDRY",
  "-53:112": "MARKET MOTEL",
  "-91:162": "HILLCREST FLATS",
  "54:62": "BAYVIEW HALL",
  "54:162": "FERRY ROW HOSTEL",
  "91:112": "BAYSIDE FISH CO",
  "-23:268": "PACIFIC TRUST",
  "23:268": "HARBOR LIGHTS CINEMA",
  "-23:345": "UNION HOTEL",
  "23:377": "GRAND ARCADE",
  "-53:304": "CITY RECORDS",
  "54:304": "CORNER BAKERY",
};

function district(x: number, z: number): District {
  if (z > 253) return "downtown";
  if (z < -28) return "warehouse";
  if (x < 0) return "residential";
  return x > 80 ? "dock" : "market";
}

function heightFor(d: District, i: number): number {
  const r = (i * 37 + 11) % 17;
  switch (d) {
    case "downtown":
      return 16 + ((r * 3) % 21);
    case "warehouse":
      return 6 + (r % 6);
    case "residential":
      return 8 + (r % 8);
    case "dock":
      return 7 + (r % 5);
    default:
      return 9 + (r % 10);
  }
}

function blocksFor(columns: [number, number][], rows: [number, number][]): CityBlock[] {
  const out: CityBlock[] = [];
  for (const [x0, x1] of columns)
    for (const [z0, z1] of rows) {
      const x = (x0 + x1) / 2,
        z = (z0 + z1) / 2;
      const d = district(x, z);
      // Shopfronts face the nearest avenue.
      const avenues = [-72.5, 0, 72.5];
      const nearest = avenues.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
      out.push({
        x,
        z,
        width: x1 - x0,
        depth: z1 - z0,
        height: 0,
        frontage: NAMES[`${Math.round(x)}:${Math.round(z)}`] ?? "",
        face: nearest < x ? -1 : 1,
        district: d,
      });
    }
  return out;
}

const OUTER_BLOCKS = [
  ...blocksFor(CORE_COLUMNS, [...SOUTH_ROWS, ...NORTH_ROWS]),
  ...blocksFor(OUTER_COLUMNS, [...SOUTH_ROWS, ...MID_ROWS, ...NORTH_ROWS]),
].map((b, i) => ({ ...b, height: heightFor(b.district, i) }));

/** Every block in the city: the twenty core blocks first (their indices are the story's), then the rest. */
export const CITY_BLOCKS: CityBlock[] = [...CORE_BLOCKS, ...OUTER_BLOCKS];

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
