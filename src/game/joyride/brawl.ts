import * as fixed from "./deterministic";
import { CLEARANCE, HALF_WIDTH, LENGTH, RAMPS, REACH, BLOCK_SHIFT } from "./course";
import { hit } from "./contacts";
import { roadHeight } from "./craters";
import { driveRival } from "./duel";
import type { JoyrideState, Pursuer } from "./model";
import { crashOut } from "./pileup";
import { COUNTER_TELL } from "./ram";
import { RULES } from "./rules";
import { burst, fell, freshUnit, HEAVY_AT, isYours, scatter } from "./takedown";
import { closed, SIZE } from "./traffic";
import { bang, CARS } from "./wreck";

/**
 * The patrol in Takedown. Several cruisers come at once, and all of them can
 * be hurt. Contact is an exchange of momentum: whoever brings the speed does
 * the damage. Everything is chosen from the state, so a replay sees the same
 * fight.
 */
const EDGE = HALF_WIDTH - 1;
const LONG = 4.5;
const WIDE = 1.94;
const LUNGE = 0.44;
/** Metres ahead at which one of them pulls out and waits for you. */
const AMBUSH = 215;
/** Sideways speed at which a rail finishes a fresh cruiser, m/s. */
const RAIL = 5;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
const approach = (v: number, to: number, max: number) => v + clamp(to - v, -max, max);

/** How much more it takes to move and to break this one. */
export const toughness = (state: JoyrideState, i: number) =>
  (1 + 0.14 * Math.max(0, state.stars - 2)) *
  (state.takedown!.units[i].heavy ? 1.4 : 1) *
  (state.mode === "expert" ? 1.12 : 1);

/** Cruisers that may go for you at the same time. */
const attackers = (stars: number) => (stars >= 5 ? 3 : stars >= 3 ? 2 : 1);

/** The slam a loose cruiser carries into whatever stops it. */
const finish = (u: Pursuer, up: number) => ({
  along: u.speed * 0.86,
  across: u.lateral * -0.35,
  up,
  pitch: -0.35 - u.speed * 0.014,
  yaw: Math.sign(u.lateral || 1) * 4,
  roll: Math.sign(u.lateral || 1) * (1 + u.speed * 0.038),
});

function recruit(state: JoyrideState, i: number) {
  const { car, police } = state;
  const heavy = state.stars >= HEAVY_AT && i % 2 === 1;
  const side = i % 2 ? -1 : 1;
  // Out of the spray behind you, or waiting in the rain ahead. Never next to you.
  const ambush = car.s + AMBUSH;
  const ahead = i % 2 === 1 && state.stars > 1 && !closed(ambush) && !closed(ambush + 70);
  let s = ahead ? ambush : car.s - 36 - i * 5;
  for (const o of police) if (o.active && Math.abs(o.s - s) < 7) s = o.s - 8;
  Object.assign(police[i], {
    s,
    x: side * 3.6,
    y: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    steer: 0,
    speed: ahead ? 30 : Math.max(24, car.speed),
    lateral: 0,
    recovery: 0,
    tell: 0,
    lunge: 0,
    aim: 0,
    active: true,
  });
  state.takedown!.units[i] = { ...freshUnit(heavy), rest: state.elapsed + 0.8 };
}

/** The nearest thing in this cruiser's lane: the side of it that is open, and how fast to arrive. */
function dodge(state: JoyrideState, u: Pursuer): { lane: number; most: number } | null {
  const game = state.takedown!;
  let near = Infinity,
    lane = 0,
    pace = 0;
  const look = (s: number, x: number, speed: number, long: number, wide: number) => {
    const gap = s - u.s;
    if (gap < -3 || gap > 9 + long + Math.max(0, u.speed - speed) * 1.6 || gap > near) return;
    if (Math.abs(x - u.x) > wide + 1.35) return;
    near = gap;
    pace = speed;
    const way = Math.sign(u.x - x) || (x > 0 ? -1 : 1);
    const out = x + way * (wide + 1.75);
    lane = Math.abs(out) <= EDGE ? out : x - way * (wide + 1.75);
  };
  for (const c of game.civilians) look(c.s, c.x, c.speed, SIZE[c.kind].long, SIZE[c.kind].wide);
  for (const w of game.wrecks) look(w.body.s, w.x, w.along, w.reach.s, w.reach.x);
  for (const c of state.craters) look(c.s, c.x, 0, c.radius, c.radius);
  if (near === Infinity) return null;
  lane = clamp(lane, -EDGE, EDGE);
  // No quicker than it can get over there, m/s.
  const need = Math.abs(lane - u.x) / 9 + 0.15;
  return { lane, most: Math.max(0, pace) + Math.max(6, (near - 5) / need) };
}

