import { bakeSky, bakeStudio, type Rgb, type SkyMap } from "./sky";

/** A rectangle lights the side its normal, u × v, faces. */
export interface RectLight {
  corner: Rgb;
  u: Rgb;
  v: Rgb;
  /** Radiance of the diffuser, cd/m²-like units. */
  radiance: Rgb;
  /** Not seen by the camera itself, only by what it lights: a lamp's light, where the lens is drawn. */
  hidden?: boolean;
}

export interface LightingPreset {
  id: string;
  label: string;
  /** Sun elevation and azimuth in degrees, or null for a closed studio. */
  sun: { elevation: number; azimuth: number } | null;
  /** Camera exposure, EV at ISO 100. */
  ev100: number;
  ground: { kind: 0 | 1; albedo: Rgb; roughness: number };
  lampsLit: boolean;
  rects: RectLight[];
  /** Studio room brightness when there is no sky. */
  room?: number;
  /** Dust in the air, Mie scattering per metre at the ground. */
  haze?: number;
  /** Radomes on the horizon: centre x, y, z and radius, car space. */
  domes?: [number, number, number, number][];
}

/** Four of the site's radomes, as seen from the car park. */
const SITE_DOMES: [number, number, number, number][] = [
  [-260, 9, -170, 15],
  [-330, 6, 40, 12],
  [-150, 11, -340, 17],
  [180, 5, -380, 11],
];

/** Red earth of the Pine Gap plain, measured in the game as linear albedo. */
const RED_EARTH: Rgb = [0.36, 0.17, 0.09];

export const LIGHTING: LightingPreset[] = [
  {
    id: "noon",
    domes: SITE_DOMES,
    label: "Desert noon",
    sun: { elevation: 64, azimuth: 205 },
    ev100: 14.1,
    ground: { kind: 0, albedo: RED_EARTH, roughness: 0.92 },
    lampsLit: false,
    rects: [],
  },
  {
    id: "golden",
    domes: SITE_DOMES,
    label: "Golden hour",
    sun: { elevation: 7, azimuth: 15 },
    ev100: 11.9,
    ground: { kind: 0, albedo: RED_EARTH, roughness: 0.92 },
    lampsLit: false,
    rects: [],
    haze: 3.2e-5,
  },
  {
    id: "dusk",
    domes: SITE_DOMES,
    label: "Dusk, lamps on",
    sun: { elevation: -3.2, azimuth: 150 },
    ev100: 5.7,
    ground: { kind: 0, albedo: RED_EARTH, roughness: 0.92 },
    lampsLit: true,
    // The headlamps' light: a rectangle ahead of each lens, clear of the bumper, about 200,000 cd/m², facing forward.
    rects: [
      {
        corner: [2.36, 0.6, -0.66],
        u: [0, 0.085, 0],
        v: [0, 0, 0.26],
        radiance: [95_000, 86_000, 68_000],
        hidden: true,
      },
      {
        corner: [2.36, 0.6, 0.4],
        u: [0, 0.085, 0],
        v: [0, 0, 0.26],
        radiance: [95_000, 86_000, 68_000],
        hidden: true,
      },
    ],
  },
  {
    id: "studio",
    label: "Studio",
    sun: null,
    ev100: 8.7,
    ground: { kind: 1, albedo: [0.06, 0.06, 0.062], roughness: 0.32 },
    lampsLit: false,
    room: 24,
    rects: [
      // A 5.4 × 1.7 m overhead diffuser does the lighting. A dimmer strip, low along the near
      // flank, gives the doors a reflection to be read by: white paint under more goes flat.
      {
        corner: [-2.7, 3.1, -1.0],
        u: [5.4, 0, 0],
        v: [0, 0, 1.7],
        radiance: [3_400, 3_350, 3_250],
      },
      {
        corner: [2.6, 1.25, 4.2],
        u: [-5.2, 0, 0],
        v: [0, 0.55, 0.12],
        radiance: [1_500, 1_520, 1_560],
      },
      // A white card ahead of the nose, or the lamps and bumper have only the dark to reflect.
      {
        corner: [6.4, 0.35, -1.5],
        u: [0, 0, 3.0],
        v: [0, 1.15, 0],
        radiance: [900, 900, 900],
      },
      // Seen from ahead, the doors mirror what stands low and behind: a long strip there draws
      // the line of the flank, which black paint has nothing else to show by.
      {
        corner: [-1.6, 0.12, 5.4],
        u: [-8.5, 0, 0],
        v: [0, 0.8, 0],
        radiance: [1_100, 1_100, 1_120],
        hidden: true,
      },
    ],
  },
];

/** EV100 to the multiplier that maps scene radiance to a mid-grey-exposed picture. */
export const exposureFromEv100 = (ev100: number) => 1 / (1.2 * 2 ** ev100);

export interface OrbitCamera {
  yaw: number;
  pitch: number;
  distance: number;
  target: Rgb;
  /** Vertical field of view, degrees. */
  fov: number;
  /** f-number of the lens; 0 for a pinhole. */
  fStop: number;
}

export const DEFAULT_CAMERA: OrbitCamera = {
  // Turned so that no radome stands on the roof.
  yaw: 0.93,
  pitch: 0.17,
  distance: 6.4,
  target: [0.05, 0.62, 0],
  fov: 32,
  fStop: 0,
};

/** Camera basis from an orbit: position, forward, right and up, car space (x forward, y up, z right). */
export function orbitBasis(c: OrbitCamera): { position: Rgb; forward: Rgb; right: Rgb; up: Rgb } {
  const cp = Math.cos(c.pitch);
  const position: Rgb = [
    c.target[0] + Math.cos(c.yaw) * cp * c.distance,
    Math.max(0.15, c.target[1] + Math.sin(c.pitch) * c.distance),
    c.target[2] + Math.sin(c.yaw) * cp * c.distance,
  ];
  const f: Rgb = [c.target[0] - position[0], c.target[1] - position[1], c.target[2] - position[2]];
  const fl = Math.hypot(...f);
  const forward = f.map((x) => x / fl) as Rgb;
  const r: Rgb = [-forward[2], 0, forward[0]];
  const rl = Math.hypot(...r) || 1;
  const right = r.map((x) => x / rl) as Rgb;
  const up: Rgb = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ];
  return { position, forward, right, up };
}

const deg = Math.PI / 180;

/** The sky a preset is lit by: the atmosphere for the sun's position, or a dark room. */
export function skyFor(preset: LightingPreset): SkyMap {
  if (!preset.sun) return bakeStudio(64, 32, preset.room ?? 25);
  return bakeSky(preset.sun.elevation * deg, preset.sun.azimuth * deg, {
    mie: preset.haze,
    ground: preset.ground.albedo,
  });
}
