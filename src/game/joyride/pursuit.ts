import { corridor, HALF_WIDTH, inYard, LENGTH, RAMPS } from "./course";
import { roadHeight } from "./craters";
import type { JoyrideState, Pursuer, Rider } from "./model";
import { RULES } from "./rules";

/** The patrol: formation, telegraphed moves, contact and arrest. Player input never enters here. */
const CAPTURE_TIME = 2.6;
const EDGE = HALF_WIDTH - 1;
/** Contact between two cars, bumper to bumper and door to door. */
const LONG = 4.35;
const WIDE = 1.94;
const LUNGE = 0.46;
/** An interceptor rolls along the shoulder at this share of your speed, waiting. */
const CREEP = 0.5;
/** Marks an interceptor that has crossed and is now only an obstacle. */
const SPENT = -1;
/** After a hurt the pack holds off this long, so one mistake is one mistake. */
const MERCY = 1.5;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
const approach = (v: number, to: number, max: number) => v + clamp(to - v, -max, max);

export type Hit = (
  state: JoyrideState,
  kind: JoyrideState["impacts"][number]["kind"],
  force: number,
  x: number,
  z: number,
) => void;

const fresh = () => ({ lateral: 0, recovery: 0, tell: 0, lunge: 0, aim: 0 });
export function pursuer(r: Rider): Pursuer {
  return { ...r, ...fresh() };
}

const nearRamp = (s: number, before: number, after: number) =>
  RAMPS.some((r) => s > r.s - r.length - before && s < r.blockade + after);

/** Moves only happen on open road. Every ramp keeps a clear run-up to build speed on. */
function open(state: JoyrideState) {
  const { s, x, speed } = state.car;
  return (
    state.stars > 0 &&
    state.airtime === 0 &&
    speed > 17 &&
    !nearRamp(s, 120, 24) &&
    !inYard(s, x) &&
    s < LENGTH - 70
  );
}

export function endPlay(state: JoyrideState, rest: number) {
  const unit = state.police[state.playUnit];
  if (unit) unit.tell = 0;
  state.play = "none";
  state.playUnit = -1;
  state.boxOpen = 0;
  state.nextPlay = state.elapsed + rest;
}

function dodge(state: JoyrideState) {
  state.dodges++;
  state.lastDodge = state.elapsed;
  state.score += 400;
}

/** One move at a time, chosen from the state alone. No dice, so a replay sees the same patrol. */
function plan(state: JoyrideState) {
  const { car, police } = state;
  const rules = RULES[state.mode];
  if (state.play !== "none") {
    const unit = police[state.playUnit];
    const age = state.elapsed - state.playStart;
    if (!unit?.active || unit.recovery > 0) endPlay(state, rules.rest);
    else if (state.play === "cut" && unit.s < car.s - 3) {
      if (unit.lunge === SPENT) dodge(state);
      unit.recovery = 2;
      endPlay(state, rules.rest);
    } else if (unit.lunge <= 0 && (!open(state) || age > (state.play === "ram" ? 5.5 : 8)))
      endPlay(state, 0.8);
    return;
  }
  if (state.elapsed < state.nextPlay || !open(state) || nearRamp(car.s, 200, 24)) return;
  // One warning at a time. The patrol waits while the helicopter has you.
  if (state.missiles.length || (state.heli && state.heli.tell > 0)) return;
  // Let a hurt driver get back up to speed before asking anything else.
  if (state.lastCrash >= 0 && state.elapsed - state.lastCrash < 2.6) return;
  let best = -1,
    count = 0;
  for (let i = 0; i < police.length; i++) {
    const p = police[i];
    if (!p.active || p.recovery > 0 || Math.abs(car.s - p.s) > 42) continue;
    count++;
    if (best < 0 || p.s > police[best].s) best = i;
  }
  // Everyone is behind you. A unit that was left at the last ramp has gone
  // round, and pulls out of the shoulder ahead with its lights on.
  const cut = best < 0;
  if (cut) {
    if (nearRamp(car.s, 260, 34) || car.s > LENGTH - 260) return;
    if (corridor(car.s + 110, 0)[1] !== EDGE || inYard(car.s, car.x)) return;
    for (let i = 0; i < police.length; i++)
      if (police[i].active && (best < 0 || police[i].s < police[best].s)) best = i;
    if (best < 0) return;
    const side = car.x > 0.4 ? -1 : car.x < -0.4 ? 1 : state.plays % 2 ? -1 : 1;
    Object.assign(police[best], fresh(), {
      s: car.s + 100,
      x: side * (EDGE - 0.5),
      speed: car.speed * CREEP,
    });
    state.boxOpen = -side;
  }
  state.play = cut
    ? "cut"
    : count >= 2 && state.stars >= 3 && state.plays % 2 === 1
      ? "box"
      : "ram";
  state.playUnit = best;
  state.playStart = state.elapsed;
  state.plays++;
  // The leader blocks. A second unit takes the side with less road, so the way out is the wider one.
  if (state.play === "box") state.boxOpen = car.x > 0 ? -1 : 1;
}

