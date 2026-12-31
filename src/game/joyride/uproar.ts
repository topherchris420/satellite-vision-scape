import { Vector3, type Object3D, type PerspectiveCamera } from "three";
import { FailureSounds } from "./sound/failures";
import { wheelBeat } from "./wheelBeat";
import { hubShift } from "./structure";
import { WHEEL } from "../vehicles/mustang/body";
import { corridor, heading, path, railSide } from "./course";
import { crankHz, drivetrain } from "./drivetrain";
import { COUPE_TIPS, type Outlet } from "./exhaust";
import type { JoyrideState, Vec } from "./model";
import { conditions, strikeClock } from "./presentation";
import { rushAt, whip } from "./speed";
import type { Landing } from "./wreckArt";
import { LandingSounds } from "./sound/landings";
import { rainOnCar } from "./sound/rain";
import { blades, bladeCentre, stroke, wipePhase } from "./blades";
import { Soundstage } from "./sound/mixer";
import {
  blast,
  aircraftSound,
  burst,
  crush,
  gearMesh,
  horn,
  jet,
  passing,
  ping,
  powertrain,
  rubberOnGlass,
  siren,
  straightSix,
  tailpipe,
  tyre,
  wind,
} from "./sound/voices";

export interface Emitters {
  readonly wiping?: boolean;
  patrol: (Object3D | null)[];
  aircraft: Object3D;
  readonly landings: readonly Landing[];
  readonly exhaust: readonly Outlet[];
}

const intake = powertrain(0);
const sirens = Array.from({ length: 4 }, (_, i) => siren(i));
const at = new Vector3();
const contact = (body: Object3D, right: number, y: number, front: number) =>
  at.set(-right, y, front).applyQuaternion(body.quaternion).add(body.position);
const ground = { radius: 10, level: 1, own: true };
const motor = { ...ground, bounce: true };
const outside = { radius: 15, level: 1, bounce: true };

/** Everything tied to a point in the world. Only the radio, music, lock and
 * score cues bypass this stage. Positions come from the interpolated frame. */
export class Uproar {
  private readonly damage = new FailureSounds();
  private readonly hub = new Vector3();
  private changes = 0;
  private readonly transmission = drivetrain();
  private readonly tips = { ...outside, axis: new Vector3() };
  private readonly turbo;
  private readonly collector;
  private readonly hornUntil = new Map<number, number>();
  private readonly strike = strikeClock();
  private readonly landingSounds = new LandingSounds();
  private readonly rain = rainOnCar();
  private bangs = 0;
  private hit = 0;
  private blasts = 0;
  private made = 0;
  private lastStrike = -1;
  private ram = -9;
  private readonly wheel;
  private readonly pass;
  private readonly hiss;
  private readonly wiper;
  private readonly rotors;
  private readonly jet;
  private readonly banks;
  private crankTime = 0;

  constructor(
    readonly stage: Soundstage,
    private readonly noise: AudioBuffer,
    private readonly emitters: Emitters,
  ) {
    this.wheel = tyre(noise);
    this.pass = passing(noise);
    this.hiss = wind(noise);
    this.wiper = rubberOnGlass(noise);
    this.rotors = aircraftSound(noise);
    this.jet = jet(noise);
    this.turbo = straightSix(noise, () => this.crankTime, true);
    this.collector = straightSix(noise, () => this.crankTime, false);
    this.banks = ([-1, 1] as const).map((side) => ({
      side,
      sound: tailpipe(side, noise, () => this.crankTime),
      tips: [0, 1].map(() => ({ ...motor, axis: new Vector3() })),
    }));
  }

  reset() {
    this.stage.reset();
    this.bangs = this.hit = this.blasts = this.made = 0;
    this.lastStrike = -1;
    this.ram = -9;
    this.changes = 0;
    this.transmission.reset();
    this.hornUntil.clear();
    this.damage.reset();
    this.landingSounds.reset();
  }

  /** Start listening here without firing every impact from the beginning of the run. */
  seek(state: JoyrideState) {
    this.reset();
    const game = state.takedown;
    this.bangs = game?.bangs.length ?? 0;
    this.hit = state.impacts.length;
    this.blasts = state.blasts.length;
    this.made = game?.made ?? 0;
    if (game?.rig) this.damage.seek(game.rig);
    for (const w of game?.wrecks ?? []) this.damage.seek(w.frame);
    this.lastStrike = this.strike(state).index;
    this.ram = game?.ram.fired ?? -9;
    this.changes = state.transmission.changes;
  }

