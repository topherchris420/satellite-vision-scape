import {
  buildings,
  dirtTracks,
  dishes,
  domes,
  interiorRoads,
  parkingLots,
  RADOME,
  RADOME_SHELL_LIFT,
  RADOME_SHELL_SIN,
  roadPath,
  tanks,
} from "@/lib/site-layout";
import { SURFACE_TRACES, traceRect } from "@/lib/reference-layout";
import { sampleFootprintGrade, terrainHeight } from "@/lib/terrain";
import { radomeHost } from "@/game/world/buildSiteWorld";
import { GI_MARGIN, GI_SPACING } from "./grid";
import { GI_BOX, GI_CYLINDER, GI_PRIMITIVE_STRIDE, GI_SPHERE, type GiScene } from "./scene";

type Rgb = [number, number, number];

/** Linear reflectances. The red plain is the one the sky dome's ground uses. */
export const PLAIN: Rgb = [0.34, 0.15, 0.08];
const GRAVEL: Rgb = [0.31, 0.2, 0.135];
const ASPHALT: Rgb = [0.115, 0.108, 0.1];
const TRACK: Rgb = [0.36, 0.165, 0.085];
const LAWN: Rgb = [0.085, 0.13, 0.04];
const WATER: Rgb = [0.03, 0.05, 0.055];
const RADOME_WHITE: Rgb = [0.72, 0.71, 0.68];
const CONCRETE: Rgb = [0.4, 0.38, 0.34];

/** Light stops mattering this far from a structure (m); it fades in over the last stretch. */
const NEAR = 24;
const FADE = 18;

