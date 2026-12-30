import { Quaternion, Vector3 } from "three";
import { SOUND_SPEED } from "./trajectory";

interface Obstacle {
  p: Vector3;
  inverse: Quaternion;
  half: Vector3;
  velocity: Vector3;
  axis: Vector3;
  rate: number;
}

const centre = new Vector3(),
  ear = new Vector3(),
  src = new Vector3(),
  up = new Vector3();
const first = new Vector3(),
  last = new Vector3(),
  sweep = new Vector3();
const inverse = new Quaternion(),
  turn = new Quaternion();
const clip = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

/**
 * Approximate diffraction by the shortest visible path over one edge or
 * two parallel edges of a single box. In a cross section this is a shortest
 * path round a rectangle. Unfold its sides to locate the points along the
 * edges. A yawing or rolling box is sampled when the wave passes its centre.
 */
export class EdgePath {
  readonly a = new Vector3();
  readonly b = new Vector3();
  readonly va = new Vector3();
  readonly vb = new Vector3();
  feature = 0;
  gain = 0;
  cutoff = 0;

  find(box: Obstacle, eye: Vector3, source: Vector3, seconds: number, prefer = 0) {
    const { velocity, axis, half } = box;
    sweep.subVectors(source, eye).addScaledVector(velocity, seconds);
    const t =
      seconds *
      Math.max(
        0,
        Math.min(1, centre.subVectors(box.p, eye).dot(sweep) / Math.max(1e-8, sweep.lengthSq())),
      );
    centre.copy(box.p).addScaledVector(velocity, -t);
    inverse.copy(box.inverse).multiply(turn.setFromAxisAngle(axis, t * box.rate));
    up.set(0, 1, 0).applyQuaternion(inverse);
    ear.subVectors(eye, centre).applyQuaternion(inverse);
    src.subVectors(source, centre).applyQuaternion(inverse);
    this.feature = 0;
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      const u = (k + 1) % 3,
        v = (k + 2) % 3;
      const hu = half.getComponent(u),
        hv = half.getComponent(v),
        hz = half.getComponent(k);
      const eu = ear.getComponent(u),
        ev = ear.getComponent(v),
        ez = ear.getComponent(k);
      const su = src.getComponent(u),
        sv = src.getComponent(v),
        sz = src.getComponent(k);
      for (let corner = 0; corner < 4; corner++) {
        const x = corner & 1 ? hu : -hu,
          y = corner & 2 ? hv : -hv;
        // At least one of the two adjacent faces must be visible from this end.
        if (eu * x < hu * hu && ev * y < hv * hv) continue;
        const d1 = Math.hypot(x - eu, y - ev);
        for (let side = 0; side < 3; side++) {
          const xx = side === 1 ? -x : x,
            yy = side === 2 ? -y : y;
          if (su * xx < hu * hu && sv * yy < hv * hv) continue;
          const middle = side === 1 ? 2 * hu : side === 2 ? 2 * hv : 0;
          const d2 = Math.hypot(xx - su, yy - sv);
          const total = Math.max(1e-8, d1 + middle + d2);
          let z1 = clip(ez + ((sz - ez) * d1) / total, hz);
          let z2 = clip(sz + ((ez - sz) * d2) / total, hz);
          if (Math.abs(z1) === hz)
            z2 = clip(z1 + ((sz - z1) * middle) / Math.max(1e-8, middle + d2), hz);
          if (Math.abs(z2) === hz)
            z1 = clip(z2 + ((ez - z2) * middle) / Math.max(1e-8, middle + d1), hz);
          first.setComponent(u, x).setComponent(v, y).setComponent(k, z1);
          last.setComponent(u, xx).setComponent(v, yy).setComponent(k, z2);
          // A grounded container has no clear ray under its floor.
          if (centre.y + Math.min(first.dot(up), last.dot(up)) < 0.03) continue;
          const feature = 1 + k * 12 + corner * 3 + side;
          const length = ear.distanceTo(first) + first.distanceTo(last) + last.distanceTo(src);
          // Resist flipping between nearly symmetric routes as a vehicle rocks.
          const score = length - (prefer === feature ? 0.035 : 0);
          if (score >= best) continue;
          best = score;
          this.feature = feature;
          this.a.copy(first);
          this.b.copy(last);
        }
      }
    }
    if (!this.feature) return false;
    inverse.invert();
    this.a.applyQuaternion(inverse);
    this.b.applyQuaternion(inverse);
    this.va.crossVectors(axis, this.a).multiplyScalar(box.rate).add(velocity);
    this.vb.crossVectors(axis, this.b).multiplyScalar(box.rate).add(velocity);
    this.a.add(centre);
    this.b.add(centre);
    return true;
  }

  /** Fit a single low-pass to the Maekawa barrier approximation
   * |H(f)|² = 1/(3 + 20N), N = 2f·excess/c, at 125 Hz and 2.4 kHz.
   * Leave headroom for transmission through the panel and other paths. */
  attenuate(excess: number) {
    const low = 125,
      high = 2400;
    const k = (40 * Math.max(0.0001, excess)) / SOUND_SPEED;
    const pole2 = low * high + ((low + high) * 3) / k;
    this.cutoff = Math.min(16500, Math.sqrt(pole2));
    this.gain = 0.64 * Math.sqrt((1 + (low * low) / pole2) / (3 + k * low));
  }
}