  private own(
    r: JoyrideState,
    pace: number,
    body: Object3D,
    clips: { motor?: AudioBuffer; boost?: AudioBuffer },
    clock: number,
  ) {
    const { car, braking, boosting, drifting, water, lock } = r;
    const { stage, noise } = this;
    const speed = Math.abs(car.speed);
    const air = r.airtime > 0;
    const { rpm, load, changes, direction, age, gear } = r.transmission;
    const shifted = changes > this.changes && age < 0.24 ? direction : 0;
    this.changes = changes;
    const thrown = r.takedown?.crash;
    const hz = crankHz(rpm, !!thrown),
      gain = (thrown ? 0.22 : 1) * (0.095 + 0.195 * load);
    stage.loop("intake", contact(body, 0, 0.78, 1.31), motor, intake, {
      hz,
      gain: gain * 0.55,
      cutoff: 630 + 1850 * rpm + 630 * load,
      pace,
    });
    this.crankTime = stage.ctx.currentTime + 0.009;
    const share = 0.5 / this.emitters.exhaust.length;
    for (const { side, sound, tips } of this.banks) {
      for (const [i, [x, y, z, turn]] of this.emitters.exhaust.entries()) {
        const send = tips[i];
        send.axis.set(side * Math.sin(turn), 0, -Math.cos(turn)).applyQuaternion(body.quaternion);
        stage.loop("exhaust" + side + "." + i, contact(body, -side * x, y, z), send, sound, {
          hz,
          gain: gain * share * 1.35,
          cutoff: 310 + 770 * rpm + 820 * load,
          pace,
          clip: clips.motor,
          at: this.crankTime,
          boosting,
          boost: clips.boost,
          share,
        });
      }
    }
    // The helical mesh follows input shaft speed. The gear selector and
    // driveline take-up are separate from exhaust pressure at the rear.
    stage.loop("transaxle", contact(body, 0, 0.32, 0.08), ground, gearMesh, {
      hz: hz * (12 + gear),
      gain:
        thrown || air
          ? 0
          : Math.min(1, speed / 14) * (0.009 + 0.017 * load) * r.transmission.clutch,
      cutoff: 1600 + 1800 * load,
      pace,
    });
    if (shifted && !thrown) {
      const up = shifted > 0;
      const bite = (up ? 0.115 : 0.155) / pace;
      stage.once(contact(body, 0.06, 0.42, 0.14), ground, 0.5, (v) => {
        burst(v, noise, 3900, 940, 0.34, 0.001, 0.046, 0, "bandpass");
        ping(v, up ? 348 : 418, 175, 0.11, 0.054);
        burst(v, noise, 2050, 460, 0.46, 0.002, 0.083, 0.038 / pace);
        ping(v, up ? 135 : 164, 49, 0.31, 0.21, bite);
        burst(v, noise, 810, 145, 0.47, 0.003, 0.13, bite);
      });
      if (up && (boosting || r.acceleration > 0))
        stage.once(contact(body, -0.49, 0.29, -2.15), motor, 0.32, (v) => {
          burst(v, noise, 1430, 220, 0.39, 0.002, 0.125, 0.026);
          ping(v, 114, 41, 0.21, 0.14, 0.03);
        });
    }
    const ram = r.takedown?.ram;
    if (ram && ram.fired > this.ram) {
      this.ram = ram.fired;
      stage.once(contact(body, ram.side * 0.92, 0.3, -1.3), motor, 0.36, (v) => {
        burst(v, noise, 4600, 500, 0.36, 0.014, 0.32);
        ping(v, 139, 42, 0.17, 0.22);
      });
    }

    const weather = conditions(r.elapsed, car.s, r.takedown?.dry);
    const gravel = r.yard === "in" || r.roughRoad > 0.2;
    const sliding = Math.max(
      drifting ? 1 : 0,
      braking ? Math.min(0.62, speed / 40) : 0,
      lock,
      r.shaken > 0 ? 0.5 : 0,
    );
    const rig = thrown?.wreck.frame ?? r.takedown?.rig;
    for (let i = 0; i < 4; i++) {
      const front = i < 2,
        side = i % 2 ? 1 : -1;
      const wheel = rig?.wheels[i];
      if (wheel?.detached) continue;
      const offset = this.hub.setScalar(0);
      if (rig && wheel) hubShift(rig, wheel, offset);
      const travel = wheel ? offset.y : r.ride.hub[i] - r.ride.y;
      const p = contact(
        body,
        side * WHEEL.track - offset.x,
        0.17 + travel,
        (front ? WHEEL.frontX : WHEEL.rearX) + offset.z,
      );
      const pressure = wheel
        ? Math.min(1.6, wheel.normalLoad / 4050)
        : Math.max(0.3, 1 + r.transfer * (front ? 0.36 : -0.36) - side * car.roll * 3);
      const velocity = thrown ? thrown.wreck.body.v.length() : speed;
      const roll = air ? 0 : Math.min(1, velocity / 38) * pressure;
      const skid = thrown && wheel ? Math.min(1, wheel.slip / 7) : sliding;
      const slip = skid * roll * (1 - water * 0.68) * (front && drifting ? 0.52 : 1);
      const beat = wheel && wheelBeat(wheel);
      stage.loop("tyre" + i, p, ground, this.wheel, {
        hz: 740 + 160 * slip + i * 47 + velocity * 2,
        gain: roll * (0.026 + 0.046 * weather.rain + 0.088 * water) + slip * 0.089,
        slip: slip * (gravel ? 0.004 : 0.022),
        cutoff: gravel ? 520 : 750 + i * 56 + slip * 560 + water * 1300,
        pace,
        thump: beat?.amplitude,
        rate: beat ? beat.rate * clock : 0,
        phase: beat?.phase,
      });
    }
    // Wind grows with the square of speed, so the last 50 km/h are the loudest.
    // A lamp, a gate or a rail beside the window throws some of it back.
    const rush = rushAt(speed);
    const post = air ? 0 : whip(car.s) * rush;
    const [left, right] = corridor(car.s, car.x);
    for (const side of [-1, 1]) {
      const gap = side < 0 ? car.x - left : right - car.x;
      const wall = air ? 0 : Math.exp(-Math.max(0, gap) / 1.3) * rush;
      stage.loop("wind" + side, contact(body, side, 1.12, 0.34), ground, this.hiss, {
        gain: 0.014 + 0.155 * rush + 0.06 * post + 0.04 * wall + 0.025 * weather.rain,
        cutoff: 290 + speed * 5 + 850 * rush + 480 * post + weather.rain * 760,
        pace,
      });
    }
    if (r.scraping || r.damage > 0.55) {
      const side = railSide(car);
      stage.loop("scrape", contact(body, side * 0.94, 0.44, 1.3), motor, this.hiss, {
        gain: r.scraping ? 0.29 : 0.04,
        cutoff: r.scraping ? 2400 : 6100,
        pace,
      });
    }
    return weather.rain;
  }

