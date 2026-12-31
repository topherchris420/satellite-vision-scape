import { Vector3 } from "three";
import {
  clearanceSpeed,
  heading,
  LENGTH,
  path,
  railSide,
  RAMPS,
  rightEdge,
  SECTORS,
  sectorAt,
  SWEEP,
  YARD,
} from "@/game/joyride/course";
import { groundZero, wayOut } from "@/game/joyride/airstrike";
import { GRIND_GRACE, GRIND_SPEED } from "@/game/joyride/contacts";
import { holeAhead } from "@/game/joyride/craters";
import type { Cut } from "@/game/joyride/director";
import { FACILITY } from "@/game/joyride/facility";
import { COUNTER_TELL, RAM_COST, RAM_MIN, RAM_WAIT, ramReady } from "@/game/joyride/ram";
import type { How, JoyrideState, TakedownEvent } from "@/game/joyride/model";
import { strikeClock } from "@/game/joyride/presentation";
import type { Settings } from "@/game/joyride/settings";
import { chain, CHAIN_WINDOW, pay } from "@/game/joyride/takedown";

const ink = "#0a0e20",
  pink = "#ff2180",
  acid = "#ddff40",
  cyan = "#38edff",
  white = "#fffdf5";
const tau = Math.PI * 2;
const centre = new Vector3(),
  point = new Vector3();
const up = new Vector3(0, 1, 0);
const storm = strikeClock();

