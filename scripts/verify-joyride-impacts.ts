// Run with bun scripts/verify-joyride-impacts.ts [--csv].
// These are reproducible game fixtures, with no camera, input assists or scoring.
// Closing speeds at the top of the sweep deliberately exceed normal driving.
import { strict as assert } from "node:assert";
import { curvature, HALF_WIDTH } from "../src/game/joyride/course";
import { STOCK } from "../src/game/joyride/garage";
import { measurements } from "../src/game/joyride/inspectMetrics";
import type { WreckKind } from "../src/game/joyride/model";
import { newRun, STEP } from "../src/game/joyride/simulation";
import { CARS, launch, pile, roll } from "../src/game/joyride/wreck";
import { CELL } from "../src/game/joyride/structure";

const csv = process.argv.includes("--csv");
const types = Object.keys(CARS) as WreckKind[];
const contacts = ["rear", "head-on", "offset", "side", "glance"] as const;
const speeds = [12, 25, 46, 69, 95];
const round = (n: number) => Math.round(10000 * n) / 10000;

function rig() {
  const run = newRun("arcade", false, STOCK, true);
  run.car.s = 540;
  run.elapsed = 3;
  const game = run.takedown!;
  function add(kind: WreckKind, s: number, x: number, yaw: number, along: number, across = 0) {
    return launch(
      run,
      kind,
      { ...run.car, s, x, yaw, speed: along },
      { along, across, up: 0, roll: 0, pitch: 0, yaw: 0 },
    );
  }
  function tick() {
    run.elapsed += STEP;
    roll(run, STEP);
    if (game.wrecks.length > 1) pile(run);
  }
  return { game, add, tick };
}
type Fixture = ReturnType<typeof rig>;

/** Sum over moving particles instead of the fitted display pose. Include the
 * displaced wheel mass after separation. This is a kinetic and gravitational
 * energy diagnostic. Belt, spring and beam strain energy are not included. */
function sample({ wrecks, loose }: Fixture["game"]) {
  let joules = 0,
    kg = 0;
  for (const w of wrecks) {
    const { mass, x, v } = w.frame.net;
    for (let i = 0; i < mass.length; i++) {
      const j = i * 3;
      kg += mass[i];
      joules += mass[i] * (0.5 * (v[j] ** 2 + v[j + 1] ** 2 + v[j + 2] ** 2) + 9.81 * x[j + 1]);
    }
    for (const wheel of w.frame.wheels)
      if (!wheel.detached)
        joules += 0.305 * wheel.unsprung * (wheel.omega * CARS[w.kind].radius) ** 2;
  }
  for (const { body, wheel } of loose) {
    kg += wheel.unsprung;
    joules +=
      wheel.unsprung *
      (0.5 * body.v.lengthSq() + 9.81 * body.p.y + 0.305 * body.half.y ** 2 * body.spin.lengthSq());
  }
  return { kg, joules };
}

function pair(target: WreckKind, contact: (typeof contacts)[number], closing: number) {
  const { game, add, tick } = rig();
  const label = [target, contact, closing].join(" ");
  const oppose = contact === "head-on" || contact === "offset";
  const transverse = contact === "side";
  const incoming = oppose ? -0.44 * closing : 0;
  const gap = CARS.mustang.half.z + (transverse ? CARS[target].half.x : CARS[target].half.z) + 0.04;
  const lateral = contact === "offset" ? 1 : contact === "glance" ? 1.71 : 0;
  const a = add("mustang", 540, 0, 0, closing + incoming);
  const b = add(
    target,
    540 + gap,
    lateral,
    oppose ? Math.PI : transverse ? Math.PI / 2 : 0,
    incoming,
  );
  const start = sample(game);
  let highest = 0,
    peak = 0,
    maxLift = 0;
  for (let i = 0; i < 80; i++) {
    tick();
    const { kg, joules } = sample(game);
    assert.ok(Math.abs(kg - start.kg) < 1e-6, label + " changed mass");
    peak = Math.max(peak, joules / start.joules);
    for (const w of game.wrecks) {
      highest = Math.max(highest, w.body.p.y - w.reach.y);
      maxLift = Math.max(maxLift, w.body.v.y);
    }
  }
  assert.ok(game.collisions >= 1, label + " missed contact");
  assert.ok(peak <= 1.01, label + " energy ratio " + peak);
  const ma = measurements(a.frame),
    mb = measurements(b.frame);
  return {
    target,
    contact,
    closing_mps: closing,
    hits: game.collisions,
    peak_ratio: round(peak),
    clearance_m: round(highest),
    up_mps: round(maxLift),
    wheels_lost: game.loose.length,
    a_offset_mm: ma.mm,
    b_offset_mm: mb.mm,
    a_work_kJ: ma.kj,
    b_work_kJ: mb.kj,
  };
}

