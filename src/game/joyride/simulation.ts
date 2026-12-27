import { curvature, HALF_WIDTH, LENGTH, RAMPS } from "./course";
import type { JoyrideInput, JoyrideState, Pursuer, Rider } from "./model";

export const STEP = 1 / 120;
export const LIMIT = 82;
const EDGE = HALF_WIDTH - 1;
const BODY = 0.92;
const GRAVITY = 9.81;
const CAPTURE_TIME = 2.6;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
const approach = (v: number, to: number, max: number) => v + clamp(to - v, -max, max);

function rider(s: number, x: number, speed: number): Rider {
  return { s, x, speed, y: 0, roll: 0, yaw: 0, pitch: 0, steer: 0, active: true };
}

export function newRun(): JoyrideState {
  const police = [-6, -13, -25, -33].map((s, i) => ({
    ...rider(s, (i % 2 ? 1 : -1) * 3.2, 14),
    active: i < 2,
    lateral: 0,
    recovery: 0,
  }));
  const roadblocks = RAMPS.flatMap(({ blockade, x }) =>
    [-1, 1].map((side) => ({
      ...rider(blockade, side * 2.46 + x * 0.32, 0),
      yaw: (side * Math.PI) / 2,
    })),
  );
  const panels = RAMPS.flatMap(({ s }) =>
    [-2, -1, 0, 1, 2].map((i) => ({ s: s - 62, x: 2.05 * i, hitAt: -1 })),
  );
  return {
    car: rider(0, 0, 10),
    police,
    roadblocks,
    panels,
    elapsed: 0,
    status: "running",
    stars: 2,
    heat: 2.35,
    capture: 0,
    score: 0,
    nitro: 100,
    boosting: false,
    braking: false,
    drifting: false,
    driftMeters: 0,
    driftPoints: 0,
    turnLoad: 0,
    acceleration: 0,
    longestDrift: 0,
    combo: 0,
    lastDrift: -1,
    lastImpact: -1,
    lastLanding: -1,
    lastClear: -1,
    lastAirTime: 0,
    lastBoost: -1,
    airtime: 0,
    jumps: 0,
    bestJump: 0,
    vertical: 0,
    lateral: 0,
    driftAngle: 0,
    lastCrash: -1,
    lastSmash: -1,
    lastTag: -1,
    ramp: -1,
    cleared: false,
    jumpStart: 0,
    gapTime: 0,
  };
}

function crash(state: JoyrideState, severity: number) {
  state.car.speed *= 1 - severity;
  state.lastImpact = state.lastCrash = state.elapsed;
  state.combo = state.turnLoad = state.driftMeters = state.driftAngle = 0;
  state.drifting = false;
  state.heat += 0.35;
}