function radar(g: CanvasRenderingContext2D, state: JoyrideState) {
  const c = state.car;
  const circle = (x: number, y: number, r: number, color: string) => {
    g.beginPath();
    g.arc(x, y, r, 0, tau);
    g.fillStyle = color;
    g.fill();
  };
  g.save();
  circle(0, 0, 66, "#07091ee0");
  g.strokeStyle = "#fff9";
  g.lineWidth = 1.5;
  g.stroke();
  g.clip();
  g.fillStyle = "#c0dcff25";
  for (let i = -60; i <= 60; i += 20) {
    g.fillRect(-66, i, 132, 1);
    g.fillRect(i, -66, 1, 132);
  }
  path(c.s, 0, 0, centre);
  g.translate(-c.x * 0.7, 16);
  g.rotate(-heading(c.s));
  // The same rigid map transform as the world. Only exterior silhouettes,
  // never invented navigation lines through the reconstruction.
  g.save();
  g.scale(0.7, 0.7);
  g.translate(-centre.x, -centre.z);
  const nearby = ([x, z]: readonly number[]) =>
    Math.abs(x - centre.x) < 180 && Math.abs(z - centre.z) < 180;
  for (const { at, yaw, size } of FACILITY.buildings) {
    if (!nearby(at)) continue;
    g.save();
    g.translate(at[0], at[1]);
    g.rotate(-yaw);
    g.fillStyle = "#a3add044";
    g.fillRect(-size[0] / 2, -size[1] / 2, size[0], size[1]);
    g.restore();
  }
  for (const { at, radius } of FACILITY.domes) {
    if (!nearby(at)) continue;
    circle(at[0], at[1], radius, "#b7dfff41");
    g.strokeStyle = "#c8f0ff9c";
    g.lineWidth = 1.3;
    g.stroke();
  }
  for (const { at, radius } of FACILITY.dishes) {
    if (!nearby(at)) continue;
    circle(at[0], at[1], radius, "#9ed8ff85");
    circle(at[0], at[1], radius * 0.48, "#0c132c");
  }
  g.restore();
  function locate(s: number, x: number) {
    path(s, x, 0, point).sub(centre).multiplyScalar(0.7);
  }
  g.beginPath();
  for (let i = -80; i <= 140; i += 4) {
    locate(Math.min(c.s + i, LENGTH), 0);
    g.lineTo(point.x, point.z);
  }
  for (const [w, col] of [
    [13, "#d5dafa"],
    [11, ink],
    [2, acid],
  ] as const) {
    g.lineWidth = w;
    g.strokeStyle = col;
    g.stroke();
  }
  if (Math.abs(c.s - YARD.nose) < 230) {
    // The works yard is a second lane, so draw it as one.
    g.beginPath();
    for (let s = YARD.nose; s <= YARD.end; s += 6) {
      locate(s, (YARD.divider + Math.max(YARD.divider, rightEdge(s))) / 2);
      g.lineTo(point.x, point.z);
    }
    g.lineWidth = 3;
    g.strokeStyle = "#ffcf42";
    g.stroke();
  }
  const caller = state.police[state.playUnit];
  if (caller?.active && caller.tell > 0 && Math.abs(caller.s - c.s) < 125) {
    locate(caller.s, caller.x);
    circle(point.x, point.z, 7, white);
  }
  for (const p of [...RAMPS, ...state.police, ...state.roadblocks]) {
    if (Math.abs(p.s - c.s) > 125) continue;
    const ramp = "blockade" in p;
    if (!ramp && !p.active) continue;
    locate(p.s, p.x);
    const rival = "rival" in p && p.rival;
    circle(point.x, point.z, ramp || rival ? 4 : 3, ramp ? cyan : rival ? amber : pink);
  }
  // Traffic is a dash along its lane, amber when it is coming at you. Wrecks are crosses.
  for (const c of state.takedown?.civilians ?? []) {
    if (Math.abs(c.s - state.car.s) > 125) continue;
    locate(c.s, c.x);
    g.save();
    g.translate(point.x, point.z);
    g.rotate(heading(c.s));
    g.fillStyle = c.speed < 0 ? amber : "#cfd6ee";
    g.fillRect(-1.6, -3.4, 3.2, 6.8);
    g.restore();
  }
  for (const w of state.takedown?.wrecks ?? []) {
    if (w.kind === "mustang" || Math.abs(w.body.s - c.s) > 125) continue;
    locate(w.body.s, w.x);
    g.beginPath();
    for (const way of [1, -1]) {
      g.moveTo(point.x - 3, point.z - 3 * way);
      g.lineTo(point.x + 3, point.z + 3 * way);
    }
    g.strokeStyle = w.kind === "coupe" ? amber : "#8f93ad";
    g.lineWidth = 1.8;
    g.stroke();
  }
  for (const hole of state.craters) {
    if (Math.abs(hole.s - c.s) > 125) continue;
    locate(hole.s, hole.x);
    circle(point.x, point.z, 3.4, amber);
    circle(point.x, point.z, 1.9, ink);
  }
  for (const m of state.missiles) {
    // The marker it will hit, and the missile on its way there.
    locate(m.aim.s, m.aim.x);
    g.beginPath();
    g.arc(point.x, point.z, 5.5, 0, tau);
    g.strokeStyle = pink;
    g.lineWidth = 2;
    g.stroke();
    point.set(m.p.x, 0, m.p.z).sub(centre).multiplyScalar(0.7);
    circle(point.x, point.z, 2.6, white);
  }
  if (state.heli) {
    locate(state.heli.s, state.heli.x);
    // Keep it on the rim when it is further off than the dial reaches.
    g.save();
    g.rotate(heading(c.s));
    point.applyAxisAngle(up, -heading(c.s));
    const far = Math.hypot(point.x - c.x * 0.7, point.z + 16);
    const fit = Math.min(1, 57 / Math.max(1, far));
    g.translate(c.x * 0.7 + (point.x - c.x * 0.7) * fit, -16 + (point.z + 16) * fit);
    g.rotate(state.elapsed * 9);
    g.strokeStyle = state.heli.tell > 0 ? pink : cyan;
    g.lineWidth = 2.6;
    for (let i = 0; i < 2; i++) {
      g.rotate(Math.PI / 2);
      g.beginPath();
      g.moveTo(-8, 0);
      g.lineTo(8, 0);
      g.stroke();
    }
    g.restore();
  }
  g.restore();
  g.beginPath();
  g.moveTo(0, 7);
  g.lineTo(6, 23);
  g.lineTo(0, 20);
  g.lineTo(-6, 23);
  g.closePath();
  g.strokeStyle = ink;
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = white;
  g.fill();
}

type Message = [text: string, color: string, detail?: string];
const amber = "#ffcf42";
const word = (side: number) => (side < 0 ? "LEFT" : "RIGHT");

export function duelGap(r: JoyrideState) {
  const delta = r.car.s - r.police[0].s;
  if (Math.abs(delta) < 0.5) return "Level";
  return Math.round(Math.abs(delta)) + (delta > 0 ? " m ahead" : " m behind");
}

