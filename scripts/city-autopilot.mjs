// A driver at the keys for San Fierro's playtests.
//
// It watches the street the way a player watches it through the windscreen (its own car, and the
// cars and people near it) and answers with the keys a player would hold: W, S, A, D and Space.
// It follows a path of street points, slows for corners, keeps its distance from anything in its
// way, waits for traffic crossing in front of it, pulls round a car that stays stopped in its lane,
// and backs out when it is wedged. On foot it walks to a point with the same camera-relative keys
// a player uses.
//
// It is pure: no clock and no randomness. Time is the game's own clock from the observation. The
// same observations give the same keys, so the headless tests that drive with it are
// deterministic, and the browser playtest drives with exactly the same code.

const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);

export const NO_KEYS = Object.freeze({
  forward: false,
  back: false,
  left: false,
  right: false,
  handbrake: false,
});
/** No keys because it is waiting (for a car to pass), not because it has arrived. */
export const WAIT = Object.freeze({ ...NO_KEYS, waiting: true });

/**
 * What the playtest driver can see. Self-contained (it uses nothing outside its own body) so it
 * runs inside the page through `page.evaluate` against the development session handle, and in
 * Bun against a headless session. It only reads.
 */
export function readStreet(session) {
  const game = session.game;
  const life = session.life || null;
  const mission = session.mission || null;
  const driven = game.interaction.driven;
  const me = driven ? driven.physics : game.player.position;
  const close = (x, z, r) => Math.hypot(x - me.x, z - me.z) < r;
  const car = (v) => ({
    id: v.id,
    x: v.physics.x,
    z: v.physics.z,
    yaw: v.physics.yaw,
    vx: v.physics.vx,
    vz: v.physics.vz,
    speed: v.physics.speed,
    forwardSpeed: v.physics.forwardSpeed,
    halfLength: v.spec.collider.halfLength,
    halfWidth: v.spec.collider.halfWidth,
    health: v.health,
    wrecked: v.wrecked,
  });
  const rounds = life && life.rounds;
  const drop = life && life.dropPoint;
  const van = mission && mission.van;
  return {
    t: life ? life.elapsed : mission ? mission.elapsed : 0,
    phase: mission ? mission.phase : null,
    state: game.interaction.state,
    prompt: game.interaction.prompt ? game.interaction.prompt.label : null,
    promptTarget: game.interaction.promptTarget,
    player: { x: game.player.position.x, z: game.player.position.z, yaw: game.player.yaw },
    cameraYaw: game.camera.yaw,
    car: driven ? car(driven) : null,
    others: game.vehicles.vehicles
      .filter((v) => v !== driven && close(v.physics.x, v.physics.z, 80))
      .map(car),
    people: (life ? life.people : [])
      .filter((p) => p.active && p.alive && close(p.x, p.z, 50))
      .map((p) => ({ id: p.id, x: p.x, z: p.z, vx: p.vx || 0, vz: p.vz || 0 })),
    stars: life ? life.stars : 0,
    cash: life ? life.cash : 0,
    health: life ? life.health : 100,
    ammo: life ? life.sidearm.ammo + life.sidearm.reserve : 0,
    down: life && life.down ? life.down.kind : null,
    van: van
      ? { x: van.physics.x, z: van.physics.z, speed: van.physics.speed, health: van.health }
      : null,
    arrived: mission ? !!mission.arrived : false,
    rounds: rounds
      ? {
          level: rounds.level,
          done: rounds.done,
          drops: rounds.drops,
          timeLeft: rounds.timeLeft,
          drop: drop ? { name: drop.name, x: drop.x, z: drop.z } : null,
        }
      : null,
  };
}

/** Is (x, z) inside a car's footprint, grown by `pad` metres? */
function insideCar(o, x, z, pad) {
  const c = Math.cos(o.yaw),
    s = Math.sin(o.yaw);
  const dx = x - o.x,
    dz = z - o.z;
  return (
    Math.abs(dx * c - dz * s) < o.halfWidth + pad && Math.abs(dx * s + dz * c) < o.halfLength + pad
  );
}

/**
 * Keys that walk Christopher towards a point, relative to where the camera looks. Like a
 * pedestrian it waits for a moving car about to cross its path, and walks round a stopped one.
 */
