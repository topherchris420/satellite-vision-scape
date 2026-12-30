import { WHEEL } from "../vehicles/mustang/body";
import type { Look } from "./catalog";
import type { Build } from "./garage";
import { block, coat, loft, moved, tube, turned, Workshop, type Shell, type V } from "./shapes";

/**
 * Everything that bolts to the outside. Each part is built to the Mustang's own
 * measured edges, in metres from the point on the road under its middle.
 */
const steel = coat([0.3, 0.3, 0.31], 0.34, 0.95);
const dark = coat([0.022, 0.023, 0.026], 0.5, 0.35);
const rubber = coat([0.012, 0.012, 0.013], 0.75);
const carbon = coat([0.018, 0.019, 0.022], 0.24, 0.25);
const bright = coat([0.86, 0.87, 0.88], 0.08, 1);
const heat = coat([0.34, 0.24, 0.42], 0.2, 1);
const soot = coat([0.004, 0.004, 0.005], 0.95);
const red = coat([0.5, 0.012, 0.012], 0.32, 0.2);

/** How far forward the front bumper reaches, from the middle of the car out to its corner. */
const NOSE: [x: number, z: number][] = [
  [0, 2.302], [0.15, 2.3], [0.3, 2.294], [0.45, 2.278], [0.6, 2.24], [0.72, 2.17], [0.81, 2.05], [0.862, 1.86], [0.872, 1.74],
]; // prettier-ignore
/** A plan curve carried right across the car. */
const across = (half: [number, number][]) => [
  ...half.slice(1).map(([x, z]): [number, number] => [-x, z]).reverse(),
  ...half,
]; // prettier-ignore

/** A blade that follows the nose: how far out, how high, and how thick at the edge. */
function chin(reach: number, y: number, thick: number, tuck = 0.16): Shell {
  return loft(
    across(NOSE).map(([x, z], i, all) => {
      // Square to the curve at this point.
      const [ax, az] = all[Math.max(0, i - 1)],
        [bx, bz] = all[Math.min(all.length - 1, i + 1)];
      const long = Math.hypot(bx - ax, bz - az),
        nx = -(bz - az) / long,
        nz = (bx - ax) / long;
      const at = (d: number, h: number): V => [x + nx * d, h, z + nz * d];
      return [
        at(-tuck, y),
        at(reach, y),
        at(reach + thick * 0.3, y + thick * 0.5),
        at(reach, y + thick),
        at(-tuck, y + thick * 1.6),
      ];
    }),
  );
}

function lip(w: Workshop, id: Look["lip"]) {
  if (id === "lip") w.add("paint", chin(0.035, 0.2, 0.05));
  if (id !== "splitter") return;
  w.add(carbon, chin(0.13, 0.186, 0.016));
  w.both(
    carbon,
    ...[0, 1].map((i) =>
      loft(
        [0, 0.5, 1].map((t): V[] => {
          // Winglets that wrap the corner and climb as they go back.
          const z = 2.12 - 0.27 * t,
            x = 0.772 + 0.105 * Math.sqrt(t),
            y = 0.36 + 0.13 * i + 0.075 * t * t;
          return [
            [x - 0.03, y, z],
            [x + 0.075, y + 0.014, z - 0.012],
            [x + 0.075, y + 0.022, z - 0.012],
            [x - 0.03, y + 0.009, z],
          ];
        }),
      ),
    ),
    tube([[0.42, 0.2, 2.37], [0.4, 0.4, 2.3]], 0.006, 5),
  ); // prettier-ignore
}

