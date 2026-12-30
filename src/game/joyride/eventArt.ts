import * as T from "three";
import { HALF_WIDTH, LENGTH, path } from "./course";

/**
 * What a street race brings with it and takes away in the morning: printed
 * boards along the rail, flags behind them and a banner over the start. Every
 * mark is this game's own. None of it stands on the real site's side of the
 * fence; it dresses the fictional road.
 */
const WIDE = 1024,
  HIGH = 512;
const INK = "#0a0e20",
  ACID = "#dcff3a",
  PINK = "#ff1f7d",
  AQUA = "#35e3ff",
  WHITE = "#fdfbff";

type Tile = readonly [x: number, y: number, w: number, h: number];
const BOARDS: Tile[] = [
  [0, 0, 1024, 112],
  [0, 116, 1024, 112],
  [0, 232, 1024, 112],
];
/** Flags lie on their side in the picture. */
const FLAGS: Tile[] = [
  [0, 350, 330, 74],
  [340, 350, 330, 74],
  [680, 350, 330, 74],
];
const PLAIN: Tile = [900, 440, 60, 40];
/** How long a board is, in metres. The picture is as long. */
const BOARD = 9.2;

function print(ink: CanvasRenderingContext2D) {
  const slanted = (tile: Tile, color: string, from: number, to: number) => {
    const [x, y, , h] = tile;
    ink.fillStyle = color;
    ink.beginPath();
    ink.moveTo(x + from + 24, y);
    ink.lineTo(x + to + 24, y);
    ink.lineTo(x + to - 24, y + h);
    ink.lineTo(x + from - 24, y + h);
    ink.fill();
  };
  /** Lettering, squeezed to `widest` if it is set in another face than the game's. */
  const words = (
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    widest: number,
    face = "Race",
  ) => {
    ink.font = `${size}px Joy${face}, "Arial Narrow", sans-serif`;
    ink.fillStyle = color;
    ink.fillText(text, x, y, widest);
  };
  const clipped = (tile: Tile, color: string, draw: () => void) => {
    ink.save();
    ink.beginPath();
    ink.rect(...tile);
    ink.clip();
    ink.fillStyle = color;
    ink.fillRect(...tile);
    draw();
    ink.restore();
  };
  ink.textBaseline = "middle";
  ink.textAlign = "center";
  const [first, second, third] = BOARDS;
  clipped(first, ACID, () => {
    slanted(first, INK, -40, 96);
    slanted(first, PINK, 104, 134);
    slanted(first, PINK, 890, 920);
    slanted(first, INK, 928, 1070);
    words("PINE GAP JOYRIDE", 512, 60, 104, INK, 700);
  });
  clipped(second, INK, () => {
    for (let i = 0; i < 5; i++) {
      slanted(second, i % 2 ? PINK : ACID, 12 + i * 34, 28 + i * 34);
      slanted(second, i % 2 ? PINK : ACID, 850 + i * 34, 866 + i * 34);
    }
    words("TAKEDOWN", 512, 176, 108, ACID, 600);
  });
  clipped(third, PINK, () => {
    slanted(third, INK, -40, 210);
    slanted(third, AQUA, 218, 240);
    slanted(third, AQUA, 784, 806);
    slanted(third, INK, 814, 1070);
    words("Joyride", 512, 284, 112, WHITE, 500, "Brush");
  });
  const looks = [
    [ACID, INK, "JOYRIDE"],
    [PINK, WHITE, "TAKEDOWN"],
    [INK, ACID, "PINE GAP"],
  ];
  FLAGS.forEach((tile, i) => {
    const [ground, letters, text] = looks[i];
    clipped(tile, ground, () => {
      slanted(tile, letters, -20, 26);
      words(text, tile[0] + 178, tile[1] + 40, 64, letters, 250);
    });
  });
  ink.fillStyle = "#1a1d26";
  ink.fillRect(...PLAIN);
}

type Corner = [s: number, x: number, y: number];