function drive(state: JoyrideState, i: number, rank: number, dt: number) {
  const { car, elapsed, stars } = state;
  const game = state.takedown!;
  const u = state.police[i];
  const unit = game.units[i];
  const rules = RULES[state.mode];
  const gap = car.s - u.s;

  if (u.recovery > 0) {
    // Loose: no steering, tyres scrubbing, going wherever it was sent.
    u.recovery -= dt;
    u.lateral *= fixed.exp(-1.1 * dt);
    u.speed = Math.max(0, u.speed - (7 + 0.08 * u.speed) * dt);
    u.tell = u.lunge = 0;
    u.roll = clamp(-u.lateral * 0.02, -0.2, 0.2);
    unit.rest = Math.max(unit.rest, elapsed + 0.5);
  } else {
    u.roll *= fixed.exp(-6 * dt);
    let side = i % 2 ? -1 : 1;
    // Go for the side with room to swing, and leave the player some road.
    if (Math.abs(car.x) > 3) side = -Math.sign(car.x);
    else if (Math.abs(gap) < 6) side = Math.sign(u.x - car.x) || side;
    // The helicopter and the patrol take turns with the warnings.
    const busy = state.missiles.length > 0 || !!(state.heli && state.heli.tell > 0);
    const ramp = RAMPS.find((r) => u.s > r.s - r.length - 55 && u.s < r.blockade + 6);
    const fighting = rank < attackers(stars) && stars > 0 && !game.crash && !ramp;
    const blocked = dodge(state, u);

    let offset = fighting ? 0.4 : -8 - 5.5 * rank;
    let targetX = fighting ? car.x + side * 3.15 : car.x + side * (1.2 + 0.5 * rank);
    let agility = fighting ? 9 : 6;
    let grip = 24;
    // Never change lanes through you: fall back, move over, then draw level.
    if (fighting && gap > 3 && gap < 11 && Math.abs(u.x - car.x) < 2.3) offset = -5.6;
    if (game.crash) {
      // Your wreck is theirs to stay out of. They ease off to look.
      offset = 3 - 6 * rank;
      targetX = car.x + side * (3.4 + rank);
    }
    const alongside = Math.abs(gap) < 3 && Math.abs(u.x - car.x) < 4.4;
    if (u.lunge > 0) {
      u.lunge -= dt;
      // A committed swing goes for where you were. Brake or move and it misses.
      targetX = u.aim;
      agility = 11.5 + 0.4 * stars;
      grip = 64;
      if (u.lunge <= 0) {
        u.lunge = u.tell = 0;
        unit.rest = elapsed + 1.5 - 0.15 * stars;
        if (alongside) {
          state.dodges++;
          state.lastDodge = elapsed;
          state.score += 300;
        }
      }
    } else if (fighting && alongside && !busy && blocked === null && elapsed > unit.rest) {
      u.tell += dt / (rules.warning * (1.12 - 0.08 * stars));
      if (u.tell >= 1) {
        u.tell = 1;
        u.lunge = LUNGE;
        u.aim = car.x - side * 0.9;
      }
    } else u.tell = Math.max(0, u.tell - 3 * dt);
    if (blocked !== null) {
      targetX = blocked.lane;
      agility = 10;
      grip = 40;
    }
    // A driver already abreast holds the lane through the initial
    // surprise. It takes a moment to react to a sudden spin beside them.
    if (game.crash && gap <= 0 && elapsed - game.crash.since < 0.5) targetX = u.x;
    if (ramp) {
      targetX = (ramp.x === 0 ? Math.sign(u.x) || side : -Math.sign(ramp.x)) * 6.18;
      agility = 12;
      grip = 44;
      offset = -7 - 6 * rank;
    }
    // They are quicker than you, so nitrous buys a gap and not an escape.
    const top = car.speed + (gap < 12 ? 9 : gap < 30 ? 16 : 26);
    // One that is ahead lets you come to it.
    const least = game.crash ? 9 : Math.min(30, car.speed * 0.72);
    let desired = clamp(
      car.speed + (gap + offset) * (gap < -4 ? 0.5 : 1.3),
      least,
      Math.max(20, top),
    );
    if (ramp) desired = Math.min(desired, 62);
    if (blocked) desired = Math.min(desired, blocked.most);
    if (game.crash) desired = Math.min(desired, Math.max(12, car.speed + 9));
    if (u.lunge <= 0 || !alongside)
      u.speed = approach(
        u.speed,
        desired,
        dt * (u.speed > desired ? (game.crash || blocked ? 30 : 19) : (gap > 12 ? 32 : 19) + stars),
      );
    const lateral = clamp((clamp(targetX, -EDGE, EDGE) - u.x) * 4.2, -agility, agility);
    u.lateral = approach(u.lateral, lateral, dt * grip);
  }
  const front = roadHeight(state, u.s + 1.4, u.x),
    rear = roadHeight(state, u.s - 1.4, u.x);
  u.y += ((front + rear) * 0.5 - u.y) * Math.min(1, dt * 24);
  u.pitch += (fixed.atan2(front - rear, 2.8) - u.pitch) * Math.min(1, dt * 24);
  if (front < -0.12) u.speed = Math.max(Math.min(u.speed, 18), u.speed - dt * 22);

  const spin = u.recovery > 0 ? Math.sign(u.lateral || 1) * Math.min(0.5, u.recovery * 0.55) : 0;
  u.yaw += (fixed.atan2(u.lateral, Math.max(u.speed, 8)) + spin - u.yaw) * Math.min(1, dt * 14);
  u.steer = u.yaw;
  u.s += u.speed * dt;
  u.x += u.lateral * dt;
}

