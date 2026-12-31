import { beforeAll, describe, expect, test } from "bun:test";
import { mulberry32 } from "@/lib/freeroam/rng";
import {
  challengeFrom,
  challengeGrid,
  MARK,
  packChallenge,
  unpackChallenge,
  type Challenge,
} from "../src/game/joyride/challenge";
import { LENGTH } from "../src/game/joyride/course";
import { dailyGrid } from "../src/game/joyride/daily";
import { STOCK, type Build } from "../src/game/joyride/garage";
import { ghostPlayer, ghostRecorder, parseGhost } from "../src/game/joyride/ghost";
import type { JoyrideState } from "../src/game/joyride/model";
import { newDuel, newRun, newRush, step } from "../src/game/joyride/simulation";
import { TRAFFIC } from "../src/game/joyride/traffic";
import { driver, rammer, SKILLED } from "./joyride-helpers";

const TUNED: Build = { ...STOCK, engine: 3, nitro: 2, ram: 1, gearing: -3, shot: 2 };
const code = (link: string) => link.slice(MARK.length);

/** The first of these drivers to get away, with the line it drove. */
function escape(start: () => JoyrideState, day: string | null = null): Challenge {
  for (const react of [12, 8, 16, 20, 10, 14, 6, 18]) {
    const run = start();
    const recorder = ghostRecorder(run.mode);
    const by = run.takedown ? rammer({ react, fight: true }) : driver(SKILLED);
    recorder.record(run);
    while (run.status === "running") {
      step(run, by(run));
      recorder.record(run);
    }
    if (run.status === "escaped") return challengeFrom(run, recorder.finish(run), "GT 65", day);
  }
  throw new Error("nobody escaped");
}

// Each fixture drives a complete race, including all secondary contacts.
// Give each one its own hook so the test timeout applies per drive.
const races: Record<string, Challenge> = {};
const day = "2027-01-04";
const g = dailyGrid(day);
const daily = { takedown: newRun, rush: newRush, duel: newDuel, pursuit: newRun }[g.event];
const events = {
  pursuit: () => newRun("arcade", false),
  takedown: () => newRun("arcade", true, TUNED, true),
  rush: () => newRush("arcade", true),
  duel: () => newDuel("arcade", false, STOCK, true),
  daily: () => daily(g.mode, g.helicopter, g.build!, g.dry, g.seed),
};
for (const [name, start] of Object.entries(events)) {
  beforeAll(() => {
    races[name] = escape(start, name === "daily" ? day : null);
  });
}

