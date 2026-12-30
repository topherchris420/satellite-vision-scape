import { describe, expect, test } from "bun:test";
import { Object3D } from "three";
import { COMMANDS, Emissions, RECORD } from "../src/game/joyride/gpu/emissions";
import { newRun } from "../src/game/joyride/simulation";
import { STOCK } from "../src/game/joyride/garage";

function burst() {
  const r = newRun("arcade", false, STOCK);
  r.blasts.push({ id: 0, x: 0, s: 0, t: 0, y: 0, direct: false, crater: 0 });
  r.takedown!.bangs.push({
    t: 0,
    force: 1,
    p: { x: 0, y: 0, z: 0 },
    v: { x: 1, y: 2, z: 3 },
    pair: [1, 2],
  });
  r.impacts.push({ t: 0, x: 1, z: 1, kind: "slam", force: 0.94 });
  return r;
}

describe("WebGPU crash events", () => {
  test("events emit once, survive slow motion and repeat on a new run without touching the simulation", () => {
    const r = burst(),
      untouched = burst(),
      actor = new Object3D();
    const stream = new Emissions(4096);
    expect(stream.collect(r, actor, false, false, true)).toBe(true);
    const original = stream.commands.slice();
    expect(stream.count).toBe(3);
    expect(stream.emitted).toBeGreaterThan(1000);
    expect(stream.lights[3]).toBe(9);
    expect(r).toEqual(untouched);
    r.elapsed = 0.001;
    expect(stream.collect(r, actor, false, false, true)).toBe(false);
    expect(stream.emitted).toBe(0);
    expect(stream.until).toBeGreaterThan(r.elapsed);
    expect(stream.lights[3]).toBeLessThan(9);
    r.elapsed = 0;
    expect(stream.collect(r, actor, false, false, true)).toBe(true);
    expect(stream.commands).toEqual(original);
  });
  test("one compute pass never has two writers for a particle, even when the ring wraps", () => {
    const r = burst(),
      actor = new Object3D(),
      stream = new Emissions(4096);
    stream.collect(r, actor, false, false, true);
    for (let i = 0; i < 80; i++) r.blasts.push({ ...r.blasts[0], id: i + 1 });
    stream.collect(r, actor, false, false, true);
    expect(stream.count).toBeLessThanOrEqual(COMMANDS);
    const occupied = new Set<number>();
    for (let i = 0; i < stream.count; i++) {
      const start = stream.commands[i * RECORD + 8],
        count = stream.commands[i * RECORD + 9];
      for (let j = 0; j < count; j++) occupied.add((start + j) % stream.pool);
    }
    expect(stream.emitted).toBe(stream.pool);
    expect(occupied.size).toBe(stream.emitted);
  });
  test("no-flash clears local lighting immediately and reduced motion thins showers and stops spray", () => {
    const r = burst(),
      actor = new Object3D(),
      stream = new Emissions(4096);
    stream.collect(r, actor, false, false, true);
    const full = stream.emitted;
    stream.reset();
    stream.collect(r, actor, false, true, false);
    expect(stream.emitted).toBeLessThan(full * 0.3);
    expect(stream.lights.every((x) => !x)).toBe(true);
    r.elapsed = 0.1;
    r.water = 1;
    r.car.speed = 42;
    r.scraping = true;
    stream.collect(r, actor, false, true, false);
    expect(stream.emitted).toBe(0);
    r.elapsed = 0.2;
    stream.collect(r, actor, false, false, false);
    expect(stream.count).toBe(3);
    expect(stream.lights.every((x) => !x)).toBe(true);
  });
  test("joining a run in progress never replays impacts from the launch", () => {
    const r = burst();
    r.elapsed = 5;
    const stream = new Emissions(4096);
    stream.collect(r, new Object3D(), true, false, true);
    expect(stream.count).toBe(0);
    expect(stream.lights.every((x) => !x)).toBe(true);
  });
});
