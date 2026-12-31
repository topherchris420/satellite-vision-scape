import { hashString } from "@/lib/freeroam/rng";
import { plateText } from "./catalog";
import { LENGTH } from "./course";
import { dailyGrid } from "./daily";
import { DIAL_KEYS, MOST, PARTS, REACH, sameBuild, STOCK, type Build } from "./garage";
import { GHOST_VERSION, parseGhost, type Ghost } from "./ghost";
import type { Grid, Target } from "./grid";
import type { JoyrideState } from "./model";
import type { Mode } from "./rules";
import { TRAFFIC } from "./traffic";

/**
 * A finished run as a link. It holds the rules, the result and the line that was
 * driven, so the friend who opens it races that run. There is no server: it lives
 * after the `#`, which a browser keeps to itself.
 *
 * Anyone can write a link, so everything in one is a claim. It is checked for
 * sense, and it is never recorded as anybody's time.
 */
export const MARK = "#race=";

export interface Challenge extends Target {
  event: Grid["event"];
  mode: Mode;
  helicopter: boolean;
  dry: boolean;
  /** The sender's upgrades. Null in Pursuit. */
  build: Build | null;
  /** The day, if it was a daily run. */
  day: string | null;
  ghost: Ghost;
}

const FORMAT = 1;
const EVENTS = ["takedown", "rush", "duel", "pursuit"] as const;
const MODES = ["arcade", "expert"] as const;
const TICKS = 120;
const DAY = 86_400_000;
const FIRST_DAY = Date.parse("2026-01-01");
/** The most a link may hold, packed and unpacked. A long, rough run needs a fifth of it. */
const MOST_LETTERS = 8000;
const MOST_BYTES = 40_000;
/** The most a link is allowed to grow to. Some chat apps stop a message at 2,000 letters. */
const LONGEST = 1850;

// The ghost keeps ten poses a second. A link keeps five, in coarser steps, and
// draws the ones between. Steps are in the ghost's own units: centimetres, then milliradians.
const FIELDS = 5;
const STEPS = [10, 5, 10, 10, 20];
/** How far a drawn pose may be out. Past this, as when a wreck is put back on the road, it is sent. */
const SLACK = [20, 20, 20, 120, 160];
const TUMBLE_STEPS = [10, 10, 10, 160, 160, 160, 160];
const UNIT = 10_000;
/** The same for a wreck: centimetres its centre may be out, and parts of its quaternion. */
const ROLL = 30;
const TWIST = 1200;

/** Whole numbers of any size and either sign, small ones in one byte. */
function writer() {
  const bytes: number[] = [];
  const write = (value: number) => {
    let left = value < 0 ? -2 * value - 1 : 2 * value;
    while (left > 127) {
      bytes.push((left % 128) + 128);
      left = Math.floor(left / 128);
    }
    bytes.push(left);
  };
  return { bytes, write };
}
function reader(bytes: Uint8Array) {
  let at = 0;
  const read = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      if (at >= bytes.length || scale > 2 ** 35) throw new Error("cut short");
      const byte = bytes[at++];
      value += (byte % 128) * scale;
      if (byte < 128) break;
    }
    return value % 2 ? -(value + 1) / 2 : value / 2;
  };
  return { read, done: () => at === bytes.length };
}

const checksum = (bytes: Uint8Array) => hashString(bytes.join()) % 65536;

