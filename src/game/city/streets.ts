import { RoadNetwork } from "../freeroam/Roads";
import { AVENUE, CITY_BLOCKS, CITY_BOUNDS, STREETS_EW, STREETS_NS } from "../world/buildCityWorld";

/**
 * The street plan of the San Fierro waterfront district, as the city's
 * traffic, crowd and police use it.
 *
 * Harbor Avenue runs north–south down the middle with a one-way service
 * alley behind each row of blocks, cross alleys between the blocks and an
 * open plaza at each end. Bayview Avenue (on the bay side, west) and Market
 * Avenue (inland, east) run the full length of the city beside it, with
 * downtown to the north, warehouses to the south, an edge road inland and a
 * promenade on the bay. Traffic keeps to the right. Every number here is a
 * world position in metres (+Z is north, +X is west: a driver facing north
 * has −X, east, on their right).
 */

export type Pt = { x: number; z: number };

/** Lane centres on Harbor Avenue: northbound on the east half (−X), southbound on the west. */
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
 * The two core traffic loops. Each stays on its own half of the district, so
 * they never cross: the east loop runs north up the avenue and back down the
 * east service alley, the west loop south down the avenue and back up the
 * west one.
 */
export const EAST_LOOP: Pt[] = [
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
export const WEST_LOOP: Pt[] = EAST_LOOP.map((p) => ({ x: -p.x, z: p.z }))
  // Mirrored, the loop would run north up the avenue's west lane; reverse it to drive on the right.
  .reverse();

/** The avenues' lanes beyond Harbor Avenue: northbound east (−X) of the centre line. */
export const AVENUE_LANES = {
  bayview: { north: AVENUE.bayview - 4, south: AVENUE.bayview + 4 },
  market: { north: AVENUE.market - 4, south: AVENUE.market + 4 },
} as const;

/**
 * A two-way avenue as one loop: up the northbound lane, round a wide
 * turning circle at the end, and back down the southbound lane. Only that
 * avenue and its end streets are used, so no loop crosses another.
 */
function avenueLoop(centre: number, south: number, north: number, southTurn: number, northTurn: number): Pt[] {
  const R = 7;
  const arc = (cz: number, from: number, to: number) =>
    Array.from({ length: 11 }, (_, k) => {
      const a = from + ((to - from) * k) / 10;
      return { x: centre + R * Math.cos(a), z: cz + R * Math.sin(a) };
    });
  return [
    { x: centre - 4, z: south },
    { x: centre - 4, z: north },
    // Swing out across the kerb lane, round a 7 m circle in open road, and back into the southbound lane.
    ...arc(northTurn, Math.PI + 0.4, -0.4),
    { x: centre + 4, z: north },
    { x: centre + 4, z: south },
    ...arc(southTurn, 0.4, -Math.PI - 0.4),
  ];
}

/** The turning circles: in the wide edge streets, past the last blocks. */
const EDGE_TURN = { south: -169, north: 401 } as const;
export const BAYVIEW_LOOP = avenueLoop(AVENUE.bayview, -150, 386, EDGE_TURN.south, EDGE_TURN.north);
export const MARKET_LOOP = avenueLoop(AVENUE.market, -150, 386, EDGE_TURN.south, EDGE_TURN.north);
/**
 * Harbor Avenue south of the south plaza and north of the north plaza, each
 * with its own loop; the inner turns are made in the avenue itself, which is
 * wide enough, short of the plazas the core loops cross.
 */
export const HARBOR_SOUTH_LOOP = avenueLoop(0, -150, -40, EDGE_TURN.south, -33);
export const HARBOR_NORTH_LOOP = avenueLoop(0, 271, 386, 263, EDGE_TURN.north);

/** Every traffic loop and how many cars drive it. */
export const TRAFFIC_LOOPS: { loop: Pt[]; cars: number }[] = [
  { loop: EAST_LOOP, cars: 6 },
  { loop: WEST_LOOP, cars: 6 },
  { loop: BAYVIEW_LOOP, cars: 8 },
  { loop: MARKET_LOOP, cars: 8 },
  { loop: HARBOR_SOUTH_LOOP, cars: 3 },
  { loop: HARBOR_NORTH_LOOP, cars: 4 },
];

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
  // Bayview and Market: northbound kerbs (east side) face north, southbound kerbs south.
  [AVENUE.bayview - 7.7, 60, 0],
  [AVENUE.bayview - 7.7, 270, 0],
  [AVENUE.bayview + 7.7, 120, Math.PI],
  [AVENUE.bayview + 7.7, -75, Math.PI],
  [AVENUE.market - 7.7, 150, 0],
  [AVENUE.market - 7.7, -110, 0],
  [AVENUE.market + 7.7, 65, Math.PI],
  [AVENUE.market + 7.7, 300, Math.PI],
  // Harbor Avenue beyond the plazas.
  [-CURB, -70, 0],
  [CURB, 300, Math.PI],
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
  promenade: { x: 106, z: 100, label: "Bay promenade" },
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
  { id: "hp-east-alley", kind: "health", x: -ALLEY, z: 61.5, value: 50 },
  { id: "hp-west-alley", kind: "health", x: ALLEY, z: 186.5, value: 50 },
  { id: "hp-north-plaza", kind: "health", x: -22, z: 249, value: 50 },
  { id: "ar-west-south", kind: "armour", x: ALLEY + 3, z: -24, value: 100 },
  { id: "ar-east-north", kind: "armour", x: -ALLEY, z: 206, value: 100 },
  { id: "cash-cross-1", kind: "cash", x: 23, z: CROSS_ALLEYS[4], value: 150 },
  { id: "cash-cross-2", kind: "cash", x: -23, z: CROSS_ALLEYS[2], value: 100 },
  { id: "cash-south", kind: "cash", x: 0, z: -25, value: 75 },
  { id: "cash-north", kind: "cash", x: 41, z: 249, value: 200 },
  { id: "ammo-east-plaza", kind: "ammo", x: -41, z: -24, value: 24 },
  { id: "ammo-west-cross", kind: "ammo", x: 23, z: CROSS_ALLEYS[7], value: 24 },
  // The wider city.
  { id: "hp-downtown", kind: "health", x: -38, z: 325, value: 50 },
  { id: "hp-market", kind: "health", x: -91, z: 36.5, value: 50 },
  { id: "ar-docks", kind: "armour", x: 91, z: -93, value: 100 },
  { id: "ar-downtown", kind: "armour", x: 38, z: 361, value: 100 },
  { id: "cash-promenade", kind: "cash", x: 108, z: 186.5, value: 250 },
  { id: "cash-warehouse", kind: "cash", x: -38, z: -129, value: 150 },
  { id: "cash-edge", kind: "cash", x: -106, z: 300, value: 200 },
  { id: "ammo-bayview", kind: "ammo", x: 53.5, z: 136.5, value: 24 },
  { id: "ammo-mission", kind: "ammo", x: 0, z: -93, value: 24 },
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
  { id: "r13", x: -110, z: -178 },
  { id: "r14", x: 110.5, z: -178 },
  { id: "r15", x: -110, z: 410 },
  { id: "r16", x: 110.5, z: 410 },
  { id: "r17", x: 23, z: -57.25 },
  { id: "r18", x: -53.5, z: 285.75 },
  { id: "r19", x: 91.25, z: 361 },
  { id: "r20", x: -91.25, z: -129 },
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
  { name: "Market Motel", x: AVENUE.market + 7.7, z: 111.5 },
  { name: "Hillcrest Flats", x: AVENUE.market - 7.7, z: 161.5 },
  { name: "Bayview Hall", x: AVENUE.bayview - 7.7, z: 61.5 },
  { name: "Bayside Fish Co", x: AVENUE.bayview + 7.7, z: 111.5 },
  { name: "Pacific Trust", x: -CURB, z: 268 },
  { name: "Grand Arcade", x: CURB, z: 377 },
  { name: "Mission Auto Parts", x: AVENUE.market - 7.7, z: -113 },
  { name: "Pier 14 Stores", x: AVENUE.bayview + 7.7, z: -145 },
  { name: "Seaward Freight", x: AVENUE.bayview - 7.7, z: -41 },
  { name: "Corner Bakery", x: AVENUE.bayview - 7.7, z: 304 },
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
  // The wider city: both sidewalks of Bayview and Market, Harbor Avenue beyond the plazas, the promenade.
  const strolls: [number, number, number][] = [];
  for (const centre of [AVENUE.bayview, AVENUE.market])
    for (const side of [-1, 1]) for (const z0 of [-140, -60, 20, 100, 180, 270, 345]) strolls.push([centre + side * 9.6, z0, 34]);
  for (const side of [-1, 1]) for (const z0 of [-140, -70, 262, 330]) strolls.push([side * SIDEWALK, z0, 30]);
  for (const z0 of [-150, -60, 30, 120, 210, 300]) strolls.push([105 + (z0 % 2 ? 1.5 : -1.5), z0, 60]);
  for (const [k, [x, z0, length]] of strolls.entries())
    out.push({
      id: `stroll-${k}`,
      path: [
        [x, z0],
        [x, z0 + length],
        [x, z0 + length * 0.3],
      ],
      role: k % 6 === 5 ? "loiterer" : "walker",
    });
  return out;
}

