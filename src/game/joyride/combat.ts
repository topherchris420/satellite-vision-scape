import { BLOCK_SHIFT, HALF_WIDTH, RAMPS, REACH } from "./course";
import { hit } from "./contacts";
import { brawl } from "./brawl";
import { recoverRival } from "./duel";
import { crashOut, follow } from "./pileup";
import type { Civilian, JoyrideState, Wreck } from "./model";
import { burst, fell, scatter, YOURS } from "./takedown";
import { nerve, SIZE, traffic } from "./traffic";
import {
  bang,
  CARS,
  pile,
  roll,
  shove,
  touching,
  strikeVehicle,
  recordImpact,
  type Throw,
} from "./wreck";

/** Everything in Takedown that is not your own steering, in the order it happens. */
const CAPTURE_TIME = 2.6;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

/** You and the traffic. Light cars going your way can be sent on. The rest stop you. */
function meet(state: JoyrideState, c: Civilian) {
  const { car } = state;
  const game = state.takedown!;
  const size = SIZE[c.kind];
  const long = size.long + 2.28,
    wide = size.wide + 0.95;
  const ds = c.s - car.s,
    dx = c.x - car.x;
  if (Math.abs(ds) >= long || Math.abs(dx) >= wide) return;
  if (car.y > (c.kind === "sedan" ? 1.35 : c.kind === "van" ? 2.1 : 3.1)) return;
  const way = Math.sign(dx) || 1;
  const deep = wide - Math.abs(dx);
  const closing = (car.speed - c.speed) * (Math.sign(ds) || 1);
  const { ram, armour } = game.tune;
  const shielded = state.elapsed < game.shield;
  // A corner that only just touches spins them out and costs you paint.
  const beside = c.x - way * wide;
  const room = c.kind !== "truck" || Math.abs(beside) <= HALF_WIDTH - 1;
  const glance = room && deep < 0.42 + 0.1 * (ram - 1);
  const against = c.speed < -4;
  const light = c.kind === "sedan" ? 40 : c.kind === "van" ? 24 : 7;
  const through = !against && closing < light * ram;

  if (Math.abs(ds) > long - Math.max(1.2, closing / 40) && ds > 0 && !glance && !shielded) {
    if (!through) {
      const speed = car.speed;
      // Common normal impulse with little restitution after the crumple zones yield.
      const share = CARS[c.kind].mass / (CARS.mustang.mass + CARS[c.kind].mass);
      const impulseSpeed = 1.09 * closing;
      const otherSpeed = c.speed + impulseSpeed * (1 - share);
      crashOut(
        state,
        "traffic",
        {
          along: speed - impulseSpeed * share,
          across: -way * (3 + deep * 1.5) + state.lateral * 0.4,
          up: clamp(closing * 0.04, 0, 2.6),
          pitch: Math.min(2.2, closing * 0.032),
        },
        way,
        1,
      );
      if (c.kind === "truck") {
        c.cruise = 0;
        c.speed = otherSpeed;
        bang(game, state.elapsed, c.s - size.long * Math.sign(ds), c.x, 1.2, 1);
      } else
        scatter(
          state,
          c,
          {
            along: otherSpeed,
            across: way * 5,
            up: Math.min(2, closing * 0.035),
            pitch: -1.4,
            yaw: way * 3,
            roll: way * 3,
          },
          false,
        ).burning = against;
      return;
    }
    // Sent on ahead, into whoever is there.
    const lane = clamp(-state.lateral * 0.2 + dx * 2.2, -5, 5);
    scatter(
      state,
      c,
      {
        along: car.speed + 5 + closing * 0.3 * ram,
        across: lane,
        up: Math.max(0, closing * 0.035),
        pitch: -0.55 - closing * 0.02,
        yaw: way * 2.2,
        roll: lane * 0.5,
      },
      true,
    );
    game.checks++;
    game.lastCheck = state.elapsed;
    state.score += 250;
    state.nitro = Math.min(100, state.nitro + 8);
    car.speed -= (closing * 0.2 * CARS[c.kind].mass) / 1650 / ram;
    hit(state, "slam", clamp(closing / 30, 0.25, 0.9), clamp(dx, -0.5, 0.5), 1);
    bang(game, state.elapsed, car.s + 2.2, car.x + dx * 0.4, 0.6, clamp(closing / 24, 0.3, 1));
    return;
  }

  // Side to side, a clipped corner, or anything at all while you are still shielded.
  const force = clamp(Math.abs(closing) / 60 + Math.abs(state.lateral) / 14, 0.15, 0.8);
  if (c.kind === "truck" && room) {
    car.x = beside;
    state.lateral = -way * (1 + 2 * force);
    if (!shielded) car.speed *= 0.93;
  } else {
    scatter(
      state,
      c,
      {
        along: c.speed * 0.8 + (against ? 4 : 2),
        across: way * (3.5 + Math.abs(state.lateral) * 0.7 * ram),
        up: 1.3 * force,
        pitch: -0.6,
        yaw: way * (against ? -5 : 4),
        roll: way * (1 + 2 * force),
      },
      // Only a door you meant to use counts.
      state.lateral * way > 2.5,
    );
    state.lateral -= way * 2 * (against ? 1.6 : 1);
    if (!shielded) car.speed *= against ? 0.86 : 0.95;
  }
  if (state.elapsed - state.lastTag < 0.3) return;
  state.lastTag = state.elapsed;
  if (!shielded) {
    state.shaken = Math.max(state.shaken, 0.25 * armour);
    hit(state, "traffic", force, way, 0.4);
  }
  bang(game, state.elapsed, (car.s + c.s) / 2, car.x + way * 0.95, 0.7, force);
}