function drive(state: JoyrideState, input: JoyrideInput) {
  const c = state.car,
    dt = STEP;
  const airborne = state.airtime > 0;
  const turn = clamp(input.steer, -1, 1);
  // A quick tap corrects the line. Only sustained, fast cornering loads
  // the rear enough to step out. Countersteering unloads it immediately.
  const returning = turn * c.steer <= 0;
  const steering = approach(c.steer, turn * 0.49, dt * (returning ? 4.2 : 3.05));
  const steer = steering / 0.49;
  const load = !airborne && turn * steer > 0.78 && c.speed > 29;
  state.turnLoad = load
    ? approach(state.turnLoad, Math.sign(steer), dt * (4.4 + (c.speed - 29) * 0.06))
    : approach(state.turnLoad, 0, dt * 9);
  const slide = load && Math.abs(state.turnLoad) >= 0.9;
  const locked = !airborne && input.handbrake && Math.abs(steer) > 0.26 && c.speed > 12;
  const drift = locked || slide;
  const nitro =
    input.boost &&
    !input.brake &&
    !input.handbrake &&
    !airborne &&
    (state.boosting ? state.nitro > 0 : state.nitro >= 14);
  if (nitro && !state.boosting) state.lastBoost = state.elapsed;
  state.boosting = nitro;
  state.braking = input.brake || input.handbrake;
  c.steer = steering;
  if (!airborne) {
    // Quadratic drag gives a sustainable top speed around 152 km/h without boost.
    const engine = input.brake ? 0 : nitro ? 24 : input.throttle ? 10.6 : 0;
    const braking = input.brake ? 18 : input.handbrake ? (locked ? 6.3 : 10) : 0;
    const drag = 1.45 + 0.00515 * c.speed * c.speed + (drift ? 1.6 * Math.abs(steer) : 0);
    // The drivetrain takes up load progressively. Braking cuts torque
    // immediately and develops full pressure more quickly than the throttle.
    if (input.brake) state.acceleration = Math.min(0, state.acceleration);
    state.acceleration = approach(
      state.acceleration,
      engine - drag - braking,
      dt * (input.brake ? 175 : nitro ? 140 : 86),
    );
    c.speed = clamp(c.speed + dt * state.acceleration, 0, 61);
    if (c.speed === 0) state.acceleration = 0;
    if (state.ramp < 0)
      c.pitch = approach(c.pitch, clamp(state.acceleration * 0.0015, -0.03, 0.022), dt * 0.22);

    const lateralSpeed = Math.min(12, c.speed * 0.52);
    const bendForce = 1.74 * curvature(c.s) * c.speed ** 2;
    const grip = locked ? 3.8 : slide ? 4.4 : 7.5;
    const sideForce = (steer * lateralSpeed - state.lateral) * grip - bendForce;
    state.lateral = clamp(
      state.lateral + clamp(sideForce, -48, 48) * dt,
      -lateralSpeed,
      lateralSpeed,
    );
    const slip = locked ? 0.55 : slide ? clamp(0.23 + (c.speed - 29) * 0.008, 0, 0.43) : 0;
    state.driftAngle = approach(
      state.driftAngle,
      steer * slip,
      dt * (drift ? 1.65 : returning ? 2.1 : 1.6),
    );
    c.yaw = Math.atan2(state.lateral, Math.max(9, c.speed)) * 0.6 + state.driftAngle;
    c.roll = approach(c.roll, steer * Math.min(0.056, c.speed * 0.003), dt * 0.46);
  } else {
    // No extra grip or engine thrust in flight.
    state.acceleration = 0;
    c.roll *= Math.exp(-1.2 * dt);
    state.driftAngle *= Math.exp(-2.45 * dt);
  }
  state.nitro = clamp(
    state.nitro + dt * (nitro ? -31 : drift ? 20 : !input.boost && c.speed > 10 ? 1.85 : 0),
    0,
    100,
  );
  if (nitro && state.stars > 0) state.heat += 0.38 * dt;
  state.drifting = drift;
  const forward = Math.sqrt(Math.max(0, c.speed * c.speed - state.lateral * state.lateral));
  c.s += forward * dt;
  c.x += state.lateral * dt;
  if (Math.abs(c.x) > EDGE) {
    const side = Math.sign(c.x);
    if (
      Math.abs(state.lateral) > 1.5 &&
      (state.lastCrash < 0 || state.elapsed - state.lastCrash > 0.48)
    ) {
      crash(state, 0.43);
      state.lateral = -side * 2.2;
    } else {
      state.lateral = 0;
      c.speed = Math.max(0, c.speed - dt * 19);
    }
    state.drifting = false;
    c.x = side * EDGE;
  }
  if (state.drifting) {
    state.driftMeters += forward * dt;
    state.longestDrift = Math.max(state.longestDrift, state.driftMeters);
    state.lastDrift = state.elapsed;
    state.combo = Math.min(4, 1 + Math.floor(state.driftMeters / 20));
    const points = forward * dt * 9 * state.combo;
    state.score += points;
    state.driftPoints += points;
    state.heat += 0.34 * dt;
  } else if (state.lastDrift < 0 || state.elapsed - state.lastDrift > 0.35) {
    state.driftMeters = 0;
    state.combo = 0;
  }
}

function jump(state: JoyrideState, previousS: number) {
  const c = state.car;
  if (state.airtime > 0) {
    state.airtime += STEP;
    c.y += state.vertical * STEP - 0.5 * GRAVITY * STEP * STEP;
    state.vertical -= GRAVITY * STEP;
    c.pitch = Math.atan2(state.vertical, Math.max(c.speed, 10));
    if (c.y <= 0) {
      state.lastLanding = state.elapsed;
      state.lastAirTime = state.airtime;
      if (state.cleared) {
        state.lastClear = state.elapsed;
        state.jumps++;
        state.score += 2500;
        state.nitro = Math.min(100, state.nitro + 35);
        state.bestJump = Math.max(state.bestJump, c.s - state.jumpStart);
        state.heat -= 0.85;
      }
      c.pitch = 0;
      c.y = 0;
      state.vertical = state.airtime = 0;
      state.ramp = -1;
    }
    return;
  }
  for (const [index, r] of RAMPS.entries()) {
    const start = r.s - r.length;
    if (previousS < start && c.s >= start && Math.abs(c.x - r.x) <= r.width / 2) {
      state.ramp = index;
    }
  }
  if (state.ramp < 0) return;
  const r = RAMPS[state.ramp];
  const slope = r.height / r.length;
  const run = c.s - (r.s - r.length);
  c.y = Math.min(r.height, run * slope);
  c.pitch = Math.atan(slope) * clamp(run / 1.8, 0, 1);
  const offEdge = Math.abs(c.x - r.x) > r.width / 2;
  if (c.s >= r.s || offEdge) {
    state.vertical = offEdge ? 0 : (slope * (c.s - previousS)) / STEP;
    state.airtime = STEP;
    state.jumpStart = c.s;
    state.cleared = false;
  }
}