const letters = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const unletters = (code: string) =>
  Uint8Array.from(atob(code.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** The race clock after this many ticks, added up as the race does, so both print the same time. */
function clock(ticks: number) {
  let time = 0;
  for (let i = Math.min(ticks, TICKS * 200); i > 0; i--) time += 1 / TICKS;
  return time;
}

/** Reads a stream to its end, or gives up as soon as it is longer than it should be. */
async function collect(stream: ReadableStream<Uint8Array>, most: number) {
  const source = stream.getReader();
  const parts: number[] = [];
  for (;;) {
    const { done, value } = await source.read();
    if (done) return Uint8Array.from(parts);
    if (parts.length + value.length > most) {
      void source.cancel().catch(() => undefined);
      throw new Error("too long");
    }
    for (const byte of value) parts.push(byte);
  }
}
const through = (bytes: Uint8Array<ArrayBuffer>, by: CompressionStream | DecompressionStream) =>
  collect(new Blob([bytes]).stream().pipeThrough(by), MOST_BYTES);

/** Every other pose, and the last one, so that the end of the run is never drawn from nothing. */
function kept(frames: number) {
  const list: number[] = [];
  for (let i = 0; i < frames; i += 2) list.push(i);
  if (frames % 2 === 0) list.push(frames - 1);
  return list;
}

/** The wreck halfway between two samples, with its rotation back to unit length. */
function midway(a: number[], b: number[]) {
  const row = a.map((v, i) => (v + b[i]) / 2);
  const long = Math.hypot(...row.slice(4)) || 1;
  return row.map((v, i) => Math.round(i < 4 ? v : (v / long) * UNIT));
}

/** Draws each missing pose on a curve through the two on either side. */
function fillIn(data: number[], frames: number) {
  for (let field = 0; field < FIELDS; field++) {
    const at = (i: number) => data[i * FIELDS + field];
    for (let i = 1; i < frames - 1; i += 2) {
      const near = i >= 3 ? at(i - 3) : at(i - 1);
      const far = i + 3 < frames ? at(i + 3) : at(i + 1);
      data[i * FIELDS + field] = Math.round((9 * (at(i - 1) + at(i + 1)) - near - far) / 16);
    }
  }
}

type Write = (value: number) => void;
/** Rows of numbers that change little from one to the next, a column at a time. */
function writeRows(write: Write, rows: number[][], steps: number[]) {
  write(rows.length);
  steps.forEach((size, column) => {
    let before = 0;
    for (const row of rows) {
      const value = Math.round(row[column] / size);
      write(value - before);
      before = value;
    }
  });
}
function readRows(read: () => number, steps: number[], most: number): number[][] {
  const count = read();
  if (count < 0 || count > most) throw new Error("too many");
  const rows = Array.from({ length: count }, () => new Array<number>(steps.length).fill(0));
  steps.forEach((size, column) => {
    let value = 0;
    for (const row of rows) row[column] = (value += read()) * size;
  });
  return rows;
}

/** `loose` is how many times its usual slack a pose may be out before it is sent. */
function writeGhost(write: Write, { data, tumbles = [] }: Ghost, loose: number) {
  const frames = data.length / FIELDS;
  const poses = kept(frames);
  // What the other end will draw, to see where that is not good enough.
  const drawn = new Array<number>(data.length).fill(0);
  write(frames);
  STEPS.forEach((size, field) => {
    let before = 0,
      pace = 0;
    for (const i of poses) {
      const value = Math.round(data[i * FIELDS + field] / size);
      const change = value - before;
      // The road goes by at a steady pace, so its change of pace is the smaller number.
      write(field ? change : change - pace);
      before = value;
      pace = change;
      drawn[i * FIELDS + field] = value * size;
    }
  });
  fillIn(drawn, frames);
  const fixes: number[][] = [];
  for (let i = 1; i < frames - 1; i += 2) {
    const off = SLACK.map((_, field) => data[i * FIELDS + field] - drawn[i * FIELDS + field]);
    if (off.some((v, field) => Math.abs(v) > SLACK[field] * loose)) fixes.push([i, ...off]);
  }
  writeRows(write, fixes, [1, ...STEPS]);
  const rolls = tumbles.filter((row, i) => {
    const [a, b] = [tumbles[i - 1], tumbles[i + 1]];
    if (row[0] % 2 === 0 || a?.[0] !== row[0] - 1 || b?.[0] !== row[0] + 1) return true;
    return midway(a, b).some((v, k) => k && Math.abs(v - row[k]) > (k < 4 ? ROLL : TWIST) * loose);
  });
  writeRows(write, rolls, [1, ...TUMBLE_STEPS]);
}

function readGhost(read: () => number, mode: Mode, version: number, time: number): Ghost | null {
  const frames = read();
  if (!(frames > 3 && frames < 2000)) return null;
  const poses = kept(frames);
  const data = new Array<number>(frames * FIELDS).fill(0);
  STEPS.forEach((size, field) => {
    let value = 0,
      pace = 0;
    for (const i of poses) {
      pace = field ? read() : pace + read();
      value += pace;
      data[i * FIELDS + field] = value * size;
    }
  });
  fillIn(data, frames);
  for (const [i, ...off] of readRows(read, [1, ...STEPS], frames)) {
    if (i < 0 || i >= frames) return null;
    off.forEach((v, field) => (data[i * FIELDS + field] += v));
  }
  for (let i = 0, s = 0; i < data.length; i += FIELDS)
    data[i] = s = Math.max(s, Math.min(data[i], LENGTH * 100));

  const rows = readRows(read, [1, ...TUMBLE_STEPS], frames);
  const tumbles: number[][] = [];
  rows.forEach((row, i) => {
    const before = rows[i - 1];
    if (before && row[0] === before[0] + 2) tumbles.push(midway(before, row));
    tumbles.push(midway(row, row));
  });
  const ghost: Ghost = { version, mode, time, data };
  if (tumbles.length) ghost.tumbles = tumbles;
  return parseGhost(JSON.stringify(ghost), mode);
}

/** The part of a link from `#` on. Fails only in a browser that cannot compress. */
export async function packChallenge(race: Challenge): Promise<string> {
  let link = "";
  for (const loose of [1, 3, 10, Infinity]) {
    link = await pack(race, loose);
    if (link.length <= LONGEST) break;
  }
  return link;
}
async function pack(race: Challenge, loose: number): Promise<string> {
  const { bytes, write } = writer();
  write(FORMAT);
  write(race.ghost.version);
  write(EVENTS.indexOf(race.event));
  write(MODES.indexOf(race.mode));
  write(+race.helicopter);
  write(+race.dry);
  write(race.build ? 1 : 0);
  if (race.build) for (const key of [...PARTS, ...DIAL_KEYS]) write(race.build[key]);
  write(race.day ? Math.round((Date.parse(race.day) - FIRST_DAY) / DAY) + 1 : 0);
  write(Math.round(race.time * TICKS));
  for (const key of ["takedowns", "chain", "jumps"] as const) write(race[key]);
  const name = plateText(race.name);
  write(name.length);
  for (const letter of name) write(letter.charCodeAt(0));
  writeGhost(write, race.ghost, loose);
  const body = Uint8Array.from(bytes);
  const sum = checksum(body);
  const whole = Uint8Array.from([...body, sum >> 8, sum & 255]);
  return MARK + letters(await through(whole, new CompressionStream("deflate-raw")));
}

/** The race in a link, or null when there is no race in it that this road could hold. */
export async function unpackChallenge(code: string): Promise<Challenge | null> {
  if (!code || code.length > MOST_LETTERS || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  try {
    const whole = await through(unletters(code), new DecompressionStream("deflate-raw"));
    const body = whole.subarray(0, -2);
    if (whole.length < 20 || checksum(body) !== whole.at(-2)! * 256 + whole.at(-1)!) return null;
    const { read, done } = reader(body);
    if (read() !== FORMAT) return null;
    const version = read();
    if (version !== GHOST_VERSION) return null;
    const event = EVENTS[read()];
    const mode = MODES[read()];
    const helicopter = read() === 1;
    const dry = read() === 1;
    let build: Build | null = null;
    if (read() === 1) {
      build = { ...STOCK };
      for (const key of [...PARTS, ...DIAL_KEYS]) build[key] = read();
      if (PARTS.some((key) => build![key] < 0 || build![key] > MOST)) return null;
      if (DIAL_KEYS.some((key) => Math.abs(build![key]) > REACH)) return null;
    }
    if (!event || !mode || (event === "pursuit") !== (build === null)) return null;
    const since = read();
    if (since < 0 || since > 36_500) return null;
    const day = since ? new Date(FIRST_DAY + (since - 1) * DAY).toISOString().slice(0, 10) : null;
    if (day) {
      const g = dailyGrid(day);
      const same = g.event === event && g.mode === mode && g.dry === dry;
      if (!same || g.helicopter !== helicopter || !sameBuild(g.build!, build!)) return null;
    }
    const time = clock(read());
    const [takedowns, chain, jumps] = [read(), read(), read()];
    if ([takedowns, chain, jumps].some((n) => n < 0 || n > 999)) return null;
    const size = read();
    if (size < 0 || size > 7) return null;
    const name = plateText(
      Array.from({ length: size }, () => String.fromCharCode(read())).join(""),
    );
    const ghost = readGhost(read, mode, version, time);
    if (!ghost || !done()) return null;
    return { name, event, mode, helicopter, dry, build, day, time, takedowns, chain, jumps, ghost };
  } catch {
    return null;
  }
}

/** An escape, ready to send. `day` is the date of the daily run it was, or null. */
export function challengeFrom(
  run: JoyrideState,
  ghost: Ghost,
  plate: string,
  day: string | null,
): Challenge {
  const game = run.takedown;
  return {
    name: plateText(plate),
    event: !game ? "pursuit" : game.rush ? "rush" : game.duel ? "duel" : "takedown",
    mode: run.mode,
    helicopter: !!run.heli,
    dry: !!game?.dry,
    build: game ? { ...game.build } : null,
    day,
    time: run.elapsed,
    takedowns: game?.log.length ?? 0,
    chain: game?.bestChain ?? 0,
    jumps: run.jumps,
    ghost,
  };
}

/** The race as the friend drives it. */
export function challengeGrid(race: Challenge): Grid {
  const { event, mode, helicopter, dry, build, ghost, time, takedowns, chain, jumps } = race;
  return {
    kind: "challenge",
    event,
    mode,
    helicopter,
    dry,
    build,
    seed: race.day ? dailyGrid(race.day).seed : TRAFFIC,
    ghost,
    target: { name: race.name.trim() || "Friend", time, takedowns, chain, jumps },
    ...(race.day ? { day: race.day } : {}),
  };
}