export function walkKeys(view, to, arrive = 0.7) {
  let dx = to.x - view.player.x;
  let dz = to.z - view.player.z;
  const d = Math.hypot(dx, dz);
  if (d < arrive) return NO_KEYS;
  const px = view.player.x,
    pz = view.player.z;
  const blocked = (ux, uz) => {
    for (const o of view.others) {
      for (const step of [0.6, 1.2, 1.8]) {
        const x = px + ux * step,
          z = pz + uz * step;
        if (insideCar(o, x, z, 0.45)) return o;
        // A moving car that will be there within two seconds: wait for it.
        if (o.speed > 1.5 && insideCar(o, x - o.vx * 1.2, z - o.vz * 1.2, 0.8)) return o;
        if (o.speed > 1.5 && insideCar({ ...o, x: o.x + o.vx * 2, z: o.z + o.vz * 2 }, x, z, 0.8))
          return o;
      }
    }
    return null;
  };
  let ux = dx / d,
    uz = dz / d;
  const hit = blocked(ux, uz);
  if (hit) {
    if (hit.speed > 1.5) return WAIT;
    // Round a stopped car: whichever side turns least from the way it wants to go.
    let found = false;
    for (const turn of [0.9, -0.9, 1.6, -1.6]) {
      const c = Math.cos(turn),
        s = Math.sin(turn);
      const vx = ux * c + uz * s,
        vz = -ux * s + uz * c;
      if (!blocked(vx, vz)) {
        ux = vx;
        uz = vz;
        found = true;
        break;
      }
    }
    if (!found) return WAIT;
  }
  dx = ux;
  dz = uz;
  const fx = Math.sin(view.cameraYaw);
  const fz = Math.cos(view.cameraYaw);
  // On foot, forward is the camera's heading and right is (−cos yaw, sin yaw) in world X/Z.
  const ahead = dx * fx + dz * fz;
  const right = -dx * fz + dz * fx;
  return {
    forward: ahead > 0.38,
    back: ahead < -0.38,
    right: right > 0.38,
    left: right < -0.38,
    handbrake: false,
  };
}

/**
 * A route along the street grid (`STREET_GRAPH`: junction nodes and the straight streets between
 * them), from a car at `from` (with its heading) to a point `to`. Unlike the police router it
 * never cuts a diagonal across a street: it drives to a junction, along streets, and from the last
 * junction to the destination. Each turn costs a little and turning back on itself a lot, so it
 * goes round the block rather than asking for a U-turn. Pure, given `clear`.
 */
export function gridRoute(graph, from, to, clear) {
  const { nodes, edges } = graph;
  const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
  const turn = (h0, h1) => {
    const a = Math.abs(wrap(h1 - h0));
    return a < 0.3 ? 0 : a < 2.4 ? 8 : 120;
  };
  // A state is arriving at a node along one street (or straight from the car).
  const states = []; // { node, from: node index or -1, h }
  const index = new Map();
  for (let u = 0; u < nodes.length; u++)
    for (const v of edges[u]) {
      index.set(u * 4096 + v, states.length);
      states.push({ node: v, prev: u, h: heading(nodes[u], nodes[v]) });
    }
  const entry = states.length;
  const carYaw = from.yaw ?? 0;
  for (let i = 0; i < nodes.length; i++) states.push({ node: i, prev: -1, h: heading(from, nodes[i]) });
  const dist = new Array(states.length).fill(Infinity),
    back = new Array(states.length).fill(-1),
    done = new Array(states.length).fill(false);
  for (let i = 0; i < nodes.length; i++) {
    const d = Math.hypot(nodes[i].x - from.x, nodes[i].z - from.z);
    if (d > 90 || !clear(from, nodes[i], 0.6)) continue;
    // Off the grid costs more than along it.
    dist[entry + i] = d * 1.5 + turn(carYaw, states[entry + i].h);
  }
  for (;;) {
    let u = -1;
    for (let i = 0; i < states.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0) break;
    done[u] = true;
    const a = states[u];
    for (const w of edges[a.node]) {
      const k = index.get(a.node * 4096 + w);
      const c =
        dist[u] + Math.hypot(nodes[w].x - nodes[a.node].x, nodes[w].z - nodes[a.node].z) + turn(a.h, states[k].h);
      if (c < dist[k]) {
        dist[k] = c;
        back[k] = u;
      }
    }
  }
  let end = -1,
    best = Infinity;
  for (let i = 0; i < states.length; i++) {
    if (dist[i] === Infinity) continue;
    const v = nodes[states[i].node];
    const d = Math.hypot(v.x - to.x, v.z - to.z);
    if (d > 90 || !clear(v, to, 0.6)) continue;
    const c = dist[i] + d * 2.5 + (d > 4 ? turn(states[i].h, heading(v, to)) : 0);
    if (c < best) {
      best = c;
      end = i;
    }
  }
  const path = [];
  for (let k = end; k >= 0; k = back[k]) path.unshift({ x: nodes[states[k].node].x, z: nodes[states[k].node].z });
  path.push({ x: to.x, z: to.z });
  return path;
}

