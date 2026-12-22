/**
 * Daylight from first principles: sunlight crossing a spherical atmosphere of air
 * molecules (Rayleigh), dust (Mie) and ozone (absorption), integrated along every
 * view ray. The result is radiance in photometric-like units, so a camera exposure
 * in EV100 turns it into a picture the way it would for a real camera.
 *
 * Single scattering is integrated exactly along each ray; light scattered more than
 * once is estimated from the sky's own mean single-scattered radiance, which is what
 * keeps the horizon from going grey. Plain arrays only: runs in a worker and in tests.
 */

export type Rgb = [number, number, number];

const EARTH = 6_360_000;
const TOP = 6_460_000;
/** Scattering coefficients at sea level, per metre, for 680, 550 and 440 nm. */
const RAYLEIGH: Rgb = [5.802e-6, 13.558e-6, 33.1e-6];
const RAYLEIGH_HEIGHT = 8_000;
const MIE_HEIGHT = 1_200;
const OZONE: Rgb = [0.65e-6, 1.881e-6, 0.085e-6];
/**
 * Sunlight above the atmosphere. 128,000 lux at the top, so a white wall in full sun
 * on the ground comes out near 100,000 lux, as it does in a desert at noon.
 */
export const SOLAR_IRRADIANCE: Rgb = [128_000 * 1.0, 128_000 * 0.985, 128_000 * 0.94];
/** Angular radius of the sun, radians. */
export const SUN_RADIUS = 0.004_65;
export const SUN_SOLID_ANGLE = 2 * Math.PI * (1 - Math.cos(SUN_RADIUS));

export interface AtmosphereOptions {
  /** Dust: Mie scattering at sea level per metre. Desert air is hazy, 2–4 × 10⁻⁵. */
  mie?: number;
  /** Mie asymmetry; 0.76 for continental dust. */
  g?: number;
  /** Ground albedo the sky sees, for the light it sends back up. */
  ground?: Rgb;
}

interface Medium {
  mie: number;
  g: number;
  ground: Rgb;
}

const medium = (o: AtmosphereOptions = {}): Medium => ({
  mie: o.mie ?? 2.6e-5,
  g: o.g ?? 0.76,
  ground: o.ground ?? [0.3, 0.17, 0.1],
});

/** Distance from a point at height r (from Earth's centre) along mu = cos(zenith) to a sphere of radius R. */
function toSphere(r: number, mu: number, R: number): number {
  const b = r * mu;
  const c = r * r - R * R;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  const far = -b + s;
  const near = -b - s;
  return near > 0 ? near : far;
}

function density(h: number): [number, number, number] {
  const rayleigh = Math.exp(-h / RAYLEIGH_HEIGHT);
  const mie = Math.exp(-h / MIE_HEIGHT);
  const ozone = Math.max(0, 1 - Math.abs(h - 25_000) / 15_000);
  return [rayleigh, mie, ozone];
}

/** Optical depth along a ray to the top of the atmosphere, or Infinity if it meets the ground. */
function opticalDepth(r: number, mu: number, m: Medium, steps = 24): Rgb {
  if (toSphere(r, mu, EARTH) > 0 && mu < 0) {
    // Below the horizon of this point: the sun is behind the Earth.
    const ground = toSphere(r, mu, EARTH);
    if (ground > 0) return [Infinity, Infinity, Infinity];
  }
  const len = toSphere(r, mu, TOP);
  const dt = len / steps;
  let ray = 0;
  let mie = 0;
  let ozone = 0;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * dt;
    const h = Math.sqrt(r * r + t * t + 2 * r * t * mu) - EARTH;
    const [a, b, c] = density(h);
    ray += a * dt;
    mie += b * dt;
    ozone += c * dt;
  }
  return [0, 1, 2].map((k) => RAYLEIGH[k] * ray + m.mie * 1.11 * mie + OZONE[k] * ozone) as Rgb;
}

/** Fraction of sunlight that reaches the ground with the sun at this elevation. */
export function sunTransmittance(sunElevation: number, options?: AtmosphereOptions): Rgb {
  const tau = opticalDepth(EARTH + 1, Math.sin(sunElevation), medium(options), 64);
  return tau.map((x) => Math.exp(-x)) as Rgb;
}

/** Radiance of the sun's disc as seen from the ground. */
export function sunRadiance(sunElevation: number, options?: AtmosphereOptions): Rgb {
  const t = sunTransmittance(sunElevation, options);
  return t.map((x, k) => (x * SOLAR_IRRADIANCE[k]) / SUN_SOLID_ANGLE) as Rgb;
}

const rayleighPhase = (c: number) => (3 / (16 * Math.PI)) * (1 + c * c);
function miePhase(c: number, g: number) {
  // Cornette–Shanks
  const g2 = g * g;
  return (
    ((3 / (8 * Math.PI)) * ((1 - g2) * (1 + c * c))) /
    ((2 + g2) * Math.pow(1 + g2 - 2 * g * c, 1.5))
  );
}

/**
 * Sky radiance seen from the ground along `dir` (y up), with the sun towards `sun`.
 * The sun's disc itself is not included.
 */