/** Wrecks in your way. The one you have just made is given time to get clear. */
function plough(state: JoyrideState, w: Wreck) {
  const { car } = state;
  const game = state.takedown!;
  if (car.y > 1.4 || !touching(w, car, 2.2, 0.9)) return;
  const own = w.credit > state.elapsed && state.elapsed - w.born < 1.1;
  const closing = car.speed - w.along;
  const way = Math.sign(w.x - car.x) || 1;
  const deep = w.reach.x + 0.9 - Math.abs(w.x - car.x);
  const ahead = w.body.s > car.s;
  const soft = own || state.elapsed < game.shield;
  if (!soft && ahead && deep > 0.7 && closing > 33 * game.tune.ram && w.kind !== "sedan") {
    crashOut(
      state,
      "traffic",
      {
        along: car.speed * 0.6,
        across: -way * 4 + state.lateral * 0.4,
        up: Math.min(2.4, closing * 0.04),
        pitch: 1.5,
      },
      way,
      1,
    );
    shove(w, closing * 0.35, way * 3, 0.7);
    return;
  }
  // Pushed aside rather than driven through.
  const push = Math.max(0, closing);
  if (push > 1 || state.lateral * way > 1) {
    const share = CARS[w.kind].mass / (CARS[w.kind].mass + 1650);
    shove(w, push * 0.55, way * (2.5 + push * 0.12), Math.min(0.6, push * 0.018));
    if (push > 4 && state.elapsed - state.lastTag > 0.3) {
      state.lastTag = state.elapsed;
      if (!soft) car.speed -= push * share * 0.42;
      hit(state, soft ? "slam" : "traffic", clamp(push / 34, 0.12, 0.8), way * 0.5, 1);
    }
  }
  state.lateral = clamp(state.lateral - way * 0.6, -12, 12);
}

/** What a wreck takes with it. Contact speed includes wheel and roof
 * rotation. An approaching car can hit a resting wreck just as hard. */
