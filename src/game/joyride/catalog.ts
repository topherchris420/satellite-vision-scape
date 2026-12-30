/**
 * Everything the garage sells that changes how the car looks, and nothing that
 * changes how it drives. A price of 0 comes with the car.
 *
 * Colours are linear light, as the shaders take them.
 */
export type Rgb = readonly [number, number, number];

const COLOURS = [
  { id: "white", name: "White", rgb: [0.52, 0.525, 0.515], price: 0 },
  { id: "silver", name: "Silver", rgb: [0.3, 0.315, 0.33], price: 300 },
  { id: "gunmetal", name: "Gunmetal", rgb: [0.055, 0.062, 0.072], price: 300 },
  { id: "black", name: "Midnight", rgb: [0.007, 0.008, 0.012], price: 500 },
  { id: "red", name: "Signal red", rgb: [0.5, 0.012, 0.016], price: 500 },
  { id: "orange", name: "Red earth", rgb: [0.62, 0.13, 0.012], price: 500 },
  { id: "yellow", name: "Taxi", rgb: [0.72, 0.4, 0.012], price: 500 },
  { id: "green", name: "Bottle green", rgb: [0.008, 0.095, 0.038], price: 500 },
  { id: "teal", name: "Lagoon", rgb: [0.008, 0.25, 0.27], price: 500 },
  { id: "blue", name: "Storm blue", rgb: [0.012, 0.09, 0.42], price: 500 },
  { id: "acid", name: "Acid", rgb: [0.42, 0.62, 0.02], price: 750 },
  { id: "violet", name: "Violet", rgb: [0.16, 0.022, 0.4], price: 750 },
  { id: "pink", name: "Neon pink", rgb: [0.68, 0.03, 0.2], price: 750 },
] as const;

/** The base coat and what lies over it. `flake` is how much ground metal is in it. */
export const FINISHES = [
  { id: "gloss", name: "Gloss", price: 0, rough: 0.52, metal: 0, coat: 0.045, flake: 0, flip: 0, mirror: 0 },
  { id: "metallic", name: "Metallic", price: 600, rough: 0.34, metal: 0.55, coat: 0.04, flake: 0.5, flip: 0, mirror: 0 },
  { id: "flake", name: "Heavy flake", price: 900, rough: 0.3, metal: 0.62, coat: 0.03, flake: 1, flip: 0, mirror: 0 },
  { id: "satin", name: "Satin", price: 800, rough: 0.6, metal: 0.1, coat: 0.42, flake: 0, flip: 0, mirror: 0 },
  { id: "pearl", name: "Pearl", price: 1200, rough: 0.36, metal: 0.42, coat: 0.035, flake: 0.25, flip: 0.45, mirror: 0 },
  { id: "flip", name: "Colour-flip", price: 2000, rough: 0.32, metal: 0.6, coat: 0.03, flake: 0.35, flip: 1, mirror: 0 },
  { id: "chrome", name: "Chrome", price: 3000, rough: 0.06, metal: 1, coat: 0.02, flake: 0, flip: 0, mirror: 1 },
] as const; // prettier-ignore

const plain = <const T extends readonly { id: string; name: string; price: number }[]>(list: T) =>
  list;