/**
 * Turn a grid route (junctions along street centre lines, then the destination) into a path a
 * driver keeps right on. Each street moves to the right by as much as it allows
 * (`clear(a, b, margin)` says whether a straight line stays out of the blocks), corners join where
 * the moved legs meet, and the path ends beside `to`: on the last street's lane, carried on past
 * its junction if need be, pulling over for the last few metres to stop `reach` short of it. Only
 * a destination round a corner from every street on the route is driven to off the grid. Pure,
 * given `clear`.
 */
export function laneRoute(from, route, clear, { offsets = [4, 3, 2, 1.2, 0], reach = 3.4 } = {}) {
  const to = route[route.length - 1];
  // The streets: from the car through every junction (the destination is handled at the end).
  // A junction the car is already standing in is not a street of its own.
  const nodes = route.length > 1 ? route.slice(0, -1) : [];
  while (nodes.length > 1 && Math.hypot(nodes[0].x - from.x, nodes[0].z - from.z) < 6) nodes.shift();
  const near = finish(lanes([from, ...(nodes.length ? nodes : [to])], clear, offsets, nodes.length ? 40 : 0), to, reach);
  if (near.best <= 14) return near.path;
  // Round a corner from every street on the route: the last stretch is a street of its own.
  return finish(lanes([from, ...nodes, to], clear, offsets, 0), to, reach).path;
}

/** Each leg moved right as far as the street allows, joined where the moved legs meet. */
function lanes(pts, clear, offsets, extend) {
  const legs = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.5) continue;
    const ux = (b.x - a.x) / len,
      uz = (b.z - a.z) / len;
    // Right of a heading (ux, uz) is (−uz, ux).
    let o = 0;
    for (const k of offsets) {
      const p = { x: a.x - uz * k, z: a.z + ux * k },
        q = { x: b.x - uz * k, z: b.z + ux * k };
      // Room for the car's own width and for cutting a corner a little.
      if (clear(p, q, 3)) {
        o = k;
        break;
      }
    }
    legs.push({ a: { x: a.x - uz * o, z: a.z + ux * o }, b: { x: b.x - uz * o, z: b.z + ux * o }, ux, uz });
  }
  if (!legs.length) return [pts[pts.length - 1]];
  const path = [legs[0].a];
  for (let i = 0; i < legs.length; i++) {
    const L = legs[i],
      N = legs[i + 1];
    if (!N) {
      // Carry the last street on past its junction, in case the destination lies beyond it.
      const len = Math.hypot(L.b.x - L.a.x, L.b.z - L.a.z);
      path.push({ x: L.a.x + L.ux * (len + extend), z: L.a.z + L.uz * (len + extend) });
      break;
    }
    // Where this leg's line meets the next one's (parallel legs just join end to start).
    const den = L.ux * N.uz - L.uz * N.ux;
    if (Math.abs(den) < 1e-3) {
      path.push(L.b);
      continue;
    }
    const t = ((N.a.x - L.a.x) * N.uz - (N.a.z - L.a.z) * N.ux) / den;
    path.push({ x: L.a.x + L.ux * t, z: L.a.z + L.uz * t });
  }
  return path;
}

