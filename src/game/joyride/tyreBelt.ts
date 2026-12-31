import { SECTORS, type Wheel } from "./structure";

/** The tyre is two rings. The inner bead follows the alloy, including
 * residual radial and axial runout. The belt outside it has radial and
 * transverse motion relative to the hub, in rotating coordinates. These
 * are internal modes of the existing unsprung mass, not added weight. */
const reach = new Float64Array(SECTORS);
const shear = new Float64Array(SECTORS);
const last = SECTORS - 1;

/** Integrate each sector against its own spring and damper implicitly,
 * including the two neighbouring tethers. Lag only their far ends by
 * one substep. The diagonal response is reused at ground contact. */
export function freeBelt(w: Wheel, h: number) {
  const s = w.unsprung / 42;
  const m = s * 0.49;
  const kr = s * (34700 + 143000 * w.pressure);
  const hoop = s * (4800 + 26400 * w.pressure);
  const ky = s * (74200 + 66000 * w.pressure);
  const lateral = s * 24500;
  const ir = 1 / (m + h * ((120 + 130 * w.pressure) * s + h * (kr + 2 * hoop)));
  const iy = 1 / (m + h * (225 * s + h * (ky + 2 * lateral)));
  w.radialResponse = ir;
  w.axialResponse = iy;
  if (!w.flexing) return;
  const { rubber: r, shear: y, radialSpeed: vr, axialSpeed: vy } = w;
  reach.set(r);
  shear.set(y);
  let moving = 0;
  for (let k = 0; k < SECTORS; k++) {
    const a = k === 0 ? last : k - 1,
      b = k === last ? 0 : k + 1;
    const R = kr * r[k] + hoop * (2 * r[k] - reach[a] - reach[b]);
    const Y = ky * y[k] + lateral * (2 * y[k] - shear[a] - shear[b]);
    vr[k] = (m * vr[k] - h * R) * ir;
    vy[k] = (m * vy[k] - h * Y) * iy;
    r[k] += h * vr[k];
    y[k] += h * vy[k];
    moving += Math.abs(r[k]) + Math.abs(y[k]) + h * (Math.abs(vr[k]) + Math.abs(vy[k]));
  }
  if (moving < 1e-6) {
    r.fill(0);
    y.fill(0);
    vr.fill(0);
    vy.fill(0);
    w.flexing = false;
  }
}

export function deflect(
  w: Wheel,
  k: number,
  radial: number,
  axial: number,
  h: number,
  radius: number,
) {
  const dr = radial * w.radialResponse;
  const dy = axial * w.axialResponse;
  const r = w.rubber[k] + h * dr;
  const y = w.shear[k] + h * dy;
  // Bump stops at the bead seat. Excess travel bears on the alloy.
  const max = radius * 0.236;
  w.rubber[k] = Math.max(-0.012, Math.min(max, r));
  w.shear[k] = Math.max(-radius * 0.117, Math.min(radius * 0.117, y));
  w.radialSpeed[k] = w.rubber[k] === r ? w.radialSpeed[k] + dr : 0;
  w.axialSpeed[k] = w.shear[k] === y ? w.axialSpeed[k] + dy : 0;
  w.flexing = true;
}

/** A finite-width contact follows the material round. The two basis
 * functions are normalised in energy so stiffness cannot double halfway
 * from one sector to the next. A puncture reduces the air spring. It
 * doesn't make the unloaded belt or the wheel itself smaller. */
export function beltImpulse(
  w: Wheel,
  k: number,
  radial: number,
  lean: number,
  depth: number,
  speed: number,
  radius: number,
  h: number,
) {
  const i = Math.floor(k),
    j = i === last ? 0 : i + 1,
    t = k - i;
  const norm = 1 / ((1 - t) ** 2 + t * t);
  const q = w.rubber[i] * (1 - t) + w.rubber[j] * t;
  const y = w.shear[i] * (1 - t) + w.shear[j] * t;
  const excess = depth - q * radial + lean * y;
  if (excess <= 0) return 0;
  const inv = w.radialResponse * radial * radial + w.axialResponse * lean * lean;
  const bottom = Math.max(0, depth - radius * (0.205 * radial + 0.089 * Math.abs(lean)));
  const rim = bottom > 0 ? (bottom * 930000 - Math.min(0, speed) * 960) * h : 0;
  const push = Math.min(
    w.unsprung * (Math.max(0, -speed) + 2.2),
    excess / (h * (1 / w.unsprung + inv)) + rim,
  );
  const force = push * norm;
  deflect(w, i, radial * force * (1 - t), lean * force * (1 - t), h, radius);
  deflect(w, j, radial * force * t, lean * force * t, h, radius);
  return push;
}

/** While driving, the suspension supplies the road load. Advance the
 * same belt in material coordinates, including lateral carcass flex in
 * corners. It carries its velocity into the first free crash substep. */
export function rollBelt(w: Wheel, radius: number, dt: number, lateralForce: number) {
  const h = dt / 3;
  for (let j = 0; j < 3; j++) {
    w.angle = (w.angle + h * w.omega) % (2 * Math.PI);
    freeBelt(w, h);
    const k = ((1.5 - w.angle / (2 * Math.PI)) * SECTORS) % SECTORS;
    const a = Math.floor(k),
      b = (a + 1) % SECTORS,
      t = k - a;
    if (w.normalLoad > 0) {
      const norm = h / ((1 - t) ** 2 + t * t);
      deflect(w, a, w.normalLoad * norm * (1 - t), lateralForce * norm * (1 - t), h, radius);
      deflect(w, b, w.normalLoad * norm * t, lateralForce * norm * t, h, radius);
    }
    w.compression = Math.max(0, w.rubber[a] * (1 - t) + w.rubber[b] * t);
  }
}