function linear(hex: string): Rgb {
  const v = parseInt(hex.slice(1), 16);
  return [16, 8, 0].map((s) => {
    const c = ((v >> s) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
}

function pathDistance(x: number, z: number, path: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i];
    const dx = path[i + 1][0] - ax;
    const dz = path[i + 1][1] - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}

/** Signed distance to a rectangle turned like three.js `rotation.y`. */
function rectDistance(
  x: number,
  z: number,
  r: { pos: [number, number]; size: [number, number]; rotY?: number },
): number {
  const c = Math.cos(r.rotY ?? 0);
  const s = Math.sin(r.rotY ?? 0);
  const dx = x - r.pos[0];
  const dz = z - r.pos[1];
  const lx = Math.abs(dx * c - dz * s) - r.size[0] / 2;
  const lz = Math.abs(dx * s + dz * c) - r.size[1] / 2;
  return Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) + Math.min(0, Math.max(lx, lz));
}

function smooth(e0: number, e1: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Every built volume, the ground and its colours, as the light solver sees them. */
export function buildGiScene(lamps: Float32Array = new Float32Array()): GiScene {
  const kinds: number[] = [];
  const primitives: number[] = [];
  const footprint = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  const outlines: ((x: number, z: number) => number)[] = [];
  const add = (kind: number, x: number, z: number, radius: number, values: number[], side: Rgb, top: Rgb) => {
    kinds.push(kind);
    primitives.push(x, values[0], z, values[1], values[2], values[3], values[4], values[5], ...side, ...top);
    footprint.minX = Math.min(footprint.minX, x - radius);
    footprint.maxX = Math.max(footprint.maxX, x + radius);
    footprint.minZ = Math.min(footprint.minZ, z - radius);
    footprint.maxZ = Math.max(footprint.maxZ, z + radius);
  };

  const elevations = buildings.map((b) => sampleFootprintGrade(b.pos, b.size, b.rotY ?? 0));
  buildings.forEach((b, i) => {
    const rot = b.rotY ?? 0;
    const roof = b.roof === "gable" ? (b.roofRise ?? 1) * 0.5 : 0.3;
    add(
      GI_BOX,
      b.pos[0],
      b.pos[1],
      Math.hypot(...b.size) / 2,
      [
        elevations[i].minTerrain - 1,
        b.size[0] / 2,
        elevations[i].elevation + b.height + roof,
        b.size[1] / 2,
        Math.cos(rot),
        Math.sin(rot),
      ],
      linear(b.color ?? "#ccc8b8"),
      linear(b.roofColor ?? "#e5e2d4"),
    );
    outlines.push((x, z) => rectDistance(x, z, b));
  });
  for (const d of domes) {
    const host = d.roofMounted ? radomeHost(d.pos) : -1;
    const grade = sampleFootprintGrade(d.pos, d.radius);
    const base = host >= 0 ? elevations[host].elevation + buildings[host].height + 0.25 : grade.elevation;
    const [x, z] = d.pos;
    add(
      GI_SPHERE,
      x,
      z,
      d.radius,
      [0, d.radius, base + RADOME.plinthHeight + d.radius * RADOME_SHELL_LIFT, 0, 1, 0],
      RADOME_WHITE,
      RADOME_WHITE,
    );
    const r = d.radius * RADOME_SHELL_SIN + 0.4;
    const floor = host >= 0 ? base : grade.minTerrain - 1;
    add(GI_CYLINDER, x, z, r, [floor, r, base + RADOME.plinthHeight, 0, 1, 0], CONCRETE, CONCRETE);
    outlines.push((px, pz) => Math.hypot(px - x, pz - z) - d.radius);
  }
  for (const t of tanks) {
    const grade = sampleFootprintGrade(t.pos, t.radius);
    const [x, z] = t.pos;
    const steel: Rgb = [0.5, 0.5, 0.48];
    add(GI_CYLINDER, x, z, t.radius, [grade.minTerrain - 1, t.radius, grade.elevation + t.height, 0, 1, 0], steel, steel);
    outlines.push((px, pz) => Math.hypot(px - x, pz - z) - t.radius);
  }
  for (const a of dishes) {
    // An open dish on its pedestal: the pedestal is solid, and the reflector
    // is a ball about as large as it looks from any side.
    const grade = sampleFootprintGrade(a.pos, a.dishRadius);
    const [x, z] = a.pos;
    const r = a.dishRadius * 0.72;
    add(GI_SPHERE, x, z, r, [0, r, grade.elevation + 0.4 + a.dishRadius * 1.15, 0, 1, 0], RADOME_WHITE, RADOME_WHITE);
    outlines.push((px, pz) => Math.hypot(px - x, pz - z) - a.dishRadius);
  }

  const minX = Math.floor((footprint.minX - GI_MARGIN) / GI_SPACING) * GI_SPACING;
  const minZ = Math.floor((footprint.minZ - GI_MARGIN) / GI_SPACING) * GI_SPACING;
  const nx = Math.ceil((footprint.maxX + GI_MARGIN - minX) / GI_SPACING) + 1;
  const nz = Math.ceil((footprint.maxZ + GI_MARGIN - minZ) / GI_SPACING) + 1;
  const ground = new Float32Array(nx * nz);
  const groundColor = new Float32Array(nx * nz * 3);
  const relevance = new Float32Array(nx * nz);
  const roads = [roadPath, ...interiorRoads];
  const surfaces = SURFACE_TRACES.map((s) => ({ ...traceRect(s.bounds), kind: s.kind }));
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = minX + i * GI_SPACING;
      const z = minZ + j * GI_SPACING;
      ground[k] = terrainHeight(x, z);
      let structure = Infinity;
      for (const outline of outlines) structure = Math.min(structure, outline(x, z));
      relevance[k] = 1 - smooth(NEAR, NEAR + FADE, structure);
      const paint = (c: Rgb, w: number) => {
        for (let e = 0; e < 3; e++) groundColor[k * 3 + e] += (c[e] - groundColor[k * 3 + e]) * w;
      };
      paint(PLAIN, 1);
      paint(GRAVEL, 0.8 * (1 - smooth(4, 14, structure)));
      let track = Infinity;
      for (const path of dirtTracks) track = Math.min(track, pathDistance(x, z, path));
      paint(TRACK, 1 - smooth(1.5, 4.5, track));
      for (const s of surfaces)
        paint(s.kind === "lawn" ? LAWN : s.kind === "water" ? WATER : ASPHALT, 1 - smooth(-2.5, 2.5, rectDistance(x, z, s)));
      let road = Infinity;
      for (const path of roads) road = Math.min(road, pathDistance(x, z, path));
      for (const lot of parkingLots) road = Math.min(road, rectDistance(x, z, lot) + 3);
      // A probe cell averages the road and its verges.
      paint(ASPHALT, 0.9 * (1 - smooth(1.5, 5.5, road)));
    }
  return {
    grid: { minX, minZ, nx, nz },
    kinds: Uint8Array.from(kinds),
    primitives: Float32Array.from(primitives),
    ground,
    groundColor,
    relevance,
    lamps,
  };
}