function obstacles(state: JoyrideState, previousS: number) {
  const c = state.car;
  for (const panel of state.panels) {
    if (
      panel.hitAt >= 0 ||
      previousS + 2.15 > panel.s ||
      c.s + 2.15 < panel.s ||
      Math.abs(panel.x - c.x) > BODY + 0.93
    )
      continue;
    panel.hitAt = state.elapsed;
    if (state.lastSmash !== state.elapsed) {
      state.score += 500;
      state.heat += 0.96;
      c.speed *= 0.96;
      state.lastImpact = state.lastSmash = state.elapsed;
    }
  }
  for (const unit of state.roadblocks) {
    if (!unit.active || Math.abs(unit.s - c.s) > 3.05 || Math.abs(unit.x - c.x) > 2.43 + BODY)
      continue;
    if (c.y > 2.22) continue;
    unit.active = false;
    state.cleared = false;
    if (state.lastCrash !== state.elapsed) crash(state, 0.62);
    state.lateral = -Math.sign(c.x || 1) * 2;
  }
  // Award a clear only after the rear axle has passed, never just for taking off.
  if (state.airtime > 0 && state.ramp >= 0) {
    const r = RAMPS[state.ramp];
    if (
      previousS < r.blockade + 3.05 &&
      c.s >= r.blockade + 3.05 &&
      c.y > 2.22 &&
      Math.abs(c.x - r.x * 0.32) < 4.9
    )
      state.cleared = true;
  }
}

function chase(state: JoyrideState, unit: Pursuer, i: number) {
  const c = state.car;
  // Each side of the Mustang has a flanking slot and a trailing slot.
  const side = i === 0 || i === 3 ? 1 : -1;
  const gap = c.s - unit.s;
  const flank = (i === 0 || i === 2) && c.speed > 8 && gap < 18;
  const offset = flank ? (i === 0 ? 5 : 1) : i < 2 ? -3 - i : -9 - i;
  const width = flank ? 2.9 : c.speed < 7.5 ? 2.42 : 1.1 + i * 0.33;
  let targetX = clamp(c.x + side * width, -EDGE, EDGE);
  const desired =
    unit.recovery > 0 ? 14 : clamp(c.speed + (gap + offset) * 0.65, 3, 40.5 + state.stars * 2.65);
  unit.speed = approach(
    unit.speed,
    desired,
    STEP * (unit.speed > desired ? 13 : 10.5 + state.stars * 0.7),
  );
  unit.s += STEP * unit.speed;
  if (c.speed < 7.5 && unit.s > c.s + 3) {
    unit.s = c.s + 3;
    unit.speed = c.speed;
  }
  unit.recovery = Math.max(0, unit.recovery - STEP);
  // Commit to the open shoulder before the ramp instead of steering both
  // towards the player and away from the blockade in the same tick.
  let bypass = false;
  for (const r of RAMPS) {
    if (unit.s > r.s - r.length - 32 && unit.s < r.blockade + 5) {
      targetX = (r.x === 0 ? side : -Math.sign(r.x)) * 6.18;
      unit.speed = Math.min(unit.speed, 26);
      bypass = true;
      break;
    }
  }
  const lateral = bypass
    ? clamp((targetX - unit.x) * 6, -12, 12)
    : clamp((targetX - unit.x) * 2, -7, 7);
  unit.lateral = approach(unit.lateral, lateral, STEP * (bypass ? 38 : 15));
  unit.x = clamp(unit.x + unit.lateral * STEP, -EDGE, EDGE);
  unit.yaw = Math.atan2(unit.lateral, Math.max(unit.speed, 8));
  unit.steer = unit.yaw;
  if (c.y < 2.2 && Math.abs(c.s - unit.s) < 4.35 && Math.abs(unit.x - c.x) < 1.94) {
    const direction = c.x === unit.x ? -side : Math.sign(c.x - unit.x);
    unit.x = clamp(c.x - direction * 1.96, -EDGE, EDGE);
    if (Math.abs(unit.x - c.x) < 1.93) unit.s = c.s - 4.4;
    if (unit.recovery <= 0 && c.speed > 8) {
      state.lateral = direction * 3.7;
      unit.speed *= 0.55;
      unit.recovery = 1.35;
      if (state.elapsed - state.lastTag > 1) {
        state.lastTag = state.lastImpact = state.elapsed;
        c.speed *= 0.9;
        state.heat += 0.22;
      }
    }
  }
}

