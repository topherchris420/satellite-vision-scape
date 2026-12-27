import { Vector3 } from "three";
import { heading, LENGTH, path, RAMPS } from "@/game/joyride/course";
import type { JoyrideState } from "@/game/joyride/model";
import { LIMIT } from "@/game/joyride/simulation";

const ink = "#0a0e20",
  pink = "#ff2180",
  acid = "#ddff40",
  cyan = "#38edff",
  white = "#fffdf5";
const tau = Math.PI * 2;
const centre = new Vector3(),
  point = new Vector3();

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
  for (const p of [...RAMPS, ...state.police, ...state.roadblocks]) {
    if (Math.abs(p.s - c.s) > 125) continue;
    const ramp = "blockade" in p;
    if (!ramp && !p.active) continue;
    locate(p.s, p.x);
    circle(point.x, point.z, ramp ? 4 : 3, ramp ? cyan : pink);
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

function prompt(r: JoyrideState): [string, string] {
  const recent = (t: number, d: number) => t >= 0 && r.elapsed - t < d;
  if (r.capture > 0.05) {
    if (Math.abs(r.car.x) > 6) return [r.car.x < 0 ? "STEER RIGHT" : "STEER LEFT", pink];
    return ["FLOOR IT!", pink];
  }
  if (recent(r.lastCrash, 0.78)) return ["IMPACT", pink];
  if (r.airtime > 0) return ["AIR TIME   " + r.airtime.toFixed(2) + " s", acid];
  if (recent(r.lastClear, 1.65)) return ["CLEARED   +2,500", acid];
  if (recent(r.lastSmash, 0.58)) return ["SMASH   +500", "#ffcf42"];
  if (r.drifting || (r.combo > 0 && recent(r.lastDrift, 0.32)))
    return ["DRIFT   " + Math.floor(r.driftMeters) + " M   ×" + r.combo, acid];
  const ramp = RAMPS.find((p) => p.s > r.car.s && p.s - r.car.s < 160);
  if (ramp) {
    const line = ramp.x - r.car.x;
    const hint =
      Math.abs(line) < ramp.width * 0.36
        ? r.car.speed < 35
          ? "BOOST"
          : "JUMP"
        : line > 0
          ? "MOVE RIGHT"
          : "MOVE LEFT";
    return [hint + "    " + Math.ceil(ramp.s - r.car.s) + " M", cyan];
  }
  if (LENGTH - r.car.s < 240) return ["FINISH   " + Math.ceil(LENGTH - r.car.s) + " M", acid];
  if (r.boosting) return ["NITRO", cyan];
  if (recent(r.lastTag, 0.65)) return ["SIDESWIPE", pink];
  if (r.stars === 0) return ["LOST THE TAIL", acid];
  if (r.elapsed < 3) return ["LOSE THE TAIL", acid];
  return ["", white];
}

/** Native pixel HUD independent of the adaptive 3D drawing buffer. */
export function instruments(
  canvas: HTMLCanvasElement,
  r: JoyrideState,
  touch: boolean,
  view = "Chase",
  fps?: number,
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
  const size = Math.min(1.35, Math.max(0.68, Math.min(w / 1060, h / 680)));
  const margin = small ? 13 : short ? 18 : 32;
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

  const shade = g.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "#07041dbb");
  shade.addColorStop(0.27, "#07041d00");
  shade.addColorStop(0.66, "#07041d00");
  shade.addColorStop(1, "#07041dcc");
  g.fillStyle = shade;
  g.fillRect(0, 0, w, h);
  g.save();
  g.translate(margin, top);
  g.scale(size, size);
  const t = Math.ceil(Math.max(0, LIMIT - r.elapsed) * 10);
  const clock =
    Math.floor(t / 600) + ":" + String(Math.floor(t / 10) % 60).padStart(2, "0") + "." + (t % 10);
  text(clock, 0, 30, 39, t <= 120 ? pink : white, "left");
  text(Math.round((r.car.s / LENGTH) * 100) + "%", 164, 28, 24, acid, "right");
  g.fillStyle = "#fff5";
  g.fillRect(0, 38, 164, 5);
  g.fillStyle = acid;
  g.fillRect(0, 38, (164 * r.car.s) / LENGTH, 5);
  text("JUMPS   " + r.jumps + " / 3", 0, 65, 18, white, "left");
  text(view.toUpperCase(), 164, 65, 18, cyan, "right");
  if (fps !== undefined) text((fps ? fps.toFixed(1) : "···") + " FPS", 0, 87, 17, cyan, "left");
  g.restore();
  g.save();
  g.translate(w - margin, top);
  g.scale(size, size);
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
  text("DRIFT  " + Math.floor(r.driftPoints).toLocaleString("en-US"), 0, 75, 18, acid, "right");
  g.restore();

  const [msg, col] = prompt(r);
  if (msg) {
    g.save();
    g.translate(
      w / 2,
      top + (small || (touch && w >= 561) ? (w < 420 ? 122 : 105) : short ? 60 : 40) * size,
    );
    g.scale(size, size);
    g.transform(1, 0, -0.2, 1, 0, 0);
    g.fillStyle = "#08091ee8";
    g.fillRect(-119, -25, 238, 47);
    g.fillStyle = col;
    g.fillRect(-120, -25, 5, 47);
    if (r.capture > 0) {
      g.fillStyle = pink;
      g.fillRect(-119, 22, 238 * r.capture, 5);
    }
    g.transform(1, 0, 0.2, 1, 0, 0);
    text(msg, 0, 10, 30, col);
    g.restore();
  }

  const bottom = touch ? (short ? 80 : 112) : 20;
  const dial = touch && short ? 0.49 : size;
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
  g.fillStyle = "#0a0e2099";
  g.fill();
  for (let i = 0; i < 47; i++) {
    g.save();
    g.rotate((i / 46 - 0.5) * 4.55);
    g.fillStyle = i / 46 > speed / 220 ? "#fff5" : r.boosting ? cyan : i > 37 ? pink : white;
    g.fillRect(-1.5, -73, 3, i % 5 === 0 ? 11 : 7);
    g.restore();
  }
  text(String(speed), 0, 15, 67);
  text("KM/H", 0, 36, 17);
  for (let i = 0; i < 12; i++) {
    g.fillStyle = i * 100 < r.nitro * 12 ? cyan : "#b0daff42";
    g.fillRect(-58 + i * 10, 48, 8, 6);
  }
  text("NITRO", 0, 70, 16, cyan);
  g.restore();
  const caption =
    r.elapsed < 2.2
      ? "Dispatch, the white Mustang’s back."
      : r.jumps === 1 && r.elapsed - r.lastClear < 1.86
        ? "Did he just jump us?"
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
