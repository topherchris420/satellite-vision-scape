/** What the engine sounds like it is doing. Nothing here moves the car. */
const TOPS = [13, 22, 31, 41, 52, 66];
const SHIFT = 0.16;

export function drivetrain() {
  let gear = 0,
    rpm = 0.1,
    cut = 0;
  return {
    reset() {
      gear = 0;
      rpm = 0.1;
      cut = 0;
    },
    /** `load` is the pedal: 0 coasting, 1 under nitrous. */
    update(dt: number, speed: number, load: number, airborne: boolean, slip: number) {
      const before = gear;
      cut = Math.max(0, cut - dt);
      // Change down well below the change-up point, so a steady speed never hunts.
      if (!airborne && cut === 0) {
        if (gear < TOPS.length - 1 && speed > TOPS[gear] * 0.97) gear++;
        else if (gear > 0 && speed < TOPS[gear - 1] * 0.8) gear--;
      }
      const shifted = Math.sign(gear - before);
      if (shifted > 0) cut = SHIFT;
      const wheel = 0.16 + 0.8 * Math.min(1.08, speed / TOPS[gear]) + slip * 0.12;
      // Off the ground the driven wheels have nothing to push against and flare.
      const target = airborne ? (load > 0 ? 1.06 : 0.5) : wheel;
      rpm += (target - rpm) * (1 - Math.exp(-dt * (airborne ? 5 : 16)));
      return { gear: gear + 1, rpm, load: cut > 0 ? load * 0.15 : load, shifted };
    },
  };
}
