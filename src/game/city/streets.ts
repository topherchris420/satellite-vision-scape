import { RoadNetwork } from "../freeroam/Roads";
import { CITY_BLOCKS } from "../world/buildCityWorld";

/**
 * The street plan of the San Fierro waterfront district, as the city's
 * traffic, crowd and police use it.
 *
 * Harbor Avenue runs north–south down the middle with a one-way service
 * alley behind each row of blocks, cross alleys between the blocks and an
 * open plaza at each end. Traffic keeps to the right. Every number here is a
 * world position in metres (+Z is north, +X is west: a driver facing north
 * has −X on their right).
 */

export type Pt = { x: number; z: number };

/** Lane centres on Harbor Avenue: northbound on the west half, southbound on the east. */
export const LANE = { north: -4, south: 4 } as const;
/** Kerbside parking, just inside each sidewalk. */
export const CURB = 8.4;
/** Sidewalk centre lines. */
export const SIDEWALK = 12.4;
/** Centre lines of the service alleys behind the blocks. */
export const ALLEY = 38;
/** Plaza crossings at each end of the avenue. */
export const PLAZA = { south: -19, north: 243.5 } as const;
/** Centres of the gaps between rows of blocks (the cross alleys). */
export const CROSS_ALLEYS = Array.from({ length: 9 }, (_, r) => 25 * r + 11.5);
/** Painted crossings on the avenue. */
export const CROSSWALKS = [11, 88, 163, 231] as const;

/**
 * The two traffic loops. Each stays on its own half of the district, so they
 * never cross: the west loop runs north up the avenue and back down the west
 * alley, the east loop south down the avenue and back up the east alley.
 */
export const WEST_LOOP: Pt[] = [
  { x: LANE.north, z: -8 },
  { x: LANE.north, z: 232 },
  { x: -5.2, z: 238.5 },
  { x: -9.5, z: 242.4 },
  { x: -15, z: PLAZA.north },
  { x: -30, z: PLAZA.north },
  { x: -35, z: 241.6 },
  { x: -37.6, z: 237 },
  { x: -ALLEY, z: 230 },
  { x: -ALLEY, z: -8 },
  { x: -37.6, z: -13 },
  { x: -35, z: -17.4 },
  { x: -30, z: PLAZA.south },
  { x: -15, z: PLAZA.south },
  { x: -9.5, z: -17.9 },
  { x: -5.2, z: -14 },
];
export const EAST_LOOP: Pt[] = WEST_LOOP.map((p) => ({ x: -p.x, z: p.z }))
  // Mirrored, the loop would run north up the avenue's west lane; reverse it to drive on the right.
  .reverse();

/**
 * A traffic loop as a road the Free Roam driver can follow. The loop is laid
 * out three times end to end and a driver is kept on the middle lap
 * (`wrap`), so it never meets the end of its road and turns round.
 * `shift` moves the lane to the left of the line, to pass something stopped.
 */
export class LoopRoads extends RoadNetwork {
  readonly lap: number;
  shift = 0;

  constructor(readonly loop: readonly Pt[]) {
    const closed = [...loop, loop[0]];
    let lap = 0;
    for (let i = 1; i < closed.length; i++)
      lap += Math.hypot(closed[i].x - closed[i - 1].x, closed[i].z - closed[i - 1].z);
    const points: [number, number][] = [];
    for (let k = 0; k < 3; k++)
      for (let i = k === 0 ? 0 : 1; i < closed.length; i++) points.push([closed[i].x, closed[i].z]);
    super(points, []);
    this.lap = lap;
  }

  override laneCentre(): number {
    return this.shift;
  }

  /** The same place on the middle lap. */
  wrap(s: number): number {
    if (s >= 2 * this.lap) return s - this.lap;
    if (s < this.lap) return s + this.lap;
    return s;
  }