function carnage(state: JoyrideState, w: Wreck) {
  const game = state.takedown!;
  const { elapsed } = state;
  const mine = game.crash?.wreck === w;
  const credit = mine ? elapsed + YOURS : w.credit;
  let knock = 0;
  for (const [i, u] of state.police.entries()) {
    if (!u.active) continue;
    if (u.rival && elapsed < game.duel!.shield) continue;
    const kind = u.rival ? "coupe" : "cruiser";
    const tap = strikeVehicle(w, u, kind);
    if (!tap) continue;
    const { hit, change, motion } = tap;
    if (hit.speed < (mine ? 4 : 7) || change < (mine ? 0.7 : 1.7) || hit.energy < 1400) {
      u.speed = clamp(motion.along, 0, 90);
      u.lateral = clamp(motion.across, -16, 16);
      continue;
    }
    const until = Math.max(credit, game.units[i].shoved + YOURS);
    // Half a metre per second of aftertouch or a deliberate kick. A patrol
    // that simply hits the tumbling car still counts toward the pile-up.
    const aimed = mine && (game.crash!.kicked || game.crash!.lean >= 0.5);
    const how = aimed ? "revenge" : until > elapsed ? "pileup" : null;
    const other = fell(state, i, how, launchOver(motion, hit.energy, CARS[kind].mass), until);
    if (other) recordImpact(state, w, other, hit);
    knock = Math.max(knock, hit.impulse);
  }
  for (const c of game.civilians) {
    const tap = strikeVehicle(w, c, c.kind);
    if (!tap) continue;
    const { hit, change, motion } = tap;
    const mass = CARS[c.kind].mass;
    if (hit.speed < 5 || change < (c.kind === "truck" ? 4.5 : 1.6) || hit.energy < 4000) {
      const way = c.yaw ? -1 : 1;
      c.speed = way * clamp(motion.along * way, 0, 80);
      c.lateral = clamp(motion.across, -12, 12);
      if (change > 1) c.cruise = 0;
      if (hit.energy > 18000 && elapsed - w.lastBang > 0.12) {
        w.lastBang = elapsed;
        bang(game, elapsed, w.body.s, w.x, w.body.p.y, Math.sqrt(hit.energy / 145000));
      }
      continue;
    }
    const other = scatter(state, c, launchOver(motion, hit.energy, mass), credit > elapsed, credit);
    recordImpact(state, w, other, hit);
    knock = Math.max(knock, hit.impulse);
  }
  for (const [k, r] of RAMPS.entries()) {
    if (Math.abs(w.body.s - r.blockade) > REACH + w.reach.s) continue;
    if (Math.abs(w.x - r.x * BLOCK_SHIFT) > 4.6 + w.reach.x || w.body.p.y - w.reach.y > 2) continue;
    if (!state.roadblocks[k * 2].active && !state.roadblocks[k * 2 + 1].active) continue;
    burst(state, k, w.along * 0.8, credit > elapsed, credit);
    shove(w, -w.along * 0.45, 0, 1.5);
  }
  return mine ? knock / CARS[w.kind].mass : 0;
}

/** A bumper rides up over the wreck. Redirect at most 12% of the kinetic
 * energy lost at the contact into lift. A heavy vehicle gets less air. */
function launchOver(motion: Throw, energy: number, mass: number) {
  const up = Math.max(0, motion.up);
  // After the bumper folds there is nothing left to lift with. This also
  // keeps an eight-tonne truck lower than a saloon at the same speed.
  const lift = (0.024 * Math.min(energy, 560000)) / mass;
  if (motion.up > -0.5) motion.up = Math.max(up, Math.min(3.2, Math.sqrt(up * up + lift)));
  return motion;
}