/**
 * Cut a lane path at the point nearest `to`. Close enough, it stops there; otherwise it leaves
 * the lane 12 m before and pulls over to stop `reach` short of `to` (a kerbside drop is reached
 * without mounting the kerb). The path's first point (where the car is) is dropped.
 */
function finish(path, to, reach) {
  let best = Infinity,
    cut = 1,
    stop = path[path.length - 1];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    const len2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((to.x - a.x) * (b.x - a.x) + (to.z - a.z) * (b.z - a.z)) / len2));
    const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    const d = Math.hypot(p.x - to.x, p.z - to.z);
    if (d < best - 1e-6) {
      best = d;
      cut = i;
      stop = p;
    }
  }
  const out = path.slice(1, cut);
  if (best <= reach) {
    out.push(stop);
    return { path: out, best };
  }
  const a = path[cut - 1];
  const len = Math.hypot(stop.x - a.x, stop.z - a.z);
  const back = Math.min(12, len);
  if (len > 0.5)
    out.push({ x: stop.x - ((stop.x - a.x) / len) * back, z: stop.z - ((stop.z - a.z) / len) * back });
  const k = (best - reach) / best;
  out.push({ x: stop.x + (to.x - stop.x) * k, z: stop.z + (to.z - stop.z) * k });
  return { path: out, best };
}

const DEFAULTS = {
  /** Cruising speed on a straight (m/s): about 32 km/h, a careful city driver. */
  cruise: 9,
  /** Comfortable braking (m/s²) used to plan every slow-down. */
  decel: 2.6,
  /** Sideways grip it is willing to use in a corner (m/s²). */
  grip: 3.2,
  /** Slowest it takes any corner (m/s). */
  cornerMin: 3.2,
};

/** Resample a polyline every metre, with the heading and the speed each corner allows. */
function lay(points, cruise, grip, cornerMin) {
  const xs = [],
    zs = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z)));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      xs.push(a.x + ((b.x - a.x) * k) / n);
      zs.push(a.z + ((b.z - a.z) * k) / n);
    }
  }
  if (xs.length === 1) {
    xs.push(xs[0]);
    zs.push(zs[0] + 0.01);
  }
  const n = xs.length;
  const s = new Float64Array(n),
    heading = new Float64Array(n),
    allow = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1),
      b = Math.min(n - 1, i + 1);
    heading[i] = Math.atan2(xs[b] - xs[a], zs[b] - zs[a]);
  }
  // Curvature over a 6 m window: a sharp corner reads as a tight radius and gets a slow speed.
  const W = 3;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - W),
      b = Math.min(n - 1, i + W);
    const span = Math.max(1, s[b] - s[a]);
    const k = Math.abs(wrap(heading[b] - heading[a])) / span;
    allow[i] = k < 1e-3 ? cruise : Math.max(cornerMin, Math.min(cruise, Math.sqrt(grip / k)));
  }
  return { xs, zs, s, heading, allow, n, length: s[n - 1] };
}

/**
 * A driver for one car at a time. `follow(points)` starts a leg from wherever the car is;
 * `step(view)` returns the keys to hold for this frame and what the driver is reacting to.
 */