/** Rails, ramps and roadblocks. What they do to a cruiser that has lost its grip. */
function scenery(state: JoyrideState, i: number, previousS: number) {
  const u = state.police[i];
  const unit = state.takedown!.units[i];
  const yours = isYours(state, i);
  if (Math.abs(u.x) > EDGE) {
    const side = Math.sign(u.x);
    const force = u.lateral * side;
    u.x = side * EDGE;
    if (force > 1.5) {
      const bite = (force * (1 + 0.75 * unit.hurt)) / toughness(state, i);
      bang(state.takedown!, state.elapsed, u.s, u.x + side * 0.95, 0.7, force / 11, "rail");
      if (u.recovery > 0 && bite > RAIL) {
        fell(state, i, yours ? "rail" : null, {
          along: u.speed,
          across: u.lateral,
          up: 0,
          pitch: 0,
          roll: 0,
          yaw: 0,
        });
        return;
      }
      unit.hurt += force * 0.045;
      u.lateral = -side * force * 0.3;
    } else u.lateral = Math.min(0, u.lateral * side) * side;
  }
  for (const [k, r] of RAMPS.entries()) {
    const foot = r.s - r.length;
    if (!u.rival && previousS < foot && u.s >= foot && Math.abs(u.x - r.x) < r.width / 2 + 0.4) {
      const slope = r.height / r.length;
      const t = finish(u, Math.min(6.5, u.speed * slope));
      fell(state, i, yours ? "ramp" : null, { ...t, across: u.lateral, pitch: 1.4, roll: 2.6 });
      return;
    }
    const wall = r.blockade - REACH;
    if (
      previousS < r.blockade + REACH &&
      u.s >= wall &&
      u.y <= CLEARANCE &&
      (u.rival || previousS < wall) &&
      Math.abs(u.x - r.x * BLOCK_SHIFT) < 4.7
    ) {
      const speed = u.speed;
      if (!state.roadblocks[k * 2].active && !state.roadblocks[k * 2 + 1].active) continue;
      if (u.rival && state.takedown!.duel!.boosting) {
        burst(state, k, speed, false);
        u.speed *= 0.93;
        return;
      }
      fell(state, i, yours ? "roadblock" : null, { ...finish(u, 2.2), along: speed * 0.55 });
      burst(state, k, speed * 0.7, yours);
      return;
    }
  }
}