function skirt(w: Workshop, id: Look["skirt"]) {
  if (id === "stock") return;
  const run = (points: (z: number, t: number) => V[]) =>
    loft([-0.86, -0.7, -0.3, 0.2, 0.7, 0.88].map((z, i) => points(z, i / 5)));
  if (id === "skirt")
    w.both(
      "paint",
      run((z, t) => {
        // Swells towards the back wheel.
        const out = 0.905 + 0.035 * (1 - t);
        return [
          [0.78, 0.182, z],
          [out - 0.015, 0.182, z],
          [out, 0.205, z],
          [out - 0.012, 0.3, z],
          [0.84, 0.36, z],
          [0.78, 0.3, z],
        ];
      }),
    );
  if (id === "blade")
    w.both(
      carbon,
      run((z, t) => [
        [0.78, 0.196, z],
        [0.985 - 0.05 * t, 0.186, z],
        [0.992 - 0.05 * t, 0.194, z],
        [0.985 - 0.05 * t, 0.2, z],
        [0.78, 0.214, z],
      ]),
      loft(
        [-0.86, -0.72, -0.58].map((z, i): V[] => [
          [0.972, 0.19, z],
          [0.984, 0.19, z],
          [0.984, 0.31 - 0.055 * i, z],
          [0.972, 0.31 - 0.055 * i, z],
        ]),
      ),
      tube([[0.95, 0.19, 0.4], [0.86, 0.27, 0.42]], 0.006, 5),
      tube([[0.95, 0.19, -0.3], [0.86, 0.27, -0.28]], 0.006, 5),
    ); // prettier-ignore
}

/** Overfenders, wide enough for whatever the wheels are doing under them. */
function arches(w: Workshop, id: Look["arch"], poke: number) {
  if (id === "stock") return;
  for (const [z, root] of [[WHEEL.frontX, 0.868], [WHEEL.rearX, 0.888]]) {
    const out = root + 0.052 + 0.0045 * poke;
    const steps = 22,
      from = -0.16,
      to = Math.PI + 0.16;
    const at = (a: number, r: number, x: number): V => [
      x,
      WHEEL.radius + 0.006 + r * Math.sin(a),
      z + r * Math.cos(a),
    ];
    w.both(
      "paint",
      loft(
        Array.from({ length: steps + 1 }, (_, i) => {
          const a = from + ((to - from) * i) / steps;
          // Thins to nothing at the sill.
          const full = Math.min(1, (0.35 + Math.sin(a)) * 2.2);
          const o = root + (out - root) * (0.35 + 0.65 * full);
          return [
            at(a, 0.374, root - 0.03),
            at(a, 0.374, o - 0.006),
            at(a, 0.383, o),
            at(a, 0.42, o - 0.004),
            at(a, 0.462 + 0.02 * full, root + 0.012),
            at(a, 0.47 + 0.02 * full, root - 0.03),
          ];
        }),
      ),
    );
    for (let i = 0; i < 7; i++) {
      const a = 0.22 + (i * (Math.PI - 0.44)) / 6;
      const [x, y, q] = at(a, 0.452, root + 0.024);
      w.both(dark, moved(turned([[0, -0.008], [0.011, -0.008], [0.009, 0.007], [0, 0.007]], 7), [x, y, q]));
    }
  } // prettier-ignore
}

/** Height of the bonnet's skin, from its front edge back to the windscreen. */
const BONNET: [z: number, y: number][] = [
  [0.95, 0.973], [1.1, 0.973], [1.25, 0.966], [1.4, 0.95], [1.55, 0.921], [1.7, 0.901], [1.85, 0.874], [2, 0.832], [2.15, 0.772],
]; // prettier-ignore
export function bonnet(z: number): number {
  const ahead = BONNET.findIndex(([q]) => q > z);
  const i = ahead < 0 ? BONNET.length - 2 : Math.max(0, ahead - 1);
  const [[a, ya], [b, yb]] = [BONNET[i], BONNET[i + 1]];
  return ya + ((yb - ya) * (z - a)) / (b - a);
}

