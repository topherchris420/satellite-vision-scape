import {
  buildings,
  dirtTracks,
  dishes,
  domes,
  dryWatercourse,
  interiorRoads,
  parkingLots,
  perimeterPath,
  campusBoundaryPath,
  roadPath,
  tanks,
  trees,
} from "@/lib/site-layout";
import { locate, path, rightEdge, HALF_WIDTH, LENGTH, YARD } from "./course";

/**
 * Pine Gap as this project reconstructs it from public sources (see
 * docs/PINE_GAP_REFERENCE.md), standing beside the race.
 *
 * The site is real in size and layout: every dome, dish and building keeps its
 * distance from every other. The race road is fiction. It was drawn first, and
 * the whole site is turned and moved as one piece to where the road can pass
 * it without touching anything. The turn also puts the evening sun in the
 * west, where it belongs. No access route is claimed or implied.
 */
export const PLACEMENT = { turn: (112 * Math.PI) / 180, about: [-131, 20], at: [245, -1410] };

export type Spot = [x: number, z: number];
const cos = Math.cos(PLACEMENT.turn),
  sin = Math.sin(PLACEMENT.turn);

/** Metres east and south on the site's own map, to the race's world. */
export function onCourse([east, south]: readonly [number, number]): Spot {
  const x = east - PLACEMENT.about[0],
    z = south - PLACEMENT.about[1];
  return [x * cos - z * sin + PLACEMENT.at[0], x * sin + z * cos + PLACEMENT.at[1]];
}

/** The other way. With `only` set, turn a direction and leave where it starts alone. */
export function onSite([x, z]: Spot, only = false): Spot {
  const dx = only ? x : x - PLACEMENT.at[0],
    dz = only ? z : z - PLACEMENT.at[1];
  const at = only ? [0, 0] : PLACEMENT.about;
  return [dx * cos + dz * sin + at[0], -dx * sin + dz * cos + at[1]];
}

/** A real compass bearing, in degrees, of a direction in the race's world. */
export function bearing(x: number, z: number): number {
  const [east, south] = onSite([x, z], true);
  return ((Math.atan2(east, -south) * 180) / Math.PI + 360) % 360;
}

const turned = (yaw = 0) => yaw - PLACEMENT.turn;
const along = (line: readonly [number, number][]) => line.map(onCourse);

export const FACILITY = {
  domes: domes.map((d) => ({ id: d.sourceId!, at: onCourse(d.pos), radius: d.radius, roof: !!d.roofMounted })),
  dishes: dishes.map((d) => ({ id: d.sourceId!, at: onCourse(d.pos), radius: d.dishRadius })),
  buildings: buildings.map((b) => ({ ...b, id: b.id!, at: onCourse(b.pos), yaw: turned(b.rotY) })),
  tanks: tanks.map((t) => ({ ...t, at: onCourse(t.pos) })),
  parking: parkingLots.map((p) => ({ ...p, at: onCourse(p.pos), yaw: turned(p.rotY) })),
  trees: along(trees),
  fences: [along([...perimeterPath, perimeterPath[0]]), along(campusBoundaryPath)],
  roads: [along(roadPath), ...interiorRoads.map(along)],
  tracks: dirtTracks.map(along),
  creek: along(dryWatercourse),
}; // prettier-ignore

const STEP = 20;
const middle = { x: 0, z: 0 };
const stations = Array.from({ length: Math.ceil((LENGTH + 240) / STEP) }, (_, i) => {
  const s = i * STEP - 120;
  const { x, z } = path(s);
  return { s, x, z };
});

/** The nearest stretch of the race to a point, and how far the point is past the road's edge. */
export function beside([x, z]: Spot): { s: number; x: number; clear: number } {
  let best = Infinity,
    hint = 0;
  for (const p of stations) {
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < best) [best, hint] = [d, p.s];
  }
  middle.x = x;
  middle.z = z;
  // Close by, work it out exactly. Far off, the nearest station is near enough.
  if (best > 90 * 90) return { s: hint, x: Math.sqrt(best), clear: Math.sqrt(best) - HALF_WIDTH };
  const at = locate(middle, hint);
  const edge = at.x > 0 ? rightEdge(at.s) : HALF_WIDTH;
  return { ...at, clear: Math.abs(at.x) - edge };
}

/** The race passes over the site's own tracks and fences. Leave out what would lie across it. */
export function openRuns(line: Spot[], margin: number): Spot[][] {
  const runs: Spot[][] = [];
  let run: Spot[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
    for (let k = i ? 1 : 0; k <= count; k++) {
      const p: Spot = [a[0] + ((b[0] - a[0]) * k) / count, a[1] + ((b[1] - a[1]) * k) / count];
      if (beside(p).clear > margin) run.push(p);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
  }
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length > 1);
}

/** The wheel tracks and service roads, every few metres. */
const worn = [...FACILITY.tracks, ...FACILITY.roads].flatMap((line) =>
  line.slice(1).flatMap((b, i) => {
    const a = line[i],
      count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3);
    return Array.from(
      { length: count },
      (_, k): Spot => [a[0] + ((b[0] - a[0]) * k) / count, a[1] + ((b[1] - a[1]) * k) / count],
    );
  }),
);

/** Test an oriented footprint in the same frame used to draw it. */
export function within(
  [x, z]: Spot,
  b: { at: Spot; yaw: number; size: readonly number[] },
  margin = 0,
): boolean {
  const c = Math.cos(b.yaw),
    s = Math.sin(b.yaw);
  const dx = x - b.at[0],
    dz = z - b.at[1];
  return (
    Math.abs(dx * c - dz * s) < b.size[0] / 2 + margin &&
    Math.abs(dx * s + dz * c) < b.size[1] / 2 + margin
  );
}

/** Ground that nothing grows on: buildings, domes, dishes, car parks and the works yard. */
export function built([x, z]: Spot, margin = 2): boolean {
  const near = (p: Spot, r: number) => Math.hypot(p[0] - x, p[1] - z) < r + margin;
  if (FACILITY.domes.some((d) => near(d.at, d.radius + 3))) return true;
  if (FACILITY.dishes.some((d) => near(d.at, d.radius + 1))) return true;
  if (FACILITY.tanks.some((t) => near(t.at, t.radius))) return true;
  if (worn.some((p) => near(p, 1.5))) return true;
  return (
    FACILITY.buildings.some((b) => within([x, z], b, margin)) ||
    FACILITY.parking.some((b) => within([x, z], b, margin))
  );
}

export const inWorks = (s: number, x: number) => x > 0 && s > YARD.start - 10 && s < YARD.end + 10;
