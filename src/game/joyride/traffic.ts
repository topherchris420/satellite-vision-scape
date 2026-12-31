import { HALF_WIDTH, LENGTH, RAMPS } from "./course";
import type { Civilian, CivilianKind, JoyrideState } from "./model";

/**
 * Civilian cars. Where each one waits is laid out once from a fixed seed, so
 * every run of the course meets the same traffic. They keep to their lanes,
 * brake for what is in front of them, and never drive onto a ramp.
 */
/** The road every saved time was set on. Another seed is another road, for a race of its own. */
export const TRAFFIC = 0x7a4e;
/** Metres ahead at which a car starts to move. Beyond the rain. */
const WAKE = 260;
const EDGE = HALF_WIDTH - 1;
export const TINTS = [
  0xb9bec4, 0x8d1f1a, 0x24435e, 0xd8d2c0, 0x2d3034, 0x4f6a52, 0xc07a1f, 0x6d7f94,
];
/** Half the length and width of each, on its wheels. */
export const SIZE: Record<CivilianKind, { long: number; wide: number }> = {
  sedan: { long: 2.25, wide: 0.92 },
  van: { long: 2.6, wide: 1 },
  truck: { long: 3.9, wide: 1.2 },
};
// Australian traffic keeps left. Positive road X is on the driver's right.
const LANES = { with: [-2, -5.1], against: [1.9, 5.1] };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

/** The stretch before a ramp and behind its roadblock is closed to traffic. */
export const closed = (s: number) =>
  s < 40 || s > LENGTH - 20 || RAMPS.some((r) => s > r.s - r.length - 75 && s < r.blockade + 34);

/** `random` is a seeded stream. The clock and Math.random have no place here. */
export function layOut(random: () => number): Civilian[] {
  const road: Civilian[] = [];
  for (let s = 150, i = 0; s < LENGTH - 90; s += 24 + 20 * random(), i++) {
    // Always draw the same count, so moving a ramp does not reshuffle the whole road.
    const [way, lane, sort, tint, pace] = [random(), random(), random(), random(), random()];
    const against = way < 0.46;
    // One that comes the other way needs room to run in, one going yours to run on.
    if (closed(s) || (against ? closed(s - 85) : closed(s + 150))) continue;
    const kind: CivilianKind = sort < 0.66 ? "sedan" : sort < 0.88 ? "van" : "truck";
    const x = LANES[against ? "against" : "with"][lane < 0.55 ? 0 : 1];
    const cruise = (15 + 6 * pace) * (kind === "truck" ? 0.82 : 1);
    road.push({
      id: i,
      kind,
      tint: Math.floor(tint * TINTS.length),
      s,
      x,
      lane: x,
      y: 0,
      yaw: against ? Math.PI : 0,
      pitch: 0,
      roll: 0,
      steer: 0,
      lateral: 0,
      cruise,
      speed: against ? -cruise : cruise,
      active: true,
      passed: false,
    });
  }
  return road;
}

/** Metres to the next thing it would drive into, up to `look`. */
function clearAhead(state: JoyrideState, c: Civilian, look: number): number {
  const game = state.takedown!;
  const way = Math.sign(c.speed) || (c.yaw ? -1 : 1);
  let room = look;
  const check = (s: number, x: number, long: number, wide: number) => {
    const gap = (s - c.s) * way - long - SIZE[c.kind].long;
    if (gap > -2 && gap < room && Math.abs(x - c.x) < wide + SIZE[c.kind].wide) room = gap;
  };
  for (const o of game.civilians) if (o !== c) check(o.s, o.x, SIZE[o.kind].long, 1);
  for (const w of game.wrecks) check(w.body.s, w.x, w.reach.s, w.reach.x);
  // They have seen you slow down. They have not seen you coming.
  if (Math.abs(state.car.speed) < 12 && !game.crash) check(state.car.s, state.car.x, 2.3, 1);
  return room;
}

/** Also used to populate the road on the first frame of a rolling start. */
export function wakeTraffic(state: JoyrideState) {
  const game = state.takedown!;
  const { car } = state;
  const ahead = game.duel ? Math.max(car.s, state.police[0].s) : car.s;
  const behind = game.duel ? Math.min(car.s, state.police[0].s) : car.s;
  while (game.met < game.road.length && game.road[game.met].s < ahead + WAKE)
    game.civilians.push({ ...game.road[game.met++] });
  if (game.civilians.some((c) => c.s < behind - 70))
    game.civilians = game.civilians.filter((c) => c.s >= behind - 70);
}

export function traffic(state: JoyrideState, dt: number) {
  wakeTraffic(state);
  const game = state.takedown!;
  for (const c of game.civilians) {
    const way = c.yaw ? -1 : 1;
    const pace = Math.abs(c.speed);
    const room = Math.min(
      clearAhead(state, c, 60),
      // The road ahead is shut. Wait on the shoulder like everyone else.
      closed(c.s + way * (14 + pace * 1.4)) && !closed(c.s) ? 0 : Infinity,
    );
    const want = room < 6 ? 0 : Math.min(c.cruise, Math.sqrt(2 * 7 * (room - 5)));
    const next = pace + clamp(want - pace, -11 * dt, 3.5 * dt);
    c.speed = way * Math.max(0, next);
    c.pitch += (clamp((next - pace) / dt, -9, 3) * 0.004 - c.pitch) * Math.min(1, dt * 6);
    c.lateral += (clamp((c.lane - c.x) * 1.4, -3, 3) - c.lateral) * Math.min(1, dt * 4);
    c.x = clamp(c.x + c.lateral * dt, -EDGE, EDGE);
    c.s += c.speed * dt;
  }
}

/** Metres of daylight a near miss leaves at most, and how fast you have to be going past. */
const CLOSE = 1.25;
const FAST = 17;

/** What traffic pays for: a car missed by a hand's width, and every metre on the wrong side. */
export function nerve(state: JoyrideState, previousS: number, dt: number) {
  const game = state.takedown!;
  const { car } = state;
  const flying = car.y > 1.2;
  for (const c of game.civilians) {
    if (c.passed || car.s < c.s) continue;
    // Pay just once. Clipping a bumper is a collision, not a near miss.
    c.passed = true;
    const gap = Math.abs(c.x - car.x) - SIZE[c.kind].wide - 0.94;
    if (flying || game.crash || gap < 0 || gap > CLOSE || car.speed - c.speed < FAST) continue;
    if (state.elapsed < game.shield) continue;
    game.nearMisses++;
    game.lastNear = state.elapsed;
    state.score += 200;
    state.nitro = Math.min(100, state.nitro + 10);
  }
  if (car.x > 0.8 && car.x < HALF_WIDTH && car.speed > 30 && !flying && !game.crash) {
    const far = Math.max(0, car.s - previousS);
    game.oncoming += far;
    game.oncomingNow += far;
    state.score += far * 5;
    state.nitro = Math.min(100, state.nitro + 9 * dt);
  } else game.oncomingNow = 0;
}
