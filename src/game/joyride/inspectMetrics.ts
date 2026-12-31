import { SHELL, type Frame } from "./structure";

/** Read-only material and wheel telemetry at the scrubber time. Bulk
 * motion has already been removed. No presentation state feeds the run. */
export function measurements(f: Frame) {
  let max = 0;
  for (let j = 0; j < SHELL * 3; j += 3)
    max = Math.max(max, Math.hypot(f.offset[j], f.offset[j + 1], f.offset[j + 2]));
  let work = f.net.crushed;
  const wheels = f.wheels.map((w) => {
    work += w.work;
    let bend = 0;
    for (let k = 0; k < w.radial.length; k++)
      bend = Math.max(bend, Math.hypot(w.radial[k], w.lateral[k]));
    // Positive toe means toe-in. Positive camber leans away from the tunnel.
    return {
      lost: w.detached,
      flat: w.pressure < 0.5,
      mm: Math.round(1000 * bend),
      camber: Math.round((-w.camber * w.side * 180) / Math.PI),
      toe: Math.round((-w.toe * w.side * 180) / Math.PI),
      set: Math.round(w.strutSet * 1000),
    };
  });
  const broken = f.net.broken.reduce((sum, part) => sum + part, 0);
  return { broken, mm: Math.round(max * 1000), kj: Math.round(work / 1000), wheels, kind: f.kind };
}
