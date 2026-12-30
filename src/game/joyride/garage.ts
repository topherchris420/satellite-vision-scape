import type { JoyrideState } from "./model";

/** What takedown money buys. Parts change how the car drives. Paint and neon do not. */
export const PARTS = ["engine", "nitro", "armour", "ram"] as const;
export type Part = (typeof PARTS)[number];
export type Build = Record<Part, number>;
export const MOST = 3;
export const PRICES = [800, 2000, 4500] as const;
export const STOCK: Build = { engine: 0, nitro: 0, armour: 0, ram: 0 };

/** Everything the driving and the fighting read from a build. */
export interface Tune {
  /** Push at full throttle and under nitrous, m/s². */
  throttle: number;
  nitro: number;
  /** No faster than this, m/s. */
  top: number;
  /** Per cent of the tank a second. */
  burn: number;
  /** How hard a bend throws the car wide. Lower than the classic car, which is slower. */
  bend: number;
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
  return {
    throttle: LEVELS.throttle[build.engine],
    nitro: LEVELS.nitro[build.nitro],
    top: LEVELS.pace[build.engine] + LEVELS.extra[build.nitro],
    burn: LEVELS.burn[build.nitro],
    bend: 0.95,
    armour: LEVELS.armour[build.armour],
    ram: LEVELS.ram[build.ram],
  };
}

/** A car with any part on it races on its own board. */
export const tuned = (build: Build) => PARTS.some((part) => build[part] > 0);

/** `rgb` is linear light, as the paint shader takes it. */
export const PAINTS = [
  { id: "white", name: "White", rgb: [0.52, 0.525, 0.515], price: 0 },
  { id: "red", name: "Signal red", rgb: [0.5, 0.012, 0.016], price: 500 },
  { id: "black", name: "Midnight", rgb: [0.012, 0.014, 0.022], price: 500 },
  { id: "blue", name: "Storm blue", rgb: [0.012, 0.09, 0.42], price: 500 },
  { id: "acid", name: "Acid", rgb: [0.42, 0.62, 0.02], price: 750 },
  { id: "orange", name: "Red earth", rgb: [0.62, 0.13, 0.012], price: 750 },
  { id: "violet", name: "Violet", rgb: [0.16, 0.022, 0.4], price: 750 },
  { id: "pink", name: "Neon pink", rgb: [0.68, 0.03, 0.2], price: 1000 },
] as const;
export type PaintId = (typeof PAINTS)[number]["id"];

export const NEONS = [
  { id: "cyan", name: "Cyan", hex: 0x24e7ff, price: 0 },
  { id: "off", name: "Off", hex: 0x000000, price: 0 },
  { id: "pink", name: "Pink", hex: 0xff2180, price: 400 },
  { id: "acid", name: "Acid", hex: 0xb8ff1e, price: 400 },
  { id: "amber", name: "Amber", hex: 0xff9d1c, price: 400 },
  { id: "violet", name: "Violet", hex: 0x8a3dff, price: 400 },
  { id: "red", name: "Red", hex: 0xff1b2d, price: 400 },
] as const;
export type NeonId = (typeof NEONS)[number]["id"];

export interface Garage {
  cash: number;
  build: Build;
  paint: PaintId;
  neon: NeonId;
  /** Colours already paid for, as `paint:red` and `neon:pink`. */
  owned: string[];
}

export const newGarage = (): Garage => ({
  cash: 0,
  build: { ...STOCK },
  paint: "white",
  neon: "cyan",
  owned: [],
});

export type Item =
  | { kind: "part"; part: Part }
  | { kind: "paint"; id: PaintId }
  | { kind: "neon"; id: NeonId };

const colour = (item: Exclude<Item, { kind: "part" }>) =>
  item.kind === "paint"
    ? PAINTS.find((p) => p.id === item.id)!
    : NEONS.find((n) => n.id === item.id)!;

/** What it costs now. 0 when it is yours already, null when there is no more of it to buy. */
export function price(garage: Garage, item: Item): number | null {
  if (item.kind === "part") return PRICES[garage.build[item.part]] ?? null;
  return garage.owned.includes(item.kind + ":" + item.id) ? 0 : colour(item).price;
}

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
  return { ...garage, cash, owned, [item.kind]: item.id };
}

/** Finishing pays on top of the takedowns. */
export const ESCAPE_PAY = 500;
export function payout(run: JoyrideState): number {
  if (!run.takedown || run.status === "running") return 0;
  return run.takedown.cash + (run.status === "escaped" ? ESCAPE_PAY : 0);
}

/** Storage is the player's to edit. Keep what makes sense and drop the rest. */
export function parseGarage(raw: string | null): Garage {
  const garage = newGarage();
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<Garage> | null;
    if (!saved || typeof saved !== "object") return garage;
    const whole = (v: unknown, most: number) =>
      typeof v === "number" && Number.isInteger(v) && v >= 0 ? Math.min(v, most) : 0;
    garage.cash = whole(saved.cash, 9_999_999);
    for (const part of PARTS) garage.build[part] = whole(saved.build?.[part], MOST);
    const known = [...PAINTS.map((p) => "paint:" + p.id), ...NEONS.map((n) => "neon:" + n.id)];
    if (Array.isArray(saved.owned)) garage.owned = known.filter((id) => saved.owned!.includes(id));
    for (const kind of ["paint", "neon"] as const) {
      const list: readonly { id: string; price: number }[] = kind === "paint" ? PAINTS : NEONS;
      const pick = list.find((c) => c.id === saved[kind]);
      if (pick && (!pick.price || garage.owned.includes(kind + ":" + pick.id)))
        Object.assign(garage, { [kind]: pick.id });
    }
    return garage;
  } catch {
    return newGarage();
  }
}