/** Cruiser on cruiser. A loose one is a weapon; two sound ones just keep apart. */
function jostle(state: JoyrideState, i: number, j: number) {
  const a = state.police[i],
    b = state.police[j];
  const game = state.takedown!;
  if (!a.active || !b.active) return;
  if ((a.rival || b.rival) && (Math.abs(a.y - b.y) > 1.7 || state.elapsed < game.duel!.shield))
    return;
  const dx = b.x - a.x,
    ds = b.s - a.s;
  const deep = WIDE + 0.06 - Math.abs(dx);
  if (deep <= 0 || Math.abs(ds) >= LONG + 0.2) return;
  const way = Math.sign(dx) || 1;
  const closing = (a.lateral - b.lateral) * way;
  const loose = a.recovery > 0 ? i : b.recovery > 0 ? j : -1;
  if (loose >= 0 && closing > 4.2 && isYours(state, loose)) {
    const other = loose === i ? j : i;
    const o = state.police[other],
      l = state.police[loose];
    const push = loose === i ? way : -way;
    const force = closing / toughness(state, other);
    game.units[other].hurt += force * 0.11;
    game.units[loose].hurt += 0.25;
    game.units[other].shoved = state.elapsed;
    o.recovery = 0.8;
    o.lateral = push * Math.min(12, closing + 2);
    l.lateral *= 0.25;
    bang(game, state.elapsed, (a.s + b.s) / 2, (a.x + b.x) / 2, 0.8, closing / 11);
    if (game.units[loose].hurt >= 1 || closing > 8.5) fell(state, loose, "slam", finish(l, 1.1));
    if (game.units[other].hurt >= 1) fell(state, other, "slam", finish(o, 1.3));
    return;
  }
  if (Math.abs(ds) > 3.4) {
    // Nose to tail: the one behind gives way.
    const back = ds > 0 ? a : b,
      lead = ds > 0 ? b : a;
    back.s = lead.s - LONG - 0.2;
    back.speed = Math.min(back.speed, lead.speed);
    return;
  }
  const share = deep / 2;
  a.x = clamp(a.x - way * share, -EDGE, EDGE);
  b.x = clamp(b.x + way * share, -EDGE, EDGE);
  if (closing > 0) {
    const mean = (a.lateral + b.lateral) / 2;
    a.lateral = mean - way * 0.5;
    b.lateral = mean + way * 0.5;
  }
  // No room side by side: one of them has to drop back.
  if (Math.abs(b.x - a.x) < WIDE) {
    const back = ds > 0 ? a : b;
    back.s -= 0.05;
    back.speed *= 0.995;
  }
}

/** A sideways skid can carry a cruiser through traffic before it reaches the rail. */
function intoTraffic(state: JoyrideState, i: number) {
  const u = state.police[i];
  if (!u.active) return;
  const game = state.takedown!;
  const yours = isYours(state, i);
  if (u.rival ? u.y > 1.6 || state.elapsed < game.duel!.shield : u.recovery <= 0 || !yours) return;
  for (const car of game.civilians) {
    const size = SIZE[car.kind];
    const ds = car.s - u.s,
      dx = car.x - u.x;
    if (Math.abs(ds) > size.long + 2.32 || Math.abs(dx) > size.wide + 0.97) continue;
    const length = fixed.hypot(ds, dx) || 1;
    const closing = ((u.speed - car.speed) * ds + (u.lateral - car.lateral) * dx) / length;
    if (closing < 4.5) continue;
    const share =
      CARS[car.kind].mass / (CARS[car.kind].mass + (u.rival ? CARS.coupe : CARS.cruiser).mass);
    const v = (car.speed - u.speed) * share;
    const way = Math.sign(dx) || Math.sign(u.lateral) || 1;
    const up = Math.min(2.8, 0.046 * closing);
    const along = u.speed + v;
    bang(game, state.elapsed, u.s + ds * 0.5, u.x + dx * 0.5, 0.9, closing / 14);
    fell(state, i, yours ? "traffic" : null, {
      ...finish(u, up),
      along: along - Math.sign(ds) * 0.12 * closing * share,
      across: -way * 3.5,
      pitch: Math.sign(ds) * Math.min(2.3, 0.04 * closing),
    });
    if (car.kind === "truck" && closing < 40) {
      car.speed = along;
      car.cruise = 0;
    } else {
      scatter(
        state,
        car,
        {
          along: along + Math.sign(ds) * 0.12 * closing * (1 - share),
          across: way * 5,
          up: up * (1 - share * 0.62),
          pitch: -Math.sign(ds) * 1.4,
          yaw: way * 4,
          roll: way * 2.5,
        },
        yours,
      );
    }
    return;
  }
}