/** Which side of the Mustang a flanking unit takes. Never the one with no room for it. */
function flankSide(state: JoyrideState, unit: Pursuer) {
  if (Math.abs(state.car.x) > 3.1) return -Math.sign(state.car.x);
  return Math.sign(unit.x - state.car.x) || 1;
}

/** Contact is an exchange of speed and a shove, never a teleport or an instant stop. */
function contact(state: JoyrideState, unit: Pursuer, side: number, hit: Hit) {
  const c = state.car;
  if (c.y >= 2.2 || Math.abs(c.s - unit.s) >= LONG || Math.abs(unit.x - c.x) >= WIDE) return;
  const rules = RULES[state.mode];
  const ahead = unit.s - c.s > 2.4;
  const mercy = state.elapsed - Math.max(state.lastTag, state.lastCrash) < MERCY;
  if (ahead) {
    const closing = c.speed - unit.speed;
    if (state.boosting && closing > 1 && unit.recovery <= 0) {
      // Nitrous has the mass to break a block. It costs paint, not the run.
      unit.recovery = 2.4;
      const away = Math.abs(c.x) > 3 ? -Math.sign(c.x) : unit.x >= c.x ? 1 : -1;
      unit.lateral = away * 9;
      unit.x = clamp(c.x + Math.sign(unit.lateral) * (WIDE + 0.04), -EDGE, EDGE);
      c.speed *= 0.93;
      if (Math.abs(unit.x - c.x) < WIDE) unit.s = c.s + LONG;
      hit(state, "cruiser", 0.5, 0, 1);
      state.breaks++;
      state.lastBreak = state.elapsed;
      state.score += 600;
      return;
    }
    unit.s = c.s + LONG;
    if (closing > 0) {
      // Only a deliberate block holds you up. Anyone else gets carried along.
      const blocking = state.play !== "none" && state.police[state.playUnit] === unit;
      const share = blocking ? (state.play === "box" ? 0.88 : 0.6) : 0.15;
      c.speed = Math.max(0, c.speed - closing * share);
      unit.speed = c.speed + 0.5;
      if (blocking && state.play === "cut") unit.recovery = 2;
    }
    if (!mercy && closing > 1.5) {
      state.lastTag = state.elapsed;
      hit(state, "cruiser", clamp(closing / 26, 0.12, 0.7), 0, 1);
    }
    return;
  }
  const direction = c.x === unit.x ? -side : Math.sign(c.x - unit.x);
  const ram = unit.lunge > 0;
  const rear = c.s - unit.s > 3.2 && !ram;
  unit.x = clamp(c.x - direction * (WIDE + 0.02), -EDGE, EDGE);
  if (Math.abs(unit.x - c.x) < WIDE - 0.01) unit.s = c.s - LONG - 0.05;
  if (unit.recovery > 0 || c.speed <= 8) return;
  if (mercy && !ram) {
    unit.speed = Math.min(unit.speed, c.speed * 0.9);
    return;
  }
  // Only a signalled ram throws the car. Rubbing doors along the way is just noise and paint.
  unit.speed *= ram ? 0.7 : 0.8;
  unit.recovery = ram ? 2.1 : 1;
  unit.lunge = 0;
  unit.lateral = -direction * 3;
  state.lateral = direction * (ram ? rules.ram : 2.4);
  state.lastTag = state.elapsed;
  c.speed *= ram ? 0.8 : 0.96;
  state.shaken = Math.max(state.shaken, ram ? 0.6 : 0);
  if (ram) state.heat += 0.22;
  hit(state, "cruiser", ram ? 0.6 : 0.16, -direction, rear ? -1 : -0.15);
}