export function eventArt(lite: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDE;
  canvas.height = HIGH;
  const ink = canvas.getContext("2d");
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = lite ? 2 : 8;
  let gone = false;
  if (ink) {
    print(ink);
    // The page's own lettering may arrive after the scene does.
    void Promise.all([document.fonts.load("40px JoyRace"), document.fonts.load("40px JoyBrush")])
      .then(() => {
        if (gone) return;
        print(ink);
        map.needsUpdate = true;
      })
      .catch(() => {});
  }
  // The spill of the floodlights keeps the print readable after dark.
  const look = { map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.1 };
  const material = lite
    ? new T.MeshLambertMaterial({ ...look, side: T.DoubleSide })
    : new T.MeshStandardMaterial({ ...look, side: T.DoubleSide, roughness: 0.55 });

  let place: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  const at = new T.Vector3();
  /** Four corners as someone facing the picture sees them: bottom left, bottom right, top right, top left. */
  function sheet(corners: [Corner, Corner, Corner, Corner], [x, y, w, h]: Tile, side = false) {
    const base = place.length / 3;
    for (const [s, across, up] of corners) {
      path(s, across, up, at);
      place.push(at.x, at.y, at.z);
    }
    const l = (x + 1) / WIDE,
      r = (x + w - 1) / WIDE,
      b = 1 - (y + h - 1) / HIGH,
      t = 1 - (y + 1) / HIGH;
    uv.push(...(side ? [l, t, l, b, r, b, r, t] : [l, b, r, b, r, t, l, t]));
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  /** A post, as two crossed strips. */
  function post(s: number, x: number, from: number, to: number, r = 0.035) {
    sheet([[s, x - r, from], [s, x + r, from], [s, x + r, to], [s, x - r, to]], PLAIN); // prettier-ignore
    sheet([[s - r, x, from], [s + r, x, from], [s + r, x, to], [s - r, x, to]], PLAIN); // prettier-ignore
  }
  function boards(from: number, to: number) {
    let n = 0;
    for (let s = from; s + BOARD <= to; s += BOARD + 0.25, n++)
      for (const side of [-1, 1]) {
        const x = side * (HALF_WIDTH + 0.62);
        // Forward is to the right of whoever looks left, and the other way about.
        const [a, b] = side < 0 ? [s, s + BOARD] : [s + BOARD, s];
        const tile = BOARDS[(n + (side > 0 ? 1 : 0)) % BOARDS.length];
        sheet([[a, x, 0.72], [b, x, 0.72], [b, x, 1.73], [a, x, 1.73]], tile); // prettier-ignore
        for (const p of [s + 0.3, s + BOARD - 0.3]) post(p, x + side * 0.05, 0, 1.73, 0.05);
      }
  }
  /** A feather flag: straight at the pole, and drawn over in a curve at the top. */
  function flag(s: number, x: number, [u, v, w, h]: Tile) {
    const out = Math.sign(x),
      low = 1.5,
      high = 6.1,
      steps = lite ? 5 : 9;
    post(s, x, 0, high);
    const width = (k: number) => 1.02 * Math.sqrt(1 - Math.max(0, (k - 0.62) / 0.38) ** 2);
    for (let i = 0; i < steps; i++) {
      const a = i / steps,
        b = (i + 1) / steps;
      const ya = low + (high - low) * a,
        yb = low + (high - low) * b;
      const [l, r] = out < 0 ? [-1, 0] : [0, 1];
      const base = place.length / 3;
      for (const [k, y, e] of [
        [a, ya, l],
        [a, ya, r],
        [b, yb, r],
        [b, yb, l],
      ]) {
        path(s + 0.25 * Math.abs(e) * width(k), x + e * width(k), y, at); // prettier-ignore
        place.push(at.x, at.y, at.z);
        const across = 0.5 + (e * width(k)) / 1.02 - out * 0.5;
        uv.push((u + 1 + (w - 2) * k) / WIDE, 1 - (v + 1 + (h - 2) * across) / HIGH);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  function banner(s: number, tile: Tile) {
    const reach = HALF_WIDTH + 1.5,
      low = 7.3,
      high = 9.2;
    sheet([[s, -reach, low], [s, reach, low], [s, reach, high], [s, -reach, high]], tile); // prettier-ignore
    for (const y of [low - 0.12, high])
      sheet([[s, -reach, y], [s, reach, y], [s, reach, y + 0.12], [s, -reach, y + 0.12]], PLAIN); // prettier-ignore
    for (const side of [-1, 1])
      for (const z of [-0.55, 0.55]) post(s + z, side * (reach + 0.1), 0, high + 0.12, 0.13);
  }
  const root = new T.Group();
  root.name = "Event dressing";
  function finish() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(place, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    root.add(new T.Mesh(g, material));
    place = [];
    uv = [];
    index = [];
  }
  boards(-34, 74);
  for (let s = -20, n = 0; s < 80; s += 14, n++)
    for (const side of [-1, 1])
      flag(s, side * (HALF_WIDTH + 2.5), FLAGS[(n + (side > 0 ? 1 : 0)) % FLAGS.length]);
  banner(66, BOARDS[0]);
  finish();
  boards(LENGTH - 2, LENGTH + 82);
  for (let s = LENGTH + 4, n = 0; s < LENGTH + 80; s += 14, n++)
    for (const side of [-1, 1])
      flag(s, side * (HALF_WIDTH + 2.5), FLAGS[(n + (side > 0 ? 1 : 0)) % FLAGS.length]);
  finish();
  return {
    root,
    dispose() {
      gone = true;
      map.dispose();
      material.dispose();
    },
  };
}
