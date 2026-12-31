import * as fixed from "./deterministic";
// Road speed in m/s at the top of each ratio. All timing is in simulation seconds.
const TOPS = [13, 22, 31, 41, 52, 66];
const revs = (speed: number, gear: number) => 0.16 + 0.8 * Math.min(1.08, speed / TOPS[gear - 1]);

export function transmission(speed = 0) {
  let gear = 1;
  while (gear < TOPS.length && speed > TOPS[gear - 1] * 0.97) gear++;
  return { gear, rpm: revs(speed, gear), load: 0, clutch: 1, age: 1, direction: 0, changes: 0 };
}
export type Transmission = ReturnType<typeof transmission>;

/** Shaft frequency at the crank, shared by the mechanical tachometer
 * and the intake, exhaust and transmission sources. */
export function crankHz(rpm: number, crashed: boolean) {
  return crashed ? 15 : Math.max(13, 117 * rpm - 5.5);
}

/** Disengage under load, synchronise shaft speeds, then take up drive.
 * The HUD, engine voices and gamepad all read this same clock. */
export function engage(
  box: Transmission,
  dt: number,
  speed: number,
  pedal: number,
  air: boolean,
  slip: number,
) {
  box.age = Math.min(1, box.age + dt);
  const { gear } = box;
  if (!air && box.age >= 0.24) {
    if (gear < TOPS.length && speed > TOPS[gear - 1] * 0.97) box.gear++;
    else if (gear > 1 && speed < TOPS[gear - 2] * 0.8) box.gear--;
  }
  const shifted = box.gear - gear;
  if (shifted) {
    box.direction = shifted;
    box.changes++;
    box.age = 0;
  }
  const down = box.direction < 0;
  const t = Math.min(1, Math.max(0, (box.age - (down ? 0.105 : 0.065)) / 0.095));
  box.clutch = t * t * (3 - 2 * t);
  const blip = down && box.age < 0.14 ? fixed.sin((Math.PI * box.age) / 0.14) : 0;
  box.load = pedal * (0.08 + 0.92 * box.clutch) + 0.48 * blip * (1 - box.clutch);
  const wheel = revs(speed, box.gear) + slip * 0.085;
  const target = air ? (pedal > 0 ? 1.06 : 0.45) : Math.min(1.06, wheel + 0.115 * blip);
  box.rpm += (target - box.rpm) * (1 - fixed.exp(-dt * (air ? 5 : box.clutch < 1 ? 22 : 14)));
  return shifted;
}

/** Local clock for non-player engines. */
export function drivetrain() {
  let box = transmission();
  return {
    reset() {
      box = transmission();
    },
    update(dt: number, speed: number, load: number, airborne: boolean, slip: number) {
      const shifted = engage(box, dt, speed, load, airborne, slip);
      return { ...box, shifted };
    },
  };
}
