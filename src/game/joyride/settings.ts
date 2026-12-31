import type { Mode } from "./rules";

export const GRAPHICS = ["auto", "light", "full"] as const;
export const MOTION = ["full", "reduced"] as const;

export const EVENTS = ["takedown", "rush", "duel", "pursuit"] as const;

export interface Settings {
  /** Full chase, rolling sprint, head-to-head race or classic escape. */
  event: (typeof EVENTS)[number];
  mode: Mode;
  /** Dry asphalt with clear visibility in combat events. */
  dry: boolean;
  /** Leave the upgrades in the garage, and race on the stock car's board. */
  stock: boolean;
  /** Air One and its missiles, on their own record board. Off is the classic course. */
  helicopter: boolean;
  /** Auto picks from the device. Light drops the mirror pass and thins the rain. */
  graphics: (typeof GRAPHICS)[number];
  webgpu: boolean;
  /** Ceiling on the 3D resolution, as a share of the usual one. */
  resolution: 1 | 0.75 | 0.5;
  /** Camera shake, lean, field-of-view kicks, speed blur and moving cloud. */
  motion: (typeof MOTION)[number];
  /** Leave the car for a moment to show a takedown. */
  cuts: boolean;
  /** Strobing light bars and lightning, or a steady glow. */
  flashing: boolean;
  hud: 1 | 1.2 | 1.4;
  /** Solid panels behind the instruments and stronger warning marks. */
  contrast: boolean;
  autoGas: boolean;
  /** On a touch screen: how far the thumb slides, or one button for each side. */
  touchSteer: "slide" | "buttons";
  rumble: boolean;
  captions: boolean;
  ghost: boolean;
  sound: boolean;
  music: boolean;
  audioMode: "measured" | "native" | "speakers";
  /** Interaural delay relative to the measuring head. */
  headSize: 0.92 | 1 | 1.08;
}

/** A first visit follows the system's own preferences. */
export function defaults(reducedMotion = false): Settings {
  return {
    event: "takedown",
    mode: "arcade",
    dry: false,
    stock: false,
    helicopter: true,
    graphics: "auto",
    webgpu: true,
    resolution: 1,
    motion: reducedMotion ? "reduced" : "full",
    cuts: true,
    flashing: !reducedMotion,
    hud: 1,
    contrast: false,
    autoGas: false,
    touchSteer: "slide",
    rumble: true,
    captions: true,
    ghost: true,
    sound: true,
    music: true,
    audioMode: "measured",
    headSize: 1,
  };
}

const allowed: { [K in keyof Settings]: readonly Settings[K][] } = {
  event: EVENTS,
  mode: ["arcade", "expert"],
  dry: [true, false],
  stock: [true, false],
  helicopter: [true, false],
  graphics: GRAPHICS,
  webgpu: [true, false],
  resolution: [1, 0.75, 0.5],
  motion: MOTION,
  cuts: [true, false],
  flashing: [true, false],
  hud: [1, 1.2, 1.4],
  contrast: [true, false],
  autoGas: [true, false],
  touchSteer: ["slide", "buttons"],
  rumble: [true, false],
  captions: [true, false],
  ghost: [true, false],
  sound: [true, false],
  music: [true, false],
  audioMode: ["measured", "native", "speakers"],
  headSize: [0.92, 1, 1.08],
};

/** Keep each saved choice that still exists. Ignore the rest, one by one. */
export function restore(raw: string | null, base: Settings): Settings {
  const result = { ...base };
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (!saved || typeof saved !== "object") return result;
    for (const key of Object.keys(allowed) as (keyof Settings)[]) {
      const value = (saved as Record<string, unknown>)[key];
      if ((allowed[key] as readonly unknown[]).includes(value))
        Object.assign(result, { [key]: value });
    }
  } catch {
    /* a damaged entry is the same as none */
  }
  return result;
}