// --- Routing ---------------------------------------------------------------------------

/** Blocks by 10 m cell, so asking "is this point inside a block?" costs a handful of tests. */
const CELL = 10;
const GRID_W = Math.ceil((2 * CITY_BOUNDS.halfWidth) / CELL) + 2;
const GRID_H = Math.ceil((CITY_BOUNDS.maxZ - CITY_BOUNDS.minZ) / CELL) + 2;
const BLOCK_CELLS: number[][] = Array.from({ length: GRID_W * GRID_H }, () => []);
const cellOf = (x: number, z: number) => {
  const cx = Math.floor((x + CITY_BOUNDS.halfWidth) / CELL) + 1;
  const cz = Math.floor((z - CITY_BOUNDS.minZ) / CELL) + 1;
  if (cx < 0 || cz < 0 || cx >= GRID_W || cz >= GRID_H) return -1;
  return cz * GRID_W + cx;
};
CITY_BLOCKS.forEach((b, i) => {
  // Registered with a 2 m margin, the most any caller asks for.
  for (let x = b.x - b.width / 2 - 2; x <= b.x + b.width / 2 + 2 + CELL; x += CELL)
    for (let z = b.z - b.depth / 2 - 2; z <= b.z + b.depth / 2 + 2 + CELL; z += CELL) {
      const c = cellOf(Math.min(x, b.x + b.width / 2 + 2), Math.min(z, b.z + b.depth / 2 + 2));
      if (c >= 0 && !BLOCK_CELLS[c].includes(i)) BLOCK_CELLS[c].push(i);
    }
});