/** Start one short step from the rail, with the tyres spinning at the
 * crossing speed. A long run-up would lose energy to rolling resistance
 * and can even let the slowest fixture stop short of the wall. */
function barrier(across: number) {
  const { add, tick } = rig();
  const s = 540;
  assert.equal(curvature(s), 0);
  const x = HALF_WIDTH - CARS.mustang.half.z - 0.015;
  const w = add("mustang", s, x, Math.PI / 2, 0, across);
  const { frame } = w;
  const forward = (node: number) => -1000 * frame.offset[node * 3 + 2];
  let peak = 0;
  for (let i = 0; i < 1 / STEP; i++) {
    tick();
    if (!i) assert.ok(w.across < 0.96 * across, "missed first-tick rail contact at " + across);
    peak = Math.max(peak, (forward(6 * CELL) + forward(6 * CELL + 1)) * 0.5);
  }
  const mm = (node: number) => Math.round(forward(node)) + 0;
  const left = mm(6 * CELL),
    right = mm(6 * CELL + 1);
  const sill = mm(3 * CELL);
  assert.ok(peak > 0 && Number.isFinite(peak));
  assert.ok(Math.abs(left - right) < 50, "excessively asymmetric head-on damage");
  if (across === 3) assert.ok(Math.max(left, right) < 10 && frame.lost === 0);
  if (across === 15.6) assert.ok(left > 500 && right > 500 && Math.abs(sill) < 10);
  return {
    speed_mps: across,
    peak_front_mm: Math.round(peak),
    left_mm: left,
    right_mm: right,
    centre_sill_mm: sill,
    beam_work_kJ: round(frame.net.crushed / 1000),
    detached: frame.wheels.filter((w) => w.detached).length,
  };
}

const cases = [];
for (const target of types)
  for (const contact of contacts)
    for (const speed of speeds) cases.push(pair(target, contact, speed));

const rails = [3, 8, 15.6, 22, 31, 45].map(barrier);
for (let i = 1; i < rails.length; i++) {
  assert.ok(rails[i].peak_front_mm > rails[i - 1].peak_front_mm, "non-progressive front crush");
  assert.ok(rails[i].beam_work_kJ > rails[i - 1].beam_work_kJ, "non-progressive beam work");
}

if (csv) {
  console.log(Object.keys(cases[0]).join(","));
  for (const result of cases) console.log(Object.values(result).join(","));
} else {
  console.log(
    `${cases.length} car pairs, ${types.length} vehicle types. Peak values over the first 80 ticks.`,
  );
  console.table(
    contacts.map((contact) => {
      const trials = cases.filter((t) => t.contact === contact);
      return {
        contact,
        peak_ratio: Math.max(...trials.map((t) => t.peak_ratio)),
        clearance_m: Math.max(...trials.map((t) => t.clearance_m)),
        up_mps: Math.max(...trials.map((t) => t.up_mps)),
      };
    }),
  );

  console.log(
    "Mustang at the straight rail. Peak mean front crush and residuals after one second.",
  );
  console.table(rails);
}