export const SHOP = {
  paint: [...COLOURS, { id: "mix", name: "Your own mix", rgb: [0.5, 0.5, 0.5], price: 1200 }],
  finish: FINISHES,
  livery: plain([
    { id: "none", name: "None", price: 0 },
    { id: "twin", name: "Twin stripes", price: 400 },
    { id: "offset", name: "Offset stripe", price: 400 },
    { id: "rocker", name: "Sill stripe", price: 400 },
    { id: "split", name: "Two-tone", price: 500 },
    { id: "fade", name: "Dot fade", price: 700 },
    { id: "splinter", name: "Splinter", price: 900 },
    { id: "flames", name: "Flames", price: 900 },
  ]),
  accent: COLOURS.map((c) => ({ ...c, price: c.id === "black" ? 0 : Math.round(c.price * 0.4) })),
  roof: [
    { id: "ivory", name: "Ivory", rgb: [0.47, 0.465, 0.445], price: 0 },
    { id: "black", name: "Black", rgb: [0.012, 0.012, 0.013], price: 200 },
    { id: "tan", name: "Tan", rgb: [0.24, 0.14, 0.065], price: 200 },
    { id: "oxblood", name: "Oxblood", rgb: [0.12, 0.012, 0.014], price: 200 },
  ],
  cabin: [
    { id: "stock", name: "As built", rgb: null, price: 0 },
    { id: "black", name: "Black", rgb: [0.022, 0.022, 0.024], price: 300 },
    { id: "red", name: "Red", rgb: [0.24, 0.012, 0.012], price: 300 },
    { id: "bone", name: "Bone", rgb: [0.52, 0.46, 0.36], price: 300 },
  ],
  /** `cover` is how much of what is behind the glass it hides. */
  tint: [
    { id: "clear", name: "Clear", rgb: [0.016, 0.03, 0.026], cover: 0.13, price: 0 },
    { id: "smoke", name: "Smoke", rgb: [0.01, 0.011, 0.012], cover: 0.5, price: 200 },
    { id: "limo", name: "Limo", rgb: [0.004, 0.004, 0.005], cover: 0.86, price: 400 },
    { id: "ice", name: "Ice blue", rgb: [0.01, 0.09, 0.16], cover: 0.4, price: 400 },
    { id: "ember", name: "Ember", rgb: [0.2, 0.055, 0.006], cover: 0.4, price: 400 },
  ],
  wheel: plain([
    { id: "stock", name: "As built", price: 0 },
    { id: "five", name: "Deep five", price: 700 },
    { id: "split", name: "Split six", price: 800 },
    { id: "mesh", name: "Mesh", price: 1100 },
    { id: "turbine", name: "Turbine", price: 1100 },
    { id: "drag", name: "Drag steel", price: 900 },
    { id: "blade", name: "Ten blade", price: 1300 },
  ]),
  rim: [
    { id: "silver", name: "Silver", rgb: [0.68, 0.69, 0.71], rough: 0.26, metal: 0.62, price: 0 },
    { id: "black", name: "Black", rgb: [0.012, 0.012, 0.014], rough: 0.32, metal: 0.2, price: 200 },
    {
      id: "bronze",
      name: "Bronze",
      rgb: [0.46, 0.21, 0.07],
      rough: 0.32,
      metal: 0.5,
      price: 300,
    },
    { id: "gold", name: "Gold", rgb: [0.86, 0.5, 0.1], rough: 0.22, metal: 0.55, price: 400 },
    { id: "white", name: "White", rgb: [0.6, 0.6, 0.58], rough: 0.35, metal: 0, price: 200 },
    { id: "red", name: "Red", rgb: [0.46, 0.012, 0.014], rough: 0.3, metal: 0.1, price: 300 },
    { id: "chrome", name: "Chrome", rgb: [0.86, 0.87, 0.88], rough: 0.05, metal: 1, price: 600 },
  ],
  spoiler: plain([
    { id: "stock", name: "As built", price: 0 },
    { id: "none", name: "Shaved", price: 200 },
    { id: "duck", name: "Ducktail", price: 500 },
    { id: "wing", name: "GT wing", price: 1200 },
    { id: "drag", name: "Drag wing", price: 1500 },
  ]),
  lip: plain([
    { id: "stock", name: "As built", price: 0 },
    { id: "lip", name: "Chin lip", price: 400 },
    { id: "splitter", name: "Splitter and canards", price: 900 },
  ]),
  skirt: plain([
    { id: "stock", name: "As built", price: 0 },
    { id: "skirt", name: "Side skirts", price: 500 },
    { id: "blade", name: "Side blades", price: 800 },
  ]),
  arch: plain([
    { id: "stock", name: "As built", price: 0 },
    { id: "bolt", name: "Bolt-on arches", price: 1400 },
  ]),
  hood: plain([
    { id: "stock", name: "As built", price: 0 },
    { id: "scoop", name: "Ram-air scoop", price: 500 },
    { id: "vents", name: "Vented", price: 500 },
    { id: "blower", name: "Blower", price: 2200 },
  ]),
  exhaust: plain([
    { id: "stock", name: "As built", price: 0 },
    { id: "cannon", name: "Twin cannons", price: 500 },
    { id: "quad", name: "Quad tips", price: 700 },
    { id: "side", name: "Side pipes", price: 1000 },
  ]),
  /** The colour a nitrous flame burns. */
  flame: [
    { id: "blue", name: "Blue", hex: 0x28bbff, price: 0 },
    { id: "green", name: "Green", hex: 0x2cff6a, price: 400 },
    { id: "violet", name: "Violet", hex: 0x9a4bff, price: 400 },
    { id: "amber", name: "Amber", hex: 0xff8a1e, price: 400 },
    { id: "pink", name: "Pink", hex: 0xff3b9a, price: 400 },
  ],
  neon: [
    { id: "cyan", name: "Cyan", hex: 0x24e7ff, price: 0 },
    { id: "off", name: "Off", hex: 0x000000, price: 0 },
    { id: "pink", name: "Pink", hex: 0xff2180, price: 400 },
    { id: "acid", name: "Acid", hex: 0xb8ff1e, price: 400 },
    { id: "amber", name: "Amber", hex: 0xff9d1c, price: 400 },
    { id: "violet", name: "Violet", hex: 0x8a3dff, price: 400 },
    { id: "red", name: "Red", hex: 0xff1b2d, price: 400 },
  ],
  head: [
    { id: "warm", name: "Halogen", hex: 0xfff1d2, price: 0 },
    { id: "xenon", name: "Xenon", hex: 0xcfe2ff, price: 300 },
    { id: "ice", name: "Ice", hex: 0x5fc4ff, price: 400 },
    { id: "amber", name: "Rally amber", hex: 0xffb02e, price: 400 },
    { id: "violet", name: "Violet", hex: 0xb07bff, price: 400 },
  ],
  tail: plain([
    { id: "stock", name: "As built", price: 0 },
    { id: "smoke", name: "Smoked", price: 300 },
    { id: "clear", name: "Clear", price: 300 },
  ]),
} as const;