/** Is (x, z) inside a block's footprint (with a margin of at most 2 m)? */
export function insideBlock(x: number, z: number, margin = 0): boolean {
  const c = cellOf(x, z);
  if (c < 0) return false;
  for (const i of BLOCK_CELLS[c]) {
    const b = CITY_BLOCKS[i];
    if (Math.abs(x - b.x) < b.width / 2 + margin && Math.abs(z - b.z) < b.depth / 2 + margin) return true;
  }
  return false;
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

/**
 * Street-grid nodes: where the city's north–south streets meet its east–west
 * ones, kept only where both are open road, and linked wherever a street runs
 * straight from one to the next.
 */
const centre = (r: readonly [number, number]) => (r[0] + r[1]) / 2;
const COLUMNS = Object.values(STREETS_NS).map(centre);
const ROWS = [
  ...Object.values(STREETS_EW).map(centre),
  ...CROSS_ALLEYS,
  // The outer columns' cross streets, and the alleys between the new rows.
  36.5,
  86.5,
  136.5,
  186.5,
  -129,
  -57.25,
  285.75,
  361,
].filter((z, i, all) => all.indexOf(z) === i).sort((a, b) => a - b);
const NODES: Pt[] = [];
const EDGES: number[][] = [];
{
  const at = new Map<string, number>();
  for (const x of COLUMNS)
    for (const z of ROWS) {
      if (insideBlock(x, z, 0.5)) continue;
      at.set(`${x}:${z}`, NODES.length);
      NODES.push({ x, z });
      EDGES.push([]);
    }
  const link = (a: number, b: number) => {
    EDGES[a].push(b);
    EDGES[b].push(a);
  };
  // Along each column, then along each row, to the next node with open road between.
  for (const x of COLUMNS) {
    const line = ROWS.map((z) => at.get(`${x}:${z}`)).filter((i): i is number => i !== undefined);
    for (let k = 0; k + 1 < line.length; k++) if (clearLine(NODES[line[k]], NODES[line[k + 1]], 0.8)) link(line[k], line[k + 1]);
  }
  for (const z of ROWS) {
    const line = COLUMNS.map((x) => at.get(`${x}:${z}`)).filter((i): i is number => i !== undefined);
    for (let k = 0; k + 1 < line.length; k++) if (clearLine(NODES[line[k]], NODES[line[k + 1]], 0.8)) link(line[k], line[k + 1]);
  }
}

/** How many street-grid nodes there are and how they link (for tests). */
export const STREET_GRAPH = { nodes: NODES as readonly Pt[], edges: EDGES as readonly (readonly number[])[] };

function nearestNode(p: Pt): number {
  // Nearest first; the first one in a straight, open line wins.
  const order = NODES.map((n, i) => ({ i, d: Math.hypot(n.x - p.x, n.z - p.z) })).sort((a, b) => a.d - b.d);
  for (const { i } of order.slice(0, 12)) if (clearLine(p, NODES[i])) return i;
  return order[0].i;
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

/** Road positions a pursuit car can appear at, out of the way: every avenue lane and the alleys. */
export const POLICE_ENTRIES: { x: number; z: number; yaw: number }[] = [
  ...[-140, -95, -50, -12, 40, 92, 145, 200, 240, 290, 340, 380].flatMap((z) => [
    { x: LANE.north, z, yaw: 0 },
    { x: LANE.south, z, yaw: Math.PI },
  ]),
  ...[0, 60, 120, 180, 230].map((z) => ({ x: -ALLEY, z, yaw: Math.PI })),
  ...[0, 60, 120, 180, 230].map((z) => ({ x: ALLEY, z, yaw: 0 })),
  ...[-140, -80, -20, 40, 100, 160, 260, 320, 375].flatMap((z) =>
    [AVENUE_LANES.bayview, AVENUE_LANES.market].flatMap((lane) => [
      { x: lane.north, z, yaw: 0 },
      { x: lane.south, z, yaw: Math.PI },
    ]),
  ),
];