  /** Distance along the loop (middle lap) closest to a point. */
  locate(x: number, z: number): number {
    const r = this.routes[0];
    let best = Infinity;
    let at = this.lap;
    for (let i = 0; i < r.xs.length - 1; i++) {
      if (r.cumulative[i] < this.lap || r.cumulative[i] >= 2 * this.lap) continue;
      const ax = r.xs[i],
        az = r.zs[i];
      const vx = r.xs[i + 1] - ax,
        vz = r.zs[i + 1] - az;
      const len2 = vx * vx + vz * vz;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / len2));
      const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
      if (d < best) {
        best = d;
        at = r.cumulative[i] + Math.sqrt(len2) * t;
      }
    }
    return at;
  }
}

/** Kerbside parked cars: [x, z, yaw]. Each faces the way its side of the avenue runs. */
export const PARKED: [number, number, number][] = [
  [-CURB, 46, 0],
  [-CURB, 147, 0],
  [-CURB, 186, 0],
  [CURB, 60, Math.PI],
  [CURB, 143, Math.PI],
  [CURB, 204, Math.PI],
  [-ALLEY - 4.5, 98, 0],
  [ALLEY + 4.5, 150, Math.PI],
];

/** Pursuit cruisers parked outside the precinct, ready to be stolen. */
export const PRECINCT_LOT: [number, number, number][] = [
  [-CURB, 118, 0],
  [-CURB, 130, 0],
];

/** Named places on the map. */
export const PLACES = {
  lab: { x: -11, z: 0, label: "Vers3 field lab" },
  bakery: { x: 11.5, z: 24, label: "Dawn Bread" },
  clinic: { x: 11.2, z: 49, yaw: -Math.PI / 2, label: "Harbor Clinic" },
  precinct: { x: -11.2, z: 124, yaw: Math.PI / 2, label: "Pier 9 Precinct" },
  respray: { x: 21, z: CROSS_ALLEYS[5], label: "Quick Coat Respray" },
  shop: { x: 11.6, z: 74, label: "Harbor Outfitters" },
  harbor: { x: -11.5, z: 224, label: "Harbor Table" },
} as const;

/** Storefront names the city adds to the blocks (the story's own signs keep their blocks). */
export const CITY_FRONTAGE: Record<number, string> = {
  5: "HARBOR CLINIC",
  7: "HARBOR OUTFITTERS",
  10: "PIER 9 PRECINCT",
  8: "TIDEWATER BOOKS",
  13: "FOGHORN DINER",
  15: "SALT CELLAR CAFE",
  16: "LANTERN THEATRE",
};

/** What the outfitters' counter sells. */
export const SHOP = { ammo: { rounds: 24, price: 60 }, armour: { price: 150 } } as const;

/** The respray bay: drive in, stop, pay. */
export const RESPRAY = { x: PLACES.respray.x, z: PLACES.respray.z, radius: 3.6, price: 100 };

export type PickupKind = "health" | "armour" | "cash" | "ammo";
export const PICKUPS: { id: string; kind: PickupKind; x: number; z: number; value: number }[] = [
  { id: "hp-west-alley", kind: "health", x: -ALLEY, z: 61.5, value: 50 },
  { id: "hp-east-alley", kind: "health", x: ALLEY, z: 186.5, value: 50 },
  { id: "hp-north-plaza", kind: "health", x: -22, z: 249, value: 50 },
  { id: "ar-east-south", kind: "armour", x: ALLEY + 3, z: -24, value: 100 },
  { id: "ar-west-north", kind: "armour", x: -ALLEY, z: 206, value: 100 },
  { id: "cash-cross-1", kind: "cash", x: 23, z: CROSS_ALLEYS[4], value: 150 },
  { id: "cash-cross-2", kind: "cash", x: -23, z: CROSS_ALLEYS[2], value: 100 },
  { id: "cash-south", kind: "cash", x: 0, z: -25, value: 75 },
  { id: "cash-north", kind: "cash", x: 41, z: 249, value: 200 },
  { id: "ammo-west", kind: "ammo", x: -41, z: -24, value: 24 },
  { id: "ammo-east", kind: "ammo", x: 23, z: CROSS_ALLEYS[7], value: 24 },
];
/** Seconds before a taken pickup comes back. */
export const PICKUP_RESPAWN = 90;