/** You and a cruiser. */
function clash(state: JoyrideState, i: number) {
  const c = state.car,
    u = state.police[i];
  const game = state.takedown!;
  const unit = game.units[i];
  const { ram } = game.tune;
  const ds = u.s - c.s,
    dx = u.x - c.x;
  if (!u.active || Math.abs(ds) >= LONG || Math.abs(dx) >= WIDE) return;
  if (u.rival && state.elapsed < Math.max(game.shield, game.duel!.shield)) return;
  const height = u.rival ? c.y - u.y : c.y;
  if (Math.abs(height) > CLEARANCE) return;
  if (u.rival && height < -0.45 && game.duel!.airtime > 0) {
    if (game.duel!.vertical > -1.5 || height < -1.26) return;
    crashOut(
      state,
      "traffic",
      { up: 1.6, roll: dx >= 0 ? 5 : -5, pitch: -2.2 },
      Math.sign(dx) || 1,
      ds / LONG,
    );
    game.duel!.vertical = 4.6;
    return;
  }
  if (height > 0.45 && state.airtime > 0) {
    if (state.vertical > -1.5) return;
    // Down through the roof.
    fell(state, i, "stomp", {
      along: u.speed * 0.8,
      across: (Math.sign(dx) || 1) * 5,
      up: 2,
      pitch: -2,
      yaw: 1.5,
      roll: (Math.sign(dx) || 1) * 6,
    });
    state.vertical = 4.6;
    hit(state, "slam", 0.8, 0, -0.2);
    return;
  }
  const tough = toughness(state, i);
  const mass = ((u.rival ? CARS.coupe : CARS.cruiser).mass * (unit.heavy ? 1.35 : 1)) / 1650;
  const way = Math.sign(dx) || 1;
  const deepX = WIDE - Math.abs(dx),
    deepS = LONG - Math.abs(ds);

  if (deepX < deepS) {
    // Door to door.
    const mine = state.lateral * way,
      theirs = -u.lateral * way;
    const closing = mine + theirs;
    u.x = c.x + way * WIDE;
    if (Math.abs(u.x) > EDGE) {
      // Pinned between you and the rail.
      u.x = way * EDGE;
      c.x = u.x - way * WIDE;
    }
    if (closing <= 0.4) return;
    const share = 1 / (1 + mass);
    const jab = game.ram.side === way && mine > 1.6;
    // A bend or another cruiser can send you sideways. Only amplify a hit you aimed.
    if (jab || (c.steer * way > 0 && mine >= theirs && mine > 1.6)) {
      // Yours. The heavier the bar, the further it goes.
      const push = ((4.4 + 1.3 * mine) * ram) / Math.sqrt(tough);
      const boost = (state.boosting ? 1.15 : 1) * (jab ? 1.28 : 1);
      const counter = jab && (u.tell >= COUNTER_TELL || u.lunge > 0);
      const spin = jab && ds > 1.4 && mine > 5 && c.speed > 26;
      if (jab) {
        game.ram.side = 0;
        game.ram.hit = state.elapsed;
      }
      u.lateral = way * Math.min(14, push * boost);
      u.recovery = 0.75 + 0.05 * mine;
      unit.hurt += ((mine - 1) * 0.085 * ram * boost) / tough;
      unit.shoved = state.elapsed;
      state.lateral = way * mine * (jab ? -0.18 : 0.25);
      c.speed *= 0.992;
      const force = clamp(mine / 11, 0.2, 1);
      hit(state, "slam", force, way, clamp(ds / LONG, -1, 1));
      bang(game, state.elapsed, (c.s + u.s) / 2, c.x + way * 0.97, 0.7, force);
      if (counter || spin) {
        const kick = Math.min(1, (mine + Math.max(0, theirs)) / 16);
        fell(state, i, counter ? "counter" : "spin", {
          ...finish(u, 0.4 + kick * 1.6),
          across: way * (5 + kick * 6),
          yaw: way * (spin ? -8 : 3.8),
          roll: way * (counter ? 4.4 : 1.9),
        });
      } else if (unit.hurt >= 1)
        fell(state, i, "slam", {
          ...finish(u, Math.min(1.7, mine * 0.09)),
          // A side strike sends the wreck on towards the rail it has yet to meet.
          across: jab ? u.lateral * 0.8 : -u.lateral * 0.35,
        });
      return;
    }
    // Theirs. A signalled swing throws you. Anything less is paint.
    const swing = u.lunge > 0;
    const blow = swing ? RULES[state.mode].ram * (u.rival ? 1.95 : 1.05) : Math.min(3, closing);
    state.lateral = -way * blow;
    u.lateral = way * closing * share * 0.5;
    u.lunge = u.tell = 0;
    unit.rest = state.elapsed + 1.4 - 0.12 * state.stars;
    if (swing || state.elapsed - state.lastTag > 0.35) {
      state.lastTag = state.elapsed;
      state.shaken = Math.max(state.shaken, swing ? 0.3 : 0);
      c.speed *= swing ? 0.94 : 0.99;
      hit(state, "cruiser", swing ? 0.55 : 0.14, way, 0);
    }
    return;
  }

  if (ds > 0) {
    // Your nose, their tail.
    const closing = c.speed - u.speed;
    u.s = c.s + LONG;
    if (closing <= 0.3) return;
    const boost = state.boosting ? 1.55 : 1;
    unit.shoved = state.elapsed;
    unit.hurt += (closing * 0.034 * ram * boost) / tough;
    u.speed = c.speed + 1 + closing * 0.35;
    c.speed -= (closing * mass) / (1 + mass) / (boost * 1.4);
    if (closing < 2.5) return;
    // Off centre it turns them. That is the whole trick of it.
    u.recovery = 0.7;
    u.lateral += (Math.sign(dx) || (u.x > 0 ? 1 : -1)) * (2.2 + closing * 0.34) * ram;
    const force = clamp(closing / 20, 0.2, 1);
    hit(state, "slam", force, clamp(dx / WIDE, -1, 1) * 0.5, 1);
    bang(game, state.elapsed, c.s + 2.2, c.x + dx * 0.5, 0.6, force);
    if (unit.hurt >= 1 || (closing * boost * ram) / tough > 24)
      fell(state, i, "shunt", { ...finish(u, 1.4), along: c.speed + 5 });
    return;
  }
  // Their nose, your tail.
  const closing = u.speed - c.speed;
  u.s = c.s - LONG - 0.02;
  if (closing <= 0) return;
  c.speed += closing * 0.2;
  u.speed = c.speed - 1;
  unit.hurt += closing * 0.01;
  if (closing > 4 && state.elapsed - state.lastTag > 0.6) {
    state.lastTag = state.elapsed;
    state.shaken = Math.max(state.shaken, 0.15);
    hit(state, "cruiser", clamp(closing / 24, 0.15, 0.5), 0, -1);
  }
}