describe("a challenge link", () => {
  test("carries the rules, the result and the exact time of every event", async () => {
    for (const [name, race] of Object.entries(races)) {
      const back = await unpackChallenge(code(await packChallenge(race)));
      expect([name, back !== null]).toEqual([name, true]);
      const { ghost, time, ...rest } = back!;
      const { ghost: _, time: sent, ...expected } = race;
      expect(rest).toEqual(expected);
      expect(time).toBe(sent);
      expect(ghost.time).toBe(time);
      expect(parseGhost(JSON.stringify(ghost), race.mode)).toEqual(ghost);
    }
  });

  test("the ghost drives the line that was driven", async () => {
    for (const [name, race] of Object.entries(races)) {
      const back = await unpackChallenge(code(await packChallenge(race)));
      const a = ghostPlayer(race.ghost);
      const b = ghostPlayer(back!.ghost);
      // At every moment, and that includes the one where a wreck is put back on the road.
      let off = 0,
        turned = 0,
        tumbled = 0;
      for (let t = 0; t < race.time; t += 0.05) {
        const p = a.pose(t);
        const q = b.pose(t);
        off = Math.max(off, Math.hypot(p.s - q.s, p.x - q.x, p.y - q.y));
        turned = Math.max(turned, Math.abs(p.yaw - q.yaw));
        if (p.tumble && q.tumble) tumbled = Math.max(tumbled, p.tumble.p.distanceTo(q.tumble.p));
      }
      expect([name, "metres", off < 0.35 ? "close" : off]).toEqual([name, "metres", "close"]);
      expect([name, "radians", turned < 0.2 ? "close" : turned]).toEqual([
        name,
        "radians",
        "close",
      ]);
      expect([name, "rolling", tumbled < 0.6 ? "close" : tumbled]).toEqual([
        name,
        "rolling",
        "close",
      ]);
      expect(b.gap(LENGTH, race.time)).toBeCloseTo(0, 9);
    }
  });

  test("fits in a message, however rough the run", async () => {
    const links = await Promise.all(Object.values(races).map(packChallenge));
    // Thrown about without a pattern, which no curve can draw: most poses need a correction.
    const { takedown } = races;
    const noise = mulberry32(3);
    const shake = (v: number, by: number) => v + Math.round((noise() - 0.5) * by);
    const data = takedown.ghost.data.map((v, i) => (i % 5 === 1 ? shake(v, 400) : v));
    // A fast escape can have fewer than 500 frames. Spread all 250 rolls through the last one.
    const frames = data.length / 5;
    const rolls = 250;
    const tumbles = Array.from({ length: rolls }, (_, i) => [
      Math.floor(((i + 1) * frames) / rolls) - 1,
      ...[shake(0, 900), 60, i * 900],
      ...[0, 0, 0, 10000],
    ]);
    const rough: Challenge = { ...takedown, ghost: { ...takedown.ghost, data, tumbles } };
    expect(parseGhost(JSON.stringify(rough.ghost), rough.mode)).not.toBeNull();
    links.push(await packChallenge(rough));
    const back = await unpackChallenge(code(links.at(-1)!));
    expect(back).not.toBeNull();
    expect(back!.ghost.tumbles?.at(-1)?.[0]).toBe(frames - 1);
    for (const link of links) {
      expect(link.startsWith(MARK)).toBe(true);
      expect(code(link)).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(link.length).toBeLessThanOrEqual(1850);
    }
  });

  test("sets up the sender's race, whatever the car was built to", () => {
    expect(challengeGrid(races.takedown)).toMatchObject({
      kind: "challenge",
      event: "takedown",
      mode: "arcade",
      helicopter: true,
      dry: true,
      build: TUNED,
      seed: TRAFFIC,
      target: { name: "GT 65", time: races.takedown.time },
    });
    expect(challengeGrid(races.pursuit)).toMatchObject({ event: "pursuit", build: null });
    const { seed, event, dry, helicopter } = dailyGrid("2027-01-04");
    expect(challengeGrid(races.daily)).toMatchObject({ seed, event, dry, helicopter });
    expect(challengeGrid(races.daily).day).toBe("2027-01-04");
  });

  test("a blank plate still has a name", async () => {
    const race = { ...races.rush, name: "" };
    expect(challengeGrid(race).target!.name).toBe("Friend");
    expect((await unpackChallenge(code(await packChallenge(race))))!.name).toBe("");
  });
});

describe("a link somebody else could have written", () => {
  test("that is cut, edited or not ours opens nothing", async () => {
    const good = code(await packChallenge(races.rush));
    expect(await unpackChallenge(good)).not.toBeNull();
    const bad = ["", "A", "hello", "%%%", "a".repeat(200000), good + "AAAA", good + "!"];
    for (let i = 1; i < 12; i++) bad.push(good.slice(0, Math.floor((good.length * i) / 12)));
    for (let i = 0; i < 40; i++) {
      const at = Math.floor((good.length * i) / 40);
      bad.push(good.slice(0, at) + (good[at] === "A" ? "B" : "A") + good.slice(at + 1));
    }
    // One letter may hold only spare bits, which change nothing. Then it is the same race.
    const same = await unpackChallenge(good);
    for (const raw of bad) {
      const read = await unpackChallenge(raw);
      if (read) expect(read).toEqual(same);
    }
    for (const raw of bad.slice(0, 18)) expect(await unpackChallenge(raw)).toBeNull();
  });

  test("that unpacks to far too much is dropped", async () => {
    const huge = new Response(new Uint8Array(5_000_000)).body!;
    const packed = await new Response(
      huge.pipeThrough(new CompressionStream("deflate-raw")),
    ).arrayBuffer();
    const raw = Buffer.from(packed).toString("base64url");
    expect(raw.length).toBeLessThan(8000);
    expect(await unpackChallenge(raw)).toBeNull();
  });

  test("that breaks the rules of the race is refused", async () => {
    const { rush, daily } = races;
    const pastEnd = [rush.ghost.data.length / 5, 0, 60, 0, 0, 0, 0, 10000];
    const broken: Challenge[] = [
      { ...rush, build: { ...STOCK, engine: 4 } },
      { ...rush, build: { ...STOCK, gearing: -9 } },
      { ...rush, build: null },
      { ...rush, time: 4, ghost: { ...rush.ghost, time: 4 } },
      { ...rush, time: rush.time + 20 },
      { ...rush, ghost: { ...rush.ghost, tumbles: [pastEnd] } },
      { ...daily, dry: !daily.dry },
      { ...daily, build: TUNED },
      { ...rush, day: "2027-01-04", mode: "expert" },
    ];
    for (const race of broken)
      expect(await unpackChallenge(code(await packChallenge(race)))).toBeNull();
  });
});