function drive(state: JoyrideState, unit: Pursuer, i: number, dt: number, hit: Hit) {
  const c = state.car;
  const rules = RULES[state.mode];
  const mine = state.playUnit === i;
  const ramming = state.play === "ram" && mine;
  const leading = state.play === "box" && mine;
  const cutting = state.play === "cut" && mine;
  // Each side of the Mustang has a flanking slot and a trailing slot.
  let side = i === 0 || i === 3 ? 1 : -1;
  if (ramming) side = flankSide(state, unit);
  else if (state.play === "box") side = -state.boxOpen;
  const gap = c.s - unit.s;
  const flank = ramming || ((i === 0 || i === 2) && c.speed > 8 && gap < 18);
  let offset = flank ? (i === 0 ? 5 : 1) : i < 2 ? -3 - i : -9 - i;
  let width = flank ? 3.05 : c.speed < 7.5 ? 2.42 : 1.1 + i * 0.33;
  let targetX = clamp(c.x + side * width, -EDGE, EDGE);
  let top = 40.5 + state.stars * 2.65;
  let gain = 0.65;
  let agility = 7;

  if (ramming) {
    // Draw alongside, hold station with the lights flashing, then commit.
    offset = 0.5;
    width = 3.35;
    targetX = clamp(c.x + side * width, -EDGE, EDGE);
    top = Math.max(top, Math.min(66, c.speed + 14));
    gain = 1.6;
    agility = 9;
    const settled =
      Math.abs(gap) < 2.6 && Math.abs(Math.abs(unit.x - c.x) - 2.95) < 1 && unit.lunge <= 0;
    if (unit.lunge <= 0) {
      unit.tell = settled || unit.tell > 0.5 ? unit.tell + dt / rules.warning : 0;
      if (unit.tell >= 1) {
        unit.tell = 1;
        unit.lunge = LUNGE;
        unit.aim = c.x;
      }
    }
  } else if (leading) {
    // Pass on the open shoulder, move across, then slow the column down.
    const past = unit.s - c.s;
    const formed =
      unit.tell >= 1 || (past > 5 && (unit.tell > 0.3 || Math.abs(unit.x - c.x) < 2.2));
    unit.tell = clamp(unit.tell + (formed ? dt / 1.1 : -dt), 0, 1);
    offset = 10;
    const lane = Math.abs(unit.x - c.x) > 1.6 ? Math.sign(unit.x - c.x) : state.boxOpen;
    // Once it signals, it holds its line. The open side stays open.
    if (unit.tell < 0.3) unit.aim = state.boxOpen > 0 ? clamp(c.x, -5, 1.1) : clamp(c.x, -1.1, 5);
    targetX = past > 6 || unit.tell >= 1 ? unit.aim : clamp(c.x + lane * 3.3, -EDGE, EDGE);
    top = Math.min(66, Math.max(top, c.speed + 14));
    gain = 1.5;
    agility = past > 6 ? 4.6 : 9;
    if (unit.tell >= 1) {
      offset = 5.2;
      top = Math.max(12, unit.speed - 6);
    }
  } else if (cutting) {
    const ahead = unit.s - c.s;
    const closing = Math.max(1, c.speed - unit.speed);
    offset = 0;
    top = Math.max(10, c.speed * CREEP);
    targetX = -state.boxOpen * (EDGE - 0.5);
    if (unit.lunge === SPENT) {
      targetX = unit.x;
      top = Math.min(top, 14);
    } else if (
      unit.lunge === 0 &&
      (unit.tell > 0 || ahead < 6 + closing * (rules.warning + 0.75))
    ) {
      unit.tell = Math.min(1, unit.tell + dt / rules.warning);
      if (unit.tell >= 1) {
        unit.lunge = LUNGE + 0.2;
        // It goes for your lane but never closes the side it is signalling.
        unit.aim = state.boxOpen > 0 ? clamp(c.x, -4.4, 1.1) : clamp(c.x, -1.1, 4.4);
      }
    }
  } else if (state.play === "box") {
    const second = i === (state.playUnit === 0 ? 1 : 0);
    offset = second ? 0 : -7 - i;
    targetX = clamp(c.x + side * (second ? 2.75 : 0.6), -EDGE, EDGE);
    if (second) top = Math.max(top, Math.min(56, c.speed + 6));
  } else if (gap < -2) {
    // Overshot you after a crash. Clear the lane instead of parking in it.
    targetX = unit.recovery > 0 ? unit.x : clamp(c.x + (unit.x < c.x ? -3.4 : 3.4), -EDGE, EDGE);
    offset = -5;
  }

  const committed = ramming && unit.tell > 0.62;
  let desired =
    unit.recovery > 0 ? 14 : cutting ? top : clamp(c.speed + (gap + offset) * gain, 3, top);
  // Nobody rear-ends you to get past. Change lanes first, then draw level.
  if (gap > 2.4 && gap < 11 && Math.abs(unit.x - c.x) < 2.35)
    desired = Math.min(desired, Math.max(3, c.speed + (gap - 5.8) * 1.6));
  // A committed cruiser cannot also match your braking. That is the way out.
  if (!committed)
    unit.speed = approach(
      unit.speed,
      desired,
      dt * (unit.speed > desired ? 13 : 10.5 + state.stars * 0.7 + (mine ? 13 : 0)),
    );
  unit.s += dt * unit.speed;
  const block = leading ? LONG + 0.7 : 3;
  if (c.speed < 7.5 && unit.s > c.s + block) {
    unit.s = Math.max(c.s + block, unit.s - dt * unit.speed);
    unit.speed = Math.min(unit.speed, c.speed);
  }
  unit.recovery = Math.max(0, unit.recovery - dt);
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
  if (unit.lunge > 0) {
    unit.lunge -= dt;
    // Swing a little past where you were, then the chance is gone.
    const reach = unit.aim - (cutting ? 0 : side * 0.9);
    unit.lateral = approach(unit.lateral, clamp((reach - unit.x) * 7, -11, 11), dt * 62);
    if (unit.lunge <= 0) {
      unit.lunge = 0;
      if (cutting) unit.lunge = SPENT;
      else {
        unit.recovery = 2.2;
        unit.speed *= 0.8;
        dodge(state);
      }
    }
  } else {
    const lateral = bypass
      ? clamp((targetX - unit.x) * 6, -12, 12)
      : clamp((targetX - unit.x) * 2, -agility, agility);
    unit.lateral = approach(
      unit.lateral,
      lateral,
      dt * (bypass ? 38 : unit.lunge === SPENT ? 62 : 15),
    );
  }
  unit.x = clamp(unit.x + unit.lateral * dt, -EDGE, EDGE);
  unit.yaw = Math.atan2(unit.lateral, Math.max(unit.speed, 8));
  unit.steer = unit.yaw;
  contact(state, unit, side, hit);
  if (leading && state.play === "box" && unit.recovery <= 0 && c.s > unit.s + 1 && unit.tell > 0) {
    state.breaks++;
    state.lastBreak = state.elapsed;
    state.score += 600;
    endPlay(state, rules.rest);
  }
}

