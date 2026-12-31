import {
  entry,
  KINDS,
  newLook,
  plateText,
  SHOP,
  STANCE,
  type IdOf,
  type Kind,
  type Look,
  type Stance,
} from "./catalog";
import type { JoyrideState } from "./model";

/** What takedown money buys that changes the driving. Looks are in the catalogue. */
export const PARTS = ["engine", "nitro", "armour", "ram"] as const;
export type Part = (typeof PARTS)[number];
/** Free adjustments. Each gives something up for what it gains, so 0 is as good as any. */
export const DIALS = {
  gearing: { name: "Gearing", low: "Short: pulls harder", high: "Long: faster flat out" },
  balance: { name: "Balance", low: "Planted: more grip", high: "Loose: slides fill the tank" },
  shot: { name: "Nitrous shot", low: "Small: lasts longer", high: "Big: hits harder" },
} as const;
export type Dial = keyof typeof DIALS;
export const DIAL_KEYS = Object.keys(DIALS) as Dial[];
export const REACH = 3;
export type Build = Record<Part | Dial, number>;
export const MOST = 3;
export const PRICES = [800, 2000, 4500] as const;
export const STOCK: Build = {
  engine: 0,
  nitro: 0,
  armour: 0,
  ram: 0,
  gearing: 0,
  balance: 0,
  shot: 0,
};

/** Everything the driving and the fighting read from a build. */
export interface Tune {
  /** Push at full throttle and under nitrous, m/s². */
  throttle: number;
  nitro: number;
  /** No faster than this, m/s. */
  top: number;
  /** Per cent of the tank a second, burned under nitrous and won back in a slide. */
  burn: number;
  charge: number;
  /** How hard a bend throws the car wide. Lower than the classic car, which is slower. */
  bend: number;
  /** How well it holds the road, and how soon the tail steps out, as multiples. */
  grip: number;
  loose: number;
  /** Share of a blow that reaches the bodywork. */
  armour: number;
  /** How hard you hit, as a multiple of the stock car. */
  ram: number;
}

const LEVELS = {
  throttle: [15.4, 17, 18.7, 20.6],
  /** The engine's share of the top speed, then the tank's. */
  pace: [66, 67.8, 69.6, 71.4],
  extra: [0, 1.6, 3.2, 4.8],
  nitro: [31, 33.5, 36, 39],
  burn: [27, 23.5, 20.5, 17.5],
  armour: [1, 0.84, 0.7, 0.56],
  ram: [1, 1.18, 1.38, 1.62],
} as const;

export function tune(build: Build): Tune {
  const { gearing, balance, shot } = build;
  return {
    throttle: LEVELS.throttle[build.engine] * (1 - 0.04 * gearing),
    nitro: LEVELS.nitro[build.nitro] * (1 + 0.04 * shot),
    top: LEVELS.pace[build.engine] + LEVELS.extra[build.nitro] + 1.1 * gearing,
    burn: LEVELS.burn[build.nitro] * (1 + 0.09 * shot),
    charge: 20 * (1 + 0.16 * balance),
    bend: 0.95,
    grip: 1 - 0.045 * balance,
    loose: 1 + 0.14 * balance,
    armour: LEVELS.armour[build.armour],
    ram: LEVELS.ram[build.ram],
  };
}

/** A car that does not drive like the stock one races on its own board. */
export const tuned = (build: Build) => Object.values(build).some((level) => level !== 0);
export const sameBuild = (a: Build, b: Build) =>
  (Object.keys(STOCK) as (keyof Build)[]).every((key) => a[key] === b[key]);

export interface Garage {
  cash: number;
  build: Build;
  look: Look;
  /** Looks already paid for, as `paint:red` and `wheel:mesh`. */
  owned: string[];
}

export const newGarage = (): Garage => ({
  cash: 0,
  build: { ...STOCK },
  look: newLook(),
  owned: [],
});

export type Item = { kind: "part"; part: Part } | { [K in Kind]: { kind: K; id: IdOf<K> } }[Kind];

/** What it costs now. 0 when it is yours already, null when there is no more of it to buy. */
export function price(garage: Garage, item: Item): number | null {
  if (item.kind === "part") return PRICES[garage.build[item.part]] ?? null;
  return garage.owned.includes(item.kind + ":" + item.id) ? 0 : entry(item.kind, item.id).price;
}

/** The car as it would look with this on it, paid for or not. */
export const wearing = (look: Look, item: Item): Look =>
  item.kind === "part" ? look : { ...look, [item.kind]: item.id };

/** Buys it, or fits what is already yours. The same garage comes back when it cannot be done. */
export function buy(garage: Garage, item: Item): Garage {
  const cost = price(garage, item);
  if (cost === null || cost > garage.cash) return garage;
  const cash = garage.cash - cost;
  if (item.kind === "part") {
    const build = { ...garage.build, [item.part]: garage.build[item.part] + 1 };
    return { ...garage, cash, build };
  }
  const owned = cost ? [...garage.owned, item.kind + ":" + item.id] : garage.owned;
  return { ...garage, cash, owned, look: wearing(garage.look, item) };
}

/** Finishing pays on top of the takedowns. */
export const ESCAPE_PAY = 500;
export function payout(run: JoyrideState): number {
  if (!run.takedown || run.status === "running") return 0;
  return run.takedown.cash + (run.status === "escaped" ? ESCAPE_PAY : 0);
}

const whole = (v: unknown, least: number, most: number) =>
  typeof v === "number" && Number.isInteger(v) ? Math.max(least, Math.min(v, most)) : 0;

/** Storage is the player's to edit. Keep what makes sense and drop the rest. */
export function parseGarage(raw: string | null): Garage {
  const garage = newGarage();
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<Garage> | null;
    if (!saved || typeof saved !== "object") return garage;
    garage.cash = whole(saved.cash, 0, 9_999_999);
    for (const part of PARTS) garage.build[part] = whole(saved.build?.[part], 0, MOST);
    for (const dial of DIAL_KEYS) garage.build[dial] = whole(saved.build?.[dial], -REACH, REACH);
    const known = KINDS.flatMap((k) => SHOP[k].filter((e) => e.price).map((e) => k + ":" + e.id));
    if (Array.isArray(saved.owned)) garage.owned = known.filter((id) => saved.owned!.includes(id));
    const look = saved.look;
    if (!look || typeof look !== "object") return garage;
    for (const kind of KINDS) {
      const pick = SHOP[kind].find((e) => e.id === look[kind]);
      if (pick && (!pick.price || garage.owned.includes(kind + ":" + pick.id)))
        Object.assign(garage.look, { [kind]: pick.id });
    }
    for (const key of Object.keys(STANCE) as (keyof Stance)[])
      garage.look.stance[key] = whole(look.stance?.[key], 0, STANCE[key].most);
    if (Array.isArray(look.mix) && look.mix.length === 3)
      garage.look.mix = [0, 1, 2].map((i) => whole(look.mix![i], 0, i ? 100 : 359)) as Look["mix"];
    if (typeof look.plate === "string") garage.look.plate = plateText(look.plate);
    return garage;
  } catch {
    return newGarage();
  }
}