export function createDriver(options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  let road = null;
  let at = 0; // index on the resampled path
  let leg = { cruise: cfg.cruise, stop: true };
  let lastT = null;
  let wedged = 0;
  let blocked = 0;
  let reverseUntil = -Infinity;
  let passUntil = -1; // path index the pass lasts to
  let passSide = 1; // +1 pulls round on the left, −1 on the right
  let backedOut = false;
  let straightBack = false;
  /** Leaving a kerbside space across a lane: "wait" for a gap, then "go" without stopping half way. */
  let pull = "done";
  let arrived = false;

  function locate(x, z) {
    let best = Infinity,
      bi = at;
    const lo = Math.max(0, at - 4),
      hi = Math.min(road.n - 1, at + 40);
    for (let i = lo; i <= hi; i++) {
      const d = (road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2;
      if (d < best) {
        best = d;
        bi = i;
      }
    }
    at = Math.max(at, bi);
    return Math.sqrt(best);
  }

  /** Lateral shift to the left of the path at index i (passing a stopped car). */
  const shift = (i) => (i <= passUntil ? 3.3 * passSide : 0);
  const point = (i) => {
    const j = Math.min(road.n - 1, Math.max(0, i));
    const h = road.heading[j],
      o = shift(j);
    // Left of a heading (sin h, cos h) is (cos h, −sin h).
    return { x: road.xs[j] + Math.cos(h) * o, z: road.zs[j] - Math.sin(h) * o, h };
  };

  /** No moving car will come near the first stretch of the path in the next five seconds. */
  function gapToPullOut(view) {
    const me = view.car;
    const last = Math.min(road.n - 1, at + 16);
    for (const o of view.others) {
      if (o.speed < 1) continue;
      for (let tau = 0; tau <= 5; tau += 0.5) {
        const x = o.x + o.vx * tau,
          z = o.z + o.vz * tau;
        for (let j = at; j <= last; j += 2)
          if (Math.hypot(road.xs[j] - x, road.zs[j] - z) < me.halfWidth + o.halfLength + 1.5) return false;
      }
    }
    return true;
  }

  /** Is the line 3.3 m to `side` of the path (+1 left) clear of every car but `skip`, up to `until`? */
  function roomToPass(view, skip, side, until) {
    const me = view.car;
    for (let j = at; j <= until; j += 2) {
      const h = road.heading[j];
      const x = road.xs[j] + Math.cos(h) * 3.3 * side,
        z = road.zs[j] - Math.sin(h) * 3.3 * side;
      for (const o of view.others)
        if (o.id !== skip && o.speed < 2 && Math.hypot(o.x - x, o.z - z) < me.halfWidth + o.halfLength * 0.8 + 0.4)
          return false;
    }
    return true;
  }

  /** The closest thing that is, or will be, in the corridor ahead, and the speed it allows. */
  function obstacle(view, speed, look, offset) {
    const me = view.car;
    const fx = Math.sin(me.yaw),
      fz = Math.cos(me.yaw);
    let worst = null;
    const consider = (o, isCar) => {
      // Beside or behind the front bumper: braking cannot help, and a car catching up from
      // behind must not make it stop in front of that car.
      if ((o.x - me.x) * fx + (o.z - me.z) * fz < me.halfLength) return;
      // Far enough ahead to see a car coming before pulling out across its lane.
      for (const tau of [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]) {
        const ox = o.x + o.vx * tau,
          oz = o.z + o.vz * tau;
        // Nearest corridor sample to the obstacle's predicted position.
        let bj = -1,
          bd = Infinity;
        for (let j = at; j <= Math.min(road.n - 1, at + look); j++) {
          const p = point(j);
          const blend = Math.max(0, 1 - (road.s[j] - road.s[at]) / 8);
          const px = p.x + Math.cos(p.h) * offset * blend,
            pz = p.z - Math.sin(p.h) * offset * blend;
          const d = (px - ox) ** 2 + (pz - oz) ** 2;
          if (d < bd) {
            bd = d;
            bj = j;
          }
        }
        if (bj < 0) continue;
        const ahead = road.s[bj] - road.s[at];
        const h = road.heading[bj];
        const rel = isCar ? o.yaw - h : 0;
        const across = isCar
          ? Math.abs(o.halfWidth * Math.cos(rel)) + Math.abs(o.halfLength * Math.sin(rel))
          : 0.35;
        const along = isCar
          ? Math.abs(o.halfLength * Math.cos(rel)) + Math.abs(o.halfWidth * Math.sin(rel))
          : 0.35;
        const lane = me.halfWidth + across + (isCar ? 0.45 : 0.75);
        if (Math.sqrt(bd) > lane || ahead < me.halfLength * 0.5) continue;
        // A future position matters if it is there by the time we would be, or soon after: a car
        // pulling out from rest crawls across the lane it enters.
        if (tau > 0 && tau > ahead / Math.max(speed, 1) + 1.5) continue;
        const gap = ahead - me.halfLength - along;
        const toward = tau === 0 ? o.vx * Math.sin(h) + o.vz * Math.cos(h) : 0;
        const u = Math.max(0, toward);
        // Coming the other way down this lane: leave room for the ground it covers meanwhile.
        const oncoming = toward < -0.5 ? -toward * 2.5 : 0;
        const room = gap - (isCar ? 2 + 0.6 * u : 1.8) - oncoming;
        const v = room > 0 ? u + 0.85 * Math.sqrt(2 * cfg.decel * room) : Math.max(0, u + room);
        // Which side of the path it sits on (+1 left), to pull round it on the other.
        const p0 = point(bj);
        const side = Math.sign((ox - p0.x) * Math.cos(h) - (oz - p0.z) * Math.sin(h)) || 1;
        if (!worst || v < worst.speed)
          worst = { id: o.id, car: isCar, gap, speed: v, still: isCar && o.speed < 0.3, at: bj, side };
        break;
      }
    };
    for (const o of view.others) if (!o.wrecked || o.speed > 0.2) consider(o, true);
    for (const p of view.people) consider(p, false);
    return worst;
  }

  return {
    get arrived() {
      return arrived;
    },
    get remaining() {
      return road ? road.length - road.s[at] : 0;
    },
    /**
     * Start a leg along `points` (street coordinates). It begins wherever the car is, so the
     * first point need not be the car's own position. `stop` brings it to rest at the end.
     */
    follow(points, opts = {}) {
      leg = { cruise: opts.cruise ?? cfg.cruise, stop: opts.stop ?? true, points };
      pull = opts.pullOut ? "wait" : "done";
      // Laid out from the car's position at the next step.
      road = null;
      at = 0;
      wedged = blocked = 0;
      reverseUntil = -Infinity;
      passUntil = -1;
      backedOut = arrived = false;
    },
    /** Keys for this frame. `cap` limits the speed (to keep station behind a car, say). */
    step(view, opts = {}) {
      const me = view.car;
      if (!me || !leg.points) return { keys: NO_KEYS, target: 0, obstacle: null };
      if (!road) road = lay([{ x: me.x, z: me.z }, ...leg.points], leg.cruise, cfg.grip, cfg.cornerMin);
      const dt = lastT === null ? 0 : Math.max(0, Math.min(0.5, view.t - lastT));
      lastT = view.t;
      const fs = me.forwardSpeed;
      const speed = Math.abs(fs);
      const off = locate(me.x, me.z);
      // Which side of the path the car is on, so the corridor starts where the car is.
      const hp = road.heading[at];
      const side = (me.x - road.xs[at]) * Math.cos(hp) - (me.z - road.zs[at]) * Math.sin(hp);
      const offset = Math.sign(side) * Math.min(off, 4) - shift(at);
      const remaining = road.length - road.s[at];

      // Steer for a point a little way down the road.
      const lookahead = Math.max(4.5, Math.min(12, 3.5 + 0.7 * speed));
      let j = at;
      while (j < road.n - 1 && road.s[j] - road.s[at] < lookahead) j++;
      const aim = point(j);
      const err = wrap(Math.atan2(aim.x - me.x, aim.z - me.z) - me.yaw);

      // Backing out of a wedge: reverse with the wheels turned away from where it wants to go
      // (straight back out of a kerbside space, so the nose does not swing into the road).
      if (view.t < reverseUntil) {
        const turn = !straightBack;
        return {
          keys: { forward: false, back: true, left: turn && err < -0.1, right: turn && err > 0.1, handbrake: false },
          target: -2,
          obstacle: null,
        };
      }

      // How fast it may go: the leg's cruise, each corner ahead, the end of the leg, any cap.
      let target = leg.cruise;
      const reach = Math.min(road.n - 1, at + 45);
      for (let i = at; i <= reach; i++) {
        const d = Math.max(0, road.s[i] - road.s[at] - 1.5);
        target = Math.min(target, Math.sqrt(road.allow[i] ** 2 + 2 * cfg.decel * d));
      }
      if (leg.stop) target = Math.min(target, Math.sqrt(2 * cfg.decel * Math.max(0, remaining - 0.6)));
      if (opts.cap !== undefined) target = Math.min(target, Math.max(0, opts.cap));
      const look = Math.ceil(Math.max(14, Math.min(48, 6 + 1.6 * speed + speed ** 2 / (2 * cfg.decel))));
      let ob = obstacle(view, speed, look, offset);
      if (ob) target = Math.min(target, ob.speed);
      // Parked close behind a car that is not moving, at the start of a leg: back up for room to
      // pull out round it, as a driver leaving a tight kerbside space does.
      if (road.s[at] < 3 && ob && ob.car && ob.still && ob.gap < 4.5 && speed < 0.5 && !backedOut) {
        backedOut = straightBack = true;
        reverseUntil = view.t + 1.6;
      }
      // Pulling out: wait at the kerb for a gap, then commit. Stopping half way across the lane is
      // what gets a car hit, so once going it stops only for something close in front.
      if (pull === "wait" && view.t >= reverseUntil) {
        if (!gapToPullOut(view)) return { keys: { ...NO_KEYS, handbrake: true }, target: 0, obstacle: null };
        pull = "go";
      }
      if (pull === "go" && road.s[at] > 16) pull = "done";
      if (pull === "go" && ob && ob.gap > 6) {
        // Committed: what is further off gives way to a car already in the lane.
        ob = null;
        target = Math.min(leg.cruise, Math.sqrt(2 * cfg.decel * Math.max(0, remaining - 0.6)));
      }
      if (leg.stop && remaining < 0.9) target = 0;
      arrived = leg.stop && remaining < 0.9 && speed < 0.5;

      // Held up by a car that does not move: pull round it, on the side away from it (the left,
      // as traffic does, for one square in the lane). Still stuck while pulling round, or nose to
      // nose with a car that pulled up for us: back off a little and try again.
      if (ob && ob.car && ob.still && ob.speed < 0.5 && speed < 0.5 && !arrived) blocked += dt;
      else blocked = Math.max(0, blocked - dt);
      if (blocked > 2 && passUntil < at && ob) {
        blocked = 0;
        // Only a side with room: no parked or stopped car in the line it would take.
        const until = Math.min(road.n - 1, ob.at + 14);
        const side = [ob.side > 0 ? -1 : 1, ob.side > 0 ? 1 : -1].find((k) => roomToPass(view, ob.id, k, until));
        if (side) {
          passSide = side;
          passUntil = until;
        } else {
          straightBack = true;
          reverseUntil = view.t + 1.1;
        }
      } else if (blocked > 3) {
        blocked = 0;
        straightBack = true;
        reverseUntil = view.t + 1.1;
      }

      // Pressing on but going nowhere, with nothing seen in the way: wedged on something unseen.
      const pushing = target > 1.5 && fs < target - 0.15;
      if (pushing && speed < 0.3 && (!ob || ob.gap > 2.5)) wedged += dt;
      else wedged = Math.max(0, wedged - dt * 2);
      if (wedged > 1.2) {
        wedged = 0;
        straightBack = false;
        reverseUntil = view.t + 1.4;
      }

      const keys = { forward: false, back: false, left: false, right: false, handbrake: false };
      if (target < 0.25 && speed < 1) keys.handbrake = true;
      else if (fs > target + 0.6 && fs > 0.9) keys.back = true;
      else if (fs < target - 0.15) keys.forward = true;
      const dead = 0.03 + 0.01 * Math.min(speed, 8);
      if (speed > 0.3 || keys.forward) {
        keys.left = err > dead;
        keys.right = err < -dead;
      }
      return { keys, target, obstacle: ob, remaining, err };
    },
  };
}

// --- Playthrough helpers ---------------------------------------------------------------------
//
// The headless tests and the browser playtest walk and drive with the same loops. `io` adapts
// them to where the game runs: `view()` reads the street (as `readStreet` does), `hold(keys)`
// holds exactly those keys, and `step()` lets a little game time pass. Each may return a promise.
// Time limits are in game seconds (`view.t`), so a slow software-rendered browser gets the same
// allowance as a fast one.

/** Daily Bread on a live street: where Christopher walks and drives (street coordinates). */
export const DAILY_BREAD = {
  /** From Pier 9 Precinct back to the lab, along the east sidewalk. */
  precinctToLab: [
    { x: -11.5, z: 110 },
    { x: -11.5, z: 6 },
    { x: -11, z: 1.5 },
  ],
  /** Beside the research wagon's driver's door at the lab kerb. */
  wagonDoor: { x: -10.2, z: 8.4 },
  /** Out into the northbound lane behind Dawn Bread's van, then in to the kerb by the shelter. */
  tail: [
    { x: -6.5, z: 16 },
    { x: -4.2, z: 26 },
    { x: -4, z: 60 },
    { x: -4, z: 190 },
    { x: -5.5, z: 199 },
    { x: -7.9, z: 206 },
    { x: -8.2, z: 214 },
  ],
  /** Back to the lab with the traffic: round the north plaza and down the east service alley. */
  back: [
    { x: -8.2, z: 222 },
    { x: -6.5, z: 228 },
    { x: -4.4, z: 233 },
    { x: -5.2, z: 238.5 },
    { x: -9.5, z: 242.4 },
    { x: -15, z: 243.5 },
    { x: -30, z: 243.5 },
    { x: -35, z: 241.6 },
    { x: -37.6, z: 237 },
    { x: -38, z: 230 },
    { x: -38, z: -8 },
    { x: -37.6, z: -13 },
    { x: -35, z: -17.4 },
    { x: -30, z: -19 },
    { x: -15, z: -19 },
    { x: -9.5, z: -17.9 },
    { x: -5.2, z: -14 },
    { x: -4.2, z: -7 },
    { x: -6.5, z: -1 },
    { x: -8.2, z: 2.5 },
  ],
  /** Dawn Bread's second van out of its kerbside space and into the northbound lane. */
  roundsPullOut: [
    { x: 4.5, z: 30 },
    { x: -2.5, z: 40 },
    { x: -4, z: 50 },
  ],
  /** From the lab over the crossing to Dawn Bread's second van at the bakery kerb. */
  labToRoundsVan: [
    { x: -11, z: 11 },
    { x: 6.2, z: 11 },
    { x: 6.7, z: 17 },
  ],
};

/** Keep station 30 m behind Dawn Bread's van until it stops; then park freely. */
export function tailCap(view) {
  if (view.arrived || !view.van || !view.car) return undefined;
  const gap = Math.hypot(view.van.x - view.car.x, view.van.z - view.car.z);
  return Math.max(0, view.van.speed + 0.35 * (gap - 30));
}

/**
 * Walk to `to` (or until `until(view)`), giving way to cars. Resolves with the last view; throws
 * if it has not got there within `seconds` of game time.
 */
export async function walkTo(io, to, { arrive = 0.7, until, seconds = 60 } = {}) {
  let view = await io.view();
  const start = view.t;
  for (;;) {
    if (until ? until(view) : Math.hypot(view.player.x - to.x, view.player.z - to.z) < arrive) break;
    if (view.t - start > seconds) {
      await io.hold(NO_KEYS);
      throw new Error(`walk to ${to.x},${to.z} took over ${seconds} s (at ${view.player.x.toFixed(1)},${view.player.z.toFixed(1)})`);
    }
    const keys = walkKeys(view, to, until ? 0.3 : arrive);
    await io.hold(keys);
    await io.step();
    view = await io.view();
  }
  await io.hold(NO_KEYS);
  return view;
}

/**
 * Drive `path` with `driver` until it has stopped at the end (or `until(view)`). Throws after
 * `seconds` of game time, or if Christopher is no longer driving.
 */
export async function driveLeg(io, driver, path, { cap, until, seconds = 120, cruise, pullOut } = {}) {
  driver.follow(path, { cruise, pullOut });
  let view = await io.view();
  const start = view.t;
  for (;;) {
    if (!view.car) {
      await io.hold(NO_KEYS);
      throw new Error("no longer driving");
    }
    const r = driver.step(view, { cap: cap?.(view) });
    await io.hold(r.keys);
    if (until ? until(view) : driver.arrived) break;
    if (view.t - start > seconds) {
      await io.hold(NO_KEYS);
      throw new Error(
        `drive took over ${seconds} s (at ${view.car.x.toFixed(1)},${view.car.z.toFixed(1)}, ${driver.remaining.toFixed(0)} m to go)`,
      );
    }
    await io.step();
    view = await io.view();
  }
  await io.hold({ ...NO_KEYS, handbrake: true });
  return view;
}

/** A keep-right route for a car at `from` (x, z, yaw) to `to` over the street grid. */
export function streetLane(graph, clear, from, to) {
  return laneRoute(from, gridRoute(graph, from, to, clear), clear);
}