/** The move being signalled now, and which way it comes from or leaves open. */
export function threat(r: JoyrideState) {
  const unit = r.police[r.playUnit];
  if (r.play === "none" || !unit?.active || unit.tell <= 0.05 || unit.lunge < 0) return null;
  const from = Math.sign(unit.x - r.car.x) || 1;
  return { play: r.play, tell: unit.tell, from, open: r.play === "ram" ? -from : r.boxOpen };
}

/** What the helicopter is doing to you now, and the way off the marker once there is one. */
export function strike(r: JoyrideState) {
  if (!r.heli || r.heli.tell <= 0) return null;
  const from = r.heli.s < r.car.s ? "behind" : "ahead";
  const out = wayOut(r);
  if (!out) return r.heli.rounds > 0 ? { from, tell: r.heli.tell, open: 0, ttg: Infinity } : null;
  // Once you are clear of the marker there is nothing left to say.
  const { aim } = groundZero(r)!;
  const clear = Math.abs(r.car.x - aim.x) > 3.6;
  return { from, tell: 1, open: out.open, ttg: out.ttg, clear };
}

export const HOWS: Record<How, string> = {
  counter: "Counter ram",
  spin: "Quarter panel spin",
  rail: "Into the rail",
  slam: "Slammed",
  shunt: "From behind",
  traffic: "Into traffic",
  roadblock: "Into their own roadblock",
  ramp: "Off the ramp",
  stomp: "Landed on",
  pileup: "Pile-up",
  missile: "By their own missile",
  revenge: "With your own wreck",
};
const CHAINS = ["TAKEDOWN", "DOUBLE TAKEDOWN", "TRIPLE TAKEDOWN"];
const chained = (links: number) => CHAINS[links - 1] ?? "TAKEDOWN   ×" + links;
const earned = ({ how, chain, bonus }: TakedownEvent) =>
  HOWS[how] + "   +$" + pay(how, chain) + (bonus ? "   +" + bonus + " s" : "");