  private challenger(r: JoyrideState, pace: number, dt: number) {
    const { stage, tips } = this;
    const car = r.police[0];
    const duel = r.takedown!.duel!;
    const coupe = this.emitters.patrol[0];
    if (!coupe) return;
    const pedal = car.recovery > 0 ? 0.12 : duel.boosting ? 1 : 0.79;
    const { rpm, load, shifted } = this.transmission.update(
      dt,
      car.speed,
      pedal,
      duel.airtime > 0,
      0,
    );
    const hz = 14 + 106 * rpm;
    const gain = 0.125 + 0.154 * load;
    const rate = car.tell + Number(duel.boosting);
    stage.loop("turbo", contact(coupe, 0.18, 0.76, 1.24), outside, this.turbo, {
      hz,
      gain: gain * 0.62,
      pace,
      rate,
      cutoff: 965 + rpm * 2380,
    });
    if (shifted > 0)
      stage.once(contact(coupe, 0.18, 0.76, 1.24), outside, 0.35, (v) =>
        burst(v, this.noise, 4400, 1200, 0.13, 0.013, 0.29, 0, "bandpass"),
      );
    tips.axis.set(0, 0, -1).applyQuaternion(coupe.quaternion);
    for (const side of [-1, 1])
      for (const [j, [x, y, z]] of COUPE_TIPS.entries())
        stage.loop("coupe" + side + "." + j, contact(coupe, side * x, y, z), tips, this.collector, {
          hz,
          gain: gain * 0.31,
          pace,
          rate,
          cutoff: 450 + rpm * 650 + 580 * load,
        });
  }

