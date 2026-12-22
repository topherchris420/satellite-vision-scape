import { GI_COEFFICIENTS as C, GI_LAYERS, GI_SPACING, heightLayer, layerHeight } from "./grid";
import { GI_PRIMITIVE_STRIDE as S, type GiLight, type GiScene } from "./scene";
import { GiTracer } from "./trace";

/**
 * Global illumination for the site, solved by path tracing into a volume of
 * light probes.
 *
 * Each pass casts the same evenly spread directions from every probe. A ray
 * that escapes brings back the sky; one that lands brings back what the
 * surface there reflects: direct sun (or moon), if nothing shades it, the
 * site's lamps after dark, and the indirect light the previous pass found at
 * that spot. So the first pass gathers one bounce, and each further pass adds
 * the next. No clock and no random number: a scene and a light always give the
 * same volume.
 */
export interface GiVolume {
  /** Per probe (layer, then z, then x): per channel mean radiance and mean radiance × direction. */
  coefficients: Float32Array;
  /** The same twelve numbers for an unobstructed plain: what the sky and ground alone would give. */
  open: Float32Array;
}

export interface GiSolveOptions {
  rays?: number;
  passes?: number;
  /** Called between slabs of probes with 0…1, so a caller can report progress. */
  onProgress?: (done: number) => void;
}

/** Even directions over the sphere (a Fibonacci spiral). */
export function sphereDirections(count: number): Float32Array {
  const out = new Float32Array(count * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * i + 1) / count;
    const r = Math.sqrt(1 - y * y);
    out[i * 3] = Math.cos(golden * i) * r;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = Math.sin(golden * i) * r;
  }
  return out;
}

/** Diffuse irradiance on a surface facing (nx, ny, nz), for one channel at `o`. */
export function irradiance(c: ArrayLike<number>, o: number, nx: number, ny: number, nz: number): number {
  const mean = c[o];
  return Math.PI * Math.max(0.04 * mean, mean + 2 * (c[o + 1] * nx + c[o + 2] * ny + c[o + 3] * nz));
}

export function skyRadiance(light: GiLight, dx: number, dy: number, dz: number, out: Float32Array): void {
  const { sun, sky, skyWidth: w, skyHeight: h } = light;
  const hl = Math.hypot(dx, dz);
  const sl = Math.hypot(sun[0], sun[2]);
  const cos = hl > 1e-5 && sl > 1e-5 ? (dx * sun[0] + dz * sun[2]) / (hl * sl) : 0;
  const u = (Math.acos(Math.min(1, Math.max(-1, cos))) / Math.PI) * w - 0.5;
  const v = Math.sqrt(Math.max(0, Math.asin(Math.min(1, dy))) / (Math.PI / 2)) * h - 0.5;
  const fu = Math.min(w - 1.001, Math.max(0, u));
  const fv = Math.min(h - 1.001, Math.max(0, v));
  const i = fu | 0;
  const j = fv | 0;
  const a = fu - i;
  const b = fv - j;
  const k = (j * w + i) * 4;
  for (let c = 0; c < 3; c++) {
    const lower = sky[k + c] * (1 - a) + sky[k + 4 + c] * a;
    const upper = sky[k + w * 4 + c] * (1 - a) + sky[k + w * 4 + 4 + c] * a;
    out[c] = (lower * (1 - b) + upper * b) * light.skyScale;
  }
}

function openPlain(light: GiLight, dirs: Float32Array, skies: Float32Array): Float32Array {
  const n = dirs.length / 3;
  const out = new Float32Array(C);
  // The plain is lit by the sun and the whole sky; one pass of the sky's own
  // irradiance closes it (light leaving a plain never comes back to it).
  const up = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const y = dirs[i * 3 + 1];
    if (y > 0) for (let c = 0; c < 3; c++) up[c] += (skies[i * 3 + c] * y * 4 * Math.PI) / n;
  }
  const sunlit = Math.max(0, light.sun[1]);
  for (let i = 0; i < n; i++) {
    const y = dirs[i * 3 + 1];
    for (let c = 0; c < 3; c++) {
      const l =
        y > 0 ? skies[i * 3 + c] : (light.plain[c] * (light.sunColor[c] * sunlit + up[c])) / Math.PI;
      out[c * 4] += l / n;
      out[c * 4 + 1] += (l * dirs[i * 3]) / n;
      out[c * 4 + 2] += (l * y) / n;
      out[c * 4 + 3] += (l * dirs[i * 3 + 2]) / n;
    }
  }
  return out;
}