function hood(w: Workshop, id: Look["hood"]) {
  if (id === "scoop") {
    const ring = (z: number, half: number, h: number, floor = 0.02): V[] => {
      const y = bonnet(z);
      return [
        [-half, y - floor, z],
        [-half * 0.94, y + h * 0.75, z],
        [-half * 0.8, y + h, z],
        [half * 0.8, y + h, z],
        [half * 0.94, y + h * 0.75, z],
        [half, y - floor, z],
      ];
    };
    w.add(
      "paint",
      loft([ring(1.0, 0.16, 0.004), ring(1.15, 0.22, 0.05), ring(1.4, 0.26, 0.085), ring(1.62, 0.265, 0.098)]),
    );
    // The mouth, set into the front of it.
    const y = bonnet(1.62);
    w.add(soot, block([0.42, 0.062, 0.02], [0, y + 0.046, 1.622]));
    w.add(dark, block([0.012, 0.066, 0.03], [0, y + 0.046, 1.624]), block([0.44, 0.006, 0.03], [0, y + 0.046, 1.624]));
  } // prettier-ignore
  if (id === "vents")
    for (const [z, wide] of [[1.62, 0.3], [1.2, 0.24]]) {
      const y = bonnet(z),
        lean = Math.atan2(bonnet(z + 0.1) - bonnet(z - 0.1), 0.2);
      w.both(soot, block([wide, 0.014, 0.272], [0.31, y - 0.002, z], [-lean, -0.12, 0]));
      for (let i = -2; i <= 2; i++) {
        const q = z + i * 0.052;
        w.both(carbon, block([wide - 0.012, 0.004, 0.046], [0.31 + i * 0.006, bonnet(q) + 0.007, q], [-lean + 0.2, -0.12, 0]));
      }
    } // prettier-ignore
  if (id !== "blower") return;
  const y = 0.95;
  // Drive, case, carburettors and a three-hole bug catcher, straight out of the bonnet.
  w.add(dark, block([0.36, 0.05, 0.56], [0, y + 0.02, 1.28]));
  w.add(steel, block([0.26, 0.12, 0.44], [0, y + 0.1, 1.25]));
  for (let i = 0; i < 7; i++)
    w.add(steel, block([0.285, 0.13, 0.012], [0, y + 0.1, 1.06 + i * 0.063]));
  w.add(bright, block([0.2, 0.05, 0.34], [0, y + 0.18, 1.22]));
  const disc = (r: number, wide: number, at: V) =>
    moved(turned([[0, -wide / 2], [r, -wide / 2], [r, wide / 2], [0, wide / 2]], 18), at, [0, Math.PI / 2, 0]); // prettier-ignore
  w.add(bright, disc(0.075, 0.06, [0, y + 0.1, 1.53]), disc(0.055, 0.06, [0, y - 0.03, 1.55]));
  w.add(rubber, block([0.155, 0.13, 0.05], [0, y + 0.036, 1.54]));
  const mouth = (z: number, half: number, low: number, high: number): V[] => [
    [-half, low, z],
    [-half, high - 0.03, z],
    [-half * 0.86, high, z],
    [half * 0.86, high, z],
    [half, high - 0.03, z],
    [half, low, z],
  ];
  w.add(
    "paint",
    loft([mouth(1.06, 0.13, y + 0.2, y + 0.25), mouth(1.2, 0.19, y + 0.2, y + 0.33), mouth(1.42, 0.205, y + 0.21, y + 0.35)]),
  ); // prettier-ignore
  for (const x of [-0.125, 0, 0.125]) {
    w.add(soot, disc(0.055, 0.02, [x, y + 0.28, 1.422]));
    w.add(red, moved(disc(0.05, 0.008, [0, 0, 0]), [x, y + 0.28, 1.436], [0.5, 0, 0]));
  }
}

/** A wing section: flat below, thickest a quarter of the way back, with a lip on its trailing edge. */
const FOIL: [back: number, up: number][] = [
  [0, 0.012], [0.05, 0.05], [0.22, 0.09], [0.5, 0.085], [0.8, 0.055], [0.96, 0.03], [0.965, 0.095], [1, 0.095], [1, 0.012], [0.6, -0.012], [0.2, -0.016],
]; // prettier-ignore
function plane(half: number, y: number, z: number, chord: number, pitch: number, dip = 0): Shell {
  const stations = [-1, -0.75, -0.4, 0, 0.4, 0.75, 1];
  return loft(
    stations.map((t) =>
      FOIL.map(([back, up]): V => {
        const b = back * chord,
          h = up * chord * 1.15;
        return [
          t * half,
          y - dip * (1 - t * t) + h * Math.cos(pitch) + b * Math.sin(pitch),
          z - b * Math.cos(pitch) + h * Math.sin(pitch),
        ];
      }),
    ),
  );
}