/** A missile does not care whose car it is. If it was meant for you, the credit is yours. */
function friendlyFire(state: JoyrideState) {
  const game = state.takedown!;
  for (; game.seen < state.blasts.length; game.seen++) {
    const b = state.blasts[game.seen];
    const existing = game.made;
    const reach = (s: number, x: number) =>
      Math.hypot(Math.max(0, Math.abs(s - b.s) - 2.3), Math.max(0, Math.abs(x - b.x) - 0.95));
    for (const [i, u] of state.police.entries()) {
      const gap = reach(u.s, u.x);
      if (!u.active || gap > 3.4) continue;
      const way = Math.sign(u.x - b.x) || 1;
      const force = 1 - gap / 5;
      fell(state, i, "missile", {
        along: u.speed * 0.6 + Math.sign(u.s - b.s) * 5 * force,
        across: way * 7 * force,
        up: 4.5 * force,
        pitch: 3 * Math.sign(b.s - u.s || 1),
        yaw: 2,
        roll: way * 5,
      });
    }
    for (const c of game.civilians) {
      const gap = reach(c.s, c.x);
      if (gap > 3 || c.kind === "truck") continue;
      scatter(
        state,
        c,
        {
          along: c.speed * 0.5,
          across: Math.sign(c.x - b.x) * 6,
          up: 3.5,
          pitch: 2,
          yaw: 3,
          roll: 3,
        },
        true,
      ).burning = true;
    }
    for (const w of game.wrecks) {
      if (w.id >= existing) continue; // already received this blast on conversion
      const gap = reach(w.body.s, w.x);
      if (gap < 6) shove(w, 0, (Math.sign(w.x - b.x) || 1) * (6 - gap), 0.6 * (6 - gap));
    }
  }
}

/** Hold still beside a cruiser for long enough and it is over. */
function arrest(state: JoyrideState, dt: number) {
  const { car } = state;
  const game = state.takedown!;
  state.heat = clamp(state.heat, 0, 5.95);
  state.stars = state.heat <= 0 ? 0 : Math.max(1, Math.floor(state.heat));
  let nearest = Infinity;
  for (const u of state.police)
    if (u.active && !u.rival) nearest = Math.min(nearest, Math.hypot(u.s - car.s, u.x - car.x));
  if (nearest > 62 && state.stars > 0) {
    state.gapTime += dt;
    if (state.gapTime > 3.4) state.heat = Math.max(1, state.heat - 0.2 * dt);
  } else state.gapTime = 0;
  const pinned = !game.crash && car.speed < 7.5 && nearest < 9 && state.airtime === 0;
  state.capture = clamp(state.capture + (pinned ? dt / CAPTURE_TIME : -dt * 0.75), 0, 1);
  if (state.capture >= 1) state.status = "busted";
}

/** Share of the heat this mode keeps. There is far more trouble to get into here. */
const SIMMER = 0.4;

/** `heat` is what it was before this step. */
export function combat(state: JoyrideState, previousS: number, heat: number, dt: number) {
  const game = state.takedown!;
  friendlyFire(state);
  // The missile that found you does more than slow you down here.
  if (state.lastStruck === state.elapsed && !game.crash) {
    const last = state.impacts.at(-1);
    crashOut(state, "missile", { up: 4, pitch: 2 }, last?.x || 1, last?.z ?? 1);
  }
  traffic(state, dt);
  nerve(state, previousS, dt);
  brawl(state, dt);
  if (!game.crash) for (const c of game.civilians) if (!game.crash) meet(state, c);
  if (!game.crash) for (const w of game.wrecks) if (!game.crash) plough(state, w);
  let knock = roll(state, dt);
  for (const w of game.wrecks) knock = Math.max(knock, carnage(state, w));
  const impact = pile(state);
  if (game.crash) follow(state, Math.max(knock, impact));
  if (game.duel && !state.police[0].active) recoverRival(state);
  if (state.heat > heat) state.heat = heat + (state.heat - heat) * SIMMER;
  // No bodywork left. It lets go of the road one last time.
  if (state.damage >= 1 && !game.crash) {
    game.shield = 0;
    crashOut(state, "wall", { up: 0, pitch: 1 }, Math.sign(state.lateral) || 1, 1);
  }
  if (state.status === "running") arrest(state, dt);
}