export type Kind = keyof typeof SHOP;
export const KINDS = Object.keys(SHOP) as Kind[];
export type IdOf<K extends Kind> = (typeof SHOP)[K][number]["id"];
export type Entry<K extends Kind> = (typeof SHOP)[K][number];

/** The one on the car. */
export const entry = <K extends Kind>(kind: K, id: string): Entry<K> =>
  (SHOP[kind] as readonly Entry<K>[]).find((e) => e.id === id) ?? SHOP[kind][0];

/** How it sits. Free, and in whole steps, so a saved car is the same car. */
export const STANCE = {
  drop: { name: "Ride height", most: 10, low: "As built", high: "On the floor" },
  camber: { name: "Camber", most: 10, low: "Upright", high: "Laid in" },
  poke: { name: "Wheel offset", most: 10, low: "Tucked", high: "Wide" },
  size: { name: "Rim size", most: 4, low: "15 in", high: "19 in" },
} as const;
export type Stance = Record<keyof typeof STANCE, number>;

export type Look = { [K in Kind]: IdOf<K> } & {
  stance: Stance;
  /** Hue 0 to 359, then saturation and lightness 0 to 100, for a paint mixed by hand. */
  mix: [number, number, number];
  plate: string;
};

export const newLook = (): Look => ({
  ...(Object.fromEntries(KINDS.map((k) => [k, SHOP[k][0].id])) as { [K in Kind]: IdOf<K> }),
  accent: "black",
  stance: { drop: 0, camber: 0, poke: 0, size: 0 },
  mix: [282, 80, 45],
  plate: "V3D 001",
});

/** What a plate can say: seven letters, figures or spaces. */
export const plateText = (raw: string) =>
  raw
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, "")
    .replace(/^ +/, "")
    .slice(0, 7);

/** A mixed colour as linear light. */
export function mixed([hue, saturation, lightness]: Look["mix"]): Rgb {
  const s = saturation / 100,
    l = (lightness / 100) * 0.92;
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) ** 2.2;
  };
  return [channel(0), channel(8), channel(4)];
}

export const bodyColour = (look: Look): Rgb =>
  look.paint === "mix" ? mixed(look.mix) : entry("paint", look.paint).rgb;