/** `slow` is whether nitrous slows time in a crash. */
export function prompt(r: JoyrideState, slow = false): Message {
  const recent = (t: number, d: number) => t >= 0 && r.elapsed - t < d;
  const { s, x, speed } = r.car;
  const game = r.takedown;
  if (
    game &&
    r.scraping &&
    game.railTime > 0.18 &&
    speed > GRIND_SPEED &&
    r.elapsed > game.shield
  ) {
    const leaving = word(-railSide(r.car));
    return ["STEER " + leaving, game.railTime > GRIND_GRACE ? pink : amber, "Rail damage"];
  }
  const won = game?.log.at(-1);
  // When the camera hands back control of the view, don't let the reward
  // banner cover the next counter or the way off a missile marker.
  if (
    won &&
    recent(won.t, game!.crash ? 0.6 : 1.25) &&
    (game!.crash || (!threat(r) && !strike(r)))
  )
    return [won.rival ? "RIVAL DOWN" : chained(won.chain), won.rival ? amber : acid, earned(won)];
  if (game?.crash)
    return ["CRASHED", pink, "Steer into a cruiser" + (slow ? ". Hold nitro to slow time" : "")];
  if (r.capture > 0.05) {
    if (Math.abs(x) > 6 && s < YARD.start) return ["STEER " + word(-x), pink];
    return ["FLOOR IT!", pink];
  }
  if (recent(r.lastStruck, 0.95)) return ["DIRECT HIT", pink];
  const lock = strike(r);
  if (lock?.open)
    return lock.clear
      ? ["INCOMING", pink, "Hold " + word(lock.open)]
      : ["INCOMING", pink, "Swerve " + word(lock.open)];
  if (recent(r.lastCrash, 0.78)) return ["IMPACT", pink];
  if (lock) return ["MISSILE LOCK", pink, "Air One is " + lock.from];
  if (game?.releaseNitro && recent(game.lastRecovery, 1.5))
    return ["RELEASE NITRO", cyan, "Press again to boost"];
  if (r.airtime > 0) return ["AIR TIME   " + r.airtime.toFixed(2) + " s", acid];
  const danger = threat(r);
  if (danger?.play === "ram")
    return ["RAM FROM " + word(danger.from), pink, "Brake or swerve " + word(danger.open)];
  if (danger?.play === "box")
    return ["BOXED IN", pink, "Gap " + word(danger.open) + ", or nitro through"];
  if (danger) return ["CUTTING ACROSS", pink, "Go " + word(danger.open)];
  if (recent(r.lastEvaded, 1)) return ["MISSILE DODGED   +400", acid];
  if (game && recent(game.lastBreach, 1.2)) return ["ROADBLOCK BREACHED", acid];
  if (game && recent(game.lastNear, 0.7)) return ["NEAR MISS", acid];
  if (game && game.oncomingNow > 30)
    return ["ONCOMING   " + Math.floor(game.oncomingNow) + " M", amber];
  const hole = holeAhead(r);
  if (hole)
    return ["CRATER   " + Math.ceil(hole.s - s) + " M", amber, "Keep " + word(roundHole(r, hole))];
  if (recent(r.lastClear, 1.65)) return ["CLEARED   +2,500", acid];
  if (recent(r.lastSweep, 1.5)) return ["BIG SWEEP   +1,500", acid];
  if (recent(r.lastYard, 1.5)) return ["YARD CUT   +1,500", acid];
  if (recent(r.lastBreak, 1)) return ["BLOCK BROKEN   +600", acid];
  if (recent(r.lastDodge, 1)) return ["DODGED   +400", acid];
  if (recent(r.lastThread, 1.2)) return ["THREADED   +750", acid];
  if (recent(r.lastSmash, 0.58)) return ["SMASH   +500", amber];
  if (r.lastSweep < 0 && s > SWEEP.start && s < SWEEP.end)
    return [
      "SLIDE   " + Math.floor(r.sweep) + " / " + SWEEP.target + " M",
      r.sweep ? acid : cyan,
      r.sweep ? undefined : "Hold a hard turn",
    ];
  if (r.drifting || (r.combo > 0 && recent(r.lastDrift, 0.32)))
    return ["DRIFT   " + Math.floor(r.driftMeters) + " M   ×" + r.combo, acid];
  const ramp = RAMPS.find((p) => p.s > s && p.s - s < 160);
  if (ramp) {
    const line = ramp.x - x;
    const hint =
      Math.abs(line) < ramp.width * 0.36
        ? speed < clearanceSpeed(ramp) + 1
          ? "BOOST"
          : "JUMP"
        : "MOVE " + word(line);
    return [hint + "    " + Math.ceil(ramp.s - s) + " M", cyan];
  }
  if (game?.rush && r.elapsed < 1.5) return ["DOME RUSH", acid, "Ram a cruiser to buy time"];
  if (game?.duel && r.elapsed < 3) return ["DUEL", amber, "Beat the gold coupé to the line"];
  if (s > YARD.start - 45 && s < YARD.nose - 6)
    return ["YARD CUT   " + Math.ceil(YARD.nose - s) + " M", amber, "Keep right for the short way"];
  if (LENGTH - s < 240) return ["FINISH   " + Math.ceil(LENGTH - s) + " M", acid];
  if (recent(r.lastTag, 0.65)) return ["SIDESWIPE", pink];
  const sector = sectorAt(s);
  if (sector && s - SECTORS[sector].from < 105)
    return [
      game?.dry && sector === 2 ? "LAST STRETCH" : SECTORS[sector].name.toUpperCase(),
      white,
      "Act " + (sector + 1) + " of 3",
    ];
  if (r.boosting) return ["NITRO", cyan];
  if (r.stars === 0) return ["LOST THE TAIL", acid];
  if (r.elapsed < 3) return [game ? "WRECK THE PATROL" : "LOSE THE TAIL", acid];
  return ["", white];
}

/** The side of a hole with road left on it. */
function roundHole(r: JoyrideState, hole: { x: number; radius: number }) {
  const side = Math.sign(r.car.x - hole.x) || (hole.x > 0 ? -1 : 1);
  return Math.abs(hole.x + side * (hole.radius + 1.6)) < 6.6 ? side : -side;
}

/** What the tyres are doing, in a word, when it is not simply gripping. */
function surface(r: JoyrideState): [string, string] | null {
  if (r.airtime > 0) return null;
  if (r.load < 0.4) return ["NO GRIP", pink];
  if (r.lock > 0.35) return ["LOCKED", pink];
  if (r.roughRoad > 0.15) return ["RUBBLE", amber];
  if (r.water > 0.15) return ["WATER", cyan];
  if (r.yard === "in") return ["LOOSE", amber];
  if (r.drifting) return ["SLIDE", acid];
  return null;
}