function spoiler(w: Workshop, id: Look["spoiler"]) {
  if (id === "duck")
    w.add(
      "paint",
      loft(
        [-1, -0.92, -0.5, 0, 0.5, 0.92, 1].map((t): V[] => {
          const x = t * 0.79,
            rise = 0.105 * Math.sqrt(Math.max(0.04, 1 - t ** 8)),
            z = -2.15 + 0.045 * t * t;
          return [
            [x, 1.02, z + 0.4],
            [x, 1.058, z + 0.3],
            [x, 1.04 + rise * 0.55, z + 0.09],
            [x, 1.04 + rise, z - 0.02],
            [x, 1.03 + rise, z - 0.034],
            [x, 0.99, z + 0.03],
          ];
        }),
      ),
    );
  if (id === "wing") {
    w.add(carbon, plane(0.862, 1.34, -1.9, 0.36, 0.15, 0.04));
    w.both(
      "paint",
      loft([0.862, 0.874].map((x): V[] => [
        [x, 1.27, -1.86], [x, 1.4, -1.88], [x, 1.47, -2.27], [x, 1.45, -2.32], [x, 1.32, -2.3],
      ])),
    );
    // Chassis mounts: a truss of thin tube down to the back bumper.
    w.both(steel,
      tube([[0.42, 1.31, -2.02], [0.42, 0.62, -2.27]], 0.011, 7),
      tube([[0.42, 1.32, -2.17], [0.42, 0.5, -2.262]], 0.011, 7),
      tube([[0.42, 1.12, -2.09], [0.42, 0.93, -2.2]], 0.007, 6),
      tube([[0.42, 0.95, -2.15], [0.42, 0.74, -2.24]], 0.007, 6),
      tube([[0.42, 1.3, -2.1], [0.14, 0.62, -2.268]], 0.008, 6),
      block([0.07, 0.17, 0.012], [0.42, 0.56, -2.262]),
    );
    w.add(steel, tube([[-0.42, 0.98, -2.165], [0.42, 0.98, -2.165]], 0.008, 6));
  }
  if (id === "drag") {
    w.add("paint", plane(0.8, 1.62, -1.86, 0.44, 0.1));
    w.add(carbon, plane(0.79, 1.76, -2.2, 0.16, 0.42));
    w.both("paint", loft([0.8, 0.81].map((x): V[] => [
      [x, 1.52, -1.8], [x, 1.71, -1.84], [x, 1.88, -2.2], [x, 1.86, -2.4], [x, 1.56, -2.32],
    ])));
    for (const x of [0.2, 0.6])
      w.both(steel,
        tube([[x, 1.62, -1.92], [x, 1.035, -1.86]], 0.012, 7),
        tube([[x, 1.63, -2.2], [x, 1.035, -2.0]], 0.012, 7),
        tube([[x, 1.62, -1.94], [x, 1.035, -2.0]], 0.007, 6),
      );
  }
} // prettier-ignore