/** One step of the whole pack. */
export function brawl(state: JoyrideState, dt: number) {
  const { car, police, elapsed, stars } = state;
  const game = state.takedown!;
  const want = stars === 0 ? 0 : stars <= 2 ? 2 : Math.min(4, stars);
  // Whoever is nearest does the fighting.
  const gaps = police.map((u) => (u.active ? Math.abs(u.s - car.s) : Infinity));
  for (let i = 0; i < police.length; i++) {
    const u = police[i];
    if (u.rival) {
      if (u.active) {
        const previousS = u.s;
        driveRival(state, dt);
        scenery(state, i, previousS);
        intoTraffic(state, i);
      }
      continue;
    }
    if (!u.active) {
      const closing = car.s > LENGTH - 90 || game.crash;
      if (i < want && elapsed >= game.units[i].back && !closing) recruit(state, i);
      continue;
    }
    // Lost in the distance. It leaves, and joins again out of sight behind you.
    if (Math.abs(car.s - u.s) > 240 || car.s - u.s > 135 || (i >= want && car.s - u.s > 40)) {
      u.active = false;
      game.units[i].back = elapsed + 1;
      continue;
    }
    const previousS = u.s;
    const rank = gaps.filter((g, j) => g < gaps[i] || (g === gaps[i] && j < i)).length;
    drive(state, i, rank, dt);
    scenery(state, i, previousS);
    intoTraffic(state, i);
  }
  for (let i = 0; i < police.length; i++)
    for (let j = i + 1; j < police.length; j++) jostle(state, i, j);
  for (let i = 0; i < police.length && !game.crash; i++) clash(state, i);

  // One warning on the screen at a time: whoever is closest to swinging.
  let loudest = -1;
  for (let i = 0; i < police.length; i++)
    if (police[i].active && police[i].tell > 0.05)
      if (loudest < 0 || police[i].tell > police[loudest].tell) loudest = i;
  if (loudest !== state.playUnit) {
    state.playStart = elapsed;
    if (loudest >= 0) state.plays++;
  }
  state.playUnit = loudest;
  state.play = loudest < 0 ? "none" : "ram";
}