export function pursuit(state: JoyrideState, dt: number, hit: Hit) {
  const c = state.car;
  state.heat = clamp(state.heat, 0, 5.95);
  state.stars = state.heat <= 0 ? 0 : Math.max(1, Math.floor(state.heat));
  const count = state.stars === 0 ? 0 : Math.min(4, state.stars >= 3 ? state.stars : 2);
  plan(state);
  const order: Pursuer[] = [];
  for (let i = 0; i < state.police.length; i++) {
    const p = state.police[i];
    if (i >= count) {
      p.active = false;
      continue;
    }
    if (!p.active) {
      Object.assign(p, fresh(), {
        s: c.s - 24 - i * 6,
        x: (i % 2 === 0 ? 1 : -1) * 4,
        speed: c.speed * 0.9,
        y: 0,
        roll: 0,
        yaw: 0,
        pitch: 0,
        steer: 0,
        active: true,
      });
    }
    if (state.playUnit !== i) p.tell = p.lunge = 0;
    drive(state, p, i, dt, hit);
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
    if (c.y < 2.2 && Math.abs(p.x - c.x) < WIDE && Math.abs(p.s - c.s) < LONG)
      p.s = p.s > c.s + 2.4 ? c.s + LONG : c.s - LONG - 0.05;
    nearest = Math.min(nearest, Math.hypot(p.s - c.s, p.x - c.x));
    if (state.craters.length) {
      // Cruisers follow the broken road on their axles. They slow for it but do not fly.
      const front = roadHeight(state, p.s + 1.4, p.x),
        rear = roadHeight(state, p.s - 1.4, p.x);
      p.y += ((front + rear) * 0.5 - p.y) * Math.min(1, dt * 24);
      p.pitch += (Math.atan2(front - rear, 2.8) - p.pitch) * Math.min(1, dt * 24);
      if (front < -0.12) p.speed = Math.max(Math.min(p.speed, 16), p.speed - dt * 22);
    }
  }
  if (nearest > 62 && state.stars > 0) {
    state.gapTime += dt;
    if (state.gapTime > 2.4) state.heat = Math.max(0, state.heat - 0.31 * dt);
  } else state.gapTime = 0;
  const blocked = state.play === "box" && (state.police[state.playUnit]?.tell ?? 0) >= 1;
  const pinned = c.speed < (blocked ? 15 : 7.5) && nearest < 9 && state.airtime === 0;
  state.capture = clamp(state.capture + (pinned ? dt / CAPTURE_TIME : -dt * 0.75), 0, 1);
  if (state.capture >= 1) state.status = "busted";
}