function exhaust(w: Workshop, id: Look["exhaust"]) {
  if (id === "stock") return;
  const pipe = (r: number, long: number, at: V, turn: V): Shell[] => [
    // An open mouth: out along the skin, back down the bore.
    moved(turned([[r * 0.86, 0], [r, 0.004], [r * 1.04, -0.012], [r, -0.03], [r * 0.96, -long], [r * 0.8, -long], [r * 0.82, -0.05]], 22), at, turn),
  ]; // prettier-ignore
  const plug = (r: number, at: V, turn: V) =>
    moved(turned([[0, -0.07], [r * 0.84, -0.07], [r * 0.84, -0.06], [0, -0.06]], 16), at, turn); // prettier-ignore
  const back: V = [0, Math.PI / 2, -0.06];
  if (id === "cannon") {
    w.both(heat, ...pipe(0.066, 0.3, [0.627, 0.292, -2.3], back));
    w.both(soot, plug(0.066, [0.627, 0.292, -2.3], back));
  }
  if (id === "quad")
    for (const x of [0.565, 0.675]) {
      w.both(bright, ...pipe(0.045, 0.28, [x, 0.292, -2.275], back));
      w.both(soot, plug(0.045, [x, 0.292, -2.275], back));
    }
  if (id === "side") {
    const out: V = [0, 0.5, 0];
    w.both(
      bright,
      tube([[0.8, 0.2, 0.8], [0.905, 0.205, 0.66], [0.925, 0.205, 0.4], [0.925, 0.205, -0.58], [0.95, 0.205, -0.7]], 0.036, 12),
      ...pipe(0.043, 0.1, [0.99, 0.205, -0.775], [0, 0.95, 0]),
    );
    w.both(dark, ...[0.3, 0, -0.3].map((z) => block([0.012, 0.05, 0.13], [0.962, 0.212, z], out && [0, 0, 0])));
  } // prettier-ignore
}

/** What the ram bar is made of tells you how hard it hits. */
function ram(w: Workshop, level: number) {
  if (!level) return;
  const bar = level > 1 ? dark : steel;
  const hoop = (y: number, z: number, half: number, r: number): Shell =>
    tube([[-half, y, z - 0.32], [-half * 0.96, y, z - 0.1], [-half * 0.8, y, z], [half * 0.8, y, z], [half * 0.96, y, z - 0.1], [half, y, z - 0.32]], r, 10);
  w.add(bar, hoop(0.5, 2.46, 0.82, 0.034));
  w.both(bar, tube([[0.36, 0.28, 2.2], [0.36, 0.3, 2.44], [0.36, 0.62, 2.46], [0.35, 0.68, 2.4], [0.34, 0.68, 2.2]], 0.028, 9));
  if (level > 1) {
    w.add(bar, hoop(0.34, 2.45, 0.78, 0.03), hoop(0.7, 2.4, 0.5, 0.028));
    w.both(bar, tube([[0.6, 0.32, 2.42], [0.6, 0.52, 2.44]], 0.022, 8));
  }
  if (level < 3) return;
  // A plate across the lot, faceted like a plough, with hazard paint on the steel.
  const plate = (z: number): V[] => [[-0.6, 0.3, z - 0.08], [-0.3, 0.27, z], [0.3, 0.27, z], [0.6, 0.3, z - 0.08], [0.56, 0.6, z - 0.1], [0.26, 0.66, z - 0.03], [-0.26, 0.66, z - 0.03], [-0.56, 0.6, z - 0.1]];
  w.add(steel, loft([plate(2.5), plate(2.522)]));
  const amber = coat([0.75, 0.3, 0.008], 0.5, 0.1);
  for (const x of [-0.18, 0, 0.18])
    w.add(amber, block([0.055, 0.36, 0.006], [x, 0.46, 2.512], [0.075, 0, 0.5]));
  w.both(steel, ...[0.16, 0.44].map((x) => moved(turned([[0, 0], [0.022, 0], [0.016, 0.014], [0, 0.014]], 8), [x, 0.33, 2.516 - 0.07 * +(x > 0.3)], [0, -Math.PI / 2, 0])));
} // prettier-ignore

/** The whole kit for one look and one build. */
export function bodykit(look: Look, build: Build): Workshop {
  const w = new Workshop();
  ram(w, build.ram);
  // A ram bar stands where the splitter would.
  lip(w, look.lip);
  skirt(w, look.skirt);
  arches(w, look.arch, look.stance.poke);
  hood(w, look.hood);
  spoiler(w, look.spoiler);
  exhaust(w, look.exhaust);
  return w;
}