  private fleet(r: JoyrideState, pace: number, dt: number) {
    const { stage } = this;
    for (const [i, u] of r.police.entries()) {
      if (!u.active || Math.abs(u.s - r.car.s) > 140) continue;
      if (u.rival) {
        this.challenger(r, pace, dt);
        continue;
      }
      const heavy = r.takedown?.units[i]?.heavy;
      const body = this.emitters.patrol[i];
      stage.loop(
        "siren" + i,
        body ? contact(body, 0, 1.98, 0) : path(u.s, u.x, u.y + 1.98, at),
        { ...outside, radius: 25 },
        sirens[i],
        {
          hz: (heavy ? 735 : 875) + i * 49,
          rate: 0.38 + i * 0.19 + r.stars * 0.075 + u.tell ** 3 * 3.4,
          cutoff: 245 + i * 9,
          gain: (0.037 + 0.011 * r.stars + 0.042 * u.tell) / Math.sqrt(Math.max(1, r.stars)),
          pace,
        },
      );
      stage.loop(
        "patrol" + i,
        body ? contact(body, 0, 0.72, 1.34) : path(u.s + 1.34, u.x, u.y + 0.72, at),
        outside,
        this.pass,
        {
          hz: (heavy ? 54 : 71) + u.speed * 1.82,
          gain: 0.079 + 0.036 * u.tell,
          cutoff: 540 + u.speed * 12,
          pace,
        },
      );
    }
    for (const c of r.takedown?.civilians ?? []) {
      const ahead = c.s - r.car.s;
      if (ahead > 88 || ahead < -58) continue;
      const big = c.kind === "truck",
        s = Math.abs(c.speed);
      const p = path(c.s + (c.yaw ? -1.34 : 1.34), c.x, c.y + 0.72, at);
      stage.loop("traffic" + c.id, p, { ...outside, radius: 9, bounce: big }, this.pass, {
        hz: (big ? 47 : 75) + s * (big ? 1.5 : 2.5) + (c.id % 7),
        gain: (big ? 0.142 : 0.072) + s * 0.001,
        cutoff: 310 + 22 * s,
        pace,
      });
      if (
        c.yaw &&
        ahead >= 0 &&
        ahead < 45 &&
        Math.abs(c.x - r.car.x) < 3.5 &&
        !this.hornUntil.has(c.id) &&
        !r.takedown!.crash
      )
        this.hornUntil.set(c.id, r.elapsed + 0.79);
      const until = this.hornUntil.get(c.id);
      if (until && r.elapsed < until + 0.16)
        stage.loop("horn" + c.id, path(c.s - 2, c.x, 1.2, at), outside, horn, {
          big,
          honk: r.elapsed < until,
        });
    }
  }

  private airborne(r: JoyrideState, pace: number) {
    const { stage, noise } = this;
    const h = r.heli;
    if (h && Math.abs(h.s - r.car.s) < 210) {
      this.rotors(stage, this.emitters.aircraft.matrixWorld, h.speed, pace, 0.2);
    }
    for (const m of r.missiles)
      stage.loop("rocket" + m.id, m.p, { ...outside, radius: 16 }, this.jet, { gain: 0.54, pace });
    for (; this.blasts < r.blasts.length; this.blasts++) {
      const b = r.blasts[this.blasts];
      stage.once(path(b.s, b.x, b.y, at), { ...outside, radius: 28 }, 1.86, (v) => blast(v, noise));
    }
    const { index } = this.strike(r);
    if (index > this.lastStrike) {
      path(r.car.s, 0, 80, at);
      const angle = heading(r.car.s) + (index % 2 ? 0.34 : -0.42);
      at.x += 620 * Math.sin(angle);
      at.z -= 620 * Math.cos(angle);
      // The bolt is outside the 600 ms moving delay line. Schedule the rest.
      stage.once(at, { radius: 650, level: 1 }, 4.16, (v) => {
        const delay = 620 / 343 - 0.6;
        burst(v, noise, 1600, 95, 0.72, 0.018, 1.35, delay);
        burst(v, noise, 430, 72, 0.62, 0.24, 2.65, delay + 0.14);
      });
    }
    this.lastStrike = index;
  }