/** Lamps bucketed by ground cell, so a hit only considers the ones in range. */
function bucketLamps(scene: GiScene, cell: number) {
  const buckets = new Map<number, number[]>();
  const { lamps } = scene;
  for (let l = 0; l < lamps.length / 7; l++) {
    const [x, , z, range] = lamps.subarray(l * 7, l * 7 + 4);
    for (let i = Math.floor((x - range) / cell); i <= Math.floor((x + range) / cell); i++)
      for (let j = Math.floor((z - range) / cell); j <= Math.floor((z + range) / cell); j++) {
        const key = (i + 512) * 1024 + j + 512;
        const list = buckets.get(key);
        if (list) list.push(l);
        else buckets.set(key, [l]);
      }
  }
  return (x: number, z: number) =>
    buckets.get((Math.floor(x / cell) + 512) * 1024 + Math.floor(z / cell) + 512);
}

export function solveGi(scene: GiScene, light: GiLight, options: GiSolveOptions = {}): GiVolume {
  const { rays = 64, passes = 2, onProgress } = options;
  const { grid, ground, groundColor, relevance, primitives, lamps } = scene;
  const { nx, nz, minX, minZ } = grid;
  const plane = nx * nz;
  const probes = plane * GI_LAYERS;
  const tracer = new GiTracer(scene, GI_SPACING);
  const dirs = sphereDirections(rays);
  const skies = new Float32Array(rays * 3);
  const scratch = new Float32Array(3);
  for (let i = 0; i < rays; i++) {
    if (dirs[i * 3 + 1] <= 0) continue;
    skyRadiance(light, dirs[i * 3], dirs[i * 3 + 1], dirs[i * 3 + 2], scratch);
    skies.set(scratch, i * 3);
  }
  const open = openPlain(light, dirs, skies);
  const lampsNear = light.lampLevel > 0 && lamps.length > 0 ? bucketLamps(scene, 20) : null;

  let current = new Float32Array(probes * C);
  for (let p = 0; p < probes; p++) current.set(open, p * C);
  let next = Float32Array.from(current);

  // Probes worth tracing, and those buried in a building (filled in afterwards).
  const active: number[] = [];
  const buried = new Uint8Array(probes);
  for (let y = 0; y < GI_LAYERS; y++)
    for (let c = 0; c < plane; c++) {
      if (relevance[c] <= 0) continue;
      const p = y * plane + c;
      const x = minX + (c % nx) * GI_SPACING;
      const z = minZ + Math.floor(c / nx) * GI_SPACING;
      if (tracer.inside(x, ground[c] + layerHeight(y), z)) buried[p] = 1;
      else active.push(p);
    }

  const [sx, sy, sz] = light.sun;
  const here = new Float32Array(3);
  const sums = new Float64Array(C);
  const total = active.length * passes;

  /** Indirect irradiance at a surface point, from the volume as last solved. */
  const gather = (x: number, y: number, z: number, n: GiTracer, hx: number, hy: number, hz: number) => {
    const fx = (x - minX) / GI_SPACING;
    const fz = (z - minZ) / GI_SPACING;
    if (fx < 0 || fz < 0 || fx >= nx - 1 || fz >= nz - 1) {
      for (let c = 0; c < 3; c++) here[c] = irradiance(open, c * 4, hx, hy, hz);
      return;
    }
    const i = fx | 0;
    const j = fz | 0;
    const a = fx - i;
    const b = fz - j;
    const fy = heightLayer(y - n.groundAt(x, z));
    const k = Math.min(GI_LAYERS - 2, fy | 0);
    const e = fy - k;
    here[0] = here[1] = here[2] = 0;
    for (let q = 0; q < 8; q++) {
      const w = (q & 1 ? a : 1 - a) * (q & 2 ? b : 1 - b) * (q & 4 ? e : 1 - e);
      if (w < 1e-3) continue;
      const o = ((k + (q >> 2)) * plane + (j + ((q >> 1) & 1)) * nx + i + (q & 1)) * C;
      here[0] += w * irradiance(current, o, hx, hy, hz);
      here[1] += w * irradiance(current, o + 4, hx, hy, hz);
      here[2] += w * irradiance(current, o + 8, hx, hy, hz);
    }
  };

  for (let pass = 0; pass < passes; pass++) {
    for (let q = 0; q < active.length; q++) {
      const p = active[q];
      const y = Math.floor(p / plane);
      const column = p - y * plane;
      const ox = minX + (column % nx) * GI_SPACING;
      const oz = minZ + Math.floor(column / nx) * GI_SPACING;
      const oy = ground[column] + layerHeight(y);
      sums.fill(0);
      for (let r = 0; r < rays; r++) {
        const dx = dirs[r * 3];
        const dy = dirs[r * 3 + 1];
        const dz = dirs[r * 3 + 2];
        let lr: number;
        let lg: number;
        let lb: number;
        if (!tracer.cast(ox, oy, oz, dx, dy, dz)) {
          lr = skies[r * 3];
          lg = skies[r * 3 + 1];
          lb = skies[r * 3 + 2];
        } else {
          const { t, nx: hx, ny: hy, nz: hz, primitive } = tracer;
          const x = ox + dx * t + hx * 0.05;
          const h = oy + dy * t + hy * 0.05;
          const z = oz + dz * t + hz * 0.05;
          let ar: number;
          let ag: number;
          let ab: number;
          if (primitive >= 0) {
            const o = primitive * S + (hy > 0.6 ? 11 : 8);
            ar = primitives[o];
            ag = primitives[o + 1];
            ab = primitives[o + 2];
          } else {
            const i = Math.round((x - minX) / GI_SPACING);
            const j = Math.round((z - minZ) / GI_SPACING);
            const inside = i >= 0 && j >= 0 && i < nx && j < nz;
            const o = (j * nx + i) * 3;
            ar = inside ? groundColor[o] : light.plain[0];
            ag = inside ? groundColor[o + 1] : light.plain[1];
            ab = inside ? groundColor[o + 2] : light.plain[2];
          }
          gather(x + hx * 1.5, h + hy * 0.5, z + hz * 1.5, tracer, hx, hy, hz);
          let er = here[0];
          let eg = here[1];
          let eb = here[2];
          const facing = hx * sx + hy * sy + hz * sz;
          if (facing > 0 && !tracer.blocked(x, h, z, sx, sy, sz, 400)) {
            er += light.sunColor[0] * facing;
            eg += light.sunColor[1] * facing;
            eb += light.sunColor[2] * facing;
          }
          const near = lampsNear?.(x, z);
          if (near)
            for (const l of near) {
              const o = l * 7;
              const vx = lamps[o] - x;
              const vy = lamps[o + 1] - h;
              const vz = lamps[o + 2] - z;
              const d2 = vx * vx + vy * vy + vz * vz;
              const range = lamps[o + 3];
              if (d2 > range * range) continue;
              const d = Math.sqrt(d2);
              const cos = (vx * hx + vy * hy + vz * hz) / d;
              if (cos <= 0 || tracer.blocked(x, h, z, vx / d, vy / d, vz / d, d)) continue;
              const window = Math.max(0, 1 - (d2 / (range * range)) ** 2) ** 2;
              const e = (cos * window * light.lampLevel) / Math.max(d2, 0.25);
              er += lamps[o + 4] * e;
              eg += lamps[o + 5] * e;
              eb += lamps[o + 6] * e;
            }
          lr = (ar * er) / Math.PI;
          lg = (ag * eg) / Math.PI;
          lb = (ab * eb) / Math.PI;
        }
        sums[0] += lr;
        sums[1] += lr * dx;
        sums[2] += lr * dy;
        sums[3] += lr * dz;
        sums[4] += lg;
        sums[5] += lg * dx;
        sums[6] += lg * dy;
        sums[7] += lg * dz;
        sums[8] += lb;
        sums[9] += lb * dx;
        sums[10] += lb * dy;
        sums[11] += lb * dz;
      }
      const o = p * C;
      const w = relevance[column];
      for (let k = 0; k < C; k++) next[o + k] = open[k] * (1 - w) + (sums[k] / rays) * w;
      if (onProgress && (q & 4095) === 0) onProgress((pass * active.length + q) / total);
    }
    fillBuried(next, buried, nx, nz);
    const swap = current;
    current = next;
    next = swap;
    next.set(current);
  }
  onProgress?.(1);
  return { coefficients: current, open };
}

