export type Mode = "arcade" | "expert";

/**
 * Everything the two driving modes disagree about. Both run the same course,
 * the same 120 Hz step and the same police. Expert takes the assists away.
 */
export const RULES = {
  arcade: {
    limit: 72,
    /** Full-course events share a deadline. A takedown refills nitrous. */
    takedown: 72,
    /** Rolling start. Takedowns can extend this clock. */
    rush: 18,
    /** Share of grip lost in full rain, in standing water, and on yard gravel. */
    rain: 0.14,
    water: 0.24,
    gravel: 0.12,
    /** Tyres keep turning under full brakes. */
    abs: true,
    /** Caps how far the rear can step out, and pulls it straight on release. */
    stability: true,
    /** Seconds of warning before a ram, and of rest after one. */
    warning: 0.95,
    rest: 3.6,
    ram: 5.4,
    /** Share of speed a parked roadblock takes. */
    blockade: 0.5,
    /** Helicopter: seconds of lock-on tone, seconds between attacks. */
    lock: 1.2,
    reload: 1.5,
    /** How fast the marker follows you across the road (m/s), and when it stops. */
    track: 2.6,
    commit: 0.66,
    /** Share of speed a direct hit takes, and its share of the bodywork on top of the blow. */
    missile: 0.5,
    wound: 0.23,
  },
  expert: {
    limit: 64,
    takedown: 64,
    rush: 15,
    rain: 0.24,
    water: 0.42,
    gravel: 0.24,
    abs: false,
    stability: false,
    warning: 0.68,
    rest: 2.3,
    ram: 6.6,
    blockade: 0.62,
    lock: 0.9,
    reload: 0.8,
    track: 4,
    commit: 0.52,
    missile: 0.62,
    wound: 0.37,
  },
} as const satisfies Record<Mode, object>;