export interface Readout {
  /** On-screen pedals are showing, so the instruments sit above them. */
  touch: boolean;
  pad?: boolean;
  view: string;
  fps?: number;
  /** Seconds behind (positive) or ahead of the best run here. */
  gap?: number;
  /** Whose run the gap is to, when it is not your own. */
  rival?: string;
  /** The camera has left the car. */
  cut?: Cut | null;
  /** The lesson takes the place of the race clock, rewards and instructions. */
  practice?: boolean;
  settings: Pick<Settings, "hud" | "contrast" | "captions" | "motion">;
}

/** Native pixel HUD independent of the adaptive 3D drawing buffer. */
export function instruments(
  canvas: HTMLCanvasElement,
  r: JoyrideState,
  { touch, pad, view, fps, gap, rival, cut, practice, settings }: Readout,
) {
  const g = canvas.getContext("2d");
  if (!g) return;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const dpr = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const small = w < 680,
    short = h < 500;
  const margin = small ? 13 : short ? 18 : 32;
  // A larger HUD stops growing where its two halves would meet.
  const size = Math.min(
    settings.hud * Math.min(1.35, Math.max(0.68, Math.min(w / 1060, h / 680))),
    (w - margin * 2) / 372,
    h / 400,
  );
  const solid = "#07091ef2";
  const top = short ? 12 : small ? 18 : 28;
  const text = (
    value: string,
    x: number,
    y: number,
    px: number,
    col = white,
    alignment: CanvasTextAlign = "center",
  ) => {
    g.font = px + "px JoyRace, sans-serif";
    g.textAlign = alignment;
    g.fillStyle = col;
    g.fillText(value, x, y);
  };

  const engine = r.transmission;
  if (cut === "takedown") {
    // The hit has the screen to itself: black above and below, and its name.
    const bar = Math.round(h * 0.085);
    g.fillStyle = "#05060f";
    g.fillRect(0, 0, w, bar);
    g.fillRect(0, h - bar, w, bar);
    const won = r.takedown!.log.at(-1)!;
    const title = won.rival ? "RIVAL DOWN" : chained(won.chain);
    // Leave the impact in view and keep both lines clear of the pedals.
    const reserved = touch ? (short ? 94 : w <= 560 ? 166 : 126) : bar + 14;
    const px = Math.min(96, w * 0.09, h * (touch ? 0.12 : 0.145));
    const sub = Math.max(16, px * 0.39);
    const reward = earned(won);
    g.save();
    g.translate(w * 0.055, h - reserved - sub * 1.3);
    g.transform(1, -0.05, -0.16, 1, 0, 0);
    g.font = px + "px JoyRace, sans-serif";
    const wide = g.measureText(title).width;
    g.font = sub + "px JoyRace, sans-serif";
    const band = g.measureText(reward).width + sub * 0.95;
    const fit = Math.min(1, (w * 0.85) / Math.max(wide, band));
    g.scale(fit, fit);
    g.fillStyle = solid;
    g.fillRect(0, sub * 0.22, band, sub * 1.32);
    g.shadowColor = "#080618cd";
    g.shadowBlur = px * 0.12;
    text(title, px * 0.045, px * 0.06, px, pink, "left");
    g.shadowBlur = 0;
    text(title, 0, 0, px, acid, "left");
    text(reward, sub * 0.45, sub * 1.24, sub, white, "left");
    g.restore();
    return;
  }
  const shade = g.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "#07041dbb");
  shade.addColorStop(0.27, "#07041d00");
  shade.addColorStop(0.66, "#07041d00");
  shade.addColorStop(1, "#07041dcc");
  g.fillStyle = shade;
  g.fillRect(0, 0, w, h);
  const game = r.takedown;
  const ramKey = (side: number) =>
    touch ? "RAM " + word(side) : pad ? "RS " + word(side) : side < 0 ? "Q" : "E";
  const buttons = touch ? "READY" : pad ? "RS" : "Q / E";
  const ready = ramReady(r);
  if (!practice) {
    g.save();
    g.translate(margin, top);
    g.scale(size, size);
    if (settings.contrast) {
      g.fillStyle = solid;
      g.fillRect(-10, -10, 184, gap !== undefined || fps !== undefined ? 132 : 110);
    }
    const start = r.takedown?.rush ? YARD.start : 0;
    const progress = Math.max(0, (r.car.s - start) / (LENGTH - start));
    const t = Math.ceil(Math.max(0, r.limit - r.elapsed) * 10);
    const clock =
      Math.floor(t / 600) + ":" + String(Math.floor(t / 10) % 60).padStart(2, "0") + "." + (t % 10);
    const prize = r.takedown?.log.at(-1);
    const added = prize?.bonus && r.elapsed - prize.t < 0.85;
    text(clock, 0, 30, 39, added ? acid : t <= (r.takedown?.rush ? 65 : 120) ? pink : white, "left");
    const duel = r.takedown?.duel;
    const place = r.car.s >= r.police[0].s ? "1 / 2" : "2 / 2";
    text(duel ? place : Math.round(progress * 100) + "%", 164, 28, 24, acid, "right");
    g.fillStyle = "#fff5";
    g.fillRect(0, 38, 164, 5);
    g.fillStyle = acid;
    g.fillRect(0, 38, 164 * progress, 5);
    if (duel) {
      const x = Math.max(0, Math.min(1, r.police[0].s / LENGTH)) * 164;
      g.fillStyle = ink;
      g.fillRect(x - 3.5, 33, 7, 14);
      g.fillStyle = amber;
      g.fillRect(x - 2, 34, 4, 12);
    }
    const downs = r.takedown?.log.length;
    text(
      duel
        ? duelGap(r).toUpperCase()
        : downs === undefined
          ? "JUMPS   " + r.jumps + " / 3"
          : "TAKEDOWNS   " + downs,
      0,
      65,
      18,
      duel ? amber : white,
      "left",
    );
    text(view.toUpperCase(), 164, 65, 18, cyan, "right");
    // Bodywork empties as the car takes hits. Notches keep it readable without the colour.
    const body = 1 - r.damage;
    for (let i = 0; i < 10; i++) {
      g.fillStyle = i < body * 10 - 0.05 ? (body < 0.45 ? pink : white) : "#ffffff3d";
      g.fillRect(62 + i * 10.3, 77, 8, 7);
    }
    text("BODY", 0, 86, 18, white, "left");
    if (gap !== undefined)
      text(
        (rival ? rival.toUpperCase() : "BEST RUN") +
          "  " +
          (gap < 0 ? "−" : "+") +
          Math.abs(gap).toFixed(2) +
          " s",
        0,
        108,
        18,
        cyan,
        "left",
      );
    if (fps !== undefined)
      text(
        (fps ? fps.toFixed(1) : "···") + " FPS",
        gap === undefined ? 0 : 164,
        gap === undefined ? 108 : 128,
        17,
        cyan,
        gap === undefined ? "left" : "right",
      );
    g.restore();
    g.save();
    g.translate(w - margin, top);
    g.scale(size, size);
    if (settings.contrast) {
      g.fillStyle = solid;
      g.fillRect(-166, -10, 176, r.takedown ? 130 : 96);
    }
    for (let j = 0; j < 5; j++) {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i * tau) / 10,
          rad = i % 2 ? 6 : 14;
        g.lineTo(-142 + j * 32 + Math.sin(a) * rad, 14 - Math.cos(a) * rad);
      }
      g.closePath();
      g.fillStyle = j < r.stars ? pink : "#0e0b2277";
      g.fill();
      g.strokeStyle = j < r.stars ? "#ff9dc3" : "#ffffff90";
      g.lineWidth = 1.2;
      g.stroke();
    }
    text(Math.floor(r.score).toLocaleString("en-US") + " PTS", 0, 53, 27, white, "right");
    text(
      r.takedown
        ? "$" + r.takedown.cash.toLocaleString("en-US")
        : "DRIFT  " + Math.floor(r.driftPoints).toLocaleString("en-US"),
      0,
      r.takedown ? 79 : 75,
      r.takedown ? 24 : 18,
      acid,
      "right",
    );
    if (game) {
      const links = chain(r);
      const last = game.log.at(-1);
      if (last && links) {
        const remaining = 1 - (r.elapsed - last.t) / CHAIN_WINDOW;
        text("CHAIN  ×" + links, -158, 78, 18, remaining < 0.2 ? amber : white, "left");
        g.fillStyle = "#ffffff36";
        g.fillRect(-158, 85, 158, 3);
        g.fillStyle = remaining < 0.2 ? amber : acid;
        g.fillRect(-158, 85, 158 * remaining, 3);
      }
      const status = ready
        ? (game.crash ? "WRECK KICK" : "SIDE RAM") + "   " + buttons
        : game.crash?.kicked
          ? "KICK SPENT"
          : r.nitro < RAM_COST
            ? "RAM   LOW NITRO"
            : r.car.speed < RAM_MIN
              ? "RAM   58 KM/H"
              : r.airtime || r.ramp >= 0
                ? "RAM   IN AIR"
                : "RAM   CHARGING";
      text(status, 0, 108, 17, ready ? cyan : "#dee3ea", "right");
      g.fillStyle = ready ? cyan : "#ffffff78";
      g.fillRect(
        -110,
        113,
        ready ? 110 : 110 * Math.min(1, r.nitro / RAM_COST, (r.elapsed - game.ram.fired) / RAM_WAIT),
        2,
      );
    }
    g.restore();
  }

  const patrol = threat(r);
  const air = strike(r);
  // A missile outranks a cruiser. It has no side it comes from, only a way out.
  const danger = air?.open
    ? { play: "air", tell: 1 - air.ttg / 1.4, from: 0, open: air.open }
    : patrol;
  if (danger) {
    // Colour, shape and side all say the same thing: solid wedges come at you, open arrows lead out.
    const reach = Math.min(230 * size, w * 0.37);
    const wedge = (side: number, way: number, color: string, filled: boolean) => {
      g.save();
      g.translate(w / 2 + side * reach, h * 0.52);
      g.scale(size, size);
      for (let i = 0; i < 3; i++) {
        const on = danger.tell * 3 > (way === side ? i : 2 - i);
        const at = (i - 1) * 20;
        g.beginPath();
        g.moveTo(at - way * 8, -24);
        g.lineTo(at + way * 9, 0);
        g.lineTo(at - way * 8, 24);
        if (filled) g.closePath();
        g.lineJoin = "round";
        g.lineWidth = filled ? 3 : settings.contrast ? 7 : 5;
        g.strokeStyle = filled ? ink : on ? color : color + "55";
        if (!filled) {
          g.save();
          g.lineWidth = settings.contrast ? 12 : 8;
          g.strokeStyle = ink;
          g.stroke();
          g.restore();
        }
        if (filled) {
          g.fillStyle = on ? color : color + "44";
          g.fill();
        }
        g.stroke();
      }
      g.restore();
    };
    if (danger.play === "ram" || danger.play === "cut")
      wedge(danger.from, -danger.from, r.police[r.playUnit]?.rival ? amber : pink, true);
    if (!practice) wedge(danger.open, danger.open, acid, false);
  }

  let [msg, col, detail] = prompt(r, settings.motion === "full");
  if (game && ready && msg === "CRASHED") {
    detail = "Kick the wreck   " + buttons + "   ·   Steer for revenge";
  } else if (game && ready && patrol?.play === "ram" && msg.startsWith("RAM FROM")) {
    detail = "Counter   " + ramKey(patrol.from) + "    or dodge " + word(patrol.open);
    if (patrol.tell >= COUNTER_TELL) {
      msg = "COUNTER NOW   " + ramKey(patrol.from);
      detail = "Or dodge " + word(patrol.open);
      col = acid;
    }
  } else if (game && msg === "WRECK THE PATROL") {
    detail = buttons + "   ·   Ram left or right";
  }
  if (!practice && msg) {
    g.save();
    g.translate(
      w / 2,
      top + (small || (touch && w >= 561) ? (w < 420 ? 145 : 128) : short ? 60 : 40) * size,
    );
    g.scale(size, size);
    g.font = "30px JoyRace, sans-serif";
    let half = Math.max(119, g.measureText(msg).width / 2 + 22);
    if (detail) {
      g.font = "19px JoyRace, sans-serif";
      half = Math.max(half, g.measureText(detail).width / 2 + 22);
    }
    const fit = Math.min(1, (w - 20) / ((2 * half + 20) * size));
    g.scale(fit, fit);
    const tall = detail ? 70 : 47;
    g.transform(1, 0, -0.2, 1, 0, 0);
    g.fillStyle = settings.contrast ? "#07091e" : "#08091ee8";
    g.fillRect(-half, -25, half * 2, tall);
    g.fillStyle = col;
    g.fillRect(-half - 1, -25, 5, tall);
    if (r.capture > 0) {
      g.fillStyle = pink;
      g.fillRect(-half, tall - 25, half * 2 * r.capture, 5);
    }
    g.transform(1, 0, 0.2, 1, 0, 0);
    text(msg, 0, 10, 30, col);
    if (detail) text(detail, 0, 34, 19);
    g.restore();
  }

  const bottom = touch ? (short ? 80 : 112) : 20;
  // On a narrow phone the pause and camera buttons sit between the two dials.
  const dial =
    touch && short ? 0.49 : touch && w <= 560 ? Math.min(size, (w / 2 - 66 - margin) / 150) : size;
  g.save();
  g.translate(margin + 66 * dial, h - bottom - 66 * dial);
  g.scale(dial, dial);
  radar(g, r);
  g.restore();
  g.save();
  g.translate(w - margin - 76 * dial, h - bottom - 67 * dial);
  g.scale(dial, dial);
  const speed = Math.round(r.car.speed * 3.6);
  g.beginPath();
  g.arc(0, 0, 74, 0, tau);
  g.fillStyle = settings.contrast ? solid : "#0a0e2099";
  g.fill();
  const tyres = surface(r);
  if (tyres) text(tyres[0], 0, -36, 17, tyres[1]);
  // The revs run round the outside and the tank round the inside, blue to red as in the car.
  const from = Math.PI * 0.75,
    sweep = Math.PI * 1.5;
  const ring = (radius: number, wide: number, color: string, a: number, b: number) => {
    if (b <= a) return;
    g.beginPath();
    g.arc(0, 0, radius, from + sweep * a, from + sweep * b);
    g.lineWidth = wide;
    g.strokeStyle = color;
    g.stroke();
  };
  const rpm = Math.min(1, engine.rpm);
  ring(69, 7, "#fff3", 0, 0.82);
  ring(69, 7, pink + "66", 0.83, 1);
  ring(69, 7, white, 0, Math.min(rpm, 0.82));
  ring(69, 7, pink, 0.83, rpm);
  for (let i = 0; i < 12; i++) {
    const on = i * 100 < r.nitro * 12;
    ring(
      58,
      6,
      on ? (r.boosting ? white : cyan) : "#b0daff30",
      i / 12 + 0.008,
      (i + 1) / 12 - 0.008,
    );
  }
  text(String(speed), 0, 17, 62);
  text("KM/H", -9, 37, 16, white, "center");
  text(String(engine.gear), 21, 38, 21, acid, "center");
  const held = game?.releaseNitro && !game.crash;
  text(held ? "RELEASE" : "NITRO", 0, 64, 16, held ? amber : cyan);
  g.restore();
  const { age } = storm(r);
  const caption = !settings.captions
    ? ""
    : r.elapsed < 2.2
      ? "Dispatch, the Mustang’s back."
      : r.jumps === 1 && r.elapsed - r.lastClear < 1.86
        ? "Did he just jump us?"
        : age > 0.3 && age < 1.7
          ? "[Thunder]"
          : r.heli && r.heli.fired === 0 && r.heli.tell > 0
            ? "Air One has a clean lock."
            : r.struck === 1 && r.elapsed - r.lastStruck < 1.8
              ? "Good hit. He’s still rolling."
              : air && !air.open
                ? "[Missile lock tone]"
                : r.blasts.length && r.elapsed - r.blasts[r.blasts.length - 1].t < 1.1
                  ? "[Explosion]"
                  : "";
  if (caption) {
    const fs = Math.min(22, Math.max(15, 20 * size)),
      y = h - bottom - (small && !short ? 118 : touch ? 16 : Math.max(61, h * 0.03 + 42));
    g.font = fs + "px JoyRace, sans-serif";
    const len = g.measureText(caption).width + 26;
    g.fillStyle = "#090b21ed";
    g.fillRect((w - len) / 2, y - fs, len, fs + 13);
    g.fillStyle = cyan;
    g.fillRect((w - len) / 2, y - fs, 3, fs + 13);
    text(caption, w / 2, y + 1, fs);
  }
}