/** Dropped kitchen receipts hidden around the district: collect them all. */
export const RECEIPTS: { id: string; x: number; z: number }[] = [
  { id: "r1", x: -30, z: CROSS_ALLEYS[0] },
  { id: "r2", x: 30.5, z: CROSS_ALLEYS[1] },
  { id: "r3", x: -30.5, z: CROSS_ALLEYS[3] },
  { id: "r4", x: 43, z: CROSS_ALLEYS[3] },
  { id: "r5", x: 30.5, z: CROSS_ALLEYS[6] },
  { id: "r6", x: -43, z: CROSS_ALLEYS[5] },
  { id: "r7", x: -30.5, z: CROSS_ALLEYS[8] },
  { id: "r8", x: 43.2, z: -27.5 },
  { id: "r9", x: -43.2, z: -27.5 },
  { id: "r10", x: 43.2, z: 252.5 },
  { id: "r11", x: -43.2, z: 252.5 },
  { id: "r12", x: 0, z: 252.5 },
];
export const RECEIPT_REWARD = 100;
export const ALL_RECEIPTS_REWARD = 1500;

/** Where a delivery can be dropped on Morning Rounds: kerbside, by name. */
export const DROPS: { name: string; x: number; z: number }[] = [
  { name: "Harbor Table", x: -CURB, z: 220 },
  { name: "Pier 9 Precinct", x: -CURB, z: 124 },
  { name: "Harbor Clinic", x: CURB, z: 50 },
  { name: "Tidewater Books", x: -CURB, z: 99 },
  { name: "Foghorn Diner", x: CURB, z: 160 },
  { name: "Salt Cellar Cafe", x: CURB, z: 196 },
  { name: "Lantern Theatre", x: -CURB, z: 199 },
  { name: "Cable Street Laundry", x: -ALLEY, z: 36.5 },
  { name: "Seawall Barbers", x: ALLEY, z: 86.5 },
  { name: "Nob Lane Flats", x: -ALLEY, z: 161.5 },
  { name: "Ferry Row Hostel", x: ALLEY, z: 211.5 },
  { name: "Little Pier Market", x: -24, z: PLAZA.north },
  { name: "Bayside School", x: 24, z: PLAZA.south },
  { name: "Mora's Kitchen", x: CURB, z: 124 },
];

/** Sidewalk strolls and crossings for the crowd: [x, z][] paths. */
export function crowdPaths(): { id: string; path: [number, number][]; role: "walker" | "loiterer" | "crosser" }[] {
  const out: { id: string; path: [number, number][]; role: "walker" | "loiterer" | "crosser" }[] = [];
  let n = 0;
  for (const side of [-1, 1])
    for (let i = 0; i < 11; i++) {
      const z0 = -6 + i * 21.5;
      const x = side * (SIDEWALK + (i % 3 === 0 ? 0.6 : i % 3 === 1 ? -0.4 : 0.1));
      out.push({
        id: `walker-${n++}`,
        path: [
          [x, z0],
          [x, z0 + 22 + (i % 4) * 9],
          [x, z0 + 6],
        ],
        role: i % 5 === 4 ? "loiterer" : "walker",
      });
    }
  for (const [i, z] of CROSSWALKS.entries()) {
    out.push({
      id: `crosser-${i}`,
      path: [
        [-SIDEWALK, z - 6],
        [-SIDEWALK, z],
        [SIDEWALK, z],
        [SIDEWALK, z + 7],
      ],
      role: "crosser",
    });
  }
  // A few people in the alleys and plazas.
  out.push({ id: "alley-w", path: [[-ALLEY + 4, 70], [-ALLEY + 4, 130]], role: "walker" });
  out.push({ id: "alley-e", path: [[ALLEY - 4, 110], [ALLEY - 4, 170]], role: "walker" });
  out.push({ id: "plaza-n", path: [[-20, 249], [20, 249], [0, 236]], role: "walker" });
  out.push({ id: "plaza-s", path: [[18, -25], [-18, -25]], role: "walker" });
  return out;
}