  private debris(r: JoyrideState, body: Object3D, pace: number, camera: PerspectiveCamera) {
    const { stage, noise } = this;
    const game = r.takedown;
    for (; this.hit < r.impacts.length; this.hit++) {
      const i = r.impacts[this.hit];
      const material =
        i.kind === "barricade"
          ? "wood"
          : i.kind === "crater" || i.kind === "landing"
            ? "road"
            : "steel";
      const p = contact(body, 0.94 * i.x, material === "road" ? 0.1 : 0.52, i.z * 2.12);
      stage.once(p, { ...motor, level: 0.48 + 0.52 * i.force }, 0.92, (v) =>
        crush(v, noise, i.force, material, pace),
      );
    }
    if (!game) return;
    if (game.rig)
      this.damage.play(
        stage,
        noise,
        game.rig,
        body.position,
        body.quaternion,
        camera.position,
        pace,
        true,
      );
    for (const w of game.wrecks) {
      const p = w.body.p;
      if (w.id >= this.made) {
        this.made = w.id + 1;
        if (w.burning) stage.once(p, outside, 1.85, (v) => blast(v, noise));
        else stage.once(p, outside, 0.87, (v) => crush(v, noise, 0.58, "steel", pace));
      }
      this.damage.play(stage, noise, w.frame, p, w.body.turn, camera.position, pace);
      if (p.distanceToSquared(camera.position) > 65 ** 2) continue;
      const speed = w.body.v.length();
      const dragging = w.frame.sliding && speed > 3;
      if (dragging || w.burning || (r.elapsed - w.born < 3 && !w.body.rest))
        stage.loop("wreck" + w.id, p, { radius: 10, level: 1 }, this.hiss, {
          gain: dragging ? Math.min(0.38, speed * 0.012) : w.burning ? 0.22 : 0.04,
          cutoff: dragging ? 1280 + speed * 30 : w.burning ? 275 : 3200,
          pace,
        });
    }
    // Never gate the entire pile-up by the time of a single nearby bang.
    for (; this.bangs < game.bangs.length; this.bangs++) {
      const b = game.bangs[this.bangs];
      if (b.force < 0.11 || at.copy(b.p).distanceToSquared(camera.position) > 86 ** 2) continue;
      stage.once(b.p, { ...outside, level: 0.22 + 0.47 * b.force }, 0.93, (v) =>
        crush(
          v,
          noise,
          b.force,
          b.surface === "road" || b.surface === "wood" ? b.surface : "steel",
          pace,
        ),
      );
    }
    this.landingSounds.play(stage, noise, this.emitters.landings, camera.position, pace);
  }

  update(
    r: JoyrideState,
    lapse: number,
    dt: number,
    camera: PerspectiveCamera,
    body: Object3D,
    view: string,
    clips: { motor?: AudioBuffer; boost?: AudioBuffer },
  ) {
    const pace = dt > 0 ? 0.48 + (0.52 * lapse) / dt : 1;
    this.stage.begin(r, camera, dt, view, dt > 0 ? lapse / dt : 0, body);
    const rain = this.own(r, pace, body, clips, dt > 0 ? lapse / dt : 0);
    this.fleet(r, pace, lapse);
    this.airborne(r, pace);
    this.debris(r, body, pace, camera);
    this.rain(this.stage, r, body, rain, pace);
    if (view === "Cockpit" && rain && !r.takedown?.crash && this.emitters.wiping !== false) {
      const phase = wipePhase(r.elapsed);
      for (const [i, blade] of blades.entries()) {
        bladeCentre(at, blade, stroke(phase)).applyQuaternion(body.quaternion).add(body.position);
        this.stage.loop("wiper" + i, at, ground, this.wiper, { phase, rain, pace });
      }
    }
    this.stage.end();
  }
}