export function skyRadiance(dir: Rgb, sun: Rgb, options?: AtmosphereOptions, steps = 32): Rgb {
  const m = medium(options);
  const r0 = EARTH + 1;
  const mu = dir[1];
  // Rays below the horizon are seen against the ground; the path tracer draws that.
  const muView = Math.max(mu, 0.0005);
  const len = toSphere(r0, muView, TOP);
  const cosTheta = dir[0] * sun[0] + dir[1] * sun[1] + dir[2] * sun[2];
  const pr = rayleighPhase(cosTheta);
  const pm = miePhase(cosTheta, m.g);
  const out: Rgb = [0, 0, 0];
  let tauView: Rgb = [0, 0, 0];
  // Exponential step spacing: most of the air is low down.
  let tPrev = 0;
  for (let i = 0; i < steps; i++) {
    const t = len * Math.pow((i + 1) / steps, 2);
    const dt = t - tPrev;
    const tm = (t + tPrev) * 0.5;
    tPrev = t;
    const r = Math.sqrt(r0 * r0 + tm * tm + 2 * r0 * tm * muView);
    const h = r - EARTH;
    const [dr, dm, dz] = density(h);
    tauView = tauView.map(
      (x, k) => x + (RAYLEIGH[k] * dr + m.mie * 1.11 * dm + OZONE[k] * dz) * dt,
    ) as Rgb;
    // Cosine of the sun's zenith angle at this sample point.
    const muSun = (sun[1] * (r0 + tm * muView) + (sun[0] * dir[0] + sun[2] * dir[2]) * tm) / r;
    const tauSun = opticalDepth(r, muSun, m, 12);
    for (let k = 0; k < 3; k++) {
      const att = Math.exp(-(tauView[k] + tauSun[k]));
      if (!Number.isFinite(att)) continue;
      out[k] += att * (RAYLEIGH[k] * dr * pr + m.mie * dm * pm) * dt * SOLAR_IRRADIANCE[k];
    }
  }
  return out;
}

export interface SkyMap {
  width: number;
  height: number;
  /** RGBA float32, equirectangular: u = azimuth from +x towards +z, v = 0 at the zenith. */
  texels: Float32Array;
  sun: { direction: Rgb; radiance: Rgb };
  /** Mean radiance of the upper hemisphere, for tests and for exposure. */
  mean: Rgb;
}

/** Equirectangular direction of texel centre (i, j). */
export function texelDirection(i: number, j: number, width: number, height: number): Rgb {
  const phi = ((i + 0.5) / width) * 2 * Math.PI;
  const theta = ((j + 0.5) / height) * Math.PI;
  const s = Math.sin(theta);
  return [Math.cos(phi) * s, Math.cos(theta), Math.sin(phi) * s];
}

export function sunDirection(elevation: number, azimuth: number): Rgb {
  const c = Math.cos(elevation);
  return [Math.cos(azimuth) * c, Math.sin(elevation), Math.sin(azimuth) * c];
}

/**
 * Bakes the sky into an equirectangular map. The lower half holds the light the ground
 * sends back up, which is only used for rays that escape below the horizon.
 */
export function bakeSky(
  elevation: number,
  azimuth: number,
  options?: AtmosphereOptions,
  width = 256,
  height = 128,
): SkyMap {
  const m = medium(options);
  const sun = sunDirection(elevation, azimuth);
  const texels = new Float32Array(width * height * 4);
  const mean: Rgb = [0, 0, 0];
  let weight = 0;
  // Upper hemisphere first: single scattering, integrated.
  for (let j = 0; j < height / 2; j++)
    for (let i = 0; i < width; i++) {
      const d = texelDirection(i, j, width, height);
      const L = skyRadiance(d, sun, options, 24);
      texels.set([L[0], L[1], L[2], 1], (j * width + i) * 4);
      const w = Math.sin(((j + 0.5) / height) * Math.PI);
      for (let k = 0; k < 3; k++) mean[k] += L[k] * w;
      weight += w;
    }
  for (let k = 0; k < 3; k++) mean[k] /= weight;
  // Light scattered more than once: each further order is roughly the single
  // scattered light times the sky's scattering albedo. Added evenly, strongest low down.
  const multiple = mean.map((x) => x * 0.55) as Rgb;
  for (let j = 0; j < height / 2; j++) {
    const elevationOfRow = Math.PI / 2 - ((j + 0.5) / height) * Math.PI;
    const horizon = 0.6 + 0.4 * Math.exp(-elevationOfRow * 4);
    for (let i = 0; i < width; i++) {
      const o = (j * width + i) * 4;
      for (let k = 0; k < 3; k++) texels[o + k] += multiple[k] * horizon;
    }
  }
  // Lower hemisphere: what lies beyond the modelled ground, lit by sun and sky.
  const t = sunTransmittance(elevation, options);
  const groundIrradiance = [0, 1, 2].map(
    (k) => Math.max(0, sun[1]) * t[k] * SOLAR_IRRADIANCE[k] + mean[k] * Math.PI,
  );
  for (let j = height / 2; j < height; j++)
    for (let i = 0; i < width; i++) {
      const o = (j * width + i) * 4;
      // Toward the horizon the far ground fades into the haze of the sky above it.
      const up = ((height - 1 - j) * width + i) * 4;
      const fade = Math.exp(-((j - height / 2 + 0.5) / height) * 18);
      for (let k = 0; k < 3; k++) {
        const ground = (m.ground[k] * groundIrradiance[k]) / Math.PI;
        texels[o + k] = ground * (1 - fade) + texels[up + k] * fade;
      }
      texels[o + 3] = 1;
    }
  return {
    width,
    height,
    texels,
    sun: { direction: sun, radiance: sunRadiance(elevation, options) },
    mean,
  };
}

/** Cheap studio "sky": a dark, slightly warm room for the softboxes to light. */
export function bakeStudio(width = 64, height = 32, level = 60): SkyMap {
  const texels = new Float32Array(width * height * 4);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const d = texelDirection(i, j, width, height);
      const v = level * (0.35 + 0.65 * Math.max(0, d[1]));
      texels.set([v * 1.0, v * 0.98, v * 0.95, 1], (j * width + i) * 4);
    }
  return {
    width,
    height,
    texels,
    sun: { direction: [0, 1, 0], radiance: [0, 0, 0] },
    mean: [level, level, level],
  };
}