// --- Routing ---------------------------------------------------------------------------

/** Street-grid nodes: the avenue, both alleys, and every cross alley and plaza between them. */
const ROWS = [PLAZA.south, ...CROSS_ALLEYS, PLAZA.north];
const NODES: Pt[] = [];
const EDGES: number[][] = [];
{
  const columns = [-ALLEY, 0, ALLEY];
  for (const x of columns) for (const z of ROWS) NODES.push({ x, z });
  const id = (c: number, r: number) => c * ROWS.length + r;
  for (let i = 0; i < NODES.length; i++) EDGES.push([]);
  const link = (a: number, b: number) => {
    EDGES[a].push(b);
    EDGES[b].push(a);
  };
  for (let c = 0; c < columns.length; c++)
    for (let r = 0; r < ROWS.length; r++) {
      if (r + 1 < ROWS.length) link(id(c, r), id(c, r + 1));
      if (c + 1 < columns.length) link(id(c, r), id(c + 1, r));
    }
}

/** Is (x, z) inside a block's footprint (with a margin)? */
export function insideBlock(x: number, z: number, margin = 0): boolean {
  return CITY_BLOCKS.some(
    (b) => Math.abs(x - b.x) < b.width / 2 + margin && Math.abs(z - b.z) < b.depth / 2 + margin,
  );
}

/** Does a straight line between two points stay out of the blocks? */
export function clearLine(a: Pt, b: Pt, margin = 0.6): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(d / 2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (insideBlock(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, margin)) return false;
  }
  return true;
}

function nearestNode(p: Pt): number {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < NODES.length; i++) {
    const d = Math.hypot(NODES[i].x - p.x, NODES[i].z - p.z);
    if (d < bestD && clearLine(p, NODES[i])) {
      bestD = d;
      best = i;
    }
  }
  if (best >= 0) return best;
  for (let i = 0; i < NODES.length; i++) {
    const d = Math.hypot(NODES[i].x - p.x, NODES[i].z - p.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * A street route from one point to another, as waypoints after the start:
 * straight there when nothing is in the way, else along the street grid.
 */
export function streetRoute(from: Pt, to: Pt): Pt[] {
  if (clearLine(from, to)) return [{ x: to.x, z: to.z }];
  const a = nearestNode(from);
  const b = nearestNode(to);
  const dist = new Array<number>(NODES.length).fill(Infinity);
  const prev = new Array<number>(NODES.length).fill(-1);
  const done = new Array<boolean>(NODES.length).fill(false);
  dist[a] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < NODES.length; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || dist[u] === Infinity || u === b) break;
    done[u] = true;
    for (const v of EDGES[u]) {
      const w = dist[u] + Math.hypot(NODES[u].x - NODES[v].x, NODES[u].z - NODES[v].z);
      if (w < dist[v]) {
        dist[v] = w;
        prev[v] = u;
      }
    }
  }
  const path: Pt[] = [];
  for (let u = b; u >= 0; u = prev[u]) path.unshift({ ...NODES[u] });
  // Skip leading nodes that can be cut straight to.
  while (path.length > 1 && clearLine(from, path[1])) path.shift();
  while (path.length > 1 && clearLine(path[path.length - 2], to)) path.pop();
  path.push({ x: to.x, z: to.z });
  return path;
}

/** Road positions a pursuit car can appear at, out of the way: lanes, alleys and plazas. */
export const POLICE_ENTRIES: { x: number; z: number; yaw: number }[] = [
  ...[-12, 40, 92, 145, 200, 240].map((z) => ({ x: LANE.north, z, yaw: 0 })),
  ...[-12, 40, 92, 145, 200, 240].map((z) => ({ x: LANE.south, z, yaw: Math.PI })),
  ...[0, 60, 120, 180, 230].map((z) => ({ x: -ALLEY, z, yaw: Math.PI })),
  ...[0, 60, 120, 180, 230].map((z) => ({ x: ALLEY, z, yaw: 0 })),
];