function pursuit(state: JoyrideState) {
  const c = state.car;
  state.heat = clamp(state.heat, 0, 5.95);
  state.stars = state.heat <= 0 ? 0 : Math.max(1, Math.floor(state.heat));
  const count = state.stars === 0 ? 0 : Math.min(4, state.stars >= 3 ? state.stars : 2);
  const order: Pursuer[] = [];
  for (let i = 0; i < state.police.length; i++) {
    const p = state.police[i];
    if (i >= count) {
      p.active = false;
      continue;
    }
    if (!p.active) {
      Object.assign(p, rider(c.s - 24 - i * 6, (i % 2 === 0 ? 1 : -1) * 4, c.speed * 0.9), {
        lateral: 0,
        recovery: 0,
      });
    }
    chase(state, p, i);
    order.push(p);
  }
  // Resolve from the front of the queue, never changing a patrol's identity.
  // A following unit must leave room for the leader even as two lanes merge.
  order.sort((a, b) => b.s - a.s);
  let nearest = Infinity;
  for (let i = 0; i < order.length; i++) {
    const p = order[i];
    // Only one shoulder clears an offset ramp. Begin the single-file merge
    // before the turn, with the same speed floor as collision recovery.
    const merge = RAMPS.some((r) => r.x !== 0 && p.s > r.s - r.length - 75 && p.s < r.s - r.length);
    for (let j = 0; j < i; j++) {
      const lead = order[j];
      // The 4.88 m body sweeps laterally as it turns. Leave bumper room on bends.
      const width = 2.12 + 2.44 * (Math.abs(Math.sin(p.yaw)) + Math.abs(Math.sin(lead.yaw)));
      const spacing = lead.s - p.s;
      if (merge && spacing < 6.5) {
        p.speed = Math.min(p.speed, Math.max(14, lead.speed + (spacing - 6.5) * 2.4));
      }
      if (Math.abs(p.x - lead.x) < width && spacing < 5.75) {
        p.s = lead.s - 5.75;
        p.speed = Math.min(p.speed, lead.speed);
      }
    }
    if (c.y < 2.2 && Math.abs(p.x - c.x) < 1.94 && Math.abs(p.s - c.s) < 4.35) p.s = c.s - 4.4;
    nearest = Math.min(nearest, Math.hypot(p.s - c.s, p.x - c.x));
  }
  if (nearest > 62 && state.stars > 0) {
    state.gapTime += STEP;
    if (state.gapTime > 2.4) state.heat = Math.max(0, state.heat - 0.31 * STEP);
  } else state.gapTime = 0;
  const pinned = c.speed < 7.5 && nearest < 9 && state.airtime === 0;
  state.capture = clamp(state.capture + (pinned ? STEP / CAPTURE_TIME : -STEP * 0.75), 0, 1);
  if (state.capture >= 1) state.status = "busted";
}

/** One deterministic tick. The renderer can drop frames without skipping a collision. */
export function step(state: JoyrideState, input: JoyrideInput) {
  if (state.status !== "running") return;
  const prev = state.car.s;
  state.elapsed += STEP;
  drive(state, input);
  jump(state, prev);
  obstacles(state, prev);
  // Every sector has a fresh patrol, even if the player lost the last one.
  if (Math.floor(prev / 830) < Math.floor(state.car.s / 830) && state.car.s < LENGTH) {
    state.heat = Math.max(2.35, state.heat + 0.9);
  }
  pursuit(state);
  if (state.status !== "running") return;
  if (state.car.s >= LENGTH) {
    state.car.s = LENGTH;
    state.status = "escaped";
    state.stars = state.heat = 0;
    state.score += Math.round(Math.max(0, LIMIT - state.elapsed) * 100);
  } else if (state.elapsed >= LIMIT - 1e-9) state.status = "timeout";
}