/**
 * Probes inside buildings see nothing. They take the average of their lit
 * neighbours, spreading inwards, so interpolation near a wall never dips
 * towards black.
 */
function fillBuried(c: Float32Array, buried: Uint8Array, nx: number, nz: number): void {
  const plane = nx * nz;
  let left: number[] = [];
  for (let p = 0; p < buried.length; p++) if (buried[p]) left.push(p);
  const known = Uint8Array.from(buried, (b) => (b ? 0 : 1));
  const sum = new Float64Array(C);
  for (let round = 0; round < 12 && left.length > 0; round++) {
    const filled: number[] = [];
    const rest: number[] = [];
    for (const p of left) {
      const y = Math.floor(p / plane);
      const j = Math.floor((p - y * plane) / nx);
      const i = p - y * plane - j * nx;
      sum.fill(0);
      let n = 0;
      for (let k = 0; k < 6; k++) {
        const axis = k >> 1;
        const step = k & 1 ? 1 : -1;
        const qi = i + (axis === 0 ? step : 0);
        const qj = j + (axis === 1 ? step : 0);
        const qy = y + (axis === 2 ? step : 0);
        if (qi < 0 || qj < 0 || qy < 0 || qi >= nx || qj >= nz || qy >= GI_LAYERS) continue;
        const q = qy * plane + qj * nx + qi;
        if (known[q] !== 1) continue;
        n++;
        for (let e = 0; e < C; e++) sum[e] += c[q * C + e];
      }
      if (n === 0) {
        rest.push(p);
        continue;
      }
      for (let e = 0; e < C; e++) c[p * C + e] = sum[e] / n;
      filled.push(p);
    }
    for (const p of filled) known[p] = 1;
    left = rest;
  }
}
